import type { ClusterResult } from "./cluster.js";
import { compareEdges } from "./rules.js";
import type { Edge, Observation } from "./model.js";

/** A canonical customer as the mapping sees it (no PII: number and flags only). */
export interface PriorCustomer {
  readonly id: string;
  readonly customerNo: number;
  readonly status: "active" | "inactive" | "archived" | "merged" | "restricted" | "erased";
  readonly mergedInto: string | null;
  readonly hasSso: boolean;
}

export type MergeLogKind = "merge" | "split" | "sso_attach" | "sso_split" | "erase";

export interface MergeLogEntry {
  readonly kind: MergeLogKind;
  readonly survivingCustomer: string;
  readonly otherCustomer: string | null;
  /** In-memory edge that caused a merge. */
  readonly causeEdge: Edge | null;
  /** `a|b` observation keys of the cannot-link behind an `sso_split`. */
  readonly cannotLinkPair: string | null;
  readonly clusterIndex: number;
}

export interface CustomerAssignment {
  /** Existing customer id or a new placeholder `new:<n>`. */
  readonly customer: string;
  readonly customerNo: number;
  readonly isNew: boolean;
  readonly kind: "person" | "organization";
  readonly verification: "rule_verified" | "manual_verified" | "sso_verified";
  readonly hasSso: boolean;
}

export interface MappingResult {
  /** One assignment per cluster index. */
  readonly assignments: readonly CustomerAssignment[];
  /** Customers that were merged into a survivor in this run: other → survivor. */
  readonly merged: ReadonlyMap<string, string>;
  readonly log: readonly MergeLogEntry[];
  readonly newCustomers: number;
}

const resolve = (id: string, customers: ReadonlyMap<string, PriorCustomer>): string => {
  let current = id;
  const seen = new Set<string>();
  for (;;) {
    const customer = customers.get(current);
    if (customer === undefined || customer.mergedInto === null || seen.has(current)) return current;
    seen.add(current);
    current = customer.mergedInto;
  }
};

/**
 * §5.7 customer mapping per cluster: keep, create, merge (survivor = SSO
 * holder, otherwise the lowest customer number) and split (the part with
 * the SSO anchor, otherwise the most members, then the oldest observation,
 * keeps the old customer). Postings are never re-pointed.
 */
export const mapCustomers = (
  clusterResult: ClusterResult,
  byKey: ReadonlyMap<string, Observation>,
  edges: readonly Edge[],
  priorCustomers: readonly PriorCustomer[],
  priorAssignment: ReadonlyMap<string, string>
): MappingResult => {
  const customers = new Map(priorCustomers.map((customer) => [customer.id, customer]));
  const { clusters, summaries } = clusterResult;
  const priorOf = (member: string): string | null => {
    const id = priorAssignment.get(member);
    return id === undefined ? null : resolve(id, customers);
  };

  // Which cluster keeps each previous customer.
  const holders = new Map<string, Map<number, string[]>>();
  clusters.forEach((members, index) => {
    for (const member of members) {
      const customer = priorOf(member);
      if (customer === null) continue;
      const perCluster = holders.get(customer) ?? new Map<number, string[]>();
      const list = perCluster.get(index) ?? [];
      list.push(member);
      perCluster.set(index, list);
      holders.set(customer, perCluster);
    }
  });
  const owner = new Map<string, number>();
  for (const [customer, perCluster] of holders) {
    const ranked = [...perCluster.entries()].sort(([leftIndex, left], [rightIndex, right]) => {
      const leftSso = left.some((member) => byKey.get(member)?.keys.has("sso-user:v1") === true);
      const rightSso = right.some((member) => byKey.get(member)?.keys.has("sso-user:v1") === true);
      if (leftSso !== rightSso) return leftSso ? -1 : 1;
      if (left.length !== right.length) return right.length - left.length;
      const leftOldest = left.map((member) => byKey.get(member)?.observedAt ?? "").sort()[0] ?? "";
      const rightOldest =
        right.map((member) => byKey.get(member)?.observedAt ?? "").sort()[0] ?? "";
      if (leftOldest !== rightOldest) return leftOldest < rightOldest ? -1 : 1;
      return leftIndex - rightIndex;
    });
    owner.set(customer, (ranked[0] as [number, string[]])[0]);
  }

  let nextNo = Math.max(0, ...priorCustomers.map((customer) => customer.customerNo)) + 1;
  let newCustomers = 0;
  const assignments: CustomerAssignment[] = [];
  const merged = new Map<string, string>();
  const log: MergeLogEntry[] = [];
  clusters.forEach((members, index) => {
    const summary = summaries.get(index);
    const hasSso = (summary?.sso.size ?? 0) > 0;
    const manual = summary?.manual === true;
    const owned = [...holders.keys()]
      .filter((customer) => owner.get(customer) === index)
      .map((customer) => customers.get(customer))
      .filter((customer): customer is PriorCustomer => customer !== undefined)
      .sort((left, right) => {
        if (left.hasSso !== right.hasSso) return left.hasSso ? -1 : 1;
        return left.customerNo - right.customerNo;
      });
    const onlyMember = members.length === 1 ? byKey.get(members[0] as string) : undefined;
    const kind =
      onlyMember !== undefined &&
      (onlyMember.flags.has("organization") || onlyMember.flags.has("email_role"))
        ? "organization"
        : "person";
    const verification = hasSso ? "sso_verified" : manual ? "manual_verified" : "rule_verified";
    let assignment: CustomerAssignment;
    if (owned.length === 0) {
      assignment = {
        customer: `new:${newCustomers}`,
        customerNo: nextNo,
        isNew: true,
        kind,
        verification,
        hasSso
      };
      nextNo += 1;
      newCustomers += 1;
    } else {
      const survivor = owned[0] as PriorCustomer;
      assignment = {
        customer: survivor.id,
        customerNo: survivor.customerNo,
        isNew: false,
        kind,
        verification,
        hasSso
      };
      for (const other of owned.slice(1)) {
        merged.set(other.id, survivor.id);
        log.push({
          kind: "merge",
          survivingCustomer: survivor.id,
          otherCustomer: other.id,
          causeEdge: causeEdge(members, edges, (member) => priorOf(member) === other.id),
          cannotLinkPair: null,
          clusterIndex: index
        });
      }
      if (hasSso && !survivor.hasSso && !owned.some((customer) => customer.hasSso))
        log.push({
          kind: "sso_attach",
          survivingCustomer: survivor.id,
          otherCustomer: null,
          causeEdge: null,
          cannotLinkPair: null,
          clusterIndex: index
        });
    }
    assignments.push(assignment);
  });

  // Splits: members of a previous customer that now belong to another cluster.
  clusters.forEach((members, index) => {
    const seen = new Set<string>();
    for (const member of members) {
      const customer = priorOf(member);
      if (customer === null || seen.has(customer) || owner.get(customer) === index) continue;
      seen.add(customer);
      if (merged.has(customer)) continue;
      log.push({
        kind: "split",
        survivingCustomer: customer,
        otherCustomer: (assignments[index] as CustomerAssignment).customer,
        causeEdge: null,
        cannotLinkPair: null,
        clusterIndex: index
      });
    }
  });
  for (const link of clusterResult.newCannotLinks) {
    const left = clusterResult.clusterOf.get(link.a);
    const right = clusterResult.clusterOf.get(link.b);
    if (left === undefined || right === undefined) continue;
    log.push({
      kind: "sso_split",
      survivingCustomer: (assignments[left] as CustomerAssignment).customer,
      otherCustomer: (assignments[right] as CustomerAssignment).customer,
      causeEdge: null,
      cannotLinkPair: `${link.a}|${link.b}`,
      clusterIndex: left
    });
  }
  return { assignments, merged, log, newCustomers };
};

const causeEdge = (
  members: readonly string[],
  edges: readonly Edge[],
  isOther: (member: string) => boolean
): Edge | null => {
  const inCluster = new Set(members);
  return (
    [...edges]
      .filter(
        (edge) =>
          (edge.decision === "auto_link" || edge.reviewStatus === "accepted") &&
          inCluster.has(edge.a) &&
          inCluster.has(edge.b) &&
          isOther(edge.a) !== isOther(edge.b)
      )
      .sort(compareEdges)[0] ?? null
  );
};

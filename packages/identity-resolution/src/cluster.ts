import {
  pairKey,
  RULE_PRIORITY,
  RULE_VERSION,
  type CannotLink,
  type Edge,
  type GuardReason,
  type Observation,
  type RuleId
} from "./model.js";
import { compareEdges } from "./rules.js";

/** Incrementally maintained cluster summary (§4.3). Guard keys are HMACs. */
export interface ClusterSummary {
  readonly members: string[];
  readonly dob: Set<string>;
  readonly given: Set<string>;
  readonly sso: Set<string>;
  /** event → admission barcode HMACs of admitted holder/chip-user observations. */
  readonly admission: Map<string, Set<string>>;
  readonly emailKeys: Set<string>;
  readonly zipKeys: Set<string>;
  readonly mobileKeys: Set<string>;
  organization: boolean;
  manual: boolean;
}

export const GUARD_LIMITS = {
  maxSize: 20,
  maxEmailKeys: 6,
  maxZipKeys: 3,
  maxMobileKeys: 2,
  bigBridge: 5
} as const;

const summaryOf = (observation: Observation): ClusterSummary => {
  const summary: ClusterSummary = {
    members: [observation.key],
    dob: new Set(),
    given: new Set(),
    sso: new Set(),
    admission: new Map(),
    emailKeys: new Set(),
    zipKeys: new Set(),
    mobileKeys: new Set(),
    organization: observation.flags.has("organization") || observation.flags.has("email_role"),
    manual: false
  };
  const dob = observation.keys.get("g-dob:v1");
  if (dob !== undefined) summary.dob.add(dob);
  const given = observation.keys.get("g-given:v1");
  if (given !== undefined) summary.given.add(given);
  const sso = observation.keys.get("sso-user:v1");
  if (sso !== undefined) summary.sso.add(sso);
  if (
    (observation.role === "holder" || observation.role === "chip_user") &&
    observation.admitted &&
    observation.concurrencyEventKey !== null &&
    observation.admissionBarcodeHmac !== null
  )
    summary.admission.set(
      observation.concurrencyEventKey,
      new Set([observation.admissionBarcodeHmac])
    );
  const email = observation.keys.get("person-email:v1");
  if (email !== undefined) summary.emailKeys.add(email);
  if (observation.zipKey !== null) summary.zipKeys.add(observation.zipKey);
  if (observation.phone?.type === "mobile") summary.mobileKeys.add(observation.phone.e164);
  return summary;
};

const unionSize = (left: ReadonlySet<string>, right: ReadonlySet<string>): number => {
  let size = left.size;
  for (const value of right) if (!left.has(value)) size += 1;
  return size;
};

/**
 * All guard failures of joining `A` and `B` through `rule`, in guard order
 * (G1–G9). An empty list means the union is allowed.
 */
export const checkGuards = (
  a: ClusterSummary,
  b: ClusterSummary,
  rule: RuleId,
  cannotLinks: ReadonlyMap<string, ReadonlySet<string>>
): GuardReason[] => {
  const failures: GuardReason[] = [];
  if (unionSize(a.dob, b.dob) > 1) failures.push("dob_conflict");
  if (unionSize(a.given, b.given) > 1) failures.push("given_conflict");
  if (unionSize(a.sso, b.sso) > 1) failures.push("sso_conflict");
  const [small, large] = a.members.length <= b.members.length ? [a, b] : [b, a];
  const largeSet = new Set(large.members);
  if (
    small.members.some((member) => {
      const blocked = cannotLinks.get(member);
      if (blocked === undefined) return false;
      for (const other of blocked) if (largeSet.has(other)) return true;
      return false;
    })
  )
    failures.push("cannot_link");
  for (const [event, barcodes] of a.admission) {
    const other = b.admission.get(event);
    if (other !== undefined && unionSize(barcodes, other) > 1) {
      failures.push("event_concurrency");
      break;
    }
  }
  if (
    a.members.length + b.members.length > GUARD_LIMITS.maxSize ||
    unionSize(a.emailKeys, b.emailKeys) > GUARD_LIMITS.maxEmailKeys ||
    unionSize(a.zipKeys, b.zipKeys) > GUARD_LIMITS.maxZipKeys ||
    unionSize(a.mobileKeys, b.mobileKeys) > GUARD_LIMITS.maxMobileKeys
  )
    failures.push("size_cap");
  if (a.members.length >= GUARD_LIMITS.bigBridge && b.members.length >= GUARD_LIMITS.bigBridge)
    failures.push("big_bridge");
  if (
    rule === "R3_EMAIL_FULLNAME" &&
    a.members.length >= 2 &&
    b.members.length >= 2 &&
    !(
      a.dob.size > 0 &&
      b.dob.size > 0 &&
      a.dob.size === b.dob.size &&
      [...a.dob].every((value) => b.dob.has(value))
    )
  )
    failures.push("bridge");
  if ((a.organization || b.organization) && rule !== "R0_SSO" && rule !== "MANUAL")
    failures.push("organization");
  return failures;
};

const mergeSummaries = (target: ClusterSummary, source: ClusterSummary): void => {
  target.members.push(...source.members);
  for (const value of source.dob) target.dob.add(value);
  for (const value of source.given) target.given.add(value);
  for (const value of source.sso) target.sso.add(value);
  for (const [event, barcodes] of source.admission) {
    const existing = target.admission.get(event) ?? new Set<string>();
    for (const barcode of barcodes) existing.add(barcode);
    target.admission.set(event, existing);
  }
  for (const value of source.emailKeys) target.emailKeys.add(value);
  for (const value of source.zipKeys) target.zipKeys.add(value);
  for (const value of source.mobileKeys) target.mobileKeys.add(value);
  target.organization ||= source.organization;
  target.manual ||= source.manual;
};

/** A cannot-link that a guard asks to write (G3 between the two SSO anchors). */
export interface GuardCannotLink {
  readonly a: string;
  readonly b: string;
  readonly reason: "sso_conflict";
}

export interface ClusterResult {
  /** Clusters as sorted member lists, sorted by their first member. */
  readonly clusters: readonly (readonly string[])[];
  readonly clusterOf: ReadonlyMap<string, number>;
  /** Edge that joined each non-seed member, keyed by observation key. */
  readonly joinedVia: ReadonlyMap<string, Edge>;
  readonly guardHits: ReadonlyMap<GuardReason, number>;
  readonly newCannotLinks: readonly GuardCannotLink[];
  /** Manual accepts that conflict with a guard: the run stops for that cluster pair. */
  readonly manualConflicts: number;
  /** Accepted (manual) edges whose endpoints really ended up in one cluster. */
  readonly honoredManual: ReadonlySet<Edge>;
  readonly summaries: ReadonlyMap<number, ClusterSummary>;
  readonly ssoAttach: SsoAttachStats;
}

export class UnionFind {
  private readonly parent = new Map<string, string>();
  public readonly summaries = new Map<string, ClusterSummary>();

  constructor(observations: readonly Observation[]) {
    for (const observation of observations) {
      this.parent.set(observation.key, observation.key);
      this.summaries.set(observation.key, summaryOf(observation));
    }
  }

  find(key: string): string {
    let root = key;
    while (this.parent.get(root) !== root) {
      const next = this.parent.get(root);
      if (next === undefined) throw new Error("Unknown observation in union-find");
      root = next;
    }
    let current = key;
    while (current !== root) {
      const next = this.parent.get(current) as string;
      this.parent.set(current, root);
      current = next;
    }
    return root;
  }

  /** Joins two roots; the lexicographically smaller root survives (deterministic). */
  union(left: string, right: string): string {
    const [root, child] = left < right ? [left, right] : [right, left];
    this.parent.set(child, root);
    const target = this.summaries.get(root) as ClusterSummary;
    const source = this.summaries.get(child) as ClusterSummary;
    mergeSummaries(target, source);
    this.summaries.delete(child);
    return root;
  }
}

const anchorOf = (
  summary: ClusterSummary,
  byKey: ReadonlyMap<string, Observation>
): string | undefined =>
  [...summary.members]
    .filter((member) => byKey.get(member)?.keys.has("sso-user:v1") === true)
    .sort((left, right) => {
      const leftAccount = byKey.get(left)?.role === "sso_account" ? 0 : 1;
      const rightAccount = byKey.get(right)?.role === "sso_account" ? 0 : 1;
      return leftAccount - rightAccount || (left < right ? -1 : 1);
    })[0];

/**
 * Deterministic run (§4.2 steps 4–7): seeds (R0 and accepted reviews), then
 * phase 1 (R2, R7), then phase 2 (R4 < R3 < R5 < R6*), each union guarded by
 * G1–G9 on the would-be cluster. A blocked edge becomes `guard_blocked` with a
 * pending review item; nothing is joined.
 */
export const buildClusters = (
  observations: readonly Observation[],
  byKey: ReadonlyMap<string, Observation>,
  edges: Edge[],
  cannotLinkList: readonly CannotLink[]
): ClusterResult => {
  const unionFind = new UnionFind(observations);
  const cannotLinks = new Map<string, Set<string>>();
  const addCannotLink = (a: string, b: string): void => {
    for (const [x, y] of [
      [a, b],
      [b, a]
    ] as const) {
      const set = cannotLinks.get(x) ?? new Set<string>();
      set.add(y);
      cannotLinks.set(x, set);
    }
  };
  for (const link of cannotLinkList) addCannotLink(link.a, link.b);
  const guardHits = new Map<GuardReason, number>();
  const joinedVia = new Map<string, Edge>();
  const newCannotLinks: GuardCannotLink[] = [];
  const knownCannotLinks = new Set(cannotLinkList.map((link) => pairKey(link.a, link.b)));
  let manualConflicts = 0;
  const honoredManual = new Set<Edge>();

  const attempt = (edge: Edge, manual: boolean): void => {
    if (!byKey.has(edge.a) || !byKey.has(edge.b)) return;
    const rootA = unionFind.find(edge.a);
    const rootB = unionFind.find(edge.b);
    if (rootA === rootB) {
      if (manual) honoredManual.add(edge);
      return;
    }
    const summaryA = unionFind.summaries.get(rootA) as ClusterSummary;
    const summaryB = unionFind.summaries.get(rootB) as ClusterSummary;
    // A manual decision is checked as MANUAL: G8 and G9 do not apply to it, every other guard does.
    const blocking = checkGuards(summaryA, summaryB, manual ? "MANUAL" : edge.rule, cannotLinks);
    if (blocking.length > 0) {
      for (const failure of blocking) guardHits.set(failure, (guardHits.get(failure) ?? 0) + 1);
      if (manual) {
        manualConflicts += 1;
        return;
      }
      edge.decision = "guard_blocked";
      edge.guardReason = blocking[0] as GuardReason;
      edge.reviewStatus = "pending";
      edge.reviewPriority = 5;
      edge.nearMiss = blocking.length === 1;
      if (blocking.includes("sso_conflict")) {
        const anchorA = anchorOf(summaryA, byKey);
        const anchorB = anchorOf(summaryB, byKey);
        if (anchorA !== undefined && anchorB !== undefined) {
          const key = pairKey(anchorA, anchorB);
          if (!knownCannotLinks.has(key)) {
            knownCannotLinks.add(key);
            const [a, b] = anchorA < anchorB ? [anchorA, anchorB] : [anchorB, anchorA];
            newCannotLinks.push({ a, b, reason: "sso_conflict" });
            addCannotLink(a, b);
          }
        }
      }
      return;
    }
    const root = unionFind.union(rootA, rootB);
    if (manual) {
      (unionFind.summaries.get(root) as ClusterSummary).manual = true;
      honoredManual.add(edge);
    }
    const joined = root === rootA ? edge.b : edge.a;
    if (!joinedVia.has(joined)) joinedVia.set(joined, edge);
  };

  const byRule = (rules: readonly RuleId[]) =>
    edges
      .filter((edge) => edge.decision === "auto_link" && rules.includes(edge.rule))
      .sort(compareEdges);
  // Seeds: R0 and accepted manual/review decisions.
  for (const edge of byRule(["R0_SSO"])) attempt(edge, false);
  for (const edge of edges
    .filter((candidate) => candidate.reviewStatus === "accepted")
    .sort(compareEdges))
    attempt(edge, true);
  // Phase 1: context inside one order or ticket.
  for (const edge of byRule(["R2_SAME_ORDER_SELF"])) attempt(edge, false);
  for (const edge of byRule(["R7_CHIP_SAME_TICKET"])) attempt(edge, false);
  // Phase 2: cross-event, fixed order.
  for (const edge of byRule([
    "R4_EMAIL_GIVEN_DOB",
    "R3_EMAIL_FULLNAME",
    "R5_NAME_DOB_MOBILE",
    "R6_NAME_DOB_ZIP"
  ]))
    attempt(edge, false);
  const ssoAttach = attachSsoAccounts(observations, edges, unionFind, cannotLinks, guardHits);

  const groups = new Map<string, string[]>();
  for (const observation of observations) {
    const root = unionFind.find(observation.key);
    const list = groups.get(root) ?? [];
    list.push(observation.key);
    groups.set(root, list);
  }
  const clusters = [...groups.values()]
    .map((members) => members.sort())
    .sort((left, right) => ((left[0] as string) < (right[0] as string) ? -1 : 1));
  const clusterOf = new Map<string, number>();
  const summaries = new Map<number, ClusterSummary>();
  clusters.forEach((members, index) => {
    for (const member of members) clusterOf.set(member, index);
    const summary = unionFind.summaries.get(unionFind.find(members[0] as string));
    if (summary !== undefined) summaries.set(index, summary);
  });
  return {
    clusters,
    clusterOf,
    joinedVia,
    guardHits,
    newCannotLinks,
    manualConflicts,
    honoredManual,
    summaries,
    ssoAttach
  };
};

export interface SsoAttachStats {
  /** Logins attached to exactly one consistent cluster. */
  readonly attached: number;
  /** Several candidates, a shared mail or a guard conflict: the claim flow decides. */
  readonly claimRequired: number;
  /** No candidate: the account stays its own customer. */
  readonly withoutCandidate: number;
}

const ATTACH_DOMAINS = ["person-email-given-dob:v1", "person-email-name:v1"] as const;
type AttachDomain = (typeof ATTACH_DOMAINS)[number];
const ATTACH_GUARDS: ReadonlySet<GuardReason> = new Set([
  "dob_conflict",
  "given_conflict",
  "sso_conflict",
  "cannot_link"
]);

/**
 * §6.2 SSO login: an `sso_account` observation with a verified e-mail joins
 * the one cluster that shares `person-email-name:v1` or
 * `person-email-given-dob:v1` with it, if G1–G4 are green and the cluster has
 * no other SSO id. More than one candidate or a shared mail goes to the claim
 * flow; nothing is attached then.
 */
const attachSsoAccounts = (
  observations: readonly Observation[],
  edges: Edge[],
  unionFind: UnionFind,
  cannotLinks: ReadonlyMap<string, ReadonlySet<string>>,
  guardHits: Map<GuardReason, number>
): SsoAttachStats => {
  let attached = 0;
  let claimRequired = 0;
  let withoutCandidate = 0;
  const index = new Map<string, string[]>();
  const givenPerMail = new Map<string, Set<string>>();
  for (const observation of observations) {
    if (observation.role === "sso_account") continue;
    for (const domain of ATTACH_DOMAINS) {
      const key = observation.keys.get(domain);
      if (key === undefined) continue;
      const list = index.get(`${domain}|${key}`) ?? [];
      list.push(observation.key);
      index.set(`${domain}|${key}`, list);
    }
    const mail = observation.keys.get("person-email:v1");
    const given = observation.keys.get("g-given:v1");
    if (mail !== undefined && given !== undefined) {
      const set = givenPerMail.get(mail) ?? new Set<string>();
      set.add(given);
      givenPerMail.set(mail, set);
    }
  }
  for (const account of observations) {
    if (account.role !== "sso_account" || !account.emailVerified) continue;
    const ownRoot = unionFind.find(account.key);
    // Domains in preference order; the first (smallest) member per cluster is kept.
    const candidates = new Map<string, { member: string; domain: AttachDomain }>();
    for (const domain of ATTACH_DOMAINS) {
      const key = account.keys.get(domain);
      if (key === undefined) continue;
      for (const member of index.get(`${domain}|${key}`) ?? []) {
        const root = unionFind.find(member);
        if (root !== ownRoot && !candidates.has(root)) candidates.set(root, { member, domain });
      }
    }
    if (candidates.size === 0) {
      withoutCandidate += 1;
      continue;
    }
    const mail = account.keys.get("person-email:v1");
    const sharedMail = mail !== undefined && (givenPerMail.get(mail)?.size ?? 0) > 1;
    if (candidates.size > 1 || sharedMail) {
      claimRequired += 1;
      continue;
    }
    const [root, candidate] = [...candidates.entries()][0] as [
      string,
      { member: string; domain: AttachDomain }
    ];
    const failures = checkGuards(
      unionFind.summaries.get(ownRoot) as ClusterSummary,
      unionFind.summaries.get(root) as ClusterSummary,
      "MANUAL",
      cannotLinks
    ).filter((failure) => ATTACH_GUARDS.has(failure));
    if (failures.length > 0) {
      for (const failure of failures) guardHits.set(failure, (guardHits.get(failure) ?? 0) + 1);
      claimRequired += 1;
      continue;
    }
    const [a, b] =
      account.key < candidate.member
        ? [account.key, candidate.member]
        : [candidate.member, account.key];
    edges.push({
      a,
      b,
      rule:
        candidate.domain === "person-email-given-dob:v1"
          ? "R4_EMAIL_GIVEN_DOB"
          : "R3_EMAIL_FULLNAME",
      ruleVersion: RULE_VERSION,
      matchedKeyDomains: [candidate.domain],
      sortKey: account.keys.get(candidate.domain) ?? `${a}|${b}`,
      decision: "auto_link",
      guardReason: null,
      reviewStatus: null,
      reviewPriority: null,
      shadowAuto: false,
      nearMiss: false
    });
    unionFind.union(ownRoot, root);
    attached += 1;
  }
  return { attached, claimRequired, withoutCandidate };
};

/** Rule priority helper for reports. */
export const rulePriority = (rule: RuleId): number => RULE_PRIORITY[rule];

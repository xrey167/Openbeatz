import { createPseudonymizer } from "@openbeatz/source-store-loader";

import {
  emptyPriorState,
  runIdentityResolution,
  type EngineOptions,
  type PriorState,
  type RunResult
} from "./engine.js";
import { createIdentityHasher } from "./keys.js";
import type { Observation } from "./model.js";
import type { IdentityInput } from "./observations.js";

/** Synthetic test data only: every name, address and number below is invented. */
export const TENANT = "openbeatz-test";
export const STORE_SECRET = "store-secret-for-tests-only-0123456789";
export const IDENTITY_SECRET = "identity-secret-for-tests-only-987654321";

export const dependencies = () => ({
  pseudonyms: createPseudonymizer(TENANT, STORE_SECRET),
  hash: createIdentityHasher(TENANT, IDENTITY_SECRET)
});

export const OPTIONS: EngineOptions = {
  personalizedStatuses: new Set(["closed", "auto_closed"]),
  importDate: "2026-09-28"
};

export const EVENTS = [
  { id: 2023, start_time: "2023-07-01T12:00:00Z", name_de: "OB23" },
  { id: 2024, start_time: "2024-07-01T12:00:00Z", name_de: "OB24" },
  { id: 2025, start_time: "2025-07-01T12:00:00Z", name_de: "OB25" }
];

type Fields = Readonly<Record<string, unknown>>;

export const order = (id: number, eventId: number, person: Fields, extra: Fields = {}): Fields => ({
  id,
  event_id: eventId,
  created_iso: `${eventId - 1}-12-0${(id % 9) + 1}T10:00:00Z`,
  ...person,
  ...extra
});

export const ticket = (
  id: number,
  orderId: number,
  eventId: number,
  person: Fields | null,
  extra: Fields = {}
): Fields => ({
  id,
  shop_order_id: orderId,
  event_id: eventId,
  barcode_value: `BC-${id}`,
  created_iso: `${eventId - 1}-12-0${(id % 9) + 1}T10:05:00Z`,
  ...(person === null
    ? { personalize: false }
    : { personalize: true, personalize_status: "closed", ...person }),
  ...extra
});

export const person = (
  firstname: string,
  lastname: string,
  mail: string | null,
  extra: Fields = {}
): Fields => ({ firstname, lastname, ...(mail === null ? {} : { mail }), ...extra });

export const run = (
  input: Partial<IdentityInput>,
  prior: PriorState = emptyPriorState(),
  options: Partial<EngineOptions> = {}
): RunResult =>
  runIdentityResolution(
    { ticketpayEvents: EVENTS, orders: [], tickets: [], ...input },
    dependencies(),
    { ...OPTIONS, ...options },
    prior
  );

export const observationsOf = (result: RunResult, role: Observation["role"]): Observation[] =>
  result.extraction.observations.filter((observation) => observation.role === role);

export const clusterOf = (result: RunResult, observation: Observation): readonly string[] =>
  result.clusters.clusters[result.clusters.clusterOf.get(observation.key) as number] ?? [];

export const buyerOf = (result: RunResult, orderId: number): Observation => {
  const found = observationsOf(result, "buyer").find((buyer) => buyer.sourceId === String(orderId));
  if (found === undefined) throw new Error(`No buyer for order ${orderId}`);
  return found;
};

/** Prior state as the store would hold it after `result` was persisted. */
export const priorFrom = (result: RunResult, base: PriorState = emptyPriorState()): PriorState => {
  const ids = result.mapping.assignments.map((assignment) =>
    assignment.isNew ? `customer-${assignment.customerNo}` : assignment.customer
  );
  const customers = new Map(base.customers.map((customer) => [customer.id, customer]));
  result.mapping.assignments.forEach((assignment, index) => {
    const id = ids[index] as string;
    customers.set(id, {
      id,
      customerNo: assignment.customerNo,
      status: "active",
      mergedInto: null,
      hasSso: assignment.hasSso
    });
  });
  for (const [other, survivor] of result.mapping.merged) {
    const customer = customers.get(other);
    if (customer !== undefined)
      customers.set(other, { ...customer, status: "merged", mergedInto: survivor });
  }
  const assignment = new Map<string, string>();
  result.clusters.clusters.forEach((members, index) => {
    for (const member of members) assignment.set(member, ids[index] as string);
  });
  return {
    customers: [...customers.values()],
    assignment,
    edges: result.edges.map((edge) => ({
      a: edge.a,
      b: edge.b,
      rule: edge.rule,
      decision: edge.decision,
      guardReason: edge.guardReason,
      reviewStatus: edge.reviewStatus,
      reviewPriority: edge.reviewPriority,
      matchedKeyDomains: edge.matchedKeyDomains,
      reviewedBy: edge.reviewedBy ?? null,
      reviewedAt: edge.reviewedAt ?? null,
      evidenceReference: edge.evidenceReference ?? null
    })),
    cannotLinks: [...base.cannotLinks, ...result.newCannotLinks]
  };
};

export const shuffle = <T>(values: readonly T[], seed: number): T[] => {
  const copy = [...values];
  let state = seed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const other = state % (index + 1);
    [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
  }
  return copy;
};

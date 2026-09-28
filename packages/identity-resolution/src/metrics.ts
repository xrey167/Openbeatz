import type { RunResult } from "./engine.js";
import {
  GUARD_ID,
  GUARD_REASONS,
  IDENTITY_ROLES,
  RULE_IDS,
  type IdentityRole,
  type Observation
} from "./model.js";
import { QUALITY_FLAGS } from "./normalize.js";
import { calibrateRules, type RuleCalibration } from "./review.js";

/**
 * Aggregates of a run (§7.3). Only counts, shares and rule/guard names: no
 * normalized value, no source id and no key HMAC ever appears here.
 */
export interface RunMetrics {
  readonly observations: number;
  readonly observationsByRole: Readonly<Record<IdentityRole, number>>;
  readonly observationsByEventAndRole: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly fillRates: Readonly<Record<IdentityRole, Readonly<Record<string, number>>>>;
  readonly flags: Readonly<Record<string, number>>;
  readonly holders: {
    readonly inherited: number;
    readonly nonPersonalizedTickets: number;
    readonly emailIsBuyers: number;
    readonly chipTransferSuspectRate: number;
    readonly getDriftRate: number;
  };
  readonly keys: {
    readonly total: number;
    readonly byDomain: Readonly<Record<string, number>>;
    readonly distinctGivenPerEmail: Readonly<Record<string, number>>;
    readonly distinctGivenPerPhone: Readonly<Record<string, number>>;
    readonly shared: number;
    readonly group: number;
    readonly hot: number;
    readonly topObservationCounts: readonly number[];
    readonly hotBlocksSkipped: Readonly<Record<string, number>>;
    readonly sharedEmailPairsR14: number;
  };
  readonly pairs: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly r6ShadowAuto: number;
  readonly guardHits: Readonly<Record<string, number>>;
  readonly clusters: {
    readonly total: number;
    readonly sizeHistogram: Readonly<Record<string, number>>;
    readonly byEventCount: Readonly<Record<string, number>>;
    readonly multiEventObservationShare: number;
  };
  readonly conflicts: {
    readonly multiDob: number;
    readonly multiGiven: number;
    readonly multiSso: number;
    readonly eventConcurrency: number;
    readonly total: number;
  };
  readonly reviewQueue: {
    readonly size: number;
    readonly byRule: Readonly<Record<string, number>>;
    readonly byPriority: Readonly<Record<string, number>>;
    readonly nearMiss: number;
    readonly manualConflicts: number;
  };
  readonly plausibility: {
    readonly ticketpayCopies: number;
    readonly ticketpayCopiesBridgedShare: number;
    readonly chipHolderNameAgreement: number;
    readonly dobAgeMismatchShare: number;
    readonly sentinelDobsRemoved: number;
    readonly customersPerEventWithinTickets: boolean;
  };
  readonly sso: {
    readonly ordersWithSso: number;
    readonly orders: number;
    readonly fillRateByEvent: Readonly<Record<string, number>>;
    readonly attached: number;
    readonly claimRequired: number;
    readonly withoutCandidate: number;
  };
  readonly customers: {
    readonly lower: number;
    readonly upper: number;
    readonly mentions: number;
    readonly created: number;
    readonly merged: number;
    readonly splits: number;
  };
  readonly edgesInserted: number;
  readonly edgesUnchanged: number;
  readonly edgesSuperseded: number;
  /** §6.4 precision and recall per rule on SSO ground truth (null without SSO pairs). */
  readonly calibration: readonly RuleCalibration[];
}

const share = (part: number, total: number): number =>
  total === 0 ? 0 : Math.round((part / total) * 10_000) / 10_000;

const bucket = (value: number, edges: readonly (readonly [number, string])[], last: string) => {
  for (const [limit, label] of edges) if (value <= limit) return label;
  return last;
};

export const computeMetrics = (result: RunResult): RunMetrics => {
  const { observations } = result.extraction;
  const stats = result.extraction.stats;
  const byRole = Object.fromEntries(IDENTITY_ROLES.map((role) => [role, 0])) as Record<
    IdentityRole,
    number
  >;
  const byEvent: Record<string, Record<string, number>> = {};
  const fill = Object.fromEntries(
    IDENTITY_ROLES.map((role) => [role, { mail: 0, name: 0, dob: 0, phone: 0, mobile: 0, zip: 0 }])
  ) as unknown as Record<IdentityRole, Record<string, number>>;
  const flags: Record<string, number> = Object.fromEntries(QUALITY_FLAGS.map((flag) => [flag, 0]));
  for (const observation of observations) {
    byRole[observation.role] += 1;
    const event = observation.eventKey ?? "ohne_event";
    const perEvent = byEvent[event] ?? {};
    perEvent[observation.role] = (perEvent[observation.role] ?? 0) + 1;
    byEvent[event] = perEvent;
    const roleFill = fill[observation.role];
    if (observation.email !== null) roleFill.mail = (roleFill.mail ?? 0) + 1;
    if (observation.name !== null) roleFill.name = (roleFill.name ?? 0) + 1;
    if (observation.dob !== null) roleFill.dob = (roleFill.dob ?? 0) + 1;
    if (observation.phone !== null) roleFill.phone = (roleFill.phone ?? 0) + 1;
    if (observation.phone?.type === "mobile") roleFill.mobile = (roleFill.mobile ?? 0) + 1;
    if (observation.zipKey !== null) roleFill.zip = (roleFill.zip ?? 0) + 1;
    for (const flag of observation.flags) flags[flag] = (flags[flag] ?? 0) + 1;
  }
  const fillRates = Object.fromEntries(
    IDENTITY_ROLES.map((role) => [
      role,
      Object.fromEntries(
        Object.entries(fill[role]).map(([fieldName, count]) => [
          fieldName,
          share(count, byRole[role])
        ])
      )
    ])
  ) as Record<IdentityRole, Record<string, number>>;

  // Keys.
  const byDomain: Record<string, number> = {};
  let totalKeys = 0;
  for (const observation of observations)
    for (const domain of observation.keys.keys()) {
      byDomain[domain] = (byDomain[domain] ?? 0) + 1;
      totalKeys += 1;
    }
  const givenBuckets = (domain: string) => {
    const buckets: Record<string, number> = { "1": 0, "2": 0, "3-5": 0, ">5": 0 };
    for (const stat of result.keyStats.values()) {
      if (stat.domain !== domain) continue;
      const label = bucket(
        stat.distinctGiven,
        [
          [1, "1"],
          [2, "2"],
          [5, "3-5"]
        ],
        ">5"
      );
      buckets[label] = (buckets[label] ?? 0) + 1;
    }
    return buckets;
  };
  const statValues = [...result.keyStats.values()];

  // Pairs per rule and decision.
  const pairs: Record<string, Record<string, number>> = {};
  let r6ShadowAuto = 0;
  const reviewByRule: Record<string, number> = {};
  const reviewByPriority: Record<string, number> = {};
  let reviewSize = 0;
  let nearMiss = 0;
  for (const rule of RULE_IDS) pairs[rule] = { auto_link: 0, review: 0, guard_blocked: 0 };
  for (const edge of result.edges) {
    const entry = pairs[edge.rule] as Record<string, number>;
    entry[edge.decision] = (entry[edge.decision] ?? 0) + 1;
    if (edge.shadowAuto) r6ShadowAuto += 1;
    if (edge.nearMiss) nearMiss += 1;
    if (edge.reviewStatus === "pending") {
      reviewSize += 1;
      reviewByRule[edge.rule] = (reviewByRule[edge.rule] ?? 0) + 1;
      const priority = String(edge.reviewPriority ?? 99);
      reviewByPriority[priority] = (reviewByPriority[priority] ?? 0) + 1;
    }
  }
  const guardHits: Record<string, number> = {};
  for (const reason of GUARD_REASONS)
    guardHits[`${GUARD_ID[reason]} ${reason}`] = result.clusters.guardHits.get(reason) ?? 0;

  // Clusters.
  const { clusters } = result.clusters;
  const byKey = result.extraction.byKey;
  const sizeHistogram: Record<string, number> = {
    "1": 0,
    "2": 0,
    "3-5": 0,
    "6-10": 0,
    "11-20": 0,
    ">20": 0
  };
  const byEventCount: Record<string, number> = {};
  let multiEventMembers = 0;
  const conflicts = { multiDob: 0, multiGiven: 0, multiSso: 0, eventConcurrency: 0, total: 0 };
  const customersPerEvent = new Map<string, Set<number>>();
  clusters.forEach((members, index) => {
    const size = members.length;
    const label = bucket(
      size,
      [
        [1, "1"],
        [2, "2"],
        [5, "3-5"],
        [10, "6-10"],
        [20, "11-20"]
      ],
      ">20"
    );
    sizeHistogram[label] = (sizeHistogram[label] ?? 0) + 1;
    const events = new Set<string>();
    const dobs = new Set<string>();
    const givens = new Set<string>();
    const ssos = new Set<string>();
    const admission = new Map<string, Set<string>>();
    for (const member of members) {
      const observation = byKey.get(member) as Observation;
      if (observation.eventKey !== null) {
        events.add(observation.eventKey);
        const set = customersPerEvent.get(observation.eventKey) ?? new Set<number>();
        set.add(index);
        customersPerEvent.set(observation.eventKey, set);
      }
      if (observation.dob !== null) dobs.add(observation.dob);
      if (observation.name !== null) givens.add(observation.name.givenPrimary);
      if (observation.ssoSubject !== null) ssos.add(observation.ssoSubject);
      if (
        (observation.role === "holder" || observation.role === "chip_user") &&
        observation.admitted &&
        observation.concurrencyEventKey !== null &&
        observation.admissionBarcodeHmac !== null
      ) {
        const set = admission.get(observation.concurrencyEventKey) ?? new Set<string>();
        set.add(observation.admissionBarcodeHmac);
        admission.set(observation.concurrencyEventKey, set);
      }
    }
    const eventLabel = events.size > 3 ? ">3" : String(events.size);
    byEventCount[eventLabel] = (byEventCount[eventLabel] ?? 0) + 1;
    if (events.size > 1) multiEventMembers += size;
    if (dobs.size > 1) conflicts.multiDob += 1;
    if (givens.size > 1) conflicts.multiGiven += 1;
    if (ssos.size > 1) conflicts.multiSso += 1;
    if ([...admission.values()].some((set) => set.size > 1)) conflicts.eventConcurrency += 1;
  });
  conflicts.total =
    conflicts.multiDob + conflicts.multiGiven + conflicts.multiSso + conflicts.eventConcurrency;

  // Tickets per event for the plausibility check "customers per event ≤ tickets sold".
  const ticketsPerEvent = new Map<string, number>();
  for (const observation of observations) {
    if (
      observation.role !== "buyer" ||
      observation.eventKey === null ||
      observation.orderId === null
    )
      continue;
    ticketsPerEvent.set(
      observation.eventKey,
      (ticketsPerEvent.get(observation.eventKey) ?? 0) +
        Math.max(1, stats.ticketsPerOrder.get(observation.orderId) ?? 0)
    );
  }
  const customersWithinTickets = [...customersPerEvent.entries()].every(
    ([event, set]) =>
      !event.startsWith("ticketpay:") || set.size <= (ticketsPerEvent.get(event) ?? Infinity)
  );

  // SSO fill rate per event (Q3).
  const ssoPerEvent = new Map<string, { orders: number; sso: number }>();
  let orders = 0;
  let ordersWithSso = 0;
  for (const observation of observations) {
    if (observation.role !== "buyer") continue;
    orders += 1;
    if (observation.ssoSubject !== null) ordersWithSso += 1;
    const event = observation.eventKey ?? "ohne_event";
    const entry = ssoPerEvent.get(event) ?? { orders: 0, sso: 0 };
    entry.orders += 1;
    if (observation.ssoSubject !== null) entry.sso += 1;
    ssoPerEvent.set(event, entry);
  }

  return {
    observations: observations.length,
    observationsByRole: byRole,
    observationsByEventAndRole: byEvent,
    fillRates,
    flags,
    holders: {
      inherited: stats.inheritedHolders,
      nonPersonalizedTickets: stats.nonPersonalizedTickets,
      emailIsBuyers: flags.email_is_buyers ?? 0,
      chipTransferSuspectRate: share(flags.chip_transfer_suspect ?? 0, byRole.chip_user),
      getDriftRate: share(flags.get_drift ?? 0, byRole.holder)
    },
    keys: {
      total: totalKeys,
      byDomain,
      distinctGivenPerEmail: givenBuckets("person-email:v1"),
      distinctGivenPerPhone: givenBuckets("person-phone:v1"),
      shared: statValues.filter((stat) => stat.shared).length,
      group: statValues.filter((stat) => stat.group).length,
      hot: statValues.filter((stat) => stat.hot).length,
      topObservationCounts: statValues
        .map((stat) => stat.observationCount)
        .sort((left, right) => right - left)
        .slice(0, 10),
      hotBlocksSkipped: Object.fromEntries(result.candidates.hotKeys),
      sharedEmailPairsR14: result.candidates.sharedEmailPairs
    },
    pairs,
    r6ShadowAuto,
    guardHits,
    clusters: {
      total: clusters.length,
      sizeHistogram,
      byEventCount,
      multiEventObservationShare: share(multiEventMembers, observations.length)
    },
    conflicts,
    reviewQueue: {
      size: reviewSize,
      byRule: reviewByRule,
      byPriority: reviewByPriority,
      nearMiss,
      manualConflicts: result.clusters.manualConflicts
    },
    plausibility: {
      ticketpayCopies: stats.ticketpayCopies,
      ticketpayCopiesBridgedShare: share(stats.ticketpayCopiesBridged, stats.ticketpayCopies),
      chipHolderNameAgreement: share(stats.chipNameAgreement, stats.chipNameComparisons),
      dobAgeMismatchShare: share(stats.dobAgeMismatches, stats.dobAgeChecks),
      sentinelDobsRemoved: stats.sentinelDobs,
      customersPerEventWithinTickets: customersWithinTickets
    },
    sso: {
      ordersWithSso,
      orders,
      fillRateByEvent: Object.fromEntries(
        [...ssoPerEvent.entries()].map(([event, entry]) => [event, share(entry.sso, entry.orders)])
      ),
      attached: result.clusters.ssoAttach.attached,
      claimRequired: result.clusters.ssoAttach.claimRequired,
      withoutCandidate: result.clusters.ssoAttach.withoutCandidate
    },
    customers: {
      lower: lowerBound(result),
      upper: clusters.length,
      mentions: observations.length,
      created: result.mapping.newCustomers,
      merged: result.mapping.merged.size,
      splits: result.mapping.log.filter((entry) => entry.kind === "split").length
    },
    edgesInserted: result.diff.inserted.length,
    edgesUnchanged: result.diff.unchanged.length,
    edgesSuperseded: result.diff.superseded.length,
    calibration: calibrateRules(result)
  };
};

/** Customers if every pending (not guard-blocked) review were accepted. */
const lowerBound = (result: RunResult): number => {
  const parent = result.clusters.clusters.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root] as number;
    return root;
  };
  let count = parent.length;
  for (const edge of result.edges) {
    if (edge.decision !== "review" || edge.reviewStatus !== "pending") continue;
    const left = result.clusters.clusterOf.get(edge.a);
    const right = result.clusters.clusterOf.get(edge.b);
    if (left === undefined || right === undefined) continue;
    const rootLeft = find(left);
    const rootRight = find(right);
    if (rootLeft === rootRight) continue;
    parent[Math.max(rootLeft, rootRight)] = Math.min(rootLeft, rootRight);
    count -= 1;
  }
  return count;
};

/** Plain-text report of the aggregates; exits non-zero on conflicts in the CLI. */
export const formatMetrics = (metrics: RunMetrics): string => {
  const lines: string[] = [];
  const section = (title: string) => lines.push("", title);
  const record = (label: string, values: Readonly<Record<string, unknown>>) =>
    lines.push(
      `  ${label}: ${Object.entries(values)
        .map(
          ([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`
        )
        .join(", ")}`
    );
  lines.push("OpenBeatz Identitätsauflösung – Kennzahlen (nur Aggregate)");
  section("Beobachtungen");
  record("je Rolle", metrics.observationsByRole);
  for (const [event, roles] of Object.entries(metrics.observationsByEventAndRole))
    record(`Event ${event}`, roles);
  for (const [role, rates] of Object.entries(metrics.fillRates)) record(`Füllgrad ${role}`, rates);
  record("Qualitätsflags", metrics.flags);
  record("Inhaber", metrics.holders);
  section("Schlüssel");
  lines.push(`  gesamt: ${metrics.keys.total}`);
  record("je Domäne", metrics.keys.byDomain);
  record("distinct_given je E-Mail", metrics.keys.distinctGivenPerEmail);
  record("distinct_given je Telefon", metrics.keys.distinctGivenPerPhone);
  record("Flags", {
    shared: metrics.keys.shared,
    group: metrics.keys.group,
    hot: metrics.keys.hot
  });
  lines.push(
    `  Top-10 Beobachtungen je Schlüssel: ${metrics.keys.topObservationCounts.join(", ")}`
  );
  record("übersprungene Hot-Blöcke", metrics.keys.hotBlocksSkipped);
  lines.push(`  R14 gemeinsame E-Mail, anderer Name (Paare): ${metrics.keys.sharedEmailPairsR14}`);
  section("Paare je Regel und Entscheidung");
  for (const [rule, decisions] of Object.entries(metrics.pairs)) record(rule, decisions);
  lines.push(`  R6 shadow auto: ${metrics.r6ShadowAuto}`);
  section("Guard-Treffer");
  record("G1–G9", metrics.guardHits);
  section("Cluster");
  lines.push(`  Anzahl: ${metrics.clusters.total}`);
  record("Größen", metrics.clusters.sizeHistogram);
  record("je Anzahl Events", metrics.clusters.byEventCount);
  lines.push(`  Anteil in Mehr-Event-Clustern: ${metrics.clusters.multiEventObservationShare}`);
  section("Konflikte (müssen 0 sein)");
  record("Konflikte", metrics.conflicts);
  section("Review-Queue");
  lines.push(`  Größe: ${metrics.reviewQueue.size}, Near-Miss: ${metrics.reviewQueue.nearMiss}`);
  record("je Regel", metrics.reviewQueue.byRule);
  record("je Priorität", metrics.reviewQueue.byPriority);
  lines.push(
    `  manuelle Entscheidungen mit Guard-Konflikt: ${metrics.reviewQueue.manualConflicts}`
  );
  section("Plausibilität");
  record("Prüfungen", metrics.plausibility);
  section("SSO");
  record("SSO", {
    orders: metrics.sso.orders,
    ordersWithSso: metrics.sso.ordersWithSso,
    attached: metrics.sso.attached,
    claimRequired: metrics.sso.claimRequired,
    withoutCandidate: metrics.sso.withoutCandidate
  });
  record("Füllgrad sso_user_id je Event", metrics.sso.fillRateByEvent);
  section("Kalibrierung auf SSO (§6.4)");
  for (const entry of metrics.calibration)
    if (entry.autoEdgesWithTruth > 0 || entry.connectedByRule > 0)
      record(entry.rule, {
        precision: entry.precision,
        recall: entry.recall,
        falseLinks: entry.falseLinks,
        demote: entry.demote
      });
  section("Kunden");
  lines.push(
    `  Kunden: ${metrics.customers.lower}–${metrics.customers.upper} (Nennungen: ${metrics.customers.mentions})`
  );
  record("Änderungen", {
    neu: metrics.customers.created,
    zusammengeführt: metrics.customers.merged,
    geteilt: metrics.customers.splits,
    kantenNeu: metrics.edgesInserted,
    kantenUnverändert: metrics.edgesUnchanged,
    kantenErsetzt: metrics.edgesSuperseded
  });
  return `${lines.join("\n")}\n`;
};

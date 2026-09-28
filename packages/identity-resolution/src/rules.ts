import type { IdentityDomain } from "./keys.js";
import {
  RULE_PRIORITY,
  RULE_VERSION,
  type Edge,
  type IdentityRole,
  type Observation,
  type RuleId
} from "./model.js";
import { sameName } from "./observations.js";

// ─── 4.1 key statistics ──────────────────────────────────────────────────────

export interface KeyStat {
  readonly domain: "person-email:v1" | "person-phone:v1";
  readonly keyHmac: string;
  readonly observationCount: number;
  readonly distinctGiven: number;
  readonly distinctFamily: number;
  readonly distinctDob: number;
  readonly distinctEvent: number;
  readonly shared: boolean;
  readonly group: boolean;
  readonly hot: boolean;
}

export const HOT_KEY_LIMIT = 50;
const GROUP_ORDER_TICKETS = 10;

/**
 * Counts, per e-mail and phone key across all events of the tenant, how many
 * different given names, family names, birth dates and events share it
 * (strictly before any edge is built).
 */
export const computeKeyStats = (
  observations: readonly Observation[],
  ticketsPerOrder: ReadonlyMap<string, number>
): Map<string, KeyStat> => {
  const stats = new Map<string, KeyStat>();
  for (const domain of ["person-email:v1", "person-phone:v1"] as const) {
    const groups = new Map<string, Observation[]>();
    for (const observation of observations) {
      const key = observation.keys.get(domain);
      if (key === undefined) continue;
      const list = groups.get(key) ?? [];
      list.push(observation);
      groups.set(key, list);
    }
    for (const [keyHmac, members] of groups) {
      const given = new Set<string>();
      /** Distinct `(givenPrimary, familyStrict)` = the `*-name` keys of §4.1. */
      const fullNames = new Set<string>();
      const dob = new Set<string>();
      const events = new Set<string>();
      let bigOrder = false;
      for (const member of members) {
        if (member.name !== null) {
          given.add(member.name.givenPrimary);
          fullNames.add(`${member.name.givenPrimary}\u0000${member.name.familyStrict}`);
        }
        if (member.dob !== null) dob.add(member.dob);
        if (member.eventKey !== null) events.add(member.eventKey);
        if (
          member.role === "buyer" &&
          member.orderId !== null &&
          (ticketsPerOrder.get(member.orderId) ?? 0) > GROUP_ORDER_TICKETS
        )
          bigOrder = true;
      }
      // §4.1: distinct full names divided by the distinct given count (rounded up).
      const distinctFamily = Math.ceil(fullNames.size / Math.max(1, given.size));
      const stat: KeyStat = {
        domain,
        keyHmac,
        observationCount: members.length,
        distinctGiven: given.size,
        distinctFamily,
        distinctDob: dob.size,
        distinctEvent: events.size,
        shared: given.size >= 2 || dob.size >= 2 || distinctFamily >= 2,
        group: given.size >= 3 || bigOrder,
        hot: members.length > HOT_KEY_LIMIT
      };
      stats.set(`${domain}|${keyHmac}`, stat);
    }
  }
  return stats;
};

const statOf = (
  stats: ReadonlyMap<string, KeyStat>,
  observation: Observation,
  domain: "person-email:v1" | "person-phone:v1"
): KeyStat | undefined => {
  const key = observation.keys.get(domain);
  return key === undefined ? undefined : stats.get(`${domain}|${key}`);
};

// ─── 3 candidate pairs and rule table ────────────────────────────────────────

export interface RuleOptions {
  /** R6 becomes auto only after the precision audit (§7.4). */
  readonly r6Auto?: boolean;
}

/** Domains used for blocking; each block is a hash join on `(domain, key_hmac)`. */
const BLOCKING_DOMAINS: readonly IdentityDomain[] = [
  "sso-user:v1",
  "person-email-name:v1",
  "person-email-given-dob:v1",
  "person-name-dob-mobile:v1",
  "person-name-dob-zip:v1",
  "person-name-mobile:v1",
  "person-email-given:v1",
  "person-name-address:v1",
  "person-name-dob:v1",
  "person-phonetic-dob:v1",
  "person-email-typo:v1",
  "person-name-swapped-dob:v1"
];

const PERSON_ROLES: ReadonlySet<IdentityRole> = new Set([
  "buyer",
  "holder",
  "get_holder",
  "chip_user"
]);
const PURCHASE_ROLES: ReadonlySet<IdentityRole> = new Set(["buyer", "holder"]);

export const REVIEW_PRIORITY: Readonly<Partial<Record<RuleId, number>>> = {
  R0_SSO: 1,
  R2_SAME_ORDER_SELF: 2,
  R7_CHIP_SAME_TICKET: 2,
  R4_EMAIL_GIVEN_DOB: 3,
  R3_EMAIL_FULLNAME: 10,
  R5_NAME_DOB_MOBILE: 20,
  R6_NAME_DOB_ZIP: 30,
  R8_NAME_MOBILE: 40,
  R9_NAME_CHANGE: 50,
  R10_NAME_ADDRESS: 60,
  R12_VARIANTS: 80,
  R11_NAME_DOB: 90,
  MANUAL: 1
};

export interface CandidateResult {
  readonly edges: Edge[];
  /** Keys whose block held more than 50 observations and was not expanded, per domain. */
  readonly hotKeys: ReadonlyMap<IdentityDomain, number>;
  /** R14: same e-mail, different full name (never an edge). */
  readonly sharedEmailPairs: number;
  /** R11 candidates, evaluated after clustering (the key may hit at most two clusters). */
  readonly nameDobBlocks: readonly (readonly Observation[])[];
}

interface Outcome {
  readonly rule: RuleId;
  readonly auto: boolean;
  readonly domain: IdentityDomain | null;
  readonly shadowAuto?: boolean;
  readonly nearMiss?: boolean;
}

const dobConflict = (x: Observation, y: Observation): boolean =>
  x.dob !== null && y.dob !== null && x.dob !== y.dob;

/** Evaluates every rule for one pair and returns the applicable outcomes in priority order. */
export const evaluatePair = (
  x: Observation,
  y: Observation,
  shared: ReadonlySet<IdentityDomain>,
  stats: ReadonlyMap<string, KeyStat>,
  options: RuleOptions = {}
): Outcome[] => {
  const outcomes: Outcome[] = [];
  const roles = new Set([x.role, y.role]);
  const both = (set: ReadonlySet<IdentityRole>) => set.has(x.role) && set.has(y.role);
  const emailStat = statOf(stats, x, "person-email:v1") ?? statOf(stats, y, "person-email:v1");
  const phoneStat = statOf(stats, x, "person-phone:v1") ?? statOf(stats, y, "person-phone:v1");
  const emailGroup = emailStat?.group === true;
  const phoneGroup = phoneStat?.group === true;
  const organization = x.flags.has("organization") || y.flags.has("organization");

  // R0: authenticated identifier.
  if (
    shared.has("sso-user:v1") &&
    [...roles].every((role) => role === "buyer" || role === "sso_account")
  )
    outcomes.push({ rule: "R0_SSO", auto: true, domain: "sso-user:v1" });

  if (x.role === "sso_account" || y.role === "sso_account") return outcomes;

  // R2: buyer and holder of the same order, personalized to oneself.
  const buyer = x.role === "buyer" ? x : y.role === "buyer" ? y : null;
  const holder = x.role === "holder" ? x : y.role === "holder" ? y : null;
  if (
    buyer !== null &&
    holder !== null &&
    holder.parentKey === buyer.key &&
    shared.has("person-email-name:v1") &&
    !dobConflict(buyer, holder)
  )
    outcomes.push({ rule: "R2_SAME_ORDER_SELF", auto: true, domain: "person-email-name:v1" });

  // R7: chip user on the same ticket as its holder (or buyer).
  const chip = x.role === "chip_user" ? x : y.role === "chip_user" ? y : null;
  const other = chip === x ? y : x;
  if (
    chip !== null &&
    chip.parentKey === other.key &&
    sameName(chip, other) &&
    !dobConflict(chip, other)
  )
    outcomes.push({ rule: "R7_CHIP_SAME_TICKET", auto: true, domain: null });

  if (both(PERSON_ROLES) && shared.has("person-email-given-dob:v1"))
    outcomes.push({ rule: "R4_EMAIL_GIVEN_DOB", auto: true, domain: "person-email-given-dob:v1" });

  if (both(PERSON_ROLES) && shared.has("person-email-name:v1") && !emailGroup) {
    const review = chip !== null || emailStat?.shared === true || organization;
    outcomes.push({
      rule: "R3_EMAIL_FULLNAME",
      auto: !review,
      domain: "person-email-name:v1",
      nearMiss: review && chip === null && (x.dob === null || y.dob === null)
    });
  }

  if (both(PURCHASE_ROLES) && shared.has("person-name-dob-mobile:v1") && !phoneGroup) {
    const phoneShared =
      phoneStat !== undefined && (phoneStat.distinctGiven > 1 || phoneStat.distinctFamily > 1);
    outcomes.push({
      rule: "R5_NAME_DOB_MOBILE",
      auto: !phoneShared,
      domain: "person-name-dob-mobile:v1"
    });
  }

  if (both(PURCHASE_ROLES) && shared.has("person-name-dob-zip:v1"))
    outcomes.push({
      rule: "R6_NAME_DOB_ZIP",
      auto: options.r6Auto === true,
      domain: "person-name-dob-zip:v1",
      shadowAuto: true
    });

  if (both(PURCHASE_ROLES) && shared.has("person-name-mobile:v1") && !phoneGroup)
    outcomes.push({ rule: "R8_NAME_MOBILE", auto: false, domain: "person-name-mobile:v1" });

  if (
    both(PURCHASE_ROLES) &&
    shared.has("person-email-given:v1") &&
    !emailGroup &&
    x.name !== null &&
    y.name !== null &&
    x.name.familyStrict !== y.name.familyStrict &&
    (x.dob === null || y.dob === null)
  )
    outcomes.push({
      rule: "R9_NAME_CHANGE",
      auto: false,
      domain: "person-email-given:v1",
      nearMiss: true
    });

  if (both(PURCHASE_ROLES) && shared.has("person-name-address:v1"))
    outcomes.push({ rule: "R10_NAME_ADDRESS", auto: false, domain: "person-name-address:v1" });

  if (both(PERSON_ROLES)) {
    const typo =
      shared.has("person-email-typo:v1") &&
      !emailGroup &&
      x.email !== null &&
      y.email !== null &&
      x.email.canonical !== y.email.canonical &&
      (x.email.typoCorrected !== null || y.email.typoCorrected !== null);
    const swapped =
      shared.has("person-name-swapped-dob:v1") &&
      x.name !== null &&
      y.name !== null &&
      x.name.givenStrict === y.name.familyStrict &&
      x.name.familyStrict === y.name.givenStrict;
    const phonetic =
      shared.has("person-phonetic-dob:v1") &&
      x.name !== null &&
      y.name !== null &&
      x.name.familyStrict !== y.name.familyStrict;
    if (typo || swapped || phonetic)
      outcomes.push({
        rule: "R12_VARIANTS",
        auto: false,
        domain: typo
          ? "person-email-typo:v1"
          : swapped
            ? "person-name-swapped-dob:v1"
            : "person-phonetic-dob:v1"
      });
  }
  return outcomes;
};

/**
 * Candidate pairs by hash join per blocking domain plus the structural
 * context pairs (holder → buyer of the order, chip user → holder/buyer of the
 * ticket), then one edge per pair with the lowest applicable rule.
 */
export const generateEdges = (
  observations: readonly Observation[],
  byKey: ReadonlyMap<string, Observation>,
  stats: ReadonlyMap<string, KeyStat>,
  options: RuleOptions = {}
): CandidateResult => {
  const pairs = new Map<string, readonly [Observation, Observation]>();
  const hotKeys = new Map<IdentityDomain, number>();
  const nameDobBlocks: Observation[][] = [];
  const addPair = (x: Observation, y: Observation): void => {
    if (x.key === y.key) return;
    const [a, b] = x.key < y.key ? [x, y] : [y, x];
    pairs.set(`${a.key}|${b.key}`, [a, b]);
  };
  for (const domain of BLOCKING_DOMAINS) {
    const blocks = new Map<string, Observation[]>();
    for (const observation of observations) {
      const key = observation.keys.get(domain);
      if (key === undefined) continue;
      const block = blocks.get(key) ?? [];
      block.push(observation);
      blocks.set(key, block);
    }
    for (const block of blocks.values()) {
      if (block.length < 2) continue;
      if (block.length > HOT_KEY_LIMIT) {
        hotKeys.set(domain, (hotKeys.get(domain) ?? 0) + 1);
        continue;
      }
      if (domain === "person-name-dob:v1") {
        nameDobBlocks.push(block);
        continue;
      }
      for (let i = 0; i < block.length; i += 1)
        for (let j = i + 1; j < block.length; j += 1)
          addPair(block[i] as Observation, block[j] as Observation);
    }
  }
  for (const observation of observations) {
    if (observation.parentKey === null) continue;
    const parent = byKey.get(observation.parentKey);
    if (parent !== undefined) addPair(observation, parent);
  }

  let sharedEmailPairs = 0;
  const emailBlocks = new Map<string, Observation[]>();
  for (const observation of observations) {
    const key = observation.keys.get("person-email:v1");
    if (key === undefined || !PURCHASE_ROLES.has(observation.role)) continue;
    const block = emailBlocks.get(key) ?? [];
    block.push(observation);
    emailBlocks.set(key, block);
  }
  for (const block of emailBlocks.values()) {
    if (block.length > HOT_KEY_LIMIT) continue;
    for (let i = 0; i < block.length; i += 1)
      for (let j = i + 1; j < block.length; j += 1) {
        const left = block[i] as Observation;
        const right = block[j] as Observation;
        if (left.name !== null && right.name !== null && !sameName(left, right))
          sharedEmailPairs += 1;
      }
  }

  const edges: Edge[] = [];
  for (const [a, b] of pairs.values()) {
    const shared = new Set<IdentityDomain>();
    for (const [domain, value] of a.keys) if (b.keys.get(domain) === value) shared.add(domain);
    const outcomes = evaluatePair(a, b, shared, stats, options);
    if (outcomes.length === 0) continue;
    const chosen = pickOutcome(outcomes);
    const matched = [...shared].filter((domain) => !domain.startsWith("g-")).sort();
    edges.push({
      a: a.key,
      b: b.key,
      rule: chosen.rule,
      ruleVersion: RULE_VERSION,
      matchedKeyDomains: matched,
      sortKey:
        chosen.domain === null
          ? `${a.key}|${b.key}`
          : (a.keys.get(chosen.domain) ?? `${a.key}|${b.key}`),
      decision: chosen.auto ? "auto_link" : "review",
      guardReason: null,
      reviewStatus: chosen.auto ? null : "pending",
      reviewPriority: chosen.auto ? null : (REVIEW_PRIORITY[chosen.rule] ?? 99),
      shadowAuto: chosen.shadowAuto === true && !chosen.auto,
      nearMiss: chosen.nearMiss === true
    });
  }
  edges.sort(compareEdges);
  return { edges, hotKeys, sharedEmailPairs, nameDobBlocks };
};

const pickOutcome = (outcomes: readonly Outcome[]): Outcome => {
  const byPriority = [...outcomes].sort(
    (left, right) => RULE_PRIORITY[left.rule] - RULE_PRIORITY[right.rule]
  );
  return byPriority.find((outcome) => outcome.auto) ?? (byPriority[0] as Outcome);
};

/** Fixed union order: rule priority, key HMAC, then both observation ids. */
export const compareEdges = (left: Edge, right: Edge): number =>
  RULE_PRIORITY[left.rule] - RULE_PRIORITY[right.rule] ||
  (left.sortKey < right.sortKey ? -1 : left.sortKey > right.sortKey ? 1 : 0) ||
  (left.a < right.a ? -1 : left.a > right.a ? 1 : 0) ||
  (left.b < right.b ? -1 : left.b > right.b ? 1 : 0);

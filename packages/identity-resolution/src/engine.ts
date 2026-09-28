import type { Pseudonymizer } from "@openbeatz/source-store-loader";

import { buildClusters, type ClusterResult } from "./cluster.js";
import type { IdentityHasher } from "./keys.js";
import { mapCustomers, type MappingResult, type PriorCustomer } from "./mapping.js";
import {
  pairKey,
  RULE_PRIORITY,
  RULE_VERSION,
  type CannotLink,
  type Edge,
  type EdgeDecision,
  type GuardReason,
  type Observation,
  type ReviewStatus,
  type RuleId
} from "./model.js";
import {
  extractObservations,
  type Extraction,
  type ExtractionOptions,
  type IdentityInput
} from "./observations.js";
import {
  compareEdges,
  computeKeyStats,
  generateEdges,
  REVIEW_PRIORITY,
  type CandidateResult,
  type KeyStat,
  type RuleOptions
} from "./rules.js";

/** An active edge already stored, identified by its observation keys. */
export interface PriorEdge {
  readonly a: string;
  readonly b: string;
  readonly rule: RuleId;
  readonly decision: EdgeDecision;
  readonly guardReason: GuardReason | null;
  readonly reviewStatus: ReviewStatus | null;
  readonly reviewPriority: number | null;
  readonly matchedKeyDomains: readonly string[];
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly evidenceReference: string | null;
}

/** What the store already holds; empty for the first run. */
export interface PriorState {
  readonly customers: readonly PriorCustomer[];
  /** Observation key → customer id of the active source link. */
  readonly assignment: ReadonlyMap<string, string>;
  readonly edges: readonly PriorEdge[];
  readonly cannotLinks: readonly CannotLink[];
  /**
   * Observation keys (`role:source_record_hmac`) erased under GDPR. They are
   * never observed again, even when the source still returns the record.
   */
  readonly erased?: ReadonlySet<string>;
}

export const emptyPriorState = (): PriorState => ({
  customers: [],
  assignment: new Map(),
  edges: [],
  cannotLinks: [],
  erased: new Set()
});

export type EngineOptions = ExtractionOptions & RuleOptions;

export interface EdgeDiff {
  /** New edges or edges whose decision changed. */
  readonly inserted: readonly Edge[];
  readonly unchanged: readonly Edge[];
  /** Active prior edges that a new decision replaces or that no longer apply. */
  readonly superseded: readonly PriorEdge[];
}

export interface RunResult {
  readonly extraction: Extraction;
  readonly keyStats: ReadonlyMap<string, KeyStat>;
  readonly candidates: Omit<CandidateResult, "edges" | "nameDobBlocks">;
  readonly edges: readonly Edge[];
  readonly diff: EdgeDiff;
  readonly clusters: ClusterResult;
  readonly mapping: MappingResult;
  /** Cannot-links that guards (G3) asked to write in this run. */
  readonly newCannotLinks: readonly CannotLink[];
}

const edgeId = (edge: { a: string; b: string; rule: RuleId }): string =>
  `${edge.a}|${edge.b}|${edge.rule}`;

const isReviewed = (status: ReviewStatus | null): boolean =>
  status === "accepted" || status === "rejected";

/**
 * Full deterministic rebuild (§4.2): extract observations and keys, compute
 * key stats and DOB sentinels, build candidate edges, cluster with guards,
 * add post-cluster review candidates, map clusters to customers and diff the
 * decisions against the previous generation.
 */
export const runIdentityResolution = (
  input: IdentityInput,
  dependencies: { readonly pseudonyms: Pseudonymizer; readonly hash: IdentityHasher },
  options: EngineOptions,
  prior: PriorState = emptyPriorState()
): RunResult => {
  const extraction = withoutErased(
    extractObservations(input, dependencies.pseudonyms, dependencies.hash, options),
    prior.erased ?? new Set()
  );
  const { observations, byKey } = extraction;
  const keyStats = computeKeyStats(observations, extraction.stats.ticketsPerOrder);
  const candidates = generateEdges(observations, byKey, keyStats, options);
  const edges = candidates.edges;

  // Manual decisions from earlier runs win and stay as they were decided.
  const priorById = new Map(prior.edges.map((edge) => [edgeId(edge), edge]));
  const generated = new Set<string>();
  for (const edge of edges) {
    generated.add(edgeId(edge));
    const previous = priorById.get(edgeId(edge));
    if (previous !== undefined && isReviewed(previous.reviewStatus)) carryReview(edge, previous);
  }
  for (const previous of prior.edges) {
    if (generated.has(edgeId(previous)) || !isReviewed(previous.reviewStatus)) continue;
    if (!byKey.has(previous.a) || !byKey.has(previous.b)) continue;
    edges.push(retainedEdge(previous));
  }
  edges.sort(compareEdges);

  const clusters = buildClusters(observations, byKey, edges, prior.cannotLinks);
  addNameDobReviews(edges, candidates.nameDobBlocks, clusters);
  const finalEdges = pruneReviewEdges(edges, clusters);

  const mapping = mapCustomers(clusters, byKey, finalEdges, prior.customers, prior.assignment);
  const newCannotLinks: CannotLink[] = clusters.newCannotLinks.map((link) => ({
    a: link.a,
    b: link.b,
    reason: link.reason,
    evidenceReference: "guard:G3"
  }));
  return {
    extraction,
    keyStats,
    candidates: {
      hotKeys: candidates.hotKeys,
      sharedEmailPairs: candidates.sharedEmailPairs
    },
    edges: finalEdges,
    diff: diffEdges(finalEdges, prior.edges),
    clusters,
    mapping,
    newCannotLinks
  };
};

/**
 * Drops erased observations before any key statistic, edge or cluster is
 * built (no re-identification after erasure). Their children stay, without
 * the parent reference.
 */
const withoutErased = (extraction: Extraction, erased: ReadonlySet<string>): Extraction => {
  if (erased.size === 0) return extraction;
  const observations = extraction.observations.filter(
    (observation) => !erased.has(observation.key)
  );
  if (observations.length === extraction.observations.length) return extraction;
  for (const observation of observations)
    if (observation.parentKey !== null && erased.has(observation.parentKey))
      observation.parentKey = null;
  return {
    ...extraction,
    observations,
    byKey: new Map(observations.map((observation) => [observation.key, observation]))
  };
};

const carryReview = (edge: Edge, previous: PriorEdge): void => {
  edge.decision = previous.decision;
  edge.guardReason = previous.guardReason;
  edge.reviewStatus = previous.reviewStatus;
  edge.reviewPriority = previous.reviewPriority;
  edge.reviewedBy = previous.reviewedBy;
  edge.reviewedAt = previous.reviewedAt;
  edge.evidenceReference = previous.evidenceReference;
};

const retainedEdge = (previous: PriorEdge): Edge => ({
  a: previous.a,
  b: previous.b,
  rule: previous.rule,
  ruleVersion: RULE_VERSION,
  matchedKeyDomains: previous.matchedKeyDomains as Edge["matchedKeyDomains"],
  sortKey: `${previous.a}|${previous.b}`,
  decision: previous.decision,
  guardReason: previous.guardReason,
  reviewStatus: previous.reviewStatus,
  reviewPriority: previous.reviewPriority,
  shadowAuto: false,
  nearMiss: false,
  reviewedBy: previous.reviewedBy,
  reviewedAt: previous.reviewedAt,
  evidenceReference: previous.evidenceReference
});

/**
 * R11 (name + DOB only) is a low-priority review candidate, created only when
 * the key hits at most two clusters; otherwise it is not a candidate at all.
 */
const addNameDobReviews = (
  edges: Edge[],
  blocks: readonly (readonly Observation[])[],
  clusters: ClusterResult
): void => {
  const existing = new Set(edges.map((edge) => pairKey(edge.a, edge.b)));
  for (const block of blocks) {
    const members = block.filter((observation) => observation.role !== "sso_account");
    const byCluster = new Map<number, Observation[]>();
    for (const member of members) {
      const index = clusters.clusterOf.get(member.key);
      if (index === undefined) continue;
      const list = byCluster.get(index) ?? [];
      list.push(member);
      byCluster.set(index, list);
    }
    if (byCluster.size !== 2) continue;
    const [left, right] = [...byCluster.values()].map(
      (list) => [...list].sort((x, y) => (x.key < y.key ? -1 : 1))[0] as Observation
    ) as [Observation, Observation];
    const [a, b] = left.key < right.key ? [left, right] : [right, left];
    if (existing.has(pairKey(a.key, b.key))) continue;
    existing.add(pairKey(a.key, b.key));
    const matched = [...a.keys]
      .filter(([domain, value]) => !domain.startsWith("g-") && b.keys.get(domain) === value)
      .map(([domain]) => domain)
      .sort();
    edges.push({
      a: a.key,
      b: b.key,
      rule: "R11_NAME_DOB",
      ruleVersion: RULE_VERSION,
      matchedKeyDomains: matched,
      sortKey: a.keys.get("person-name-dob:v1") ?? `${a.key}|${b.key}`,
      decision: "review",
      guardReason: null,
      reviewStatus: "pending",
      reviewPriority: REVIEW_PRIORITY.R11_NAME_DOB ?? 90,
      shadowAuto: false,
      nearMiss: false
    });
  }
};

/**
 * Keeps the review queue actionable: a pending review between observations
 * that already share a cluster is dropped, and per cluster pair only the
 * lowest-rule review remains. Decided and guard-blocked edges always stay.
 */
const pruneReviewEdges = (edges: readonly Edge[], clusters: ClusterResult): Edge[] => {
  const kept: Edge[] = [];
  const seenPairs = new Set<string>();
  const ordered = [...edges].sort(
    (left, right) =>
      RULE_PRIORITY[left.rule] - RULE_PRIORITY[right.rule] ||
      (left.a < right.a ? -1 : left.a > right.a ? 1 : 0) ||
      (left.b < right.b ? -1 : left.b > right.b ? 1 : 0)
  );
  for (const edge of ordered) {
    if (edge.decision !== "review" || edge.reviewStatus !== "pending") {
      kept.push(edge);
      continue;
    }
    const left = clusters.clusterOf.get(edge.a);
    const right = clusters.clusterOf.get(edge.b);
    if (left === undefined || right === undefined || left === right) continue;
    const key = left < right ? `${left}|${right}` : `${right}|${left}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    kept.push(edge);
  }
  return kept.sort(compareEdges);
};

const diffEdges = (edges: readonly Edge[], prior: readonly PriorEdge[]): EdgeDiff => {
  const priorById = new Map(prior.map((edge) => [edgeId(edge), edge]));
  const inserted: Edge[] = [];
  const unchanged: Edge[] = [];
  const current = new Map<string, Edge>();
  for (const edge of edges) {
    const id = edgeId(edge);
    current.set(id, edge);
    const previous = priorById.get(id);
    if (
      previous !== undefined &&
      previous.decision === edge.decision &&
      previous.guardReason === edge.guardReason
    )
      unchanged.push(edge);
    else inserted.push(edge);
  }
  const superseded = prior.filter((edge) => {
    const now = current.get(edgeId(edge));
    // A reviewed decision stays active; everything else follows the current run.
    if (now === undefined) return !isReviewed(edge.reviewStatus);
    return now.decision !== edge.decision || now.guardReason !== edge.guardReason;
  });
  return { inserted, unchanged, superseded };
};

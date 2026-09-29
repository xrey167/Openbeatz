/** The analytics computation: facts, customer KPIs, cohorts, timelines and segments, published gated. */
export { parseAnalyticsConfig, type AnalyticsConfig, type AnalyticsOptions } from "./config.js";
export {
  closeAnalyticsPools,
  createAnalyticsPools,
  planPartitions,
  runAnalytics,
  JOB_VERSION,
  type AnalyticsPools,
  type AnalyticsResult,
  type PartitionPlan,
  type RunStatus
} from "./run.js";
export {
  compute,
  lastClosedEdition,
  summarize,
  type Computation,
  type EditionSummary
} from "./compute.js";
export { evaluateGates, type GateOutcome, type GateResult } from "./gates.js";
export { buildFacts } from "./facts.js";
export { buildCohorts, type CohortCell } from "./cohorts.js";
export { buildTimeline, type TimelineEntry } from "./timeline.js";
export { evaluateSegments, type SegmentResult } from "./segments.js";
export { lifecycleStage, type LifecycleStage } from "./lifecycle.js";
export { clvBandOf, rfmSegmentOf, scoreAsc, scoreDesc } from "./scoring.js";
export {
  cancelKindOf,
  isValidTicket,
  orderClassOf,
  saleKindOf,
  soldFlags,
  type OrderClass,
  type SaleKind
} from "./rules.js";

/** Projects the TicketPAY and GET source stores into the canonical OpenBeatz Store. */
export {
  parseProjectorConfig,
  PROJECTOR_JOBS,
  type ProjectorConfig,
  type ProjectorJob,
  type ProjectorOptions
} from "./config.js";
export {
  closeProjectorPools,
  createProjectorPools,
  runProjector,
  type ProjectorPools,
  type ProjectorResult
} from "./run.js";
export {
  PROJECTOR_MAPPING_VERSION,
  projectorScopeHash,
  readSourceFence,
  type ImportRun,
  type SourceFence
} from "./fence.js";
export {
  GET_SPECS,
  obResource,
  POSITION_KEY_RESOURCE,
  positionKeySourceId,
  sourceDomain,
  TICKETPAY_SPECS,
  type ResourceSpec,
  type SourceSystem
} from "./source-specs.js";
export {
  matchBridges,
  ticketpayEventOfSourceName,
  type BridgeGetTicket,
  type BridgeMatch,
  type BridgePair,
  type BridgeResult,
  type BridgeTicketpayTicket
} from "./jobs/bridge.js";
export { type EventMasterResult } from "./jobs/event-master.js";
export { type ItemCatalogResult } from "./jobs/item-catalog.js";
export { type SourceProjectionResult } from "./jobs/source-projection.js";
export {
  deriveEventDays,
  EDITION_SEEDS,
  eventStatusOf,
  TEST_EVENT_SEEDS,
  type EventDay
} from "./catalog/event-seed.js";
export {
  decomposeVariant,
  OB26_ARTICLES,
  SYSTEM_ARTICLES,
  type ArticleDefinition
} from "./catalog/articles.js";
export { parseOb26Mapping, parseStageCell, parseVariantCell } from "./catalog/ob26-mapping.js";
export {
  DETERMINISTIC_RULES,
  matchFee,
  matchItemType,
  matchSystemKey,
  paymentMethodOfFeeName
} from "./catalog/rules.js";
export { proposeGetTicketType, proposeTicketpayProduct } from "./catalog/names.js";
export { maskLabel, nameHash, normalizeN1 } from "./catalog/normalize.js";
export { buildReport, formatReport, type ProjectorReport } from "./report.js";

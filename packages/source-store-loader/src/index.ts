/** Loads TicketPAY and GET exports into their independent stores and verifies the result. */
export { parseLoaderConfig, type LoaderConfig } from "./config.js";
export * from "./get-mapping.js";
export {
  createLoadContext,
  deriveGetStore,
  emptySourceFacts,
  loadGetStore,
  loadTicketpayStore,
  resolveGetParents,
  resolveTicketpayParents,
  type GetLoadInput,
  type LoadContext,
  type ResourceLoadResult,
  type SourceFacts,
  type TicketpayLoadInput
} from "./load.js";
export { guardPlaintext, sensitiveValues, type GuardedRow } from "./guard.js";
export {
  getStoreLayout,
  resolveParent,
  SOURCE_MAPPING_VERSION,
  ticketpayStoreLayout,
  upsertMirrorRow,
  type MirrorRow,
  type MirrorTarget,
  type RequiredParent,
  type ResolveScope,
  type StoreLayout
} from "./mirror.js";
export { createPseudonymizer, projectionHash, type Pseudonymizer } from "./pseudonym.js";
export * from "./ticketpay-mapping.js";
export { formatVerification, verifyStores, type VerificationReport } from "./verify.js";

/**
 * GET API boundary: authentication, transport, pagination and resource access.
 *
 * Import from `@openbeatz/get-client/api` when an application only needs the
 * executable client surface. Data contracts live in `@openbeatz/get-client/models`.
 */
export {
  GetClient,
  createGetClient,
  type GetClientConfig,
  type GetClientOptions,
  type GetTransactionFilter
} from "./get-client.js";
export {
  GetMutationClient,
  createGetMutationClient,
  type GetMutationClientOptions,
  type GetMutationPayload,
  type GetTicketUpsertInput
} from "./get-mutation-client.js";

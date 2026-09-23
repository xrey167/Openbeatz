/** Odoo JSON-RPC authentication, timeout, retry and error contracts. */
export {
  ODOO_JSON_RPC_PATH,
  OdooApiError,
  type OdooClientOptions,
  type OdooFetch,
  type OdooFetchInit,
  type OdooFetchResponse,
  type OdooRetryPolicy
} from "../api/odoo-client.js";
export type { OdooApiErrorData } from "../models/index.js";

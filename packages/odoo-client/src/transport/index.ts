/** Odoo JSON-RPC authentication, timeout, retry and error handling. */
export {
  ODOO_JSON_RPC_PATH,
  OdooApiError,
  OdooJsonRpcTransport,
  type OdooClientOptions,
  type OdooFetch,
  type OdooFetchInit,
  type OdooFetchResponse,
  type OdooRetryPolicy
} from "./odoo-json-rpc-transport.js";
export type { OdooApiErrorData } from "../models/index.js";

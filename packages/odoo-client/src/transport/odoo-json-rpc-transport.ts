import { IntegrationError, isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import type { OdooApiErrorData, OdooId, OdooJsonRpcResponse } from "../models/index.js";
import { z } from "zod";

export const ODOO_JSON_RPC_PATH = "/jsonrpc";
export interface OdooFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export interface OdooFetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal?: AbortSignal;
}
export type OdooFetch = (url: string, init: OdooFetchInit) => Promise<OdooFetchResponse>;
export interface OdooRetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
}
export const odooRetryPolicySchema = z.object({
  maxAttempts: z.number().int().min(1).max(10),
  baseDelayMs: z.number().int().min(0).max(60_000)
});
export const parseOdooRetryPolicy = (input: unknown): OdooRetryPolicy =>
  parseWithSchema(odooRetryPolicySchema, input, "Odoo retry policy");
export const isOdooRetryPolicy = isWithSchema<OdooRetryPolicy>(odooRetryPolicySchema);
export interface OdooClientOptions {
  readonly url: string;
  readonly database: string;
  readonly login: string;
  readonly credential: string;
  readonly fetch?: OdooFetch;
  readonly requestTimeoutMs?: number;
  readonly retryPolicy?: OdooRetryPolicy;
}
export const isOdooFetch = (input: unknown): input is OdooFetch => typeof input === "function";
export const odooClientOptionsSchema = z.object({
  url: z.string().url(),
  database: z.string().trim().min(1),
  login: z.string().trim().min(1),
  credential: z.string().min(1),
  fetch: z.custom<OdooFetch>(isOdooFetch).optional(),
  requestTimeoutMs: z.number().finite().positive().optional(),
  retryPolicy: odooRetryPolicySchema.optional()
});
export const parseOdooClientOptions = (input: unknown): OdooClientOptions =>
  parseWithSchema(odooClientOptionsSchema, input, "Odoo client options") as OdooClientOptions;
export const isOdooClientOptions = isWithSchema<OdooClientOptions>(
  odooClientOptionsSchema as z.ZodType<OdooClientOptions>
);

export class OdooApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly kind:
      | "authentication"
      | "authorization"
      | "network"
      | "protocol"
      | "remote"
      | "timeout"
      | "transport",
    public readonly status: number,
    retryable: boolean,
    public readonly remoteData?: OdooApiErrorData,
    cause?: unknown
  ) {
    super(message, "ODOO_API_ERROR", retryable, cause);
    this.name = "OdooApiError";
  }
}

const defaultRetry = { maxAttempts: 3, baseDelayMs: 250 } as const;
const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
const readMethods = new Set([
  "check_access_rights",
  "default_get",
  "fields_get",
  "formatted_read_group",
  "name_get",
  "name_search",
  "read",
  "read_group",
  "search",
  "search_count",
  "search_read"
]);
const sleep = async (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const id = (value: unknown): OdooId => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
    throw new OdooApiError(
      "Odoo returned an invalid authenticated user ID",
      "protocol",
      200,
      false
    );
  return value;
};

/** Odoo JSON-RPC transport including session authentication and safe read retries. */
export class OdooJsonRpcTransport {
  private readonly endpoint: string;
  private readonly fetchImplementation: OdooFetch;
  private readonly retry: OdooRetryPolicy;
  private readonly options: OdooClientOptions;
  private requestId = 1;
  private uid: OdooId | undefined;
  private authentication: Promise<OdooId> | undefined;
  public constructor(options: OdooClientOptions) {
    this.options = parseOdooClientOptions(options);
    if (
      !options.url.trim() ||
      !options.database.trim() ||
      !options.login.trim() ||
      !options.credential
    )
      throw new Error("Odoo URL, database, login and credential are required");
    this.endpoint = `${options.url.replace(/\/$/, "")}${ODOO_JSON_RPC_PATH}`;
    const nativeFetch = (globalThis as unknown as { readonly fetch?: OdooFetch }).fetch;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new Error("A Fetch implementation must be provided in this runtime");
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.retry = options.retryPolicy ?? defaultRetry;
    if (
      !Number.isInteger(this.retry.maxAttempts) ||
      this.retry.maxAttempts < 1 ||
      this.retry.baseDelayMs < 0
    )
      throw new Error("Invalid Odoo retry policy");
  }
  public async authenticate(): Promise<OdooId> {
    if (this.uid !== undefined) return this.uid;
    this.authentication ??= this.login();
    try {
      this.uid = await this.authentication;
      return this.uid;
    } finally {
      this.authentication = undefined;
    }
  }
  public invalidateSession(): void {
    this.uid = undefined;
    this.authentication = undefined;
  }
  public async executeKw<T>(
    model: string,
    method: string,
    args: readonly unknown[] = [],
    kwargs: Readonly<Record<string, unknown>> = {}
  ): Promise<T> {
    if (!model.trim() || !method.trim()) throw new Error("Odoo model and method are required");
    const userId = await this.authenticate();
    return (await this.call(
      "object",
      "execute_kw",
      [this.options.database, userId, this.options.credential, model, method, args, kwargs],
      readMethods.has(method)
    )) as T;
  }
  public async version(): Promise<{
    readonly serverVersion?: string;
    readonly protocolVersion?: number;
  }> {
    const result = record(await this.call("common", "version", [], true));
    if (result === undefined)
      throw new OdooApiError("Odoo returned an invalid version", "protocol", 200, false);
    return {
      ...(typeof result.server_version === "string"
        ? { serverVersion: result.server_version }
        : {}),
      ...(typeof result.protocol_version === "number"
        ? { protocolVersion: result.protocol_version }
        : {})
    };
  }
  private async login(): Promise<OdooId> {
    const result = await this.call(
      "common",
      "authenticate",
      [this.options.database, this.options.login, this.options.credential, {}],
      true
    );
    if (result === false)
      throw new OdooApiError("Odoo authentication was rejected", "authentication", 401, false);
    return id(result);
  }
  private async call(
    service: "common" | "object",
    method: string,
    args: readonly unknown[],
    safeToRetry: boolean
  ): Promise<unknown> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.request(service, method, args);
      } catch (error) {
        if (
          !safeToRetry ||
          !(error instanceof OdooApiError) ||
          !error.retryable ||
          attempt >= this.retry.maxAttempts
        )
          throw error;
        await sleep(this.retry.baseDelayMs * 2 ** (attempt - 1));
      }
    }
  }
  private async request(
    service: "common" | "object",
    method: string,
    args: readonly unknown[]
  ): Promise<unknown> {
    const controller =
      this.options.requestTimeoutMs === undefined ? undefined : new AbortController();
    const timer =
      controller === undefined
        ? undefined
        : setTimeout(() => controller.abort(), this.options.requestTimeoutMs);
    const requestId = this.requestId++;
    let response: OdooFetchResponse;
    try {
      response = await this.fetchImplementation(this.endpoint, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "call",
          params: { service, method, args },
          id: requestId
        }),
        ...(controller === undefined ? {} : { signal: controller.signal })
      });
    } catch (cause) {
      throw new OdooApiError(
        controller?.signal.aborted ? "Odoo request timed out" : "Odoo network request failed",
        controller?.signal.aborted ? "timeout" : "network",
        0,
        true,
        undefined,
        cause
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!response.ok)
      throw new OdooApiError(
        `Odoo request failed with HTTP ${response.status}`,
        response.status === 401
          ? "authentication"
          : response.status === 403
            ? "authorization"
            : "transport",
        response.status,
        retryableStatuses.has(response.status)
      );
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new OdooApiError(
        "Odoo returned invalid JSON",
        "protocol",
        response.status,
        false,
        undefined,
        cause
      );
    }
    const responseRecord = record(body);
    if (responseRecord === undefined || responseRecord.jsonrpc !== "2.0")
      throw new OdooApiError(
        "Odoo returned an invalid JSON-RPC envelope",
        "protocol",
        response.status,
        false
      );
    const envelope = body as OdooJsonRpcResponse<unknown>;
    const remote = record("error" in envelope ? envelope.error : undefined);
    const remoteData = remote === undefined ? undefined : record(remote.data);
    if (remote !== undefined)
      throw new OdooApiError(
        typeof remoteData?.message === "string"
          ? remoteData.message
          : typeof remote.message === "string"
            ? remote.message
            : "Odoo remote error",
        "remote",
        response.status,
        false,
        remoteData
      );
    if (!("result" in envelope))
      throw new OdooApiError(
        "Odoo JSON-RPC response did not contain a result",
        "protocol",
        response.status,
        false
      );
    return envelope.result;
  }
}

import { IntegrationError } from "@openbeatz/integration-core";
import type {
  OdooApiErrorData,
  OdooDomain,
  OdooFields,
  OdooId,
  OdooPagination,
  OdooServerVersion
} from "../models/index.js";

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
export interface OdooClientOptions {
  readonly url: string;
  readonly database: string;
  readonly login: string;
  readonly credential: string;
  readonly fetch?: OdooFetch;
  readonly requestTimeoutMs?: number;
  readonly retryPolicy?: OdooRetryPolicy;
}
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
const id = (value: unknown, operation: string): OdooId => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
    throw new OdooApiError(`Odoo returned an invalid ID for ${operation}`, "protocol", 200, false);
  return value;
};
const ids = (value: unknown, operation: string): readonly OdooId[] => {
  if (!Array.isArray(value))
    throw new OdooApiError(`Odoo returned invalid IDs for ${operation}`, "protocol", 200, false);
  return value.map((item) => id(item, operation));
};
const records = (value: unknown, operation: string): readonly OdooFields[] => {
  if (!Array.isArray(value))
    throw new OdooApiError(
      `Odoo returned invalid records for ${operation}`,
      "protocol",
      200,
      false
    );
  return value.map((item) => {
    const result = record(item);
    if (result === undefined)
      throw new OdooApiError(
        `Odoo returned an invalid record for ${operation}`,
        "protocol",
        200,
        false
      );
    return result as OdooFields;
  });
};
const pagination = (value: OdooPagination): Record<string, unknown> => ({
  ...(value.limit === undefined ? {} : { limit: value.limit }),
  ...(value.offset === undefined ? {} : { offset: value.offset }),
  ...(value.order === undefined ? {} : { order: value.order })
});

/** Generic, type-safe Odoo JSON-RPC client. It supports every installed Odoo model through executeKw and models. */
export class OdooClient {
  private readonly endpoint: string;
  private readonly fetchImplementation: OdooFetch;
  private readonly retry: OdooRetryPolicy;
  private requestId = 1;
  private uid: OdooId | undefined;
  private authentication: Promise<OdooId> | undefined;
  public constructor(private readonly options: OdooClientOptions) {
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
  public async version(): Promise<OdooServerVersion> {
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
  public readonly models = {
    search: async (model: string, domain: OdooDomain = [], options: OdooPagination = {}) =>
      ids(
        await this.executeKw<unknown>(model, "search", [domain], pagination(options)),
        `${model}.search`
      ),
    searchCount: async (model: string, domain: OdooDomain = []) => {
      const result = await this.executeKw<unknown>(model, "search_count", [domain]);
      if (typeof result !== "number" || !Number.isInteger(result) || result < 0)
        throw new OdooApiError(
          `Odoo returned an invalid count for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    read: async (model: string, values: readonly OdooId[], fields?: readonly string[]) =>
      records(
        await this.executeKw<unknown>(
          model,
          "read",
          [values],
          fields === undefined ? {} : { fields }
        ),
        `${model}.read`
      ),
    searchRead: async (
      model: string,
      domain: OdooDomain = [],
      fields?: readonly string[],
      options: OdooPagination = {}
    ) =>
      records(
        await this.executeKw<unknown>(model, "search_read", [domain], {
          ...(fields === undefined ? {} : { fields }),
          ...pagination(options)
        }),
        `${model}.search_read`
      ),
    create: async (model: string, values: OdooFields) =>
      id(await this.executeKw<unknown>(model, "create", [values]), `${model}.create`),
    write: async (model: string, values: readonly OdooId[], changes: OdooFields): Promise<void> => {
      if ((await this.executeKw<unknown>(model, "write", [values, changes])) !== true)
        throw new OdooApiError(`Odoo did not confirm ${model}.write`, "protocol", 200, false);
    },
    unlink: async (model: string, values: readonly OdooId[]): Promise<void> => {
      if ((await this.executeKw<unknown>(model, "unlink", [values])) !== true)
        throw new OdooApiError(`Odoo did not confirm ${model}.unlink`, "protocol", 200, false);
    },
    fieldsGet: async (model: string, fields?: readonly string[]) => {
      const result = record(
        await this.executeKw<unknown>(
          model,
          "fields_get",
          [],
          fields === undefined ? {} : { allfields: fields }
        )
      );
      if (result === undefined)
        throw new OdooApiError(
          `Odoo returned invalid metadata for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    checkAccessRights: async (model: string, operation: "read" | "create" | "write" | "unlink") => {
      const result = await this.executeKw<unknown>(model, "check_access_rights", [
        operation,
        false
      ]);
      if (typeof result !== "boolean")
        throw new OdooApiError(
          `Odoo returned invalid access metadata for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    defaultGet: async (model: string, fields: readonly string[]) => {
      const result = record(await this.executeKw<unknown>(model, "default_get", [fields]));
      if (result === undefined)
        throw new OdooApiError(
          `Odoo returned invalid defaults for ${model}`,
          "protocol",
          200,
          false
        );
      return result as OdooFields;
    }
  };
  public readonly partners = new OdooModelService(this, "res.partner");
  public readonly productTemplates = new OdooModelService(this, "product.template");
  public readonly productVariants = new OdooModelService(this, "product.product");
  public readonly projects = new OdooModelService(this, "project.project");
  public readonly tasks = new OdooModelService(this, "project.task");
  public readonly analyticAccounts = new OdooModelService(this, "account.analytic.account");
  public readonly accountMoves = new OdooModelService(this, "account.move");
  public readonly attachments = new OdooModelService(this, "ir.attachment");
  private async login(): Promise<OdooId> {
    const result = await this.call(
      "common",
      "authenticate",
      [this.options.database, this.options.login, this.options.credential, {}],
      true
    );
    if (result === false)
      throw new OdooApiError("Odoo authentication was rejected", "authentication", 401, false);
    return id(result, "common.authenticate");
  }
  private async call(
    service: "common" | "object",
    method: string,
    args: readonly unknown[],
    safeToRetry: boolean
  ): Promise<unknown> {
    for (let attempt = 1; ; attempt += 1)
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
    let response: OdooFetchResponse;
    const requestId = this.requestId++;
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
    const envelope = record(body);
    if (envelope === undefined || envelope.jsonrpc !== "2.0")
      throw new OdooApiError(
        "Odoo returned an invalid JSON-RPC envelope",
        "protocol",
        response.status,
        false
      );
    const remote = record(envelope.error);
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
export class OdooModelService {
  public constructor(
    private readonly client: OdooClient,
    public readonly model: string
  ) {}
  public search(domain: OdooDomain = [], options: OdooPagination = {}): Promise<readonly OdooId[]> {
    return this.client.models.search(this.model, domain, options);
  }
  public searchRead(
    domain: OdooDomain = [],
    fields?: readonly string[],
    options: OdooPagination = {}
  ): Promise<readonly OdooFields[]> {
    return this.client.models.searchRead(this.model, domain, fields, options);
  }
  public read(
    values: readonly OdooId[],
    fields?: readonly string[]
  ): Promise<readonly OdooFields[]> {
    return this.client.models.read(this.model, values, fields);
  }
  public create(values: OdooFields): Promise<OdooId> {
    return this.client.models.create(this.model, values);
  }
  public write(values: readonly OdooId[], changes: OdooFields): Promise<void> {
    return this.client.models.write(this.model, values, changes);
  }
  public unlink(values: readonly OdooId[]): Promise<void> {
    return this.client.models.unlink(this.model, values);
  }
}
export const createOdooClient = (options: OdooClientOptions): OdooClient => new OdooClient(options);

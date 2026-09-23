import { IntegrationError, isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";
import {
  parseOdooOperationRequest,
  type OdooOperationRequest,
  type OdooTransport,
  type OdooTransportCapabilities
} from "./automation.js";

export interface OdooJson2FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export interface OdooJson2FetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal?: AbortSignal | undefined;
}
export type OdooJson2Fetch = (url: string, init: OdooJson2FetchInit) => Promise<OdooJson2FetchResponse>;

export interface OdooJson2TransportOptions {
  readonly url: string;
  readonly apiKey: string;
  readonly database?: string | undefined;
  readonly fetch?: OdooJson2Fetch | undefined;
  readonly requestTimeoutMs?: number | undefined;
}
export const isOdooJson2Fetch = (input: unknown): input is OdooJson2Fetch => typeof input === "function";
export const odooJson2TransportOptionsSchema = z.object({
  url: z.string().url(),
  apiKey: z.string().trim().min(1),
  database: z.string().trim().min(1).optional(),
  fetch: z.custom<OdooJson2Fetch>(isOdooJson2Fetch).optional(),
  requestTimeoutMs: z.number().finite().positive().max(300_000).optional()
});
export const parseOdooJson2TransportOptions = (input: unknown): OdooJson2TransportOptions =>
  parseWithSchema(odooJson2TransportOptionsSchema, input, "Odoo JSON-2 transport options");
export const isOdooJson2TransportOptions = isWithSchema<OdooJson2TransportOptions>(
  odooJson2TransportOptionsSchema
);

export class OdooJson2TransportError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    public readonly kind: "authorization" | "network" | "protocol" | "timeout" | "transport",
    cause?: unknown
  ) {
    super(message, "ODOO_JSON2_ERROR", kind === "network" || kind === "timeout", cause);
    this.name = "OdooJson2TransportError";
  }
}

/** Odoo 19 JSON-2 transport. It accepts named arguments only, as required by Odoo's HTTP API. */
export class OdooJson2Transport implements OdooTransport {
  public readonly kind = "json2" as const;
  private readonly options: OdooJson2TransportOptions;
  private readonly fetchImplementation: OdooJson2Fetch;
  public constructor(options: OdooJson2TransportOptions) {
    this.options = parseOdooJson2TransportOptions(options);
    const nativeFetch = (globalThis as unknown as { readonly fetch?: OdooJson2Fetch }).fetch;
    if (this.options.fetch === undefined && nativeFetch === undefined)
      throw new Error("A Fetch implementation must be provided in this runtime");
    this.fetchImplementation = this.options.fetch ?? nativeFetch!;
  }
  public discoverCapabilities(): Promise<OdooTransportCapabilities> {
    return Promise.resolve({
      transport: this.kind,
      supportsNamedArguments: true,
      supportsSessionAuthentication: false,
      supportsApiKeyAuthentication: true
    });
  }
  public async execute<T = unknown>(input: OdooOperationRequest): Promise<T> {
    const request = parseOdooOperationRequest(input);
    if (request.args !== undefined && request.args.length > 0)
      throw new OdooJson2TransportError(
        "Odoo JSON-2 accepts named arguments only; use kwargs instead of args",
        0,
        "protocol"
      );
    const controller = this.options.requestTimeoutMs === undefined ? undefined : new AbortController();
    const timer = controller === undefined ? undefined : setTimeout(() => controller.abort(), this.options.requestTimeoutMs);
    const endpoint = `${this.options.url.replace(/\/$/, "")}/json/2/${encodeURIComponent(request.model)}/${encodeURIComponent(request.method)}`;
    try {
      const response = await this.fetchImplementation(endpoint, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${this.options.apiKey}`,
          ...(this.options.database === undefined ? {} : { "x-odoo-database": this.options.database })
        },
        body: JSON.stringify(request.kwargs ?? {}),
        ...(controller === undefined ? {} : { signal: controller.signal })
      });
      if (!response.ok)
        throw new OdooJson2TransportError(
          `Odoo JSON-2 request failed with HTTP ${response.status}`,
          response.status,
          response.status === 401 || response.status === 403 ? "authorization" : "transport"
        );
      try {
        return (await response.json()) as T;
      } catch (cause) {
        throw new OdooJson2TransportError("Odoo JSON-2 returned invalid JSON", response.status, "protocol", cause);
      }
    } catch (cause) {
      if (cause instanceof OdooJson2TransportError) throw cause;
      throw new OdooJson2TransportError(
        controller?.signal.aborted ? "Odoo JSON-2 request timed out" : "Odoo JSON-2 network request failed",
        0,
        controller?.signal.aborted ? "timeout" : "network",
        cause
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

export const createOdooJson2Transport = (options: OdooJson2TransportOptions): OdooJson2Transport =>
  new OdooJson2Transport(options);

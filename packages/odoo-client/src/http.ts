import { IntegrationError, isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";
import { isOdooSessionCookieJar, type OdooSessionCookieJar } from "./http-session.js";

export {
  OdooSessionCookieJar,
  odooSessionCookieJarOptionsSchema,
  odooSessionCookieSchema,
  parseOdooSessionCookie,
  parseOdooSessionCookieJarOptions
} from "./http-session.js";
export { isOdooSessionCookieJar };
export type { OdooSessionCookie, OdooSessionCookieJarOptions } from "./http-session.js";

const maxJsonDepth = 64;
const maxJsonNodes = 10_000;
const forbiddenRequestHeaders = new Set([
  "connection",
  "content-length",
  "cookie",
  "host",
  "set-cookie",
  "transfer-encoding"
]);
const textEncoder = new TextEncoder();

export interface OdooHttpJsonObject {
  readonly [key: string]: OdooHttpJson;
}
export type OdooHttpJson =
  null | boolean | number | string | readonly OdooHttpJson[] | OdooHttpJsonObject;

const isJson = (input: unknown): input is OdooHttpJson => {
  const active = new Set<object>();
  const stack: { readonly value: unknown; readonly depth: number; readonly leave?: boolean }[] = [
    { value: input, depth: 0 }
  ];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.leave) {
      active.delete(current.value as object);
      continue;
    }
    nodes += 1;
    if (nodes > maxJsonNodes || current.depth > maxJsonDepth) return false;
    const { value } = current;
    if (value === null || typeof value === "boolean" || typeof value === "string") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return false;
      continue;
    }
    if (typeof value !== "object" || value === null) return false;
    if (active.has(value)) return false;
    const prototype = Reflect.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;
    active.add(value);
    stack.push({ value, depth: current.depth, leave: true });
    const values = Array.isArray(value)
      ? value
      : Object.keys(value as Record<string, unknown>).map(
          (key) => (value as Record<string, unknown>)[key]
        );
    for (let index = values.length - 1; index >= 0; index -= 1)
      stack.push({ value: values[index], depth: current.depth + 1 });
  }
  return true;
};

export const odooHttpJsonSchema: z.ZodType<OdooHttpJson> = z.custom<OdooHttpJson>(isJson);
export const parseOdooHttpJson = (input: unknown): OdooHttpJson =>
  parseWithSchema(odooHttpJsonSchema, input, "Odoo HTTP JSON value");
export const isOdooHttpJson = isWithSchema<OdooHttpJson>(odooHttpJsonSchema);

export const odooHttpMethodSchema = z.enum([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS"
]);
export type OdooHttpMethod = z.infer<typeof odooHttpMethodSchema>;
export const parseOdooHttpMethod = (input: unknown): OdooHttpMethod =>
  parseWithSchema(odooHttpMethodSchema, input, "Odoo HTTP method");
export const isOdooHttpMethod = isWithSchema<OdooHttpMethod>(odooHttpMethodSchema);

export const odooHttpRouteKindSchema = z.enum(["http", "jsonrpc", "json2"]);
export type OdooHttpRouteKind = z.infer<typeof odooHttpRouteKindSchema>;
export const parseOdooHttpRouteKind = (input: unknown): OdooHttpRouteKind =>
  parseWithSchema(odooHttpRouteKindSchema, input, "Odoo HTTP route kind");
export const isOdooHttpRouteKind = isWithSchema<OdooHttpRouteKind>(odooHttpRouteKindSchema);

const headerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/);
const headerValueSchema = z
  .string()
  .max(8_192)
  .refine((value) => !/[\r\n]/.test(value), "Header values must not contain newlines");
export const odooHttpHeadersSchema = z
  .record(headerNameSchema, headerValueSchema)
  .superRefine((headers, context) => {
    for (const name of Object.keys(headers)) {
      if (forbiddenRequestHeaders.has(name.toLowerCase()))
        context.addIssue({
          code: "custom",
          message: `The ${name} header is managed by the transport`
        });
    }
  });
export type OdooHttpHeaders = z.infer<typeof odooHttpHeadersSchema>;
export const parseOdooHttpHeaders = (input: unknown): OdooHttpHeaders =>
  parseWithSchema(odooHttpHeadersSchema, input, "Odoo HTTP headers");
export const isOdooHttpHeaders = isWithSchema<OdooHttpHeaders>(odooHttpHeadersSchema);

export const odooHttpQueryValueSchema = z.union([
  z.string().max(4_096),
  z.number().finite(),
  z.boolean(),
  z.array(z.union([z.string().max(4_096), z.number().finite(), z.boolean()])).max(100)
]);
export type OdooHttpQueryValue = z.infer<typeof odooHttpQueryValueSchema>;
export const parseOdooHttpQueryValue = (input: unknown): OdooHttpQueryValue =>
  parseWithSchema(odooHttpQueryValueSchema, input, "Odoo HTTP query value");
export const isOdooHttpQueryValue = isWithSchema<OdooHttpQueryValue>(odooHttpQueryValueSchema);

const routeSchema = z
  .string()
  .min(1)
  .max(2_048)
  .regex(/^\/(?!\/)[^?#]*$/, "Route must be an origin-relative path without a query or fragment");
export const odooHttpRouteDescriptorSchema = z.object({
  path: routeSchema,
  kind: odooHttpRouteKindSchema,
  method: odooHttpMethodSchema,
  requiresCsrf: z.boolean().optional(),
  readonly: z.boolean().optional()
});
export type OdooHttpRouteDescriptor = z.infer<typeof odooHttpRouteDescriptorSchema>;
export const parseOdooHttpRouteDescriptor = (input: unknown): OdooHttpRouteDescriptor =>
  parseWithSchema(odooHttpRouteDescriptorSchema, input, "Odoo HTTP route descriptor");
export const isOdooHttpRouteDescriptor = isWithSchema<OdooHttpRouteDescriptor>(
  odooHttpRouteDescriptorSchema
);

export const odooHttpRequestSchema = z.object({
  route: routeSchema,
  method: odooHttpMethodSchema,
  kind: odooHttpRouteKindSchema.optional(),
  csrf: z.boolean().optional(),
  query: z.record(z.string().trim().min(1).max(128), odooHttpQueryValueSchema).optional(),
  headers: odooHttpHeadersSchema.optional(),
  body: odooHttpJsonSchema.optional()
});
export type OdooHttpRequest = z.infer<typeof odooHttpRequestSchema>;
export const parseOdooHttpRequest = (input: unknown): OdooHttpRequest =>
  parseWithSchema(odooHttpRequestSchema, input, "Odoo HTTP request");
export const isOdooHttpRequest = isWithSchema<OdooHttpRequest>(odooHttpRequestSchema);

export const odooHttpResponseSchema = z.object({
  status: z.number().int().min(100).max(599),
  contentType: z.string().min(1).optional(),
  body: z.union([odooHttpJsonSchema, z.string()])
});
export type OdooHttpResponse = z.infer<typeof odooHttpResponseSchema>;
export const parseOdooHttpResponse = (input: unknown): OdooHttpResponse =>
  parseWithSchema(odooHttpResponseSchema, input, "Odoo HTTP response");
export const isOdooHttpResponse = isWithSchema<OdooHttpResponse>(odooHttpResponseSchema);

export interface OdooHttpFetchHeaders {
  get(name: string): string | null;
  getSetCookie?(): readonly string[];
}
export const isOdooHttpFetchHeaders = (input: unknown): input is OdooHttpFetchHeaders =>
  typeof input === "object" &&
  input !== null &&
  typeof (input as OdooHttpFetchHeaders).get === "function";

export interface OdooHttpFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: OdooHttpFetchHeaders;
  readonly body: ReadableStream<Uint8Array> | null;
}
export const isOdooHttpFetchResponse = (input: unknown): input is OdooHttpFetchResponse => {
  const value = input as Partial<OdooHttpFetchResponse> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.ok === "boolean" &&
    typeof value.status === "number" &&
    isOdooHttpFetchHeaders(value.headers) &&
    (value.body === null || typeof value.body?.getReader === "function")
  );
};

export interface OdooHttpFetchInit {
  readonly method: OdooHttpMethod;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly redirect: "error";
}
export type OdooHttpFetch = (
  url: string,
  init: OdooHttpFetchInit
) => Promise<OdooHttpFetchResponse>;
export const isOdooHttpFetch = (input: unknown): input is OdooHttpFetch =>
  typeof input === "function";

/** Supplies a CSRF token from a caller-owned authenticated session without exposing it in request contracts. */
export interface OdooCsrfTokenProvider {
  getToken(): string | Promise<string>;
}
export const isOdooCsrfTokenProvider = (input: unknown): input is OdooCsrfTokenProvider =>
  typeof input === "object" &&
  input !== null &&
  typeof (input as OdooCsrfTokenProvider).getToken === "function";

export const odooHttpClientOptionsSchema = z.object({
  baseUrl: z.string().url(),
  headers: odooHttpHeadersSchema.optional(),
  fetch: z.custom<OdooHttpFetch>(isOdooHttpFetch).optional(),
  session: z.custom<OdooSessionCookieJar>(isOdooSessionCookieJar).optional(),
  csrfTokenProvider: z.custom<OdooCsrfTokenProvider>(isOdooCsrfTokenProvider).optional(),
  requestTimeoutMs: z.number().int().positive().max(300_000).optional(),
  maxResponseBytes: z
    .number()
    .int()
    .positive()
    .max(128 * 1024 * 1024)
    .optional()
});
export type OdooHttpClientOptions = z.infer<typeof odooHttpClientOptionsSchema>;
export const parseOdooHttpClientOptions = (input: unknown): OdooHttpClientOptions =>
  parseWithSchema(odooHttpClientOptionsSchema, input, "Odoo HTTP client options");
export const isOdooHttpClientOptions = isWithSchema<OdooHttpClientOptions>(
  odooHttpClientOptionsSchema
);

export const odooControllerJsonRpcRequestSchema = z.object({
  route: routeSchema,
  params: z.record(z.string().trim().min(1).max(128), odooHttpJsonSchema),
  headers: odooHttpHeadersSchema.optional()
});
export type OdooControllerJsonRpcRequest = z.infer<typeof odooControllerJsonRpcRequestSchema>;
export const parseOdooControllerJsonRpcRequest = (input: unknown): OdooControllerJsonRpcRequest =>
  parseWithSchema(odooControllerJsonRpcRequestSchema, input, "Odoo controller JSON-RPC request");
export const isOdooControllerJsonRpcRequest = isWithSchema<OdooControllerJsonRpcRequest>(
  odooControllerJsonRpcRequestSchema
);

export class OdooHttpError extends IntegrationError {
  public constructor(
    message: string,
    public readonly kind: "network" | "protocol" | "remote" | "timeout" | "transport",
    public readonly status: number,
    cause?: unknown
  ) {
    super(message, "ODOO_HTTP_ERROR", kind === "network" || kind === "timeout", cause);
    this.name = "OdooHttpError";
  }
}

const contentType = (headers: OdooHttpFetchHeaders): string | undefined =>
  headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() || undefined;

const requestUrl = (
  baseUrl: string,
  route: string,
  query: Readonly<Record<string, OdooHttpQueryValue>> | undefined
): string => {
  const base = new URL(baseUrl);
  const url = new URL(route, base);
  if (url.origin !== base.origin)
    throw new OdooHttpError("Odoo route escaped the configured origin", "protocol", 0);
  if (query !== undefined)
    for (const [key, value] of Object.entries(query)) {
      const values = Array.isArray(value) ? value : [value];
      for (const item of values) url.searchParams.append(key, String(item));
    }
  return url.href;
};

const decodeBody = async (response: OdooHttpFetchResponse, maxBytes: number): Promise<string> => {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new OdooHttpError(
          `Odoo response exceeds the ${maxBytes}-byte limit`,
          "protocol",
          response.status
        );
      }
      text += decoder.decode(next.value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
};

const parseResponse = (response: OdooHttpFetchResponse, body: string): OdooHttpResponse => {
  const type = contentType(response.headers);
  if (type === "application/json" || type === "application/json-rpc") {
    try {
      const decoded: unknown = JSON.parse(body) as unknown;
      return parseOdooHttpResponse({ status: response.status, contentType: type, body: decoded });
    } catch (cause) {
      if (cause instanceof OdooHttpError) throw cause;
      throw new OdooHttpError("Odoo returned invalid JSON", "protocol", response.status, cause);
    }
  }
  return parseOdooHttpResponse({
    status: response.status,
    ...(type === undefined ? {} : { contentType: type }),
    body
  });
};

/** Fixed-origin, bounded HTTP transport for known Odoo routes. */
export class OdooHttpClient {
  private readonly options: OdooHttpClientOptions;
  private readonly fetchImplementation: OdooHttpFetch;
  public constructor(options: OdooHttpClientOptions) {
    this.options = parseOdooHttpClientOptions(options);
    const nativeFetch = (globalThis as unknown as { readonly fetch?: OdooHttpFetch }).fetch;
    if (this.options.fetch === undefined && nativeFetch === undefined)
      throw new Error("A Fetch implementation must be provided in this runtime");
    this.fetchImplementation = this.options.fetch ?? nativeFetch!;
  }

  public async request(input: OdooHttpRequest): Promise<OdooHttpResponse> {
    const request = parseOdooHttpRequest(input);
    const controller =
      this.options.requestTimeoutMs === undefined ? undefined : new AbortController();
    const timer =
      controller === undefined
        ? undefined
        : setTimeout(() => controller.abort(), this.options.requestTimeoutMs);
    try {
      let requestBody = request.body;
      if (request.csrf === true) {
        if (this.options.csrfTokenProvider === undefined)
          throw new OdooHttpError(
            "A CSRF token provider is required for this Odoo request",
            "protocol",
            0
          );
        if (typeof requestBody !== "object" || requestBody === null || Array.isArray(requestBody))
          throw new OdooHttpError(
            "CSRF-protected Odoo requests require an object body",
            "protocol",
            0
          );
        if ("csrf_token" in requestBody)
          throw new OdooHttpError(
            "CSRF tokens are managed by the configured provider",
            "protocol",
            0
          );
        const token = await this.options.csrfTokenProvider.getToken();
        if (!token.trim())
          throw new OdooHttpError("The CSRF token provider returned an empty token", "protocol", 0);
        requestBody = { ...requestBody, csrf_token: token };
      }
      const body = requestBody === undefined ? undefined : JSON.stringify(requestBody);
      const url = requestUrl(this.options.baseUrl, request.route, request.query);
      const cookie = this.options.session?.headerFor(url);
      const response = await this.fetchImplementation(url, {
        method: request.method,
        headers: {
          accept: request.kind === "http" ? "application/json, text/plain" : "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...this.options.headers,
          ...request.headers,
          ...(cookie === undefined ? {} : { cookie })
        },
        ...(body === undefined ? {} : { body }),
        ...(controller === undefined ? {} : { signal: controller.signal }),
        redirect: "error"
      });
      if (!isOdooHttpFetchResponse(response))
        throw new OdooHttpError("Fetch adapter returned an invalid response", "protocol", 0);
      for (const value of response.headers.getSetCookie?.() ?? [])
        this.options.session?.setFromHeader(value);
      const parsed = parseResponse(
        response,
        await decodeBody(response, this.options.maxResponseBytes ?? 1_048_576)
      );
      if (!response.ok)
        throw new OdooHttpError(
          `Odoo HTTP request failed with HTTP ${response.status}`,
          "transport",
          response.status
        );
      return parsed;
    } catch (cause) {
      if (cause instanceof OdooHttpError) throw cause;
      throw new OdooHttpError(
        controller?.signal.aborted ? "Odoo HTTP request timed out" : "Odoo HTTP request failed",
        controller?.signal.aborted ? "timeout" : "network",
        0,
        cause
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

/** Typed client for explicit Odoo controllers declared with `type=\"jsonrpc\"`. */
export class OdooControllerClient {
  private requestId = 1;
  public constructor(private readonly http: OdooHttpClient) {}

  public async callJsonRpc<T>(
    input: OdooControllerJsonRpcRequest,
    resultSchema: z.ZodType<T>
  ): Promise<T> {
    const request = parseOdooControllerJsonRpcRequest(input);
    const response = await this.http.request({
      route: request.route,
      method: "POST",
      kind: "jsonrpc",
      ...(request.headers === undefined ? {} : { headers: request.headers }),
      body: { jsonrpc: "2.0", method: "call", params: request.params, id: this.requestId++ }
    });
    if (typeof response.body !== "object" || response.body === null || Array.isArray(response.body))
      throw new OdooHttpError(
        "Odoo controller returned an invalid JSON-RPC envelope",
        "protocol",
        response.status
      );
    const envelope = response.body as Record<string, unknown>;
    if (envelope.jsonrpc !== "2.0")
      throw new OdooHttpError(
        "Odoo controller returned an invalid JSON-RPC version",
        "protocol",
        response.status
      );
    if ("error" in envelope)
      throw new OdooHttpError(
        "Odoo controller returned a JSON-RPC error",
        "remote",
        response.status
      );
    if (!("result" in envelope))
      throw new OdooHttpError(
        "Odoo controller response did not contain a result",
        "protocol",
        response.status
      );
    try {
      return resultSchema.parse(envelope.result);
    } catch (cause) {
      throw new OdooHttpError(
        "Odoo controller result failed validation",
        "protocol",
        response.status,
        cause
      );
    }
  }
}

export const createOdooHttpClient = (options: OdooHttpClientOptions): OdooHttpClient =>
  new OdooHttpClient(options);
export const createOdooControllerClient = (options: OdooHttpClientOptions): OdooControllerClient =>
  new OdooControllerClient(createOdooHttpClient(options));

/** Exposed for deterministic test adapters and telemetry byte accounting. */
export const odooHttpBodyByteLength = (value: string): number =>
  textEncoder.encode(value).byteLength;

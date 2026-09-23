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

const formFieldNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.-]+$/);
const mediaTypeSchema = z
  .string()
  .trim()
  .min(3)
  .max(255)
  .regex(/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/i, "Content type must be a concrete media type");
const fileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^/\\\r\n"]+$/, "File names must not contain path separators or control characters");

export const odooHttpFormValueSchema = z.union([
  z.string().max(16_384),
  z.number().finite(),
  z.boolean(),
  z
    .array(z.union([z.string().max(16_384), z.number().finite(), z.boolean()]))
    .min(1)
    .max(100)
]);
export type OdooHttpFormValue = z.infer<typeof odooHttpFormValueSchema>;
export const parseOdooHttpFormValue = (input: unknown): OdooHttpFormValue =>
  parseWithSchema(odooHttpFormValueSchema, input, "Odoo HTTP form value");
export const isOdooHttpFormValue = isWithSchema<OdooHttpFormValue>(odooHttpFormValueSchema);

export const odooHttpFormFieldsSchema = z.record(formFieldNameSchema, odooHttpFormValueSchema);
export type OdooHttpFormFields = z.infer<typeof odooHttpFormFieldsSchema>;
export const parseOdooHttpFormFields = (input: unknown): OdooHttpFormFields =>
  parseWithSchema(odooHttpFormFieldsSchema, input, "Odoo HTTP form fields");
export const isOdooHttpFormFields = isWithSchema<OdooHttpFormFields>(odooHttpFormFieldsSchema);

export const isOdooHttpBytes = (input: unknown): input is Uint8Array => input instanceof Uint8Array;
export const odooHttpBytesSchema = z.custom<Uint8Array>(isOdooHttpBytes);
export const parseOdooHttpBytes = (input: unknown): Uint8Array =>
  parseWithSchema(odooHttpBytesSchema, input, "Odoo HTTP bytes");

export const odooHttpJsonBodySchema = z.object({
  kind: z.literal("json"),
  value: odooHttpJsonSchema
});
export type OdooHttpJsonBody = z.infer<typeof odooHttpJsonBodySchema>;
export const parseOdooHttpJsonBody = (input: unknown): OdooHttpJsonBody =>
  parseWithSchema(odooHttpJsonBodySchema, input, "Odoo HTTP JSON body");
export const isOdooHttpJsonBody = isWithSchema<OdooHttpJsonBody>(odooHttpJsonBodySchema);

export const odooHttpUrlEncodedBodySchema = z.object({
  kind: z.literal("urlencoded"),
  fields: odooHttpFormFieldsSchema
});
export type OdooHttpUrlEncodedBody = z.infer<typeof odooHttpUrlEncodedBodySchema>;
export const parseOdooHttpUrlEncodedBody = (input: unknown): OdooHttpUrlEncodedBody =>
  parseWithSchema(odooHttpUrlEncodedBodySchema, input, "Odoo HTTP URL-encoded body");
export const isOdooHttpUrlEncodedBody = isWithSchema<OdooHttpUrlEncodedBody>(
  odooHttpUrlEncodedBodySchema
);

export const odooHttpMultipartFileSchema = z.object({
  field: formFieldNameSchema,
  filename: fileNameSchema,
  contentType: mediaTypeSchema,
  data: odooHttpBytesSchema
});
export type OdooHttpMultipartFile = z.infer<typeof odooHttpMultipartFileSchema>;
export const parseOdooHttpMultipartFile = (input: unknown): OdooHttpMultipartFile =>
  parseWithSchema(odooHttpMultipartFileSchema, input, "Odoo HTTP multipart file");
export const isOdooHttpMultipartFile = isWithSchema<OdooHttpMultipartFile>(
  odooHttpMultipartFileSchema
);

export const odooHttpMultipartBodySchema = z.object({
  kind: z.literal("multipart"),
  fields: odooHttpFormFieldsSchema,
  files: z.array(odooHttpMultipartFileSchema).min(1).max(50)
});
export type OdooHttpMultipartBody = z.infer<typeof odooHttpMultipartBodySchema>;
export const parseOdooHttpMultipartBody = (input: unknown): OdooHttpMultipartBody =>
  parseWithSchema(odooHttpMultipartBodySchema, input, "Odoo HTTP multipart body");
export const isOdooHttpMultipartBody = isWithSchema<OdooHttpMultipartBody>(
  odooHttpMultipartBodySchema
);

export const odooHttpBinaryBodySchema = z.object({
  kind: z.literal("binary"),
  contentType: mediaTypeSchema,
  data: odooHttpBytesSchema
});
export type OdooHttpBinaryBody = z.infer<typeof odooHttpBinaryBodySchema>;
export const parseOdooHttpBinaryBody = (input: unknown): OdooHttpBinaryBody =>
  parseWithSchema(odooHttpBinaryBodySchema, input, "Odoo HTTP binary body");
export const isOdooHttpBinaryBody = isWithSchema<OdooHttpBinaryBody>(odooHttpBinaryBodySchema);

export const isOdooHttpReadableStream = (input: unknown): input is ReadableStream<Uint8Array> =>
  typeof input === "object" &&
  input !== null &&
  typeof (input as ReadableStream<Uint8Array>).getReader === "function";
export const odooHttpStreamBodySchema = z.object({
  kind: z.literal("stream"),
  contentType: mediaTypeSchema,
  stream: z.custom<ReadableStream<Uint8Array>>(isOdooHttpReadableStream)
});
export type OdooHttpStreamBody = z.infer<typeof odooHttpStreamBodySchema>;
export const parseOdooHttpStreamBody = (input: unknown): OdooHttpStreamBody =>
  parseWithSchema(odooHttpStreamBodySchema, input, "Odoo HTTP stream body");
export const isOdooHttpStreamBody = isWithSchema<OdooHttpStreamBody>(odooHttpStreamBodySchema);

/** Legacy JSON bodies remain accepted; use a discriminated body for non-JSON HTTP payloads. */
export type OdooHttpRequestBody =
  | OdooHttpJson
  | OdooHttpJsonBody
  | OdooHttpUrlEncodedBody
  | OdooHttpMultipartBody
  | OdooHttpBinaryBody
  | OdooHttpStreamBody;
const reservedRequestBodyKinds = new Set(["json", "urlencoded", "multipart", "binary", "stream"]);
const isLegacyJsonRequestBody = (input: unknown): input is OdooHttpJson =>
  isJson(input) &&
  !(
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    reservedRequestBodyKinds.has((input as Record<string, unknown>).kind as string)
  );
const legacyOdooHttpJsonBodySchema = z.custom<OdooHttpJson>(isLegacyJsonRequestBody);
export const odooHttpRequestBodySchema: z.ZodType<OdooHttpRequestBody> = z.union([
  odooHttpJsonBodySchema,
  odooHttpUrlEncodedBodySchema,
  odooHttpMultipartBodySchema,
  odooHttpBinaryBodySchema,
  odooHttpStreamBodySchema,
  legacyOdooHttpJsonBodySchema
]);
export const parseOdooHttpRequestBody = (input: unknown): OdooHttpRequestBody =>
  parseWithSchema(odooHttpRequestBodySchema, input, "Odoo HTTP request body");
export const isOdooHttpRequestBody = isWithSchema<OdooHttpRequestBody>(odooHttpRequestBodySchema);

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
  body: odooHttpRequestBodySchema.optional()
});
export type OdooHttpRequest = z.infer<typeof odooHttpRequestSchema>;
export const parseOdooHttpRequest = (input: unknown): OdooHttpRequest =>
  parseWithSchema(odooHttpRequestSchema, input, "Odoo HTTP request");
export const isOdooHttpRequest = isWithSchema<OdooHttpRequest>(odooHttpRequestSchema);

export const odooHttpStreamRequestSchema = odooHttpRequestSchema
  .extend({
    acceptedContentTypes: z.array(mediaTypeSchema).min(1).max(20),
    maxBytes: z
      .number()
      .int()
      .positive()
      .max(128 * 1024 * 1024)
      .optional()
  })
  .superRefine((input, context) => {
    if (input.kind !== undefined && input.kind !== "http")
      context.addIssue({
        code: "custom",
        message: "Odoo stream requests support HTTP routes only"
      });
  });
export type OdooHttpStreamRequest = z.infer<typeof odooHttpStreamRequestSchema>;
export const parseOdooHttpStreamRequest = (input: unknown): OdooHttpStreamRequest =>
  parseWithSchema(odooHttpStreamRequestSchema, input, "Odoo HTTP stream request");
export const isOdooHttpStreamRequest = isWithSchema<OdooHttpStreamRequest>(
  odooHttpStreamRequestSchema
);

export const odooHttpResponseSchema = z.object({
  status: z.number().int().min(100).max(599),
  contentType: z.string().min(1).optional(),
  body: z.union([odooHttpJsonSchema, z.string()])
});
export type OdooHttpResponse = z.infer<typeof odooHttpResponseSchema>;
export const parseOdooHttpResponse = (input: unknown): OdooHttpResponse =>
  parseWithSchema(odooHttpResponseSchema, input, "Odoo HTTP response");
export const isOdooHttpResponse = isWithSchema<OdooHttpResponse>(odooHttpResponseSchema);

export const odooHttpStreamMetadataSchema = z.object({
  status: z.number().int().min(100).max(599),
  contentType: mediaTypeSchema,
  contentLength: z.number().int().nonnegative().optional(),
  filename: fileNameSchema.optional(),
  maxBytes: z.number().int().positive()
});
export type OdooHttpStreamMetadata = z.infer<typeof odooHttpStreamMetadataSchema>;
export const parseOdooHttpStreamMetadata = (input: unknown): OdooHttpStreamMetadata =>
  parseWithSchema(odooHttpStreamMetadataSchema, input, "Odoo HTTP stream metadata");
export const isOdooHttpStreamMetadata = isWithSchema<OdooHttpStreamMetadata>(
  odooHttpStreamMetadataSchema
);

export const odooHttpStreamCompletionSchema = z
  .object({
    bytesRead: z.number().int().nonnegative(),
    complete: z.boolean(),
    truncated: z.boolean(),
    reason: z.enum(["max_bytes", "consumer_cancelled"]).optional()
  })
  .superRefine((value, context) => {
    if (value.complete && (value.truncated || value.reason !== undefined))
      context.addIssue({ code: "custom", message: "Completed streams cannot be truncated" });
    if (!value.complete && (!value.truncated || value.reason === undefined))
      context.addIssue({
        code: "custom",
        message: "Incomplete streams must identify their truncation reason"
      });
  });
export type OdooHttpStreamCompletion = z.infer<typeof odooHttpStreamCompletionSchema>;
export const parseOdooHttpStreamCompletion = (input: unknown): OdooHttpStreamCompletion =>
  parseWithSchema(odooHttpStreamCompletionSchema, input, "Odoo HTTP stream completion");
export const isOdooHttpStreamCompletion = isWithSchema<OdooHttpStreamCompletion>(
  odooHttpStreamCompletionSchema
);

/** A single-use bounded response stream. Await `completion` for the final byte and truncation state. */
export interface OdooHttpStreamResponse {
  readonly metadata: OdooHttpStreamMetadata;
  readonly body: ReadableStream<Uint8Array>;
  readonly completion: Promise<OdooHttpStreamCompletion>;
}
export const isOdooHttpStreamResponse = (input: unknown): input is OdooHttpStreamResponse => {
  const value = input as Partial<OdooHttpStreamResponse> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    isOdooHttpStreamMetadata(value.metadata) &&
    isOdooHttpReadableStream(value.body) &&
    typeof value.completion?.then === "function"
  );
};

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
  readonly body?: string | Uint8Array | undefined;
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

export const odooCsrfTokenSchema = z
  .string()
  .max(4_096)
  .refine((value) => !/[\r\n]/.test(value), "CSRF tokens must not contain newlines")
  .trim()
  .min(1);
export type OdooCsrfToken = z.infer<typeof odooCsrfTokenSchema>;
export const parseOdooCsrfToken = (input: unknown): OdooCsrfToken =>
  parseWithSchema(odooCsrfTokenSchema, input, "Odoo CSRF token");
export const isOdooCsrfToken = isWithSchema<OdooCsrfToken>(odooCsrfTokenSchema);

export const odooHttpClientOptionsSchema = z.object({
  baseUrl: z.string().url(),
  headers: odooHttpHeadersSchema.optional(),
  fetch: z.custom<OdooHttpFetch>(isOdooHttpFetch).optional(),
  session: z.custom<OdooSessionCookieJar>(isOdooSessionCookieJar).optional(),
  csrfTokenProvider: z.custom<OdooCsrfTokenProvider>(isOdooCsrfTokenProvider).optional(),
  requestTimeoutMs: z.number().int().positive().max(300_000).optional(),
  maxRequestBytes: z
    .number()
    .int()
    .positive()
    .max(128 * 1024 * 1024)
    .optional(),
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

type EncodedRequestBody = {
  readonly body: string | Uint8Array;
  readonly contentType: string;
};

const formValueItems = (value: OdooHttpFormValue): readonly (string | number | boolean)[] =>
  Array.isArray(value) ? value : [value];

const encodeFormFields = (fields: OdooHttpFormFields): string => {
  const encoded = new URLSearchParams();
  for (const [name, value] of Object.entries(fields))
    for (const item of formValueItems(value)) encoded.append(name, String(item));
  return encoded.toString();
};

const concatBytes = (parts: readonly Uint8Array[]): Uint8Array => {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
};

const encodeMultipart = (body: OdooHttpMultipartBody): EncodedRequestBody => {
  const boundary = `----OpenBeatz${crypto.randomUUID().replaceAll("-", "")}`;
  const parts: Uint8Array[] = [];
  const appendText = (value: string): void => {
    parts.push(textEncoder.encode(value));
  };
  for (const [name, value] of Object.entries(body.fields))
    for (const item of formValueItems(value)) {
      appendText(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n`);
      appendText(String(item));
      appendText("\r\n");
    }
  for (const file of body.files) {
    appendText(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`
    );
    parts.push(file.data);
    appendText("\r\n");
  }
  appendText(`--${boundary}--\r\n`);
  return {
    body: concatBytes(parts),
    contentType: `multipart/form-data; boundary=${boundary}`
  };
};

const requestBodyBytes = (body: string | Uint8Array): number =>
  typeof body === "string" ? textEncoder.encode(body).byteLength : body.byteLength;

const readRequestStream = async (
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> => {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (!(next.value instanceof Uint8Array)) {
        await reader.cancel();
        throw new OdooHttpError("Odoo request stream produced a non-binary chunk", "protocol", 0);
      }
      bytes += next.value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new OdooHttpError(
          `Odoo request exceeds the ${maxBytes}-byte limit`,
          "protocol",
          0
        );
      }
      chunks.push(next.value);
    }
    return concatBytes(chunks);
  } finally {
    reader.releaseLock();
  }
};

const isTypedRequestBody = (body: OdooHttpRequestBody): boolean =>
  isOdooHttpJsonBody(body) ||
  isOdooHttpUrlEncodedBody(body) ||
  isOdooHttpMultipartBody(body) ||
  isOdooHttpBinaryBody(body) ||
  isOdooHttpStreamBody(body);

const containsCsrfField = (fields: OdooHttpFormFields): boolean =>
  Object.hasOwn(fields, "csrf_token");

const withCsrfToken = (body: OdooHttpRequestBody | undefined, token: string): OdooHttpRequestBody => {
  if (body === undefined)
    throw new OdooHttpError("CSRF-protected Odoo requests require a request body", "protocol", 0);
  if (isOdooHttpUrlEncodedBody(body)) {
    if (containsCsrfField(body.fields))
      throw new OdooHttpError("CSRF tokens are managed by the configured provider", "protocol", 0);
    return { ...body, fields: { ...body.fields, csrf_token: token } };
  }
  if (isOdooHttpMultipartBody(body)) {
    if (containsCsrfField(body.fields))
      throw new OdooHttpError("CSRF tokens are managed by the configured provider", "protocol", 0);
    return { ...body, fields: { ...body.fields, csrf_token: token } };
  }
  if (isOdooHttpJsonBody(body)) {
    if (typeof body.value !== "object" || body.value === null || Array.isArray(body.value))
      throw new OdooHttpError(
        "CSRF-protected Odoo JSON requests require an object body",
        "protocol",
        0
      );
    if (Object.hasOwn(body.value, "csrf_token"))
      throw new OdooHttpError("CSRF tokens are managed by the configured provider", "protocol", 0);
    return { kind: "json", value: { ...body.value, csrf_token: token } };
  }
  if (isOdooHttpBinaryBody(body) || isOdooHttpStreamBody(body))
    throw new OdooHttpError(
      "CSRF-protected Odoo requests require JSON, URL-encoded, or multipart form data",
      "protocol",
      0
    );
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new OdooHttpError(
      "CSRF-protected Odoo JSON requests require an object body",
      "protocol",
      0
    );
  if (Object.hasOwn(body, "csrf_token"))
    throw new OdooHttpError("CSRF tokens are managed by the configured provider", "protocol", 0);
  return { ...body, csrf_token: token };
};

const encodeRequestBody = async (
  input: OdooHttpRequestBody | undefined,
  routeKind: OdooHttpRouteKind | undefined,
  maxBytes: number
): Promise<EncodedRequestBody | undefined> => {
  if (input === undefined) return undefined;
  const body = isOdooHttpJsonBody(input) ? input.value : input;
  if (isTypedRequestBody(input) && !isOdooHttpJsonBody(input) && routeKind !== "http")
    throw new OdooHttpError(
      "URL-encoded, multipart, binary, and stream bodies require an HTTP route",
      "protocol",
      0
    );
  const encoded = isOdooHttpUrlEncodedBody(body)
    ? { body: encodeFormFields(body.fields), contentType: "application/x-www-form-urlencoded" }
    : isOdooHttpMultipartBody(body)
      ? encodeMultipart(body)
      : isOdooHttpBinaryBody(body)
        ? { body: body.data, contentType: body.contentType }
        : isOdooHttpStreamBody(body)
          ? { body: await readRequestStream(body.stream, maxBytes), contentType: body.contentType }
          : { body: JSON.stringify(body), contentType: "application/json" };
  if (requestBodyBytes(encoded.body) > maxBytes)
    throw new OdooHttpError(`Odoo request exceeds the ${maxBytes}-byte limit`, "protocol", 0);
  return encoded;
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

const responseContentLength = (headers: OdooHttpFetchHeaders): number | undefined => {
  const value = headers.get("content-length")?.trim();
  if (value === undefined || !/^\d+$/.test(value)) return undefined;
  const length = Number(value);
  return Number.isSafeInteger(length) ? length : undefined;
};

const responseFilename = (headers: OdooHttpFetchHeaders): string | undefined => {
  const value = headers.get("content-disposition");
  const match = value?.match(/(?:^|;)\s*filename="?([^";]+)"?/i);
  if (match?.[1] === undefined) return undefined;
  const result = fileNameSchema.safeParse(match[1]);
  return result.success ? result.data : undefined;
};

const cancelResponseBody = async (response: OdooHttpFetchResponse): Promise<void> => {
  try {
    await response.body?.cancel();
  } catch {
    // The original protocol error is more useful than a best-effort cancellation failure.
  }
};

const boundedResponseStream = (
  source: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  status: number
): Pick<OdooHttpStreamResponse, "body" | "completion"> => {
  let resolveCompletion!: (value: OdooHttpStreamCompletion) => void;
  let rejectCompletion!: (reason?: unknown) => void;
  const completion = new Promise<OdooHttpStreamCompletion>((resolve, reject) => {
    resolveCompletion = resolve;
    rejectCompletion = reject;
  });
  if (source === null) {
    resolveCompletion({ bytesRead: 0, complete: true, truncated: false });
    return {
      body: new ReadableStream<Uint8Array>({ start: (controller) => controller.close() }),
      completion
    };
  }

  const reader = source.getReader();
  let bytesRead = 0;
  let settled = false;
  const settle = (value: OdooHttpStreamCompletion): void => {
    if (settled) return;
    settled = true;
    resolveCompletion(value);
  };
  const fail = (cause: unknown): void => {
    if (settled) return;
    settled = true;
    rejectCompletion(cause);
  };
  const release = (): void => {
    try {
      reader.releaseLock();
    } catch {
      // The stream has already been released or cancelled.
    }
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          settle({ bytesRead, complete: true, truncated: false });
          release();
          controller.close();
          return;
        }
        if (!(next.value instanceof Uint8Array)) {
          const error = new OdooHttpError(
            "Odoo response stream produced a non-binary chunk",
            "protocol",
            status
          );
          await reader.cancel(error);
          fail(error);
          release();
          controller.error(error);
          return;
        }
        if (bytesRead + next.value.byteLength > maxBytes) {
          const error = new OdooHttpError(
            `Odoo response exceeds the ${maxBytes}-byte stream limit`,
            "protocol",
            status
          );
          await reader.cancel(error);
          settle({ bytesRead, complete: false, truncated: true, reason: "max_bytes" });
          release();
          controller.error(error);
          return;
        }
        bytesRead += next.value.byteLength;
        controller.enqueue(next.value);
      } catch (cause) {
        fail(cause);
        release();
        controller.error(cause);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        settle({ bytesRead, complete: false, truncated: true, reason: "consumer_cancelled" });
        release();
      }
    }
  });
  return { body, completion };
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

  private async send(input: OdooHttpRequest, accept: string): Promise<OdooHttpFetchResponse> {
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
        let providedToken: unknown;
        try {
          providedToken = await this.options.csrfTokenProvider.getToken();
        } catch (cause) {
          throw new OdooHttpError("The CSRF token provider failed", "network", 0, cause);
        }
        let token: OdooCsrfToken;
        try {
          token = parseOdooCsrfToken(providedToken);
        } catch (cause) {
          throw new OdooHttpError(
            "The CSRF token provider returned an invalid token",
            "protocol",
            0,
            cause
          );
        }
        requestBody = withCsrfToken(requestBody, token);
      }
      const body = await encodeRequestBody(
        requestBody,
        request.kind,
        this.options.maxRequestBytes ?? 1_048_576
      );
      const url = requestUrl(this.options.baseUrl, request.route, request.query);
      const cookie = this.options.session?.headerFor(url);
      const response = await this.fetchImplementation(url, {
        method: request.method,
        headers: {
          ...this.options.headers,
          ...request.headers,
          accept,
          ...(body === undefined ? {} : { "content-type": body.contentType }),
          ...(cookie === undefined ? {} : { cookie })
        },
        ...(body === undefined ? {} : { body: body.body }),
        ...(controller === undefined ? {} : { signal: controller.signal }),
        redirect: "error"
      });
      if (!isOdooHttpFetchResponse(response))
        throw new OdooHttpError("Fetch adapter returned an invalid response", "protocol", 0);
      for (const value of response.headers.getSetCookie?.() ?? [])
        this.options.session?.setFromHeader(value, url);
      return response;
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

  public async request(input: OdooHttpRequest): Promise<OdooHttpResponse> {
    const response = await this.send(
      input,
      input.kind === "http" ? "application/json, text/plain, text/html" : "application/json"
    );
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
  }

  /** Requests an explicitly allow-listed binary response without buffering it into memory. */
  public async stream(input: OdooHttpStreamRequest): Promise<OdooHttpStreamResponse> {
    const request = parseOdooHttpStreamRequest(input);
    const maxBytes = request.maxBytes ?? this.options.maxResponseBytes ?? 1_048_576;
    const response = await this.send(
      { ...request, kind: "http" },
      request.acceptedContentTypes.join(", ")
    );
    if (!response.ok) {
      await cancelResponseBody(response);
      throw new OdooHttpError(
        `Odoo HTTP stream request failed with HTTP ${response.status}`,
        "transport",
        response.status
      );
    }
    const type = contentType(response.headers);
    const allowedTypes = new Set(request.acceptedContentTypes.map((value) => value.toLowerCase()));
    if (type === undefined || !allowedTypes.has(type)) {
      await cancelResponseBody(response);
      throw new OdooHttpError("Odoo stream response content type is not allowed", "protocol", response.status);
    }
    const length = responseContentLength(response.headers);
    if (length !== undefined && length > maxBytes) {
      await cancelResponseBody(response);
      throw new OdooHttpError(
        `Odoo response exceeds the ${maxBytes}-byte stream limit`,
        "protocol",
        response.status
      );
    }
    const filename = responseFilename(response.headers);
    const metadata = parseOdooHttpStreamMetadata({
      status: response.status,
      contentType: type,
      ...(length === undefined ? {} : { contentLength: length }),
      ...(filename === undefined ? {} : { filename }),
      maxBytes
    });
    return { metadata, ...boundedResponseStream(response.body, maxBytes, response.status) };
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

const sessionTextSchema = z.string().trim().min(1).max(256);
export const odooWebSessionAuthenticateInputSchema = z.object({
  database: sessionTextSchema,
  login: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(4_096),
  baseLocation: z.string().url().max(2_048).optional()
});
export type OdooWebSessionAuthenticateInput = z.infer<typeof odooWebSessionAuthenticateInputSchema>;
export const parseOdooWebSessionAuthenticateInput = (
  input: unknown
): OdooWebSessionAuthenticateInput =>
  parseWithSchema(odooWebSessionAuthenticateInputSchema, input, "Odoo web session credentials");
export const isOdooWebSessionAuthenticateInput = isWithSchema<OdooWebSessionAuthenticateInput>(
  odooWebSessionAuthenticateInputSchema
);

export const odooWebSessionInfoSchema = z
  .object({ uid: z.number().int().nonnegative().nullable() })
  .catchall(odooHttpJsonSchema);
export type OdooWebSessionInfo = z.infer<typeof odooWebSessionInfoSchema>;
export const parseOdooWebSessionInfo = (input: unknown): OdooWebSessionInfo =>
  parseWithSchema(odooWebSessionInfoSchema, input, "Odoo web session information");
export const isOdooWebSessionInfo = isWithSchema<OdooWebSessionInfo>(odooWebSessionInfoSchema);

/**
 * Typed wrapper for Odoo's JSON-RPC web-session endpoints.
 * Supply an OdooSessionCookieJar to the underlying OdooHttpClient to retain the authenticated session.
 */
export class OdooWebSessionClient {
  private readonly controller: OdooControllerClient;

  public constructor(http: OdooHttpClient) {
    this.controller = new OdooControllerClient(http);
  }

  public authenticate(input: OdooWebSessionAuthenticateInput): Promise<OdooWebSessionInfo> {
    const credentials = parseOdooWebSessionAuthenticateInput(input);
    return this.controller.callJsonRpc(
      {
        route: "/web/session/authenticate",
        params: {
          db: credentials.database,
          login: credentials.login,
          password: credentials.password,
          ...(credentials.baseLocation === undefined
            ? {}
            : { base_location: credentials.baseLocation })
        }
      },
      odooWebSessionInfoSchema
    );
  }

  public getSessionInfo(): Promise<OdooWebSessionInfo> {
    return this.controller.callJsonRpc(
      { route: "/web/session/get_session_info", params: {} },
      odooWebSessionInfoSchema
    );
  }

  public async destroy(): Promise<void> {
    await this.controller.callJsonRpc({ route: "/web/session/destroy", params: {} }, z.unknown());
  }
}

export const createOdooWebSessionClient = (options: OdooHttpClientOptions): OdooWebSessionClient =>
  new OdooWebSessionClient(createOdooHttpClient(options));

/** Exposed for deterministic test adapters and telemetry byte accounting. */
export const odooHttpBodyByteLength = (value: string): number =>
  textEncoder.encode(value).byteLength;

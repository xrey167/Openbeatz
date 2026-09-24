import { z } from "zod";

export type Cursor = string & { readonly __brand: "Cursor" };

export interface PageRequest {
  readonly cursor?: Cursor | undefined;
  readonly limit: number;
  /** Cancels the in-flight page request without changing its query. */
  readonly signal?: AbortSignal | undefined;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: Cursor | undefined;
}

export const createCursor = (value: string): Cursor => value as Cursor;

export const pageRequestSchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(500)
});

/** Parses an untrusted value and reports a stable integration validation error. */
export const parseWithSchema = <T>(schema: z.ZodType<T>, input: unknown, label = "value"): T => {
  const result = schema.safeParse(input);
  if (!result.success) throw new ValidationError(`${label} failed validation`, result.error);
  return result.data;
};

/** Builds a non-throwing runtime type guard from the canonical Zod schema. */
export const isWithSchema =
  <T>(schema: z.ZodType<T>): ((input: unknown) => input is T) =>
  (input): input is T =>
    schema.safeParse(input).success;

export const parsePageRequest = (input: unknown): PageRequest =>
  parseWithSchema(pageRequestSchema, input, "Page request") as PageRequest;
export const isPageRequest = isWithSchema<PageRequest>(pageRequestSchema as z.ZodType<PageRequest>);

export class IntegrationError extends Error {
  public constructor(
    message: string,
    public readonly code: string,
    public readonly retryable: boolean,
    public override readonly cause?: unknown
  ) {
    super(message, { cause });
    this.name = "IntegrationError";
  }
}

export class ValidationError extends IntegrationError {
  public constructor(message: string, cause?: unknown) {
    super(message, "VALIDATION_ERROR", false, cause);
    this.name = "ValidationError";
  }
}

/** A stable identifier from an external system, independent of any target application's fields. */
export const externalIdentitySchema = z.object({
  source: z.string().trim().min(1).max(100),
  entityType: z.string().trim().min(1).max(100),
  externalId: z.string().trim().min(1).max(500)
});

export type ExternalIdentity = z.infer<typeof externalIdentitySchema>;
export const parseExternalIdentity = (input: unknown): ExternalIdentity =>
  parseWithSchema(externalIdentitySchema, input, "External identity");
export const isExternalIdentity = isWithSchema<ExternalIdentity>(externalIdentitySchema);

export const externalIdentityMappingSchema = externalIdentitySchema.extend({
  targetModel: z.string().trim().min(1).max(200),
  targetId: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});

export type ExternalIdentityMapping = z.infer<typeof externalIdentityMappingSchema>;
export const parseExternalIdentityMapping = (input: unknown): ExternalIdentityMapping =>
  parseWithSchema(externalIdentityMappingSchema, input, "External identity mapping");
export const isExternalIdentityMapping = isWithSchema<ExternalIdentityMapping>(
  externalIdentityMappingSchema
);

export class IdentityConflictError extends IntegrationError {
  public constructor(message: string, cause?: unknown) {
    super(message, "IDENTITY_CONFLICT", false, cause);
    this.name = "IdentityConflictError";
  }
}

export class IdentityResolutionError extends IntegrationError {
  public constructor(message: string, cause?: unknown) {
    super(message, "IDENTITY_RESOLUTION_ERROR", false, cause);
    this.name = "IdentityResolutionError";
  }
}

/**
 * Persistence boundary for cross-system object identity. Implement this with a
 * database or a custom Odoo model in production; do not overload arbitrary
 * native fields such as `ref` or `default_code` for this purpose.
 */
export interface ExternalIdentityRegistry {
  resolve(identity: ExternalIdentity): Promise<ExternalIdentityMapping | undefined>;
  bind(mapping: ExternalIdentityMapping): Promise<void>;
}
export const isExternalIdentityRegistry = (input: unknown): input is ExternalIdentityRegistry => {
  const value = input as Partial<ExternalIdentityRegistry> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.resolve === "function" &&
    typeof value.bind === "function"
  );
};

const identityKey = (identity: ExternalIdentity): string =>
  `${identity.source}\u0000${identity.entityType}\u0000${identity.externalId}`;

/** Test and local-development implementation. Its state is intentionally process-local. */
export class InMemoryExternalIdentityRegistry implements ExternalIdentityRegistry {
  private readonly mappings = new Map<string, ExternalIdentityMapping>();

  public resolve(identity: ExternalIdentity): Promise<ExternalIdentityMapping | undefined> {
    return Promise.resolve(this.mappings.get(identityKey(externalIdentitySchema.parse(identity))));
  }

  public bind(mapping: ExternalIdentityMapping): Promise<void> {
    const valid = externalIdentityMappingSchema.parse(mapping);
    const key = identityKey(valid);
    const existing = this.mappings.get(key);
    if (
      existing !== undefined &&
      (existing.targetModel !== valid.targetModel || existing.targetId !== valid.targetId)
    ) {
      return Promise.reject(
        new IdentityConflictError(
          `External identity ${valid.source}/${valid.entityType}/${valid.externalId} is already bound to ${existing.targetModel}#${existing.targetId}`
        )
      );
    }
    this.mappings.set(key, valid);
    return Promise.resolve();
  }
}

export const parseExternal = <T>(schema: z.ZodType<T>, input: unknown): T => {
  return parseWithSchema(schema, input, "External payload");
};

export interface AuditEvent {
  readonly occurredAt: string;
  readonly correlationId: string;
  readonly action: string;
  readonly outcome: "started" | "succeeded" | "failed" | "skipped";
  readonly subjectType: string;
  readonly subjectId: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export const auditEventSchema = z.object({
  occurredAt: z.string().datetime(),
  correlationId: z.string().trim().min(1),
  action: z.string().trim().min(1),
  outcome: z.enum(["started", "succeeded", "failed", "skipped"]),
  subjectType: z.string().trim().min(1),
  subjectId: z.string().trim().min(1),
  metadata: z.record(z.string(), z.unknown()).optional()
});
export const parseAuditEvent = (input: unknown): AuditEvent =>
  parseWithSchema(auditEventSchema, input, "Audit event") as AuditEvent;
export const isAuditEvent = isWithSchema<AuditEvent>(auditEventSchema as z.ZodType<AuditEvent>);

export interface AuditSink {
  record(event: AuditEvent): Promise<void>;
}
export const isAuditSink = (input: unknown): input is AuditSink =>
  typeof input === "object" && input !== null && typeof (input as AuditSink).record === "function";

export interface ExternalIdMapping {
  readonly system: string;
  readonly externalId: string;
  readonly internalId: string;
  readonly updatedAt: string;
}
export const externalIdMappingSchema = z.object({
  system: z.string().trim().min(1),
  externalId: z.string().trim().min(1),
  internalId: z.string().trim().min(1),
  updatedAt: z.string().datetime()
});
export const parseExternalIdMapping = (input: unknown): ExternalIdMapping =>
  parseWithSchema(externalIdMappingSchema, input, "External ID mapping");
export const isExternalIdMapping = isWithSchema<ExternalIdMapping>(externalIdMappingSchema);

export interface ExternalIdMappingStore {
  find(system: string, externalId: string): Promise<ExternalIdMapping | undefined>;
  upsert(mapping: ExternalIdMapping): Promise<void>;
}
export const isExternalIdMappingStore = (input: unknown): input is ExternalIdMappingStore => {
  const value = input as Partial<ExternalIdMappingStore> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.find === "function" &&
    typeof value.upsert === "function"
  );
};

export interface HttpTransport {
  request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T>;
}
export const isHttpTransport = (input: unknown): input is HttpTransport =>
  typeof input === "object" &&
  input !== null &&
  typeof (input as HttpTransport).request === "function";

export type QueryValue =
  string | number | boolean | readonly (string | number | boolean)[] | undefined;

export interface HttpRequest {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly query?: Readonly<Record<string, QueryValue>> | undefined;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  /** Runtime-only request cancellation; it is never serialized as an API parameter. */
  readonly signal?: AbortSignal | undefined;
}
export const httpRequestSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().startsWith("/"),
  query: z
    .record(
      z.string(),
      z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.array(z.union([z.string(), z.number(), z.boolean()]))
      ])
    )
    .optional(),
  body: z.unknown().optional(),
  headers: z.record(z.string(), z.string()).optional()
});
export const parseHttpRequest = (input: unknown): HttpRequest =>
  parseWithSchema(httpRequestSchema, input, "HTTP request");
export const isHttpRequest = isWithSchema<HttpRequest>(httpRequestSchema);

export interface SyncResult {
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
}
export const syncResultSchema = z.object({
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative()
});
export const parseSyncResult = (input: unknown): SyncResult =>
  parseWithSchema(syncResultSchema, input, "Sync result");
export const isSyncResult = isWithSchema<SyncResult>(syncResultSchema);

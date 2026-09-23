import { z } from "zod";

export type Cursor = string & { readonly __brand: "Cursor" };

export interface PageRequest {
  readonly cursor?: Cursor | undefined;
  readonly limit: number;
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

export const externalIdentityMappingSchema = externalIdentitySchema.extend({
  targetModel: z.string().trim().min(1).max(200),
  targetId: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});

export type ExternalIdentityMapping = z.infer<typeof externalIdentityMappingSchema>;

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
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError("External payload failed validation", result.error);
  }
  return result.data;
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

export interface AuditSink {
  record(event: AuditEvent): Promise<void>;
}

export interface ExternalIdMapping {
  readonly system: string;
  readonly externalId: string;
  readonly internalId: string;
  readonly updatedAt: string;
}

export interface ExternalIdMappingStore {
  find(system: string, externalId: string): Promise<ExternalIdMapping | undefined>;
  upsert(mapping: ExternalIdMapping): Promise<void>;
}

export interface HttpTransport {
  request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T>;
}

export type QueryValue =
  string | number | boolean | readonly (string | number | boolean)[] | undefined;

export interface HttpRequest {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly query?: Readonly<Record<string, QueryValue>>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface SyncResult {
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
}

import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

import {
  analyticsLiveLocatorResourceSchema,
  analyticsSecureSourceLocatorSchema
} from "./live-locator.js";

const utcTimestampSchema = z.string().datetime({ offset: true });
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, "Expected a lowercase SHA-256 hex digest");
const uuidSchema = z.string().uuid();

/** A stable tenant boundary that must be set on every store transaction. */
export const tenantKeySchema = z.string().trim().min(1).max(128);
export type TenantKey = z.infer<typeof tenantKeySchema>;

export const analyticsSourceSystemSchema = z.literal("ticketpay");
export type AnalyticsSourceSystem = z.infer<typeof analyticsSourceSystemSchema>;

export const analyticsResourceSchema = z.enum([
  "shops",
  "events",
  "products",
  "campaigns",
  "campaign_metrics",
  "orders",
  "transactions",
  "tickets",
  "sold_articles",
  "cancellations",
  "visitors",
  "employees",
  "vouchers",
  "donations",
  "fees"
]);
export type AnalyticsResource = z.infer<typeof analyticsResourceSchema>;

export const analyticsScopeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystem: analyticsSourceSystemSchema,
    eventScope: z.literal("all_visible_events"),
    activeResources: z
      .array(analyticsResourceSchema)
      .min(1)
      .max(analyticsResourceSchema.options.length),
    discoveredAt: utcTimestampSchema,
    scopeHash: sha256Schema,
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.activeResources).size !== value.activeResources.length)
      context.addIssue({
        code: "custom",
        path: ["activeResources"],
        message: "Analytics scope resources must be unique"
      });
  });
export type AnalyticsScope = z.infer<typeof analyticsScopeSchema>;
export const parseAnalyticsScope = (input: unknown): AnalyticsScope =>
  parseWithSchema(analyticsScopeSchema, input, "Analytics scope");
export const isAnalyticsScope = isWithSchema<AnalyticsScope>(analyticsScopeSchema);

export const syncCycleStatusSchema = z.enum([
  "running",
  "published",
  "failed",
  "partial",
  "cap_suspected",
  "superseded"
]);
export type SyncCycleStatus = z.infer<typeof syncCycleStatusSchema>;

/** Completeness of the currently discovered TicketPAY account scope. */
export const analyticsScopeCompletenessSchema = z.enum(["complete", "partial", "cap_suspected"]);
export type AnalyticsScopeCompleteness = z.infer<typeof analyticsScopeCompletenessSchema>;
export const parseAnalyticsScopeCompleteness = (input: unknown): AnalyticsScopeCompleteness =>
  parseWithSchema(analyticsScopeCompletenessSchema, input, "Analytics scope completeness");
export const isAnalyticsScopeCompleteness = isWithSchema<AnalyticsScopeCompleteness>(
  analyticsScopeCompletenessSchema
);

/** Terminal states a writer may use when it cannot publish a complete scope. */
export const syncCycleFailureStatusSchema = z.enum([
  "failed",
  "partial",
  "cap_suspected",
  "superseded"
]);
export type SyncCycleFailureStatus = z.infer<typeof syncCycleFailureStatusSchema>;
export const parseSyncCycleFailureStatus = (input: unknown): SyncCycleFailureStatus =>
  parseWithSchema(syncCycleFailureStatusSchema, input, "Sync cycle failure status");
export const isSyncCycleFailureStatus = isWithSchema<SyncCycleFailureStatus>(
  syncCycleFailureStatusSchema
);

export const syncCycleSchema = z
  .object({
    cycleId: uuidSchema,
    tenantKey: tenantKeySchema,
    sourceSystem: analyticsSourceSystemSchema,
    scopeHash: sha256Schema.optional(),
    fence: z.number().int().nonnegative(),
    status: syncCycleStatusSchema,
    expectedEventCount: z.number().int().nonnegative().optional(),
    discoveredEventCount: z.number().int().nonnegative().optional(),
    startedAt: utcTimestampSchema,
    finishedAt: utcTimestampSchema.optional(),
    publishedAt: utcTimestampSchema.optional(),
    errorCode: z.string().trim().min(1).max(100).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.status === "published" &&
      (value.finishedAt === undefined || value.publishedAt === undefined)
    )
      context.addIssue({
        code: "custom",
        message: "Published cycles require finishedAt and publishedAt"
      });
    if (
      value.status === "running" &&
      (value.finishedAt !== undefined || value.publishedAt !== undefined)
    )
      context.addIssue({
        code: "custom",
        message: "Running cycles cannot have terminal timestamps"
      });
  });
export type SyncCycle = z.infer<typeof syncCycleSchema>;
export const parseSyncCycle = (input: unknown): SyncCycle =>
  parseWithSchema(syncCycleSchema, input, "Sync cycle");
export const isSyncCycle = isWithSchema<SyncCycle>(syncCycleSchema);

export const syncHealthStatusSchema = z.enum(["healthy", "degraded", "failed"]);
export type SyncHealthStatus = z.infer<typeof syncHealthStatusSchema>;

export const syncHealthSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystem: analyticsSourceSystemSchema,
    status: syncHealthStatusSchema,
    scopeStatus: analyticsScopeCompletenessSchema,
    observedAt: utcTimestampSchema,
    lastPublishedAt: utcTimestampSchema.optional(),
    activeCycleId: uuidSchema.optional(),
    latestCycleStatus: syncCycleStatusSchema,
    expectedEventCount: z.number().int().nonnegative().optional(),
    discoveredEventCount: z.number().int().nonnegative().optional(),
    lastErrorCode: z.string().trim().min(1).max(100).optional()
  })
  .strict();
export type SyncHealth = z.infer<typeof syncHealthSchema>;
export const parseSyncHealth = (input: unknown): SyncHealth =>
  parseWithSchema(syncHealthSchema, input, "Sync health");
export const isSyncHealth = isWithSchema<SyncHealth>(syncHealthSchema);

export const financeReconciliationStatusSchema = z.enum([
  "source_observed",
  "awaiting_reconciliation",
  "reconciled",
  "variance"
]);
export type FinanceReconciliationStatus = z.infer<typeof financeReconciliationStatusSchema>;

export const financeApprovalStatusSchema = z.enum(["draft", "submitted", "approved", "rejected"]);
export type FinanceApprovalStatus = z.infer<typeof financeApprovalStatusSchema>;

export const financeReconciliationSchema = z
  .object({
    reconciliationId: uuidSchema,
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema.optional(),
    currencyCode: z.string().regex(/^[A-Z]{3}$/, "Expected ISO 4217 currency code"),
    periodStart: isoDateSchema,
    periodEnd: isoDateSchema,
    sourceAmountCents: z.number().int().nullable(),
    reconciledAmountCents: z.number().int().nullable(),
    status: financeReconciliationStatusSchema,
    // A provider-only reporting row deliberately has revision 0: it has not
    // entered the append-only reconciliation workflow yet. Persisted
    // reconciliation rows themselves start at revision 1 in PostgreSQL.
    revision: z.number().int().nonnegative(),
    approvalStatus: financeApprovalStatusSchema,
    approvedAt: utcTimestampSchema.optional(),
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    recordedAt: utcTimestampSchema
  })
  .strict()
  .superRefine((value, context) => {
    if (value.periodStart > value.periodEnd)
      context.addIssue({
        code: "custom",
        path: ["periodEnd"],
        message: "Reconciliation period end must be on or after its start"
      });
    if (
      value.status === "reconciled" &&
      (value.sourceAmountCents === null ||
        value.reconciledAmountCents === null ||
        value.sourceAmountCents !== value.reconciledAmountCents)
    )
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "Reconciled amounts must be present and equal"
      });
    if (value.approvalStatus === "approved" && value.approvedAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Approved reconciliations require approvedAt"
      });
    if (value.approvalStatus !== "approved" && value.approvedAt !== undefined)
      context.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Only approved reconciliations may have approvedAt"
      });
    if (
      (value.approvalStatus === "submitted" || value.approvalStatus === "approved") &&
      value.evidenceReference === undefined
    )
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Submitted and approved reconciliations require evidenceReference"
      });
  });
export type FinanceReconciliation = z.infer<typeof financeReconciliationSchema>;
export const parseFinanceReconciliation = (input: unknown): FinanceReconciliation =>
  parseWithSchema(financeReconciliationSchema, input, "Finance reconciliation");
export const isFinanceReconciliation = isWithSchema<FinanceReconciliation>(
  financeReconciliationSchema
);

export const eventOverviewSchema = z
  .object({
    eventRowId: uuidSchema,
    tenantKey: tenantKeySchema,
    shopRowId: uuidSchema.optional(),
    shopDisplayName: z.string().trim().min(1).max(500).optional(),
    eventName: z.string().trim().min(1).max(500),
    eventStatus: z.string().trim().min(1).max(100).optional(),
    startsAt: utcTimestampSchema.optional(),
    endsAt: utcTimestampSchema.optional(),
    productCount: z.number().int().nonnegative(),
    orderCount: z.number().int().nonnegative(),
    ticketCount: z.number().int().nonnegative(),
    checkedInTicketCount: z.number().int().nonnegative(),
    cancellationCount: z.number().int().nonnegative(),
    visitorTotal: z.number().int().nonnegative().nullable().optional(),
    observedAt: utcTimestampSchema,
    /** When the event dimension itself was last included in a published cycle. */
    dataFreshnessAt: utcTimestampSchema,
    scopeStatus: analyticsScopeCompletenessSchema,
    /** Raw terminal/running cycle state keeps partial and failure context observable. */
    latestCycleStatus: syncCycleStatusSchema
  })
  .strict();
export type EventOverview = z.infer<typeof eventOverviewSchema>;
export const parseEventOverview = (input: unknown): EventOverview =>
  parseWithSchema(eventOverviewSchema, input, "Event overview");
export const isEventOverview = isWithSchema<EventOverview>(eventOverviewSchema);

const analyticsScalarSchema = z.union([
  z.string().max(1_000),
  z.number().finite(),
  z.boolean(),
  z.null()
]);
export type AnalyticsScalar = z.infer<typeof analyticsScalarSchema>;

/**
 * A persistence-ready allowlisted projection. It deliberately has no generic
 * provider-response field, so raw TicketPAY response bodies cannot cross this
 * public store boundary by accident.
 */
export const analyticsProjectionSchema = z
  .object({
    sourceKey: z.string().trim().min(1).max(500),
    fields: z.record(z.string().trim().min(1).max(100), analyticsScalarSchema)
  })
  .strict();
export type AnalyticsProjection = z.infer<typeof analyticsProjectionSchema>;

export const analyticsPageWriteSchema = z
  .object({
    scope: analyticsScopeSchema,
    cycle: syncCycleSchema,
    resource: analyticsResourceSchema,
    pageNumber: z.number().int().positive(),
    pageDigest: sha256Schema,
    /**
     * Maximum source `updated_iso`/`created_iso` represented by this page.
     * It is staged with the page and becomes durable only with publication.
     */
    sourceUpdatedAt: utcTimestampSchema.optional(),
    pageCursorHmac: sha256Schema.optional(),
    projections: z.array(analyticsProjectionSchema).max(500),
    /**
     * AES-GCM envelopes only. Provider IDs cannot cross the storage port,
     * staging JSON, or a log through this field.
     */
    sourceLocators: z.array(analyticsSecureSourceLocatorSchema).max(500).default([])
  })
  .superRefine((value, context) => {
    const permitted = new Set(analyticsLiveLocatorResourceSchema.options);
    const projectionKeys = new Set(value.projections.map((projection) => projection.sourceKey));
    for (const [index, locator] of value.sourceLocators.entries()) {
      if (!permitted.has(locator.resource))
        context.addIssue({
          code: "custom",
          path: ["sourceLocators", index, "resource"],
          message: "Source locator resource is not allowed"
        });
      if (locator.resource !== value.resource)
        context.addIssue({
          code: "custom",
          path: ["sourceLocators", index, "resource"],
          message: "Source locators must remain in their matching resource page"
        });
      if (!projectionKeys.has(locator.subjectHmac))
        context.addIssue({
          code: "custom",
          path: ["sourceLocators", index, "subjectHmac"],
          message: "Source locator target must match a staged projection"
        });
    }
  })
  .strict();
export type AnalyticsPageWrite = z.infer<typeof analyticsPageWriteSchema>;

/** A provider-facing scope used only by the server-side sync worker. */
export const analyticsCursorLookupSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystem: analyticsSourceSystemSchema,
    resource: analyticsResourceSchema,
    /** The public TicketPAY event ID; it is never exposed through reader views. */
    eventSourceId: z.string().trim().min(1).max(500).optional()
  })
  .strict();
export type AnalyticsCursorLookup = z.infer<typeof analyticsCursorLookupSchema>;
export const parseAnalyticsCursorLookup = (input: unknown): AnalyticsCursorLookup =>
  parseWithSchema(analyticsCursorLookupSchema, input, "Analytics cursor lookup");
export const isAnalyticsCursorLookup = isWithSchema<AnalyticsCursorLookup>(
  analyticsCursorLookupSchema
);

/**
 * A watermark from a fully published cycle. It is deliberately not an opaque
 * provider-page token: `tp_sync_cursor.cursor_value` remains reserved and is
 * not consumed until a verified encrypted provider-cursor design is approved.
 */
export const analyticsPublishedCursorSchema = analyticsCursorLookupSchema.extend({
  sourceUpdatedAt: utcTimestampSchema,
  publishedAt: utcTimestampSchema
});
export type AnalyticsPublishedCursor = z.infer<typeof analyticsPublishedCursorSchema>;
export const parseAnalyticsPublishedCursor = (input: unknown): AnalyticsPublishedCursor =>
  parseWithSchema(analyticsPublishedCursorSchema, input, "Published analytics cursor");
export const isAnalyticsPublishedCursor = isWithSchema<AnalyticsPublishedCursor>(
  analyticsPublishedCursorSchema
);

export const analyticsCycleStartSchema = z
  .object({
    scope: analyticsScopeSchema,
    requestedAt: utcTimestampSchema,
    holderId: z.string().trim().min(1).max(256),
    /** Provider-declared all-account event count, when discovery supplied it. */
    expectedEventCount: z.number().int().nonnegative().optional(),
    /** Unique, valid event IDs actually discovered before the cycle began. */
    discoveredEventCount: z.number().int().nonnegative().optional()
  })
  .strict();
export type AnalyticsCycleStart = z.infer<typeof analyticsCycleStartSchema>;
export const parseAnalyticsCycleStart = (input: unknown): AnalyticsCycleStart =>
  parseWithSchema(analyticsCycleStartSchema, input, "Analytics cycle start");
export const isAnalyticsCycleStart = isWithSchema<AnalyticsCycleStart>(analyticsCycleStartSchema);

export interface AnalyticsCyclePublication {
  readonly scope: AnalyticsScope;
  readonly cycleId: string;
  readonly fence: number;
  readonly publishedAt: string;
}

export interface AnalyticsCycleFailure {
  readonly scope: AnalyticsScope;
  readonly cycleId: string;
  readonly fence: number;
  readonly failedAt: string;
  readonly errorCode: string;
  /** Defaults to `failed`; callers set partial/cap_suspected explicitly. */
  readonly status?: SyncCycleFailureStatus | undefined;
}

export interface AnalyticsReadScope {
  readonly tenantKey: TenantKey;
  readonly sourceSystem: AnalyticsSourceSystem;
}

/**
 * Storage port consumed by the standalone sync service. Implementations must
 * verify the lease fence and make page/cursor writes atomic.
 */
export interface AnalyticsWriter {
  beginCycle(input: AnalyticsCycleStart): Promise<SyncCycle>;
  writePage(input: AnalyticsPageWrite): Promise<void>;
  publishCycle(input: AnalyticsCyclePublication): Promise<SyncCycle>;
  failCycle(input: AnalyticsCycleFailure): Promise<SyncCycle>;
}

/** Reads only fully published TicketPAY source watermarks for resumable sync. */
export interface AnalyticsCursorReader {
  getPublishedCursor(input: AnalyticsCursorLookup): Promise<AnalyticsPublishedCursor | undefined>;
}

/** Read-only reporting port. Concrete PostgreSQL access remains internal. */
export interface AnalyticsReader {
  getEventOverview(scope: AnalyticsReadScope): Promise<readonly EventOverview[]>;
  getFinanceReport(scope: AnalyticsReadScope): Promise<readonly FinanceReconciliation[]>;
  getSyncHealth(scope: AnalyticsReadScope): Promise<SyncHealth>;
}

export interface AnalyticsStore extends AnalyticsWriter, AnalyticsReader, AnalyticsCursorReader {}

export const isAnalyticsWriter = (input: unknown): input is AnalyticsWriter => {
  const value = input as Partial<AnalyticsWriter> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.beginCycle === "function" &&
    typeof value.writePage === "function" &&
    typeof value.publishCycle === "function" &&
    typeof value.failCycle === "function"
  );
};

export const isAnalyticsReader = (input: unknown): input is AnalyticsReader => {
  const value = input as Partial<AnalyticsReader> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.getEventOverview === "function" &&
    typeof value.getFinanceReport === "function" &&
    typeof value.getSyncHealth === "function"
  );
};

export const isAnalyticsCursorReader = (input: unknown): input is AnalyticsCursorReader => {
  const value = input as Partial<AnalyticsCursorReader> | null;
  return (
    typeof value === "object" && value !== null && typeof value.getPublishedCursor === "function"
  );
};

/** Drizzle table metadata for safe, typed PostgreSQL reads and joins. */
export * from "./live-locator.js";
export * from "./schema.js";
export * from "./postgres.js";

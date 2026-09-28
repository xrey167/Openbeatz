import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

import {
  analyticsPageWriteSchema,
  parseAnalyticsSecureSourceLocator,
  parseAnalyticsCycleStart,
  analyticsCursorLookupSchema,
  analyticsPublishedCursorSchema,
  analyticsScopeSchema,
  analyticsSourceSystemSchema,
  analyticsResourceSchema,
  eventOverviewSchema,
  financeReconciliationSchema,
  parseSyncCycle,
  syncCycleFailureStatusSchema,
  syncHealthSchema,
  tenantKeySchema,
  type AnalyticsCycleFailure,
  type AnalyticsCyclePublication,
  type AnalyticsCycleStart,
  type AnalyticsCursorLookup,
  type AnalyticsPublishedCursor,
  type AnalyticsPageWrite,
  type AnalyticsProjection,
  type AnalyticsSecureSourceLocator,
  type AnalyticsReadScope,
  type AnalyticsResource,
  type AnalyticsStore,
  type EventOverview,
  type FinanceReconciliation,
  type SyncCycle,
  type SyncCycleFailureStatus,
  type SyncHealth
} from "./index.js";

/** Small structural subset of node-postgres used by the store and its unit tests. */
export interface PgQueryResult<Row extends Record<string, unknown> = Record<string, unknown>> {
  readonly rows: readonly Row[];
  readonly rowCount?: number | null | undefined;
}

export interface PgClientLike {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[]
  ): Promise<PgQueryResult<Row>>;
  release?(): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
}

export class AnalyticsStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AnalyticsStoreError";
    this.code = code;
  }
}

/** No raw provider identifiers are attached to this error. */
export class AnalyticsLeaseUnavailableError extends AnalyticsStoreError {
  constructor() {
    super("LEASE_UNAVAILABLE", "A TicketPAY analytics cycle is already running for this tenant.");
    this.name = "AnalyticsLeaseUnavailableError";
  }
}

/** Indicates a stale/lost PostgreSQL lease fence. */
export class AnalyticsFenceError extends AnalyticsStoreError {
  constructor() {
    super(
      "LEASE_FENCE_REJECTED",
      "The analytics cycle no longer owns the active PostgreSQL lease."
    );
    this.name = "AnalyticsFenceError";
  }
}

export class AnalyticsProjectionError extends AnalyticsStoreError {
  constructor(message = "The analytics projection is not allowed by the persistence contract.") {
    super("PROJECTION_REJECTED", message);
    this.name = "AnalyticsProjectionError";
  }
}

/** A retry supplied different content for an already staged provider page. */
export class AnalyticsPageConflictError extends AnalyticsStoreError {
  constructor() {
    super(
      "PAGE_DIGEST_CONFLICT",
      "A TicketPAY page was already staged with a different content digest."
    );
    this.name = "AnalyticsPageConflictError";
  }
}

export class AnalyticsResourceDisabledError extends AnalyticsStoreError {
  constructor() {
    super(
      "RESOURCE_DISABLED",
      "This TicketPAY resource remains disabled until a validated provider contract is approved."
    );
    this.name = "AnalyticsResourceDisabledError";
  }
}

export class AnalyticsReadNotFoundError extends AnalyticsStoreError {
  constructor() {
    super(
      "SYNC_HEALTH_NOT_FOUND",
      "No TicketPAY analytics sync health is available for this tenant."
    );
    this.name = "AnalyticsReadNotFoundError";
  }
}

type ProjectionFieldKind = "string" | "number" | "boolean";
type ProjectionFieldPolicy = Readonly<Record<string, ProjectionFieldKind>>;

const commonProjectionFieldPolicy: ProjectionFieldPolicy = {
  sourceCreatedAt: "string",
  sourceUpdatedAt: "string",
  observedAt: "string"
};

/**
 * The only generic projection field names admitted into staged JSONB. This
 * keeps the store independent from TicketPAY HTTP types while making an
 * accidental raw-object handoff fail closed.
 */
export const analyticsProjectionFieldPolicies: Readonly<
  Record<AnalyticsResource, ProjectionFieldPolicy>
> = {
  shops: {
    ...commonProjectionFieldPolicy,
    displayName: "string",
    name: "string",
    nameDe: "string",
    nameEn: "string",
    title: "string",
    city: "string",
    countryCode: "string",
    postalCode: "string"
  },
  events: {
    ...commonProjectionFieldPolicy,
    shopSourceId: "string",
    nameDe: "string",
    nameEn: "string",
    status: "string",
    startsAt: "string",
    endsAt: "string",
    venueName: "string",
    locationName: "string",
    venueAddress: "string",
    locationAddress: "string",
    homepageUrl: "string",
    homepage: "string",
    logoUrl: "string"
  },
  products: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    nameDe: "string",
    nameEn: "string",
    productType: "string",
    status: "string",
    articleGroupSourceId: "string",
    articleGroupName: "string",
    articleVariantSourceId: "string",
    articleVariantName: "string",
    listedAmountCents: "number",
    posAmountCents: "number",
    customerFeeCents: "number",
    customerFeesCents: "number",
    webmasterFeeCents: "number",
    webmasterFeesCents: "number",
    vatPercentage: "number",
    vatBasisPoints: "number",
    salesStart: "string",
    salesEnd: "string",
    validFrom: "string",
    validUntil: "string"
  },
  campaigns: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    name: "string",
    nameDe: "string",
    nameEn: "string",
    description: "string",
    campaignLink: "string"
  },
  campaign_metrics: {
    ...commonProjectionFieldPolicy,
    campaignSourceId: "string",
    eventSourceId: "string",
    clicks: "number",
    sales: "number",
    conversionRate: "number",
    averageCartCents: "number",
    currency: "string"
  },
  orders: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    status: "string",
    paid: "boolean",
    channel: "string",
    amountCents: "number",
    currency: "string"
  },
  transactions: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    orderHmac: "string",
    sourceAmount: "string",
    currency: "string",
    paymentHandleCategory: "string",
    channel: "string",
    transactionType: "string",
    payoutFlag: "boolean",
    payoutState: "string",
    countryCode: "string"
  },
  tickets: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    orderHmac: "string",
    productSourceRef: "string",
    status: "string",
    paid: "boolean",
    validFrom: "string",
    validUntil: "string",
    checkedInAt: "string",
    checkedOutAt: "string",
    ticketType: "string",
    sourceItemType: "string",
    priceCents: "number"
  },
  sold_articles: {},
  cancellations: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    relatedSourceHmac: "string",
    relatedType: "string",
    action: "string",
    cancellationType: "string"
  },
  visitors: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    todayCount: "number",
    yesterdayCount: "number",
    trailing7DayCount: "number",
    trailing30DayCount: "number",
    trailing90DayCount: "number",
    totalCount: "number"
  },
  employees: {},
  vouchers: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    voucherStatus: "string",
    validityDay: "string",
    voucherCount: "number",
    balanceCents: "number",
    refundedCents: "number",
    currency: "string"
  },
  donations: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    orderHmac: "string",
    status: "string",
    sourceAmount: "string",
    currency: "string"
  },
  fees: {
    ...commonProjectionFieldPolicy,
    eventSourceId: "string",
    shopSourceId: "string",
    orderHmac: "string",
    feeName: "string",
    feeType: "string",
    sourceAmount: "string",
    rate: "string",
    quantity: "string",
    volumeAmount: "string",
    currency: "string",
    payoutFlag: "boolean",
    payoutState: "string"
  }
};

const disabledResources = new Set<AnalyticsResource>(["sold_articles", "employees"]);
const factResources = new Set<AnalyticsResource>([
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "donations",
  "fees"
]);
const hmacPattern = /^[a-f0-9]{64}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const currencyPattern = /^[A-Z]{3}$/;
const countryPattern = /^[A-Z]{2}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export interface PostgresAnalyticsStoreOptions {
  readonly pool: PgPoolLike;
  readonly leaseDurationMs?: number | undefined;
  /** Created by the production factory; injectable for a custom Drizzle schema. */
  readonly drizzleDb?: NodePgDatabase | undefined;
}

export interface CreatePostgresAnalyticsStoreOptions {
  readonly connectionString: string;
  readonly poolConfig?: Omit<PoolConfig, "connectionString"> | undefined;
  readonly leaseDurationMs?: number | undefined;
}

export type ConnectedPostgresAnalyticsStore = PostgresAnalyticsStore & {
  readonly pgPool: Pool;
  close(): Promise<void>;
};

const scalarField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  key: string
): string | number | boolean | null | undefined => fields[key];

const textField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  key: string
): string | null => {
  const value = scalarField(fields, key);
  return typeof value === "string" ? value : null;
};

const numberField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  key: string
): number | null => {
  const value = scalarField(fields, key);
  return typeof value === "number" ? value : null;
};

const booleanField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  key: string
): boolean | null => {
  const value = scalarField(fields, key);
  return typeof value === "boolean" ? value : null;
};

const firstTextField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  ...keys: readonly string[]
): string | null => {
  for (const key of keys) {
    const value = textField(fields, key);
    if (value !== null) return value;
  }
  return null;
};

const firstNumberField = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  ...keys: readonly string[]
): number | null => {
  for (const key of keys) {
    const value = numberField(fields, key);
    if (value !== null) return value;
  }
  return null;
};

const optionalIso = (value: unknown): string | undefined => {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "string" || !timestampPattern.test(value) || Number.isNaN(Date.parse(value)))
    throw new AnalyticsProjectionError("A persisted analytics timestamp is invalid.");
  return new Date(value).toISOString();
};

const requiredIso = (value: unknown): string => {
  const result = optionalIso(value);
  if (result === undefined)
    throw new AnalyticsProjectionError("A required analytics timestamp is missing.");
  return result;
};

const optionalUuid = (value: unknown): string | undefined => {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string" || !uuidPattern.test(value))
    throw new AnalyticsProjectionError("A persisted analytics UUID is invalid.");
  return value;
};

const requiredText = (value: unknown, message: string): string => {
  if (typeof value !== "string" || value.trim() === "") throw new AnalyticsProjectionError(message);
  return value;
};

const integer = (value: unknown, message: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value))
    throw new AnalyticsProjectionError(message);
  return value;
};

const optionalInteger = (value: unknown, message: string): number | undefined =>
  value === null || value === undefined ? undefined : integer(value, message);

const validateFieldValue = (key: string, kind: ProjectionFieldKind, value: unknown): void => {
  if (value === null) return;
  if (typeof value !== kind || (kind === "number" && !Number.isFinite(value)))
    throw new AnalyticsProjectionError(`The persisted ${key} field has an invalid type.`);
  if (kind === "string") {
    const text = value as string;
    if (text.trim() === "" || text.length > 2_000)
      throw new AnalyticsProjectionError(`The persisted ${key} field has an invalid value.`);
    if (
      (key.endsWith("At") || key === "sourceCreatedAt" || key === "sourceUpdatedAt") &&
      (!timestampPattern.test(text) || Number.isNaN(Date.parse(text)))
    )
      throw new AnalyticsProjectionError(`The persisted ${key} field must be an ISO timestamp.`);
    if (key === "currency" && !currencyPattern.test(text))
      throw new AnalyticsProjectionError("The persisted currency must be an ISO 4217 code.");
    if (key === "countryCode" && !countryPattern.test(text))
      throw new AnalyticsProjectionError("The persisted country code must use ISO alpha-2.");
    if (key === "validityDay" && !datePattern.test(text))
      throw new AnalyticsProjectionError("The persisted validity day must use YYYY-MM-DD.");
    if (
      (key === "homepage" ||
        key === "homepageUrl" ||
        key === "logoUrl" ||
        key === "campaignLink") &&
      !text.startsWith("https://")
    )
      throw new AnalyticsProjectionError("Only HTTPS display URLs may be persisted.");
    if ((key === "orderHmac" || key === "relatedSourceHmac") && !hmacPattern.test(text))
      throw new AnalyticsProjectionError("An opaque source relationship key is invalid.");
  }
};

const sanitizeProjection = (
  resource: AnalyticsResource,
  projection: AnalyticsProjection
): AnalyticsProjection => {
  if (disabledResources.has(resource)) throw new AnalyticsResourceDisabledError();
  if (factResources.has(resource) && !hmacPattern.test(projection.sourceKey))
    throw new AnalyticsProjectionError(
      "Fact projections require a 64-character opaque source key."
    );
  if (!factResources.has(resource) && projection.sourceKey.trim() === "")
    throw new AnalyticsProjectionError("Dimension and snapshot projections require a source key.");

  const policy = analyticsProjectionFieldPolicies[resource];
  const fields: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(projection.fields)) {
    const kind = policy[key];
    if (kind === undefined)
      throw new AnalyticsProjectionError(
        "The projection contains a field outside the approved persistence allowlist."
      );
    validateFieldValue(key, kind, value);
    fields[key] = value;
  }
  return { sourceKey: projection.sourceKey, fields };
};

const sanitizePageWrite = (input: AnalyticsPageWrite): AnalyticsPageWrite => {
  const parsed = analyticsPageWriteSchema.safeParse(input);
  if (!parsed.success) throw new AnalyticsProjectionError();
  const resource = analyticsResourceSchema.parse(parsed.data.resource);
  const projections = parsed.data.projections.map((projection) =>
    sanitizeProjection(resource, projection)
  );
  return { ...parsed.data, projections };
};

/**
 * Promotes only pre-encrypted envelopes through a security-definer function.
 * It is called from the publish transaction after the matching facts persist;
 * the analytics writer receives neither SELECT access nor a raw-provider-ID
 * query path for `security.secure_source_locator`.
 */
const upsertSourceLocator = async (
  client: PgClientLike,
  tenantKey: string,
  locator: AnalyticsSecureSourceLocator
): Promise<void> => {
  await client.query(
    `SELECT security.upsert_ticketpay_source_locator($1, $2, $3, $4::bytea, $5::bytea, $6::bytea, $7::smallint)`,
    [
      tenantKey,
      locator.resource,
      locator.subjectHmac,
      Buffer.from(locator.ciphertext, "base64url"),
      Buffer.from(locator.nonce, "base64url"),
      Buffer.from(locator.authTag, "base64url"),
      locator.keyVersion
    ]
  );
};

const sourceTimestamp = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  key: "sourceCreatedAt" | "sourceUpdatedAt"
): string | null => textField(fields, key);

const observedTimestamp = (
  fields: Readonly<Record<string, string | number | boolean | null>>,
  fallback: string
): string => textField(fields, "observedAt") ?? fallback;

const eventSourceIdForCursor = (
  resource: AnalyticsResource,
  projections: readonly AnalyticsProjection[]
): string | null => {
  if (resource === "events" || projections.length === 0) return null;
  const eventSourceIds = new Set<string>();
  for (const projection of projections) {
    const eventSourceId = textField(projection.fields, "eventSourceId");
    if (eventSourceId !== null) eventSourceIds.add(eventSourceId);
  }
  if (eventSourceIds.size === 0) return null;
  if (eventSourceIds.size !== 1)
    throw new AnalyticsProjectionError(
      "A staged page cannot span more than one TicketPAY event cursor scope."
    );
  return eventSourceIds.values().next().value ?? null;
};

const maxSourceUpdatedAt = (input: {
  readonly projections: readonly AnalyticsProjection[];
  readonly pageSourceUpdatedAt?: string | undefined;
}): string | null => {
  const candidates = input.projections
    .map((projection) => textField(projection.fields, "sourceUpdatedAt"))
    .filter((value): value is string => value !== null);
  if (input.pageSourceUpdatedAt !== undefined) candidates.push(input.pageSourceUpdatedAt);
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, candidate) =>
    Date.parse(candidate) > Date.parse(latest) ? candidate : latest
  );
};

const toCycle = (row: Record<string, unknown>): SyncCycle => {
  const finishedAt = optionalIso(row.finished_at);
  const publishedAt = optionalIso(row.published_at);
  const expectedEventCount = optionalInteger(
    row.expected_event_count,
    "Invalid expected event count."
  );
  const discoveredEventCount = optionalInteger(
    row.discovered_event_count,
    "Invalid discovered event count."
  );
  const errorCode =
    row.error_code === null || row.error_code === undefined
      ? undefined
      : requiredText(row.error_code, "Invalid sync error code.");
  return parseSyncCycle({
    cycleId: requiredText(row.cycle_id, "Invalid sync cycle identifier."),
    tenantKey: tenantKeySchema.parse(row.tenant_key),
    sourceSystem: analyticsSourceSystemSchema.parse(row.source_system),
    ...(typeof row.scope_hash === "string" ? { scopeHash: row.scope_hash } : {}),
    fence: integer(row.fence, "Invalid sync lease fence."),
    status: row.status,
    ...(expectedEventCount === undefined ? {} : { expectedEventCount }),
    ...(discoveredEventCount === undefined ? {} : { discoveredEventCount }),
    startedAt: requiredIso(row.started_at),
    ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(errorCode === undefined ? {} : { errorCode })
  });
};

const terminalRunStatus = (
  status: SyncCycleFailureStatus
): "failed" | "partial" | "cap_suspected" => (status === "superseded" ? "failed" : status);

/**
 * Concrete PostgreSQL store. Mutating work deliberately uses fenced,
 * parameterized SQL rather than broad ORM update helpers so the lease check,
 * RLS setting, staging and publication stay in one explicit transaction.
 */
export class PostgresAnalyticsStore implements AnalyticsStore {
  readonly drizzle: NodePgDatabase | undefined;
  private readonly pool: PgPoolLike;
  private readonly leaseDurationMs: number;

  constructor(options: PostgresAnalyticsStoreOptions) {
    if (
      !Number.isInteger(options.leaseDurationMs ?? 300_000) ||
      (options.leaseDurationMs ?? 300_000) < 1_000
    )
      throw new RangeError("leaseDurationMs must be an integer of at least 1000 milliseconds.");
    this.pool = options.pool;
    this.leaseDurationMs = options.leaseDurationMs ?? 300_000;
    this.drizzle = options.drizzleDb;
  }

  async beginCycle(input: AnalyticsCycleStart): Promise<SyncCycle> {
    const start = parseAnalyticsCycleStart(input);
    const scope = start.scope;
    const requestedAt = start.requestedAt;
    const holderId = start.holderId;

    return this.withWriterTransaction(scope.tenantKey, async (client) => {
      const policy = await client.query<{ row_id: string }>(
        `INSERT INTO analytics.tp_scope_policy (
           tenant_key, source_system, event_scope, scope_hash, active_resources, discovered_at, mapping_version
         ) VALUES ($1, 'ticketpay', 'all_visible_events', $2, $3, $4, $5)
         ON CONFLICT (tenant_key, source_system, scope_hash) DO UPDATE SET
           active_resources = EXCLUDED.active_resources,
           discovered_at = EXCLUDED.discovered_at,
           mapping_version = EXCLUDED.mapping_version,
           observed_at = clock_timestamp()
         RETURNING row_id`,
        [
          scope.tenantKey,
          scope.scopeHash,
          scope.activeResources,
          scope.discoveredAt,
          scope.mappingVersion
        ]
      );
      const policyRowId = policy.rows[0]?.row_id;
      if (policyRowId === undefined)
        throw new AnalyticsStoreError("SCOPE_WRITE_FAILED", "Could not persist sync scope.");

      const lease = await client.query<{ fence: number }>(
        `INSERT INTO analytics.tp_sync_lease (
           tenant_key, source_system, holder_id, fence, acquired_at, renewed_at, leased_until, released_at
         ) VALUES ($1, 'ticketpay', $2, 1, clock_timestamp(), clock_timestamp(),
           clock_timestamp() + ($3::bigint * interval '1 millisecond'), NULL)
         ON CONFLICT (tenant_key, source_system) DO UPDATE SET
           holder_id = EXCLUDED.holder_id,
           fence = analytics.tp_sync_lease.fence + 1,
           acquired_at = clock_timestamp(),
           renewed_at = clock_timestamp(),
           leased_until = clock_timestamp() + ($3::bigint * interval '1 millisecond'),
           released_at = NULL
         WHERE analytics.tp_sync_lease.released_at IS NOT NULL
            OR analytics.tp_sync_lease.leased_until <= clock_timestamp()
         RETURNING fence`,
        [scope.tenantKey, holderId, this.leaseDurationMs]
      );
      const fence = lease.rows[0]?.fence;
      if (fence === undefined) throw new AnalyticsLeaseUnavailableError();

      await this.supersedeStaleRunningWork(client, scope.tenantKey, fence);

      const cycle = await client.query<Record<string, unknown>>(
        `INSERT INTO analytics.tp_sync_cycle (
           tenant_key, source_system, scope_policy_row_id, scope_hash, fence, holder_id, status,
           expected_event_count, discovered_event_count, started_at, mapping_version
         ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, 'running', $6, $7, $8, $9)
         RETURNING row_id AS cycle_id, tenant_key, source_system, scope_hash, fence, status,
                   expected_event_count, discovered_event_count, started_at, finished_at, published_at, error_code`,
        [
          scope.tenantKey,
          policyRowId,
          scope.scopeHash,
          fence,
          holderId,
          start.expectedEventCount ?? null,
          start.discoveredEventCount ?? null,
          requestedAt,
          scope.mappingVersion
        ]
      );
      const row = cycle.rows[0];
      if (row === undefined)
        throw new AnalyticsStoreError("CYCLE_WRITE_FAILED", "Could not create sync cycle.");
      return toCycle(row);
    });
  }

  async writePage(input: AnalyticsPageWrite): Promise<void> {
    const page = sanitizePageWrite(input);
    const scope = analyticsScopeSchema.parse(page.scope);
    if (page.cycle.tenantKey !== scope.tenantKey || page.cycle.sourceSystem !== scope.sourceSystem)
      throw new AnalyticsProjectionError("The page scope does not match its sync cycle.");

    await this.withWriterTransaction(scope.tenantKey, async (client) => {
      await this.assertFence(client, scope.tenantKey, page.cycle.cycleId, page.cycle.fence);
      await this.renewLease(client, scope.tenantKey, page.cycle.fence);
      const projectedRows = JSON.stringify(page.projections);
      const sourceLocators = JSON.stringify(page.sourceLocators);
      const sourceUpdatedAt = maxSourceUpdatedAt({
        projections: page.projections,
        pageSourceUpdatedAt: page.sourceUpdatedAt
      });
      const inserted = await client.query<{ page_digest: string }>(
        `INSERT INTO analytics.tp_ingest_projection (
           tenant_key, source_system, sync_cycle_row_id, resource, page_number, page_digest,
           page_cursor_hmac, projection_count, projected_rows, source_locators,
           source_updated_at, observed_at, mapping_version
         ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, clock_timestamp(), $11)
         ON CONFLICT (tenant_key, sync_cycle_row_id, resource, page_number) DO NOTHING
         RETURNING page_digest`,
        [
          scope.tenantKey,
          page.cycle.cycleId,
          page.resource,
          page.pageNumber,
          page.pageDigest,
          page.pageCursorHmac ?? null,
          page.projections.length,
          projectedRows,
          sourceLocators,
          sourceUpdatedAt,
          scope.mappingVersion
        ]
      );

      if (inserted.rows.length === 0) {
        const existing = await client.query<{ page_digest: string }>(
          `SELECT page_digest
           FROM analytics.tp_ingest_projection
           WHERE tenant_key = $1 AND sync_cycle_row_id = $2 AND resource = $3 AND page_number = $4
           FOR UPDATE`,
          [scope.tenantKey, page.cycle.cycleId, page.resource, page.pageNumber]
        );
        const existingDigest = existing.rows[0]?.page_digest;
        if (existingDigest === undefined) {
          throw new AnalyticsStoreError(
            "PAGE_STAGE_RACE",
            "A staged TicketPAY page could not be re-read after a concurrent write."
          );
        }
        if (existingDigest !== page.pageDigest) throw new AnalyticsPageConflictError();
        // Exact retries are intentionally no-ops: they do not change run counts,
        // cursor candidates or cycle state.
        return;
      }

      const eventSourceId = eventSourceIdForCursor(page.resource, page.projections);
      const eventRowId =
        eventSourceId === null
          ? null
          : await this.findRowId(
              client,
              scope.tenantKey,
              "tp_event_dim",
              "source_id",
              eventSourceId
            );
      await this.recordRunningPage(client, {
        tenantKey: scope.tenantKey,
        cycleId: page.cycle.cycleId,
        resource: page.resource,
        eventRowId,
        projectionCount: page.projections.length,
        startedAt: page.cycle.startedAt,
        mappingVersion: scope.mappingVersion
      });
    });
  }

  async publishCycle(input: AnalyticsCyclePublication): Promise<SyncCycle> {
    const scope = analyticsScopeSchema.parse(input.scope);
    if (!uuidPattern.test(input.cycleId))
      throw new AnalyticsProjectionError("Invalid sync cycle identifier.");
    if (!Number.isInteger(input.fence) || input.fence < 0)
      throw new AnalyticsProjectionError("Invalid sync fence.");
    const publishedAt = requiredIso(input.publishedAt);

    return this.withWriterTransaction(scope.tenantKey, async (client) => {
      await this.assertFence(client, scope.tenantKey, input.cycleId, input.fence);
      const staged = await client.query<{
        resource: AnalyticsResource;
        projected_rows: unknown;
        source_locators: unknown;
        mapping_version: number;
        source_updated_at: unknown;
      }>(
        `SELECT resource, projected_rows, source_locators, mapping_version, source_updated_at
         FROM analytics.tp_ingest_projection
         WHERE tenant_key = $1 AND sync_cycle_row_id = $2
         ORDER BY CASE resource
           WHEN 'shops' THEN 1 WHEN 'events' THEN 2 WHEN 'products' THEN 3 WHEN 'campaigns' THEN 4
           WHEN 'campaign_metrics' THEN 5 WHEN 'orders' THEN 6 WHEN 'transactions' THEN 7 WHEN 'tickets' THEN 8
           WHEN 'cancellations' THEN 9 WHEN 'visitors' THEN 10 WHEN 'vouchers' THEN 11 WHEN 'donations' THEN 12
           WHEN 'fees' THEN 13 ELSE 99 END, page_number, row_id
         FOR UPDATE`,
        [scope.tenantKey, input.cycleId]
      );
      for (const stage of staged.rows) {
        const resource = analyticsResourceSchema.parse(stage.resource);
        if (disabledResources.has(resource)) throw new AnalyticsResourceDisabledError();
        const projections = this.decodeStagedProjections(resource, stage.projected_rows);
        const sourceLocators = this.decodeStagedSourceLocators(
          resource,
          stage.source_locators,
          projections
        );
        for (const projection of projections)
          await this.persistProjection(client, {
            tenantKey: scope.tenantKey,
            resource,
            projection,
            mappingVersion: stage.mapping_version,
            cycleId: input.cycleId,
            publishedAt
          });
        for (const locator of sourceLocators)
          await upsertSourceLocator(client, scope.tenantKey, locator);
      }

      await client.query(
        `UPDATE analytics.tp_sync_run
         SET status = 'succeeded', finished_at = $3, observed_at = clock_timestamp()
         WHERE tenant_key = $1 AND sync_cycle_row_id = $2 AND status = 'running'`,
        [scope.tenantKey, input.cycleId, publishedAt]
      );
      const cycle = await client.query<Record<string, unknown>>(
        `UPDATE analytics.tp_sync_cycle
         SET status = 'published', finished_at = $3, published_at = $3, error_code = NULL,
             observed_at = clock_timestamp()
         WHERE tenant_key = $1 AND row_id = $2 AND fence = $4 AND status = 'running'
         RETURNING row_id AS cycle_id, tenant_key, source_system, scope_hash, fence, status,
                   expected_event_count, discovered_event_count, started_at, finished_at, published_at, error_code`,
        [scope.tenantKey, input.cycleId, publishedAt, input.fence]
      );
      const row = cycle.rows[0];
      if (row === undefined) throw new AnalyticsFenceError();
      await this.promoteStagedCursors(client, {
        tenantKey: scope.tenantKey,
        cycleId: input.cycleId,
        stagedRows: staged.rows
      });
      await this.releaseLease(client, scope.tenantKey, input.fence);
      return toCycle(row);
    });
  }

  async failCycle(input: AnalyticsCycleFailure): Promise<SyncCycle> {
    const scope = analyticsScopeSchema.parse(input.scope);
    if (!uuidPattern.test(input.cycleId))
      throw new AnalyticsProjectionError("Invalid sync cycle identifier.");
    if (!Number.isInteger(input.fence) || input.fence < 0)
      throw new AnalyticsProjectionError("Invalid sync fence.");
    const failedAt = requiredIso(input.failedAt);
    const errorCode = requiredText(input.errorCode, "A terminal sync error code is required.");
    if (errorCode.length > 100)
      throw new AnalyticsProjectionError("The sync error code is too long.");
    const status =
      input.status === undefined ? "failed" : syncCycleFailureStatusSchema.parse(input.status);

    return this.withWriterTransaction(scope.tenantKey, async (client) => {
      await this.assertFence(client, scope.tenantKey, input.cycleId, input.fence);
      await client.query(
        `UPDATE analytics.tp_sync_run
         SET status = $3, finished_at = $4, error_code = $5, observed_at = clock_timestamp()
         WHERE tenant_key = $1 AND sync_cycle_row_id = $2 AND status = 'running'`,
        [scope.tenantKey, input.cycleId, terminalRunStatus(status), failedAt, errorCode]
      );
      const cycle = await client.query<Record<string, unknown>>(
        `UPDATE analytics.tp_sync_cycle
         SET status = $3, finished_at = $4, published_at = NULL, error_code = $5,
             observed_at = clock_timestamp()
         WHERE tenant_key = $1 AND row_id = $2 AND fence = $6 AND status = 'running'
         RETURNING row_id AS cycle_id, tenant_key, source_system, scope_hash, fence, status,
                   expected_event_count, discovered_event_count, started_at, finished_at, published_at, error_code`,
        [scope.tenantKey, input.cycleId, status, failedAt, errorCode, input.fence]
      );
      const row = cycle.rows[0];
      if (row === undefined) throw new AnalyticsFenceError();
      await this.releaseLease(client, scope.tenantKey, input.fence);
      return toCycle(row);
    });
  }

  async getEventOverview(scope: AnalyticsReadScope): Promise<readonly EventOverview[]> {
    const parsed = this.parseReadScope(scope);
    return this.withTenantTransaction(parsed.tenantKey, async (client) => {
      const rows = await client.query<Record<string, unknown>>(
        `SELECT event_row_id, tenant_key, shop_row_id, event_name, event_status, starts_at, ends_at,
                product_count, order_count, ticket_count, cancellation_count, visitor_total,
                observed_at, scope_status, shop_display_name, checked_in_ticket_count,
                data_freshness_at, latest_cycle_status
         FROM analytics.v_ticketpay_event_overview
         ORDER BY starts_at NULLS LAST, event_name, event_row_id`
      );
      return rows.rows.map((row) => this.toEventOverview(row));
    });
  }

  async getFinanceReport(scope: AnalyticsReadScope): Promise<readonly FinanceReconciliation[]> {
    const parsed = this.parseReadScope(scope);
    return this.withTenantTransaction(parsed.tenantKey, async (client) => {
      const rows = await client.query<Record<string, unknown>>(
        `SELECT reconciliation_id, tenant_key, event_row_id, currency_code, period_start, period_end,
                source_amount_cents, reconciled_amount_cents, status, revision, approval_status,
                approved_at, evidence_reference, recorded_at
         FROM analytics.v_ticketpay_finance_report
         ORDER BY period_end DESC, reconciliation_id`
      );
      return rows.rows.map((row) => this.toFinanceReconciliation(row));
    });
  }

  async getSyncHealth(scope: AnalyticsReadScope): Promise<SyncHealth> {
    const parsed = this.parseReadScope(scope);
    return this.withTenantTransaction(parsed.tenantKey, async (client) => {
      const rows = await client.query<Record<string, unknown>>(
        `SELECT tenant_key, source_system, status, scope_status, observed_at, last_published_at,
                active_cycle_id, latest_cycle_status, expected_event_count, discovered_event_count,
                last_error_code
         FROM analytics.v_ticketpay_sync_health
         LIMIT 1`
      );
      const row = rows.rows[0];
      if (row === undefined) throw new AnalyticsReadNotFoundError();
      const lastPublishedAt = optionalIso(row.last_published_at);
      const activeCycleId = optionalUuid(row.active_cycle_id);
      const expectedEventCount = optionalInteger(
        row.expected_event_count,
        "Invalid expected event count."
      );
      const discoveredEventCount = optionalInteger(
        row.discovered_event_count,
        "Invalid discovered event count."
      );
      const lastErrorCode =
        row.last_error_code === null || row.last_error_code === undefined
          ? undefined
          : requiredText(row.last_error_code, "Invalid sync error code.");
      return syncHealthSchema.parse({
        tenantKey: tenantKeySchema.parse(row.tenant_key),
        sourceSystem: analyticsSourceSystemSchema.parse(row.source_system),
        status: row.status,
        scopeStatus: row.scope_status,
        observedAt: requiredIso(row.observed_at),
        ...(lastPublishedAt === undefined ? {} : { lastPublishedAt }),
        ...(activeCycleId === undefined ? {} : { activeCycleId }),
        latestCycleStatus: row.latest_cycle_status,
        ...(expectedEventCount === undefined ? {} : { expectedEventCount }),
        ...(discoveredEventCount === undefined ? {} : { discoveredEventCount }),
        ...(lastErrorCode === undefined ? {} : { lastErrorCode })
      });
    });
  }

  async getPublishedCursor(
    input: AnalyticsCursorLookup
  ): Promise<AnalyticsPublishedCursor | undefined> {
    const lookup = analyticsCursorLookupSchema.parse(input);
    return this.withWriterTransaction(lookup.tenantKey, async (client) => {
      const eventRowId =
        lookup.eventSourceId === undefined
          ? null
          : await this.findRowId(
              client,
              lookup.tenantKey,
              "tp_event_dim",
              "source_id",
              lookup.eventSourceId
            );
      if (lookup.eventSourceId !== undefined && eventRowId === null) return undefined;
      const result = await client.query<Record<string, unknown>>(
        `SELECT cursor.source_updated_at, cycle.published_at
         FROM analytics.tp_sync_cursor cursor
         JOIN analytics.tp_sync_cycle cycle
           ON cycle.tenant_key = cursor.tenant_key
          AND cycle.row_id = cursor.last_published_cycle_row_id
          AND cycle.status = 'published'
         WHERE cursor.tenant_key = $1
           AND cursor.source_system = 'ticketpay'
           AND cursor.resource = $2
           AND cursor.event_row_id IS NOT DISTINCT FROM $3
           AND cursor.source_updated_at IS NOT NULL
         LIMIT 1`,
        [lookup.tenantKey, lookup.resource, eventRowId]
      );
      const row = result.rows[0];
      if (row === undefined) return undefined;
      return analyticsPublishedCursorSchema.parse({
        ...lookup,
        sourceUpdatedAt: requiredIso(row.source_updated_at),
        publishedAt: requiredIso(row.published_at)
      });
    });
  }

  private parseReadScope(scope: AnalyticsReadScope): AnalyticsReadScope {
    return {
      tenantKey: tenantKeySchema.parse(scope.tenantKey),
      sourceSystem: analyticsSourceSystemSchema.parse(scope.sourceSystem)
    };
  }

  private async withTenantTransaction<T>(
    tenantKey: string,
    work: (client: PgClientLike) => Promise<T>,
    requireWriterRole = false
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (requireWriterRole) await client.query("SET LOCAL ROLE analytics_writer");
      await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // A failed connection can already have discarded its transaction.
      }
      throw error;
    } finally {
      client.release?.();
    }
  }

  /**
   * The sync process must be provisioned only with the writer group role. An
   * explicit local role switch prevents an accidentally supplied migration-owner
   * connection from silently using its broader privileges.
   */
  private async withWriterTransaction<T>(
    tenantKey: string,
    work: (client: PgClientLike) => Promise<T>
  ): Promise<T> {
    return this.withTenantTransaction(tenantKey, work, true);
  }

  /**
   * A newly acquired fence proves every lower-fenced running cycle has lost
   * ownership. Terminalize that work in the same transaction before exposing
   * the new cycle, so its redacted staging rows become retention-eligible and
   * its run ledger cannot remain permanently running.
   */
  private async supersedeStaleRunningWork(
    client: PgClientLike,
    tenantKey: string,
    fence: number
  ): Promise<void> {
    await client.query(
      `WITH superseded_cycles AS (
         UPDATE analytics.tp_sync_cycle
         SET status = 'superseded',
             finished_at = clock_timestamp(),
             published_at = NULL,
             error_code = 'lease_fence_superseded',
             observed_at = clock_timestamp()
         WHERE tenant_key = $1
           AND source_system = 'ticketpay'
           AND status = 'running'
           AND fence < $2
         RETURNING row_id
       )
       UPDATE analytics.tp_sync_run AS run
       SET status = 'failed',
           finished_at = clock_timestamp(),
           error_code = 'lease_fence_superseded',
           observed_at = clock_timestamp()
       FROM superseded_cycles
       WHERE run.tenant_key = $1
         AND run.source_system = 'ticketpay'
         AND run.sync_cycle_row_id = superseded_cycles.row_id
         AND run.status = 'running'`,
      [tenantKey, fence]
    );
  }

  private async assertFence(
    client: PgClientLike,
    tenantKey: string,
    cycleId: string,
    fence: number
  ): Promise<void> {
    const result = await client.query(
      `SELECT 1 AS ok
       FROM analytics.tp_sync_cycle cycle
       JOIN analytics.tp_sync_lease lease
         ON lease.tenant_key = cycle.tenant_key
        AND lease.source_system = cycle.source_system
        AND lease.fence = cycle.fence
        AND lease.holder_id = cycle.holder_id
       WHERE cycle.tenant_key = $1
         AND cycle.row_id = $2
         AND cycle.fence = $3
         AND cycle.status = 'running'
         AND lease.released_at IS NULL
         AND lease.leased_until > clock_timestamp()
       FOR UPDATE OF cycle, lease`,
      [tenantKey, cycleId, fence]
    );
    if (result.rows.length !== 1) throw new AnalyticsFenceError();
  }

  private async releaseLease(
    client: PgClientLike,
    tenantKey: string,
    fence: number
  ): Promise<void> {
    const result = await client.query(
      `UPDATE analytics.tp_sync_lease AS lease
       SET leased_until = release_state.released_at,
           released_at = release_state.released_at,
           observed_at = release_state.released_at
       FROM (SELECT clock_timestamp() AS released_at) AS release_state
       WHERE lease.tenant_key = $1
         AND lease.source_system = 'ticketpay'
         AND lease.fence = $2
         AND lease.released_at IS NULL`,
      [tenantKey, fence]
    );
    if (result.rowCount !== undefined && result.rowCount !== null && result.rowCount !== 1)
      throw new AnalyticsFenceError();
  }

  /** Each durable page advances the lease while holding the same fenced row lock. */
  private async renewLease(client: PgClientLike, tenantKey: string, fence: number): Promise<void> {
    const result = await client.query(
      `UPDATE analytics.tp_sync_lease
       SET renewed_at = clock_timestamp(),
           leased_until = clock_timestamp() + ($3::bigint * interval '1 millisecond'),
           released_at = NULL,
           observed_at = clock_timestamp()
       WHERE tenant_key = $1 AND source_system = 'ticketpay' AND fence = $2`,
      [tenantKey, fence, this.leaseDurationMs]
    );
    if (result.rowCount !== undefined && result.rowCount !== null && result.rowCount !== 1)
      throw new AnalyticsFenceError();
  }

  private async findRowId(
    client: PgClientLike,
    tenantKey: string,
    table: "tp_shop_dim" | "tp_event_dim" | "tp_campaign_dim" | "tp_order_fact",
    column: "source_id" | "source_hmac",
    sourceKey: string | null
  ): Promise<string | null> {
    if (sourceKey === null) return null;
    const target = `${table}:${column}`;
    const allowed = new Set([
      "tp_shop_dim:source_id",
      "tp_event_dim:source_id",
      "tp_campaign_dim:source_id",
      "tp_order_fact:source_hmac"
    ]);
    if (!allowed.has(target))
      throw new AnalyticsStoreError(
        "LOOKUP_DENIED",
        "The requested foreign key lookup is not allowed."
      );
    const rows = await client.query<{ row_id: string }>(
      `SELECT row_id FROM analytics.${table}
       WHERE tenant_key = $1 AND source_system = 'ticketpay' AND ${column} = $2
       LIMIT 1`,
      [tenantKey, sourceKey]
    );
    return rows.rows[0]?.row_id ?? null;
  }

  /**
   * Promotes staged source-watermark candidates only after the cycle itself is
   * marked published. The enclosing transaction makes either both durable or
   * neither durable; failed/lost cycles therefore never advance a watermark.
   */
  private async promoteStagedCursors(
    client: PgClientLike,
    input: {
      readonly tenantKey: string;
      readonly cycleId: string;
      readonly stagedRows: readonly {
        resource: AnalyticsResource;
        projected_rows: unknown;
        mapping_version: number;
        source_updated_at: unknown;
      }[];
    }
  ): Promise<void> {
    const candidates = new Map<
      string,
      {
        readonly resource: AnalyticsResource;
        readonly eventSourceId: string | null;
        sourceUpdatedAt: string;
        mappingVersion: number;
      }
    >();
    for (const stage of input.stagedRows) {
      const sourceUpdatedAt = optionalIso(stage.source_updated_at);
      if (sourceUpdatedAt === undefined) continue;
      const resource = analyticsResourceSchema.parse(stage.resource);
      const projections = this.decodeStagedProjections(resource, stage.projected_rows);
      const eventSourceId = eventSourceIdForCursor(resource, projections);
      const key = `${resource}\u0000${eventSourceId ?? ""}`;
      const existing = candidates.get(key);
      if (
        existing === undefined ||
        Date.parse(sourceUpdatedAt) > Date.parse(existing.sourceUpdatedAt)
      ) {
        candidates.set(key, {
          resource,
          eventSourceId,
          sourceUpdatedAt,
          mappingVersion: stage.mapping_version
        });
      }
    }

    for (const candidate of candidates.values()) {
      const eventRowId =
        candidate.eventSourceId === null
          ? null
          : await this.findRowId(
              client,
              input.tenantKey,
              "tp_event_dim",
              "source_id",
              candidate.eventSourceId
            );
      if (candidate.eventSourceId !== null && eventRowId === null)
        throw new AnalyticsProjectionError(
          "A resource watermark cannot be published before its TicketPAY event parent is resolved."
        );
      await client.query(
        `INSERT INTO analytics.tp_sync_cursor (
           tenant_key, source_system, resource, event_row_id, cursor_updated_at, source_updated_at,
           observed_at, mapping_version, last_published_cycle_row_id
         ) VALUES ($1, 'ticketpay', $2, $3, clock_timestamp(), $4, clock_timestamp(), $5, $6)
         ON CONFLICT (tenant_key, source_system, resource, event_row_id) DO UPDATE SET
           cursor_updated_at = clock_timestamp(),
           source_updated_at = CASE
             WHEN analytics.tp_sync_cursor.source_updated_at IS NULL
               OR EXCLUDED.source_updated_at > analytics.tp_sync_cursor.source_updated_at
             THEN EXCLUDED.source_updated_at
             ELSE analytics.tp_sync_cursor.source_updated_at
           END,
           observed_at = EXCLUDED.observed_at,
           mapping_version = EXCLUDED.mapping_version,
           last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
        [
          input.tenantKey,
          candidate.resource,
          eventRowId,
          candidate.sourceUpdatedAt,
          candidate.mappingVersion,
          input.cycleId
        ]
      );
    }
  }

  private async recordRunningPage(
    client: PgClientLike,
    input: {
      readonly tenantKey: string;
      readonly cycleId: string;
      readonly resource: AnalyticsResource;
      readonly eventRowId: string | null;
      readonly projectionCount: number;
      readonly startedAt: string;
      readonly mappingVersion: number;
    }
  ): Promise<void> {
    const existing = await client.query<{ row_id: string }>(
      `SELECT row_id
       FROM analytics.tp_sync_run
       WHERE tenant_key = $1 AND sync_cycle_row_id = $2 AND resource = $3 AND status = 'running'
       ORDER BY started_at ASC, row_id ASC
       LIMIT 1
       FOR UPDATE`,
      [input.tenantKey, input.cycleId, input.resource]
    );
    const rowId = existing.rows[0]?.row_id;
    if (rowId === undefined) {
      await client.query(
        `INSERT INTO analytics.tp_sync_run (
           tenant_key, source_system, sync_cycle_row_id, event_row_id, resource, status,
           page_count, record_count, started_at, observed_at, mapping_version
         ) VALUES ($1, 'ticketpay', $2, $3, $4, 'running', 1, $5, $6, clock_timestamp(), $7)`,
        [
          input.tenantKey,
          input.cycleId,
          input.eventRowId,
          input.resource,
          input.projectionCount,
          input.startedAt,
          input.mappingVersion
        ]
      );
      return;
    }
    await client.query(
      `UPDATE analytics.tp_sync_run
       SET page_count = page_count + 1,
           record_count = record_count + $3,
           observed_at = clock_timestamp()
       WHERE tenant_key = $1 AND row_id = $2`,
      [input.tenantKey, rowId, input.projectionCount]
    );
  }

  private decodeStagedProjections(
    resource: AnalyticsResource,
    value: unknown
  ): readonly AnalyticsProjection[] {
    const parsed = typeof value === "string" ? this.parseJson(value) : value;
    if (!Array.isArray(parsed))
      throw new AnalyticsProjectionError("Staged projections are corrupt.");
    return parsed.map((projection) => {
      const candidate = projection as AnalyticsProjection;
      const validated = analyticsPageWriteSchema.shape.projections.element.safeParse(candidate);
      if (!validated.success) throw new AnalyticsProjectionError("Staged projections are corrupt.");
      return sanitizeProjection(resource, validated.data);
    });
  }

  /**
   * Locators are stored alongside a page as encrypted envelopes only. Decode
   * and revalidate them before promotion so a corrupted staging row cannot
   * attach a target to a different resource or fact.
   */
  private decodeStagedSourceLocators(
    resource: AnalyticsResource,
    value: unknown,
    projections: readonly AnalyticsProjection[]
  ): readonly AnalyticsSecureSourceLocator[] {
    const parsed = typeof value === "string" ? this.parseJson(value) : value;
    if (!Array.isArray(parsed))
      throw new AnalyticsProjectionError("Staged source locators are corrupt.");
    const projectionKeys = new Set(projections.map((projection) => projection.sourceKey));
    return parsed.map((locator) => {
      let validated: AnalyticsSecureSourceLocator;
      try {
        validated = parseAnalyticsSecureSourceLocator(locator);
      } catch {
        throw new AnalyticsProjectionError("Staged source locators are corrupt.");
      }
      if (validated.resource !== resource)
        throw new AnalyticsProjectionError("Staged source locators are corrupt.");
      if (!projectionKeys.has(validated.subjectHmac))
        throw new AnalyticsProjectionError("Staged source locator target is corrupt.");
      return validated;
    });
  }

  private parseJson(value: string): unknown {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      throw new AnalyticsProjectionError("Staged projections are corrupt.");
    }
  }

  private async persistProjection(
    client: PgClientLike,
    input: {
      readonly tenantKey: string;
      readonly resource: AnalyticsResource;
      readonly projection: AnalyticsProjection;
      readonly mappingVersion: number;
      readonly cycleId: string;
      readonly publishedAt: string;
    }
  ): Promise<void> {
    const fields = input.projection.fields;
    const sourceCreatedAt = sourceTimestamp(fields, "sourceCreatedAt");
    const sourceUpdatedAt = sourceTimestamp(fields, "sourceUpdatedAt");
    const observedAt = observedTimestamp(fields, input.publishedAt);
    const eventRowId = await this.findRowId(
      client,
      input.tenantKey,
      "tp_event_dim",
      "source_id",
      textField(fields, "eventSourceId")
    );
    const shopRowId = await this.findRowId(
      client,
      input.tenantKey,
      "tp_shop_dim",
      "source_id",
      textField(fields, "shopSourceId")
    );
    const orderRowId = await this.findRowId(
      client,
      input.tenantKey,
      "tp_order_fact",
      "source_hmac",
      textField(fields, "orderHmac")
    );

    switch (input.resource) {
      case "shops":
        await client.query(
          `INSERT INTO analytics.tp_shop_dim (
             tenant_key, source_system, source_id, display_name, title_de, title_en, city, country_code, postal_code,
             source_created_at, source_updated_at, observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (tenant_key, source_system, source_id) DO UPDATE SET
             display_name = EXCLUDED.display_name, title_de = EXCLUDED.title_de, title_en = EXCLUDED.title_en,
             city = EXCLUDED.city, country_code = EXCLUDED.country_code, postal_code = EXCLUDED.postal_code,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_shop_dim.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_shop_dim.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            firstTextField(fields, "displayName", "name", "nameDe", "nameEn", "title") ??
              `TicketPAY shop ${input.projection.sourceKey}`,
            textField(fields, "nameDe") ?? textField(fields, "title"),
            textField(fields, "nameEn"),
            textField(fields, "city"),
            textField(fields, "countryCode"),
            textField(fields, "postalCode"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "events":
        await client.query(
          `INSERT INTO analytics.tp_event_dim (
             tenant_key, source_system, source_id, shop_row_id, name_de, name_en, status, starts_at, ends_at,
             venue_name, venue_address, homepage_url, logo_url, source_created_at, source_updated_at,
             observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
           ON CONFLICT (tenant_key, source_system, source_id) DO UPDATE SET
             shop_row_id = EXCLUDED.shop_row_id, name_de = EXCLUDED.name_de, name_en = EXCLUDED.name_en,
             status = EXCLUDED.status, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
             venue_name = EXCLUDED.venue_name, venue_address = EXCLUDED.venue_address,
             homepage_url = EXCLUDED.homepage_url, logo_url = EXCLUDED.logo_url,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_event_dim.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_event_dim.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            shopRowId,
            textField(fields, "nameDe"),
            textField(fields, "nameEn"),
            textField(fields, "status"),
            textField(fields, "startsAt"),
            textField(fields, "endsAt"),
            firstTextField(fields, "venueName", "locationName"),
            firstTextField(fields, "venueAddress", "locationAddress"),
            firstTextField(fields, "homepageUrl", "homepage"),
            textField(fields, "logoUrl"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "products":
        await client.query(
          `INSERT INTO analytics.tp_product_dim (
             tenant_key, source_system, source_id, event_row_id, shop_row_id, name_de, name_en, product_type, status,
             article_group_source_id, article_group_name, article_variant_source_id, article_variant_name,
             list_amount_cents, pos_amount_cents, customer_fee_cents, webmaster_fee_cents, vat_basis_points,
             sales_start_at, sales_end_at, valid_from_at, valid_until_at, source_created_at, source_updated_at,
             observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)
           ON CONFLICT (tenant_key, source_system, source_id) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id, name_de = EXCLUDED.name_de,
             name_en = EXCLUDED.name_en, product_type = EXCLUDED.product_type, status = EXCLUDED.status,
             article_group_source_id = EXCLUDED.article_group_source_id, article_group_name = EXCLUDED.article_group_name,
             article_variant_source_id = EXCLUDED.article_variant_source_id, article_variant_name = EXCLUDED.article_variant_name,
             list_amount_cents = EXCLUDED.list_amount_cents, pos_amount_cents = EXCLUDED.pos_amount_cents,
             customer_fee_cents = EXCLUDED.customer_fee_cents, webmaster_fee_cents = EXCLUDED.webmaster_fee_cents,
             vat_basis_points = EXCLUDED.vat_basis_points, sales_start_at = EXCLUDED.sales_start_at,
             sales_end_at = EXCLUDED.sales_end_at, valid_from_at = EXCLUDED.valid_from_at, valid_until_at = EXCLUDED.valid_until_at,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_product_dim.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_product_dim.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            textField(fields, "nameDe"),
            textField(fields, "nameEn"),
            textField(fields, "productType"),
            textField(fields, "status"),
            textField(fields, "articleGroupSourceId"),
            textField(fields, "articleGroupName"),
            textField(fields, "articleVariantSourceId"),
            textField(fields, "articleVariantName"),
            numberField(fields, "listedAmountCents"),
            numberField(fields, "posAmountCents"),
            firstNumberField(fields, "customerFeeCents", "customerFeesCents"),
            firstNumberField(fields, "webmasterFeeCents", "webmasterFeesCents"),
            this.vatBasisPoints(fields),
            textField(fields, "salesStart"),
            textField(fields, "salesEnd"),
            textField(fields, "validFrom"),
            textField(fields, "validUntil"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "campaigns":
        await client.query(
          `INSERT INTO analytics.tp_campaign_dim (
             tenant_key, source_system, source_id, event_row_id, name, description, campaign_link,
             source_created_at, source_updated_at, observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (tenant_key, source_system, source_id) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, name = EXCLUDED.name, description = EXCLUDED.description,
             campaign_link = EXCLUDED.campaign_link,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_campaign_dim.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_campaign_dim.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            firstTextField(fields, "name", "nameDe", "nameEn") ??
              `TicketPAY campaign ${input.projection.sourceKey}`,
            textField(fields, "description"),
            textField(fields, "campaignLink"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "campaign_metrics": {
        const campaignRowId = await this.findRowId(
          client,
          input.tenantKey,
          "tp_campaign_dim",
          "source_id",
          textField(fields, "campaignSourceId") ?? input.projection.sourceKey
        );
        await client.query(
          `INSERT INTO analytics.tp_campaign_metric_snapshot (
             tenant_key, source_system, source_id, campaign_row_id, clicks, sales, conversion_rate,
             average_cart_cents, currency_code, source_updated_at, observed_at, mapping_version,
             last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (tenant_key, source_system, source_id, observed_at) DO UPDATE SET
             campaign_row_id = EXCLUDED.campaign_row_id, clicks = EXCLUDED.clicks, sales = EXCLUDED.sales,
             conversion_rate = EXCLUDED.conversion_rate, average_cart_cents = EXCLUDED.average_cart_cents,
             currency_code = EXCLUDED.currency_code, source_updated_at = EXCLUDED.source_updated_at,
             mapping_version = EXCLUDED.mapping_version, last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            campaignRowId,
            numberField(fields, "clicks"),
            numberField(fields, "sales"),
            numberField(fields, "conversionRate"),
            numberField(fields, "averageCartCents"),
            textField(fields, "currency"),
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      }
      case "orders":
        await client.query(
          `INSERT INTO analytics.tp_order_fact (
             tenant_key, source_system, source_hmac, event_row_id, shop_row_id, status, paid, channel,
             amount_cents, currency_code, source_created_at, source_updated_at, observed_at,
             mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id, status = EXCLUDED.status,
             paid = EXCLUDED.paid, channel = EXCLUDED.channel, amount_cents = EXCLUDED.amount_cents,
             currency_code = EXCLUDED.currency_code,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_order_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_order_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            textField(fields, "status"),
            booleanField(fields, "paid"),
            textField(fields, "channel"),
            numberField(fields, "amountCents"),
            textField(fields, "currency"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "transactions":
        await client.query(
          `INSERT INTO analytics.tp_transaction_fact (
             tenant_key, source_system, source_hmac, event_row_id, shop_row_id, order_row_id,
             amount_source, currency_code, payment_handle_category, channel, transaction_type,
             payout_state, payout_flag, country_code, source_created_at, source_updated_at,
             observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id, order_row_id = EXCLUDED.order_row_id,
             amount_source = EXCLUDED.amount_source, currency_code = EXCLUDED.currency_code,
             payment_handle_category = EXCLUDED.payment_handle_category, channel = EXCLUDED.channel,
             transaction_type = EXCLUDED.transaction_type, payout_state = EXCLUDED.payout_state,
             payout_flag = EXCLUDED.payout_flag, country_code = EXCLUDED.country_code,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_transaction_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_transaction_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            orderRowId,
            textField(fields, "sourceAmount"),
            textField(fields, "currency"),
            textField(fields, "paymentHandleCategory"),
            textField(fields, "channel"),
            textField(fields, "transactionType"),
            textField(fields, "payoutState"),
            booleanField(fields, "payoutFlag"),
            textField(fields, "countryCode"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "tickets":
        await client.query(
          `INSERT INTO analytics.tp_ticket_fact (
             tenant_key, source_system, source_hmac, event_row_id, order_row_id, product_source_ref,
             status, paid, valid_from_at, valid_until_at, checked_in_at, checked_out_at, ticket_type,
             source_item_type, price_cents, source_created_at, source_updated_at, observed_at,
             mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, order_row_id = EXCLUDED.order_row_id,
             product_source_ref = EXCLUDED.product_source_ref, status = EXCLUDED.status, paid = EXCLUDED.paid,
             valid_from_at = EXCLUDED.valid_from_at, valid_until_at = EXCLUDED.valid_until_at,
             checked_in_at = EXCLUDED.checked_in_at, checked_out_at = EXCLUDED.checked_out_at,
             ticket_type = EXCLUDED.ticket_type, source_item_type = EXCLUDED.source_item_type,
             price_cents = EXCLUDED.price_cents,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_ticket_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_ticket_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            orderRowId,
            textField(fields, "productSourceRef"),
            textField(fields, "status"),
            booleanField(fields, "paid"),
            textField(fields, "validFrom"),
            textField(fields, "validUntil"),
            textField(fields, "checkedInAt"),
            textField(fields, "checkedOutAt"),
            textField(fields, "ticketType"),
            textField(fields, "sourceItemType"),
            numberField(fields, "priceCents"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "cancellations":
        await client.query(
          `INSERT INTO analytics.tp_cancellation_fact (
             tenant_key, source_system, source_hmac, event_row_id, related_source_hmac, related_type,
             action, cancellation_type, source_created_at, source_updated_at, observed_at,
             mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, related_source_hmac = EXCLUDED.related_source_hmac,
             related_type = EXCLUDED.related_type, action = EXCLUDED.action,
             cancellation_type = EXCLUDED.cancellation_type,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_cancellation_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_cancellation_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            textField(fields, "relatedSourceHmac"),
            textField(fields, "relatedType"),
            textField(fields, "action"),
            textField(fields, "cancellationType"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "visitors":
        await client.query(
          `INSERT INTO analytics.tp_visitor_snapshot (
             tenant_key, source_system, source_id, event_row_id, today_count, yesterday_count,
             trailing_7_day_count, trailing_30_day_count, trailing_90_day_count, total_count,
             source_updated_at, observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (tenant_key, source_system, source_id, observed_at) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, today_count = EXCLUDED.today_count,
             yesterday_count = EXCLUDED.yesterday_count, trailing_7_day_count = EXCLUDED.trailing_7_day_count,
             trailing_30_day_count = EXCLUDED.trailing_30_day_count, trailing_90_day_count = EXCLUDED.trailing_90_day_count,
             total_count = EXCLUDED.total_count, source_updated_at = EXCLUDED.source_updated_at,
             mapping_version = EXCLUDED.mapping_version, last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            numberField(fields, "todayCount"),
            numberField(fields, "yesterdayCount"),
            numberField(fields, "trailing7DayCount"),
            numberField(fields, "trailing30DayCount"),
            numberField(fields, "trailing90DayCount"),
            numberField(fields, "totalCount"),
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "vouchers":
        await client.query(
          `INSERT INTO analytics.tp_voucher_snapshot (
             tenant_key, source_system, snapshot_key, event_row_id, shop_row_id, voucher_status,
             validity_day, voucher_count, balance_cents, refunded_cents, currency_code, source_updated_at,
             observed_at, mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (tenant_key, source_system, snapshot_key, observed_at) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id,
             voucher_status = EXCLUDED.voucher_status, validity_day = EXCLUDED.validity_day,
             voucher_count = EXCLUDED.voucher_count, balance_cents = EXCLUDED.balance_cents,
             refunded_cents = EXCLUDED.refunded_cents, currency_code = EXCLUDED.currency_code,
             source_updated_at = EXCLUDED.source_updated_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            textField(fields, "voucherStatus"),
            textField(fields, "validityDay"),
            numberField(fields, "voucherCount") ?? 0,
            numberField(fields, "balanceCents"),
            numberField(fields, "refundedCents"),
            textField(fields, "currency"),
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "donations":
        await client.query(
          `INSERT INTO analytics.tp_donation_fact (
             tenant_key, source_system, source_hmac, event_row_id, shop_row_id, order_row_id,
             status, amount_source, currency_code, source_created_at, source_updated_at, observed_at,
             mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id,
             order_row_id = EXCLUDED.order_row_id, status = EXCLUDED.status, amount_source = EXCLUDED.amount_source,
             currency_code = EXCLUDED.currency_code,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_donation_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_donation_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            orderRowId,
            textField(fields, "status"),
            textField(fields, "sourceAmount"),
            textField(fields, "currency"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "fees":
        await client.query(
          `INSERT INTO analytics.tp_fee_fact (
             tenant_key, source_system, source_hmac, event_row_id, shop_row_id, order_row_id,
             fee_name, fee_type, amount_source, rate, quantity, volume_amount_source, currency_code,
             payout_flag, payout_state, source_created_at, source_updated_at, observed_at,
             mapping_version, last_published_cycle_row_id
           ) VALUES ($1, 'ticketpay', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
           ON CONFLICT (tenant_key, source_system, source_hmac) DO UPDATE SET
             event_row_id = EXCLUDED.event_row_id, shop_row_id = EXCLUDED.shop_row_id,
             order_row_id = EXCLUDED.order_row_id, fee_name = EXCLUDED.fee_name, fee_type = EXCLUDED.fee_type,
             amount_source = EXCLUDED.amount_source, rate = EXCLUDED.rate, quantity = EXCLUDED.quantity,
             volume_amount_source = EXCLUDED.volume_amount_source, currency_code = EXCLUDED.currency_code,
             payout_flag = EXCLUDED.payout_flag, payout_state = EXCLUDED.payout_state,
             source_created_at = COALESCE(EXCLUDED.source_created_at, analytics.tp_fee_fact.source_created_at),
             source_updated_at = COALESCE(EXCLUDED.source_updated_at, analytics.tp_fee_fact.source_updated_at),
             observed_at = EXCLUDED.observed_at, mapping_version = EXCLUDED.mapping_version,
             last_published_cycle_row_id = EXCLUDED.last_published_cycle_row_id`,
          [
            input.tenantKey,
            input.projection.sourceKey,
            eventRowId,
            shopRowId,
            orderRowId,
            textField(fields, "feeName"),
            textField(fields, "feeType"),
            textField(fields, "sourceAmount"),
            textField(fields, "rate"),
            textField(fields, "quantity"),
            textField(fields, "volumeAmount"),
            textField(fields, "currency"),
            booleanField(fields, "payoutFlag"),
            textField(fields, "payoutState"),
            sourceCreatedAt,
            sourceUpdatedAt,
            observedAt,
            input.mappingVersion,
            input.cycleId
          ]
        );
        return;
      case "sold_articles":
      case "employees":
        throw new AnalyticsResourceDisabledError();
    }
  }

  private vatBasisPoints(
    fields: Readonly<Record<string, string | number | boolean | null>>
  ): number | null {
    const explicit = numberField(fields, "vatBasisPoints");
    if (explicit !== null) return explicit;
    const percentage = numberField(fields, "vatPercentage");
    return percentage === null ? null : Math.round(percentage * 100);
  }

  private toEventOverview(row: Record<string, unknown>): EventOverview {
    const shopRowId = optionalUuid(row.shop_row_id);
    const shopDisplayName =
      row.shop_display_name === null || row.shop_display_name === undefined
        ? undefined
        : requiredText(row.shop_display_name, "Invalid shop display name.");
    const startsAt = optionalIso(row.starts_at);
    const endsAt = optionalIso(row.ends_at);
    const visitorTotal =
      row.visitor_total === null || row.visitor_total === undefined
        ? null
        : integer(row.visitor_total, "Invalid visitor total.");
    return eventOverviewSchema.parse({
      eventRowId: requiredText(row.event_row_id, "Invalid event row identifier."),
      tenantKey: tenantKeySchema.parse(row.tenant_key),
      ...(shopRowId === undefined ? {} : { shopRowId }),
      eventName: requiredText(row.event_name, "Invalid event name."),
      ...(row.event_status === null || row.event_status === undefined
        ? {}
        : { eventStatus: requiredText(row.event_status, "Invalid event status.") }),
      ...(startsAt === undefined ? {} : { startsAt }),
      ...(endsAt === undefined ? {} : { endsAt }),
      productCount: integer(row.product_count, "Invalid product count."),
      orderCount: integer(row.order_count, "Invalid order count."),
      ticketCount: integer(row.ticket_count, "Invalid ticket count."),
      checkedInTicketCount: integer(
        row.checked_in_ticket_count,
        "Invalid checked-in ticket count."
      ),
      cancellationCount: integer(row.cancellation_count, "Invalid cancellation count."),
      visitorTotal,
      observedAt: requiredIso(row.observed_at),
      dataFreshnessAt: requiredIso(row.data_freshness_at),
      scopeStatus: row.scope_status,
      latestCycleStatus: row.latest_cycle_status,
      ...(shopDisplayName === undefined ? {} : { shopDisplayName })
    });
  }

  private toFinanceReconciliation(row: Record<string, unknown>): FinanceReconciliation {
    const eventRowId = optionalUuid(row.event_row_id);
    const approvedAt = optionalIso(row.approved_at);
    const evidenceReference =
      row.evidence_reference === null || row.evidence_reference === undefined
        ? undefined
        : requiredText(row.evidence_reference, "Invalid finance evidence reference.");
    return financeReconciliationSchema.parse({
      reconciliationId: requiredText(row.reconciliation_id, "Invalid reconciliation identifier."),
      tenantKey: tenantKeySchema.parse(row.tenant_key),
      ...(eventRowId === undefined ? {} : { eventRowId }),
      currencyCode: requiredText(row.currency_code, "Invalid finance currency."),
      periodStart: requiredText(row.period_start, "Invalid finance period start."),
      periodEnd: requiredText(row.period_end, "Invalid finance period end."),
      sourceAmountCents:
        row.source_amount_cents === null || row.source_amount_cents === undefined
          ? null
          : integer(row.source_amount_cents, "Invalid source amount."),
      reconciledAmountCents:
        row.reconciled_amount_cents === null || row.reconciled_amount_cents === undefined
          ? null
          : integer(row.reconciled_amount_cents, "Invalid reconciled amount."),
      status: row.status,
      revision: integer(row.revision, "Invalid reconciliation revision."),
      approvalStatus: row.approval_status,
      ...(approvedAt === undefined ? {} : { approvedAt }),
      ...(evidenceReference === undefined ? {} : { evidenceReference }),
      recordedAt: requiredIso(row.recorded_at)
    });
  }
}

/**
 * Production factory: creates the node-postgres Pool and the matching Drizzle
 * node-postgres adapter. Store mutations remain fenced raw SQL by design;
 * callers can use `store.drizzle` for schema-safe diagnostics only.
 */
export const createPostgresAnalyticsStore = (
  options: CreatePostgresAnalyticsStoreOptions
): ConnectedPostgresAnalyticsStore => {
  if (options.connectionString.trim() === "")
    throw new AnalyticsProjectionError("A database URL is required.");
  const pgPool = new Pool({ ...options.poolConfig, connectionString: options.connectionString });
  const store = new PostgresAnalyticsStore({
    pool: pgPool,
    drizzleDb: drizzle(pgPool),
    ...(options.leaseDurationMs === undefined ? {} : { leaseDurationMs: options.leaseDurationMs })
  }) as PostgresAnalyticsStore & Partial<ConnectedPostgresAnalyticsStore>;
  Object.defineProperties(store, {
    pgPool: { value: pgPool, enumerable: true, writable: false },
    close: { value: async () => pgPool.end(), enumerable: false, writable: false }
  });
  return store as ConnectedPostgresAnalyticsStore;
};

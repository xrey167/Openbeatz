import { createHash } from "node:crypto";

import {
  analyticsProjectionFieldPolicies,
  analyticsPageWriteSchema,
  analyticsScopeSchema,
  type AnalyticsCursorReader,
  type AnalyticsLiveLocatorResource,
  type AnalyticsProjection,
  type AnalyticsResource,
  type AnalyticsSecureSourceLocator,
  type AnalyticsSourceLocatorCipher,
  type AnalyticsScope,
  type AnalyticsWriter,
  type SyncCycle
} from "@openbeatz/analytics-store";
import { parseWithSchema } from "@openbeatz/integration-core";
import {
  type TicketpayAnalyticsMapper,
  type TicketpayAnalyticsProjection,
  type TicketpayAnalyticsEnabledResource
} from "@openbeatz/ticketpay-to-analytics";
import {
  parseTicketpayCampaign,
  parseTicketpayCancellation,
  parseTicketpayDonation,
  parseTicketpayEvent,
  parseTicketpayFee,
  parseTicketpayOrder,
  parseTicketpayProduct,
  parseTicketpayShop,
  parseTicketpayTicket,
  parseTicketpayTransaction,
  parseTicketpayVisitorSnapshot,
  parseTicketpayVoucher,
  type TicketpayRecord
} from "@openbeatz/ticketpay-client";
import { z } from "zod";

const activeSourceResources = [
  "shops",
  "events",
  "products",
  "campaigns",
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "shop_visitors",
  "vouchers",
  "donations",
  "fees"
] as const satisfies readonly TicketpayAnalyticsEnabledResource[];

const activeStoreResources = [
  "shops",
  "events",
  "products",
  "campaigns",
  "campaign_metrics",
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "visitors",
  "vouchers",
  "donations",
  "fees"
] as const satisfies readonly AnalyticsResource[];

export const analyticsAccountSyncConfigSchema = z
  .object({
    tenantKey: z.string().trim().min(1).max(128),
    holderId: z.string().trim().min(1).max(256),
    pageSize: z.number().int().min(1).max(500),
    maxPagesPerResource: z.number().int().min(1).max(10_000),
    capThreshold: z.number().int().min(1).max(1_000_000).default(10_000),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict();
// Every provider-visible event is a member of the account scope. Discovery is
// rerun for every cycle, so newly visible events are included automatically.
export type AnalyticsAccountSyncConfig = z.output<typeof analyticsAccountSyncConfigSchema>;
export const parseAnalyticsAccountSyncConfig = (input: unknown): AnalyticsAccountSyncConfig =>
  parseWithSchema(analyticsAccountSyncConfigSchema, input, "Analytics account sync configuration");
export const isAnalyticsAccountSyncConfig = (input: unknown): input is AnalyticsAccountSyncConfig =>
  analyticsAccountSyncConfigSchema.safeParse(input).success;

export const analyticsAccountSyncResultSchema = z
  .object({
    tenantKey: z.string().trim().min(1).max(128),
    cycleId: z.string().uuid(),
    status: z.enum(["published", "partial", "cap_suspected"]),
    eventCount: z.number().int().nonnegative(),
    pageCount: z.number().int().nonnegative(),
    projectionCount: z.number().int().nonnegative()
  })
  .strict();
export type AnalyticsAccountSyncResult = z.output<typeof analyticsAccountSyncResultSchema>;
export const parseAnalyticsAccountSyncResult = (input: unknown): AnalyticsAccountSyncResult =>
  parseWithSchema(analyticsAccountSyncResultSchema, input, "Analytics account sync result");
export const isAnalyticsAccountSyncResult = (input: unknown): input is AnalyticsAccountSyncResult =>
  analyticsAccountSyncResultSchema.safeParse(input).success;

export interface TicketpayAnalyticsSourcePage {
  readonly total: number;
  readonly page: number;
  readonly size: number;
  readonly nextPage?: number | undefined;
  /** Opaque source-page state used only inside the current import cycle. */
  readonly nextCursor?: string | undefined;
  /** Maximum source update timestamp represented by this provider page. */
  readonly sourceUpdatedAt?: string | undefined;
  readonly items: readonly TicketpayRecord[];
}

/** Read-only provider boundary used by an account-wide analytics cycle. */
export interface TicketpayAnalyticsAccountSource {
  /** True only when `updatedAfter` is sent to the concrete TicketPAY endpoint. */
  readonly supportsUpdatedAtFilter?: boolean | undefined;
  /** True only when the source consumes and emits `cursor` for a next page. */
  readonly supportsCursorPagination?: boolean | undefined;
  list(input: {
    readonly resource: TicketpayAnalyticsEnabledResource;
    readonly page: number;
    readonly perPage: number;
    readonly eventId?: string | undefined;
    /** Published watermark minus the fixed source-overlap window. */
    readonly updatedAfter?: string | undefined;
    /** Current-cycle opaque page state returned by the previous source page. */
    readonly cursor?: string | undefined;
  }): Promise<TicketpayAnalyticsSourcePage>;
}

type SyncTerminalStatus = "partial" | "cap_suspected";

class SyncTerminal extends Error {
  public constructor(
    public readonly status: SyncTerminalStatus,
    public readonly code:
      | "provider_cap_suspected"
      | "pagination_incomplete"
      | "source_cursor_unsupported"
      | "pagination_cursor_missing"
      | "event_discovery_total_changed"
      | "event_discovery_count_mismatch"
  ) {
    super(code);
    this.name = "SyncTerminal";
  }
}

/** Raised by a source that cannot safely consume its own pagination state. */
export class TicketpayAnalyticsSourceCursorError extends Error {
  public constructor() {
    super("TicketPAY source cursor state is unsupported");
    this.name = "TicketpayAnalyticsSourceCursorError";
  }
}

type StagedResource = {
  readonly resource: AnalyticsResource;
  readonly projections: readonly AnalyticsProjection[];
  readonly sourceLocators: readonly AnalyticsSecureSourceLocator[];
};

const storeResourceForProjection = {
  shop: "shops",
  event: "events",
  product: "products",
  campaign: "campaigns",
  campaign_metric_snapshot: "campaign_metrics",
  order: "orders",
  transaction: "transactions",
  ticket: "tickets",
  cancellation: "cancellations",
  visitor_snapshot: "visitors",
  voucher_snapshot: "vouchers",
  donation: "donations",
  fee: "fees"
} as const satisfies Record<TicketpayAnalyticsProjection["resource"], AnalyticsResource>;

/** Source resources with a derived store projection share the source cursor. */
const cursorResourceForSource = {
  shops: "shops",
  events: "events",
  products: "products",
  campaigns: "campaigns",
  orders: "orders",
  transactions: "transactions",
  tickets: "tickets",
  cancellations: "cancellations",
  shop_visitors: "visitors",
  vouchers: "vouchers",
  donations: "donations",
  fees: "fees"
} as const satisfies Record<TicketpayAnalyticsEnabledResource, AnalyticsResource>;

/** A bounded overlap protects records whose provider update time changes at a page boundary. */
const SOURCE_WATERMARK_OVERLAP_MS = 10 * 60 * 1_000;

const overlapWatermark = (sourceUpdatedAt: string): string =>
  new Date(Date.parse(sourceUpdatedAt) - SOURCE_WATERMARK_OVERLAP_MS).toISOString();

const iso = (now: () => Date): string => now().toISOString();
const digest = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

const canonicalJson = (value: unknown): string => {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  )
    return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  throw new TypeError("Analytics projection contains an unsupported value");
};

const scalar = (value: unknown): value is string | number | boolean | null =>
  value === null ||
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

const sourceKeyFor = (
  projection: TicketpayAnalyticsProjection,
  fields: Record<string, string | number | boolean | null>
): string => {
  if ("sourceId" in projection && projection.sourceId !== undefined) return projection.sourceId;
  if ("sourceHmac" in projection && projection.sourceHmac !== undefined)
    return projection.sourceHmac;
  return digest(
    canonicalJson({
      resource: projection.resource,
      observedAt: projection.observedAt,
      eventSourceId: fields.eventSourceId ?? null,
      shopSourceId: fields.shopSourceId ?? null,
      campaignSourceId: fields.campaignSourceId ?? null,
      fields
    })
  );
};

const scalarFields = (
  projection: TicketpayAnalyticsProjection
): Record<string, string | number | boolean | null> => {
  const omitted = new Set([
    "resource",
    "tenantKey",
    "sourceSystem",
    "mappingVersion",
    "sourceId",
    "sourceHmac"
  ]);
  const fields: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(projection)) {
    if (omitted.has(key) || value === undefined) continue;
    if (!scalar(value)) throw new TypeError(`TicketPAY projection field ${key} is not scalar`);
    fields[key] = value;
  }
  return fields;
};

const asFiniteNumber = (
  value: string | number | boolean | null | undefined
): number | undefined => {
  const candidate =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(candidate) ? candidate : undefined;
};

const copyAlias = (
  fields: Record<string, string | number | boolean | null>,
  target: string,
  ...sources: readonly string[]
): void => {
  if (fields[target] !== undefined) return;
  for (const source of sources) {
    const value = fields[source];
    if (value !== undefined && value !== null) {
      fields[target] = value;
      return;
    }
  }
};

/** Converts strict source projections to the deliberately narrower SQL field vocabulary. */
const canonicalStoreFields = (
  projection: TicketpayAnalyticsProjection
): Record<string, string | number | boolean | null> => {
  const fields = scalarFields(projection);
  switch (projection.resource) {
    case "product":
      copyAlias(fields, "articleGroupName", "articleGroupNameDe", "articleGroupNameEn");
      copyAlias(fields, "articleVariantName", "articleVariantNameDe", "articleVariantNameEn");
      break;
    case "campaign_metric_snapshot": {
      const conversion = asFiniteNumber(fields.conversionRate ?? fields.conversion);
      if (conversion !== undefined) fields.conversionRate = conversion;
      break;
    }
    case "transaction":
      copyAlias(fields, "payoutFlag", "payout");
      if (typeof fields.payoutCompleted === "boolean" && fields.payoutState === undefined)
        fields.payoutState = fields.payoutCompleted ? "completed" : "pending";
      if (
        typeof fields.country === "string" &&
        /^[A-Z]{2}$/.test(fields.country) &&
        fields.countryCode === undefined
      )
        fields.countryCode = fields.country;
      break;
    case "ticket":
      copyAlias(fields, "productSourceRef", "productSourceId");
      break;
    case "visitor_snapshot":
      copyAlias(fields, "todayCount", "today");
      copyAlias(fields, "yesterdayCount", "yesterday");
      copyAlias(fields, "trailing7DayCount", "last7Days");
      copyAlias(fields, "trailing30DayCount", "last30Days");
      copyAlias(fields, "trailing90DayCount", "last90Days");
      copyAlias(fields, "totalCount", "total");
      break;
    case "voucher_snapshot":
      copyAlias(fields, "voucherStatus", "status");
      copyAlias(fields, "validityDay", "validFromDate", "validUntilDate");
      copyAlias(fields, "voucherCount", "count");
      copyAlias(fields, "refundedCents", "refundAmountCents");
      break;
    case "fee":
      copyAlias(fields, "payoutFlag", "payout");
      if (typeof fields.payoutCompleted === "boolean" && fields.payoutState === undefined)
        fields.payoutState = fields.payoutCompleted ? "completed" : "pending";
      break;
    case "shop":
    case "event":
    case "campaign":
    case "order":
    case "cancellation":
    case "donation":
      break;
  }
  const policy = analyticsProjectionFieldPolicies[storeResourceForProjection[projection.resource]];
  return Object.fromEntries(Object.entries(fields).filter(([key]) => policy[key] !== undefined));
};

const toStoreProjection = (projection: TicketpayAnalyticsProjection): AnalyticsProjection => {
  const fields = canonicalStoreFields(projection);
  return { sourceKey: sourceKeyFor(projection, fields), fields };
};

const providerSourceId = (value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized === "" ? undefined : normalized;
};

const hmacSourceKey = /^[a-f0-9]{64}$/;

/**
 * Encrypts a provider locator in memory. Its raw fields never enter an
 * AnalyticsProjection, page digest, page staging JSON, audit event, or log.
 */
const encryptedLocator = (input: {
  readonly tenantKey: string;
  readonly cipher?: AnalyticsSourceLocatorCipher | undefined;
  readonly resource: AnalyticsLiveLocatorResource;
  readonly projection: AnalyticsProjection;
  readonly record: TicketpayRecord;
  readonly eventScopeId?: string | undefined;
}): readonly AnalyticsSecureSourceLocator[] => {
  if (input.cipher === undefined || !hmacSourceKey.test(input.projection.sourceKey)) return [];
  const providerId = providerSourceId(input.record.id);
  const recordEventId = providerSourceId(input.record.event_id);
  if (providerId === undefined) return [];
  if (
    input.eventScopeId !== undefined &&
    recordEventId !== undefined &&
    recordEventId !== input.eventScopeId
  )
    return [];
  const eventSourceId = recordEventId ?? input.eventScopeId;
  if (eventSourceId === undefined) return [];
  return [
    input.cipher.encrypt({
      tenantKey: input.tenantKey,
      resource: input.resource,
      subjectHmac: input.projection.sourceKey,
      plaintext: { providerId, eventSourceId }
    })
  ];
};

const stagedLiveRecord = (input: {
  readonly tenantKey: string;
  readonly cipher?: AnalyticsSourceLocatorCipher | undefined;
  readonly resource: AnalyticsLiveLocatorResource;
  readonly record: TicketpayRecord;
  readonly eventScopeId?: string | undefined;
  readonly storeResource: AnalyticsResource;
  readonly projection: AnalyticsProjection;
}): StagedResource => ({
  resource: input.storeResource,
  projections: [input.projection],
  sourceLocators: encryptedLocator({
    tenantKey: input.tenantKey,
    cipher: input.cipher,
    resource: input.resource,
    projection: input.projection,
    record: input.record,
    ...(input.eventScopeId === undefined ? {} : { eventScopeId: input.eventScopeId })
  })
});

const contextualRecord = (record: TicketpayRecord, eventId: string | undefined): TicketpayRecord =>
  eventId === undefined || record.event_id !== undefined
    ? record
    : { ...record, event_id: eventId };

const stageRecord = (
  resource: TicketpayAnalyticsEnabledResource,
  input: TicketpayRecord,
  mapper: TicketpayAnalyticsMapper,
  eventId: string | undefined,
  live: { readonly tenantKey: string; readonly cipher?: AnalyticsSourceLocatorCipher | undefined }
): readonly StagedResource[] => {
  const recordEventId = providerSourceId(input.event_id);
  if (eventId !== undefined && recordEventId !== undefined && recordEventId !== eventId) return [];
  const record = contextualRecord(input, eventId);
  switch (resource) {
    case "shops":
      return [
        {
          resource: "shops",
          projections: [toStoreProjection(mapper.projectShop(parseTicketpayShop(record)))],
          sourceLocators: []
        }
      ];
    case "events":
      return [
        {
          resource: "events",
          projections: [toStoreProjection(mapper.projectEvent(parseTicketpayEvent(record)))],
          sourceLocators: []
        }
      ];
    case "products":
      return [
        {
          resource: "products",
          projections: [toStoreProjection(mapper.projectProduct(parseTicketpayProduct(record)))],
          sourceLocators: []
        }
      ];
    case "campaigns": {
      const campaign = parseTicketpayCampaign(record);
      return [
        {
          resource: "campaigns",
          projections: [toStoreProjection(mapper.projectCampaign(campaign))],
          sourceLocators: []
        },
        {
          resource: "campaign_metrics",
          projections: [toStoreProjection(mapper.projectCampaignMetric(campaign))],
          sourceLocators: []
        }
      ];
    }
    case "orders":
      return [
        stagedLiveRecord({
          ...live,
          resource: "orders",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "orders",
          projection: toStoreProjection(mapper.projectOrder(parseTicketpayOrder(record)))
        })
      ];
    case "transactions":
      return [
        stagedLiveRecord({
          ...live,
          resource: "transactions",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "transactions",
          projection: toStoreProjection(
            mapper.projectTransaction(parseTicketpayTransaction(record))
          )
        })
      ];
    case "tickets":
      return [
        stagedLiveRecord({
          ...live,
          resource: "tickets",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "tickets",
          projection: toStoreProjection(mapper.projectTicket(parseTicketpayTicket(record)))
        })
      ];
    case "cancellations":
      return [
        stagedLiveRecord({
          ...live,
          resource: "cancellations",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "cancellations",
          projection: toStoreProjection(
            mapper.projectCancellation(parseTicketpayCancellation(record))
          )
        })
      ];
    case "shop_visitors":
      return [
        {
          resource: "visitors",
          projections: [
            toStoreProjection(mapper.projectVisitorSnapshot(parseTicketpayVisitorSnapshot(record)))
          ],
          sourceLocators: []
        }
      ];
    case "vouchers":
      return [
        stagedLiveRecord({
          ...live,
          resource: "vouchers",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "vouchers",
          projection: toStoreProjection(
            mapper.projectVoucherSnapshot(parseTicketpayVoucher(record))
          )
        })
      ];
    case "donations":
      return [
        stagedLiveRecord({
          ...live,
          resource: "donations",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "donations",
          projection: toStoreProjection(mapper.projectDonation(parseTicketpayDonation(record)))
        })
      ];
    case "fees":
      return [
        stagedLiveRecord({
          ...live,
          resource: "fees",
          record,
          ...(eventId === undefined ? {} : { eventScopeId: eventId }),
          storeResource: "fees",
          projection: toStoreProjection(mapper.projectFee(parseTicketpayFee(record)))
        })
      ];
  }
};

const mergeStaged = (records: readonly StagedResource[]): readonly StagedResource[] => {
  const merged = new Map<
    AnalyticsResource,
    { projections: AnalyticsProjection[]; sourceLocators: AnalyticsSecureSourceLocator[] }
  >();
  for (const record of records) {
    const destination = merged.get(record.resource) ?? { projections: [], sourceLocators: [] };
    destination.projections.push(...record.projections);
    destination.sourceLocators.push(...record.sourceLocators);
    merged.set(record.resource, destination);
  }
  return [...merged].map(([resource, values]) => ({ resource, ...values }));
};

const eventId = (record: TicketpayRecord): string | undefined => {
  if (typeof record.id === "number") return String(record.id);
  if (typeof record.id === "string" && record.id.trim() !== "") return record.id;
  return undefined;
};

type EventScopeDiscovery = {
  readonly eventIds: readonly string[];
  /** Provider-declared number of account-visible events from discovery page one. */
  readonly expectedEventCount: number;
  readonly terminal?: SyncTerminal | undefined;
};

type EventSnapshot = EventScopeDiscovery & {
  /** Raw provider pages are safe to stage only after the fenced cycle begins. */
  readonly pages: readonly TicketpayAnalyticsSourcePage[];
};

const nonNegativeSourceTotal = (value: number): number => {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new TypeError("TicketPAY event discovery returned an invalid total.");
  return value;
};

const readEventSnapshot = async (input: {
  readonly source: TicketpayAnalyticsAccountSource;
  readonly pageSize: number;
  readonly maxPages: number;
  readonly capThreshold: number;
}): Promise<EventSnapshot> => {
  const pages: TicketpayAnalyticsSourcePage[] = [];
  const eventIds = new Set<string>();
  let page = 1;
  let cursor: string | undefined;
  let expectedEventCount: number | undefined;
  for (let count = 0; count < input.maxPages; count += 1) {
    const result = await input.source.list({
      resource: "events",
      page,
      perPage: input.pageSize,
      ...(cursor === undefined ? {} : { cursor })
    });
    pages.push(result);
    const total = nonNegativeSourceTotal(result.total);
    if (expectedEventCount === undefined) expectedEventCount = total;
    else if (expectedEventCount !== total)
      return {
        eventIds: [...eventIds].sort(),
        pages,
        expectedEventCount,
        terminal: new SyncTerminal("partial", "event_discovery_total_changed")
      };
    for (const record of result.items) {
      const id = eventId(record);
      if (id !== undefined) eventIds.add(id);
    }
    if (total >= input.capThreshold)
      return {
        eventIds: [...eventIds].sort(),
        pages,
        expectedEventCount,
        terminal: new SyncTerminal("cap_suspected", "provider_cap_suspected")
      };
    if (result.nextPage === undefined) {
      if (result.page * input.pageSize < total)
        return {
          eventIds: [...eventIds].sort(),
          pages,
          expectedEventCount,
          terminal: new SyncTerminal("partial", "pagination_incomplete")
        };
      if (eventIds.size !== expectedEventCount)
        return {
          eventIds: [...eventIds].sort(),
          pages,
          expectedEventCount,
          terminal: new SyncTerminal("partial", "event_discovery_count_mismatch")
        };
      return { eventIds: [...eventIds].sort(), pages, expectedEventCount };
    }
    if (result.nextPage <= page)
      return {
        eventIds: [...eventIds].sort(),
        pages,
        expectedEventCount,
        terminal: new SyncTerminal("partial", "pagination_incomplete")
      };
    if (input.source.supportsCursorPagination === true) {
      if (result.nextCursor === undefined)
        return {
          eventIds: [...eventIds].sort(),
          pages,
          expectedEventCount,
          terminal: new SyncTerminal("partial", "pagination_cursor_missing")
        };
      cursor = result.nextCursor;
    }
    page = result.nextPage;
  }
  return {
    eventIds: [...eventIds].sort(),
    pages,
    expectedEventCount: expectedEventCount ?? 0,
    terminal: new SyncTerminal("partial", "pagination_incomplete")
  };
};

/**
 * Discovers the account scope before a lease but intentionally drops provider
 * payloads. Persisted event projections always come from a later fenced read.
 */
const discoverEventScope = async (input: {
  readonly source: TicketpayAnalyticsAccountSource;
  readonly pageSize: number;
  readonly maxPages: number;
  readonly capThreshold: number;
}): Promise<EventScopeDiscovery> => {
  const snapshot = await readEventSnapshot(input);
  return {
    eventIds: snapshot.eventIds,
    expectedEventCount: snapshot.expectedEventCount,
    ...(snapshot.terminal === undefined ? {} : { terminal: snapshot.terminal })
  };
};

const hasSameEventScope = (
  discovery: EventScopeDiscovery,
  snapshot: EventScopeDiscovery
): boolean =>
  discovery.expectedEventCount === snapshot.expectedEventCount &&
  discovery.eventIds.length === snapshot.eventIds.length &&
  discovery.eventIds.every((eventId, index) => eventId === snapshot.eventIds[index]);

const buildScope = (input: {
  readonly tenantKey: string;
  readonly observedAt: string;
  readonly mappingVersion: number;
}): AnalyticsScope =>
  analyticsScopeSchema.parse({
    tenantKey: input.tenantKey,
    sourceSystem: "ticketpay",
    eventScope: "all_visible_events",
    activeResources: activeStoreResources,
    discoveredAt: input.observedAt,
    scopeHash: digest(
      canonicalJson({
        sourceSystem: "ticketpay",
        eventScope: "all_visible_events",
        activeResources: activeStoreResources,
        mappingVersion: input.mappingVersion
      })
    ),
    mappingVersion: input.mappingVersion
  });

const writeStagedPage = async (input: {
  readonly writer: AnalyticsWriter;
  readonly scope: AnalyticsScope;
  readonly cycle: SyncCycle;
  readonly resource: AnalyticsResource;
  readonly pageNumber: number;
  readonly projections: readonly AnalyticsProjection[];
  readonly sourceLocators: readonly AnalyticsSecureSourceLocator[];
  readonly sourceUpdatedAt?: string | undefined;
  readonly nextCursor?: string | undefined;
}): Promise<void> => {
  const page = analyticsPageWriteSchema.parse({
    scope: input.scope,
    cycle: input.cycle,
    resource: input.resource,
    pageNumber: input.pageNumber,
    pageDigest: digest(canonicalJson(input.projections)),
    ...(input.sourceUpdatedAt === undefined ? {} : { sourceUpdatedAt: input.sourceUpdatedAt }),
    ...(input.nextCursor === undefined ? {} : { pageCursorHmac: digest(input.nextCursor) }),
    projections: input.projections,
    sourceLocators: input.sourceLocators
  });
  await input.writer.writePage(page);
};

/**
 * Discovers every account-visible TicketPAY event, stages its data, and
 * publishes only once every discovered scope finishes.
 */
export const syncTicketpayAnalyticsAccount = async (input: {
  readonly tenantKey: string;
  readonly holderId: string;
  readonly pageSize: number;
  readonly maxPagesPerResource: number;
  readonly mapper: TicketpayAnalyticsMapper;
  readonly writer: AnalyticsWriter;
  /** Optional for compatibility with contract tests; production always supplies the store. */
  readonly cursorReader?: AnalyticsCursorReader | undefined;
  readonly source: TicketpayAnalyticsAccountSource;
  /** Optional until a live-detail key is provisioned; ciphertext is persisted when supplied. */
  readonly sourceLocatorCipher?: AnalyticsSourceLocatorCipher | undefined;
  readonly capThreshold?: number | undefined;
  readonly mappingVersion?: number | undefined;
  readonly now?: () => Date;
}): Promise<AnalyticsAccountSyncResult> => {
  const config = parseAnalyticsAccountSyncConfig({
    tenantKey: input.tenantKey,
    holderId: input.holderId,
    pageSize: input.pageSize,
    maxPagesPerResource: input.maxPagesPerResource,
    ...(input.capThreshold === undefined ? {} : { capThreshold: input.capThreshold }),
    ...(input.mappingVersion === undefined ? {} : { mappingVersion: input.mappingVersion })
  });
  const now = input.now ?? (() => new Date());
  const observedAt = iso(now);
  const scope = buildScope({
    tenantKey: config.tenantKey,
    observedAt,
    mappingVersion: config.mappingVersion
  });
  let discovery: EventScopeDiscovery;
  try {
    discovery = await discoverEventScope({
      source: input.source,
      pageSize: config.pageSize,
      maxPages: config.maxPagesPerResource,
      capThreshold: config.capThreshold
    });
  } catch (error) {
    // Do not hold a PostgreSQL lease across remote discovery. Once discovery
    // fails, open only the short terminal cycle needed to make the failure
    // visible; no page or cursor can be written on this path.
    const cycle = await input.writer.beginCycle({
      scope,
      requestedAt: observedAt,
      holderId: config.holderId
    });
    await input.writer.failCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      failedAt: iso(now),
      errorCode: "event_discovery_failed",
      status: "failed"
    });
    throw error;
  }
  const cycle = await input.writer.beginCycle({
    scope,
    requestedAt: observedAt,
    holderId: config.holderId,
    expectedEventCount: discovery.expectedEventCount,
    discoveredEventCount: discovery.eventIds.length
  });
  let eventIds = discovery.eventIds;
  let pageCount = 0;
  let projectionCount = 0;
  const stagedPageNumbers = new Map<AnalyticsResource, number>();

  const stage = async (stageInput: {
    readonly resource: AnalyticsResource;
    readonly projections: readonly AnalyticsProjection[];
    readonly sourceLocators: readonly AnalyticsSecureSourceLocator[];
    readonly sourceUpdatedAt?: string | undefined;
    readonly nextCursor?: string | undefined;
  }): Promise<void> => {
    const { resource, projections } = stageInput;
    const pageNumber = (stagedPageNumbers.get(resource) ?? 0) + 1;
    stagedPageNumbers.set(resource, pageNumber);
    await writeStagedPage({
      writer: input.writer,
      scope,
      cycle,
      resource,
      pageNumber,
      projections,
      sourceLocators: stageInput.sourceLocators,
      ...(stageInput.sourceUpdatedAt === undefined
        ? {}
        : { sourceUpdatedAt: stageInput.sourceUpdatedAt }),
      ...(stageInput.nextCursor === undefined ? {} : { nextCursor: stageInput.nextCursor })
    });
    pageCount += 1;
    projectionCount += projections.length;
  };

  const finishTerminal = async (terminal: SyncTerminal): Promise<AnalyticsAccountSyncResult> => {
    await input.writer.failCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      failedAt: iso(now),
      errorCode: terminal.code,
      status: terminal.status
    });
    return parseAnalyticsAccountSyncResult({
      tenantKey: config.tenantKey,
      cycleId: cycle.cycleId,
      status: terminal.status,
      eventCount: eventIds.length,
      pageCount,
      projectionCount
    });
  };

  if (discovery.terminal !== undefined) return finishTerminal(discovery.terminal);

  const sourceUpdatedAfter = async (
    resource: TicketpayAnalyticsEnabledResource,
    eventSourceId: string | undefined
  ): Promise<string | undefined> => {
    if (input.cursorReader === undefined) return undefined;
    const publishedCursor = await input.cursorReader.getPublishedCursor({
      tenantKey: config.tenantKey,
      sourceSystem: "ticketpay",
      resource: cursorResourceForSource[resource],
      ...(eventSourceId === undefined ? {} : { eventSourceId })
    });
    if (publishedCursor === undefined) return undefined;
    if (input.source.supportsUpdatedAtFilter !== true)
      throw new TicketpayAnalyticsSourceCursorError();
    return overlapWatermark(publishedCursor.sourceUpdatedAt);
  };

  try {
    // A pre-lease discovery is allowed to decide the account scope, but its
    // raw records must never reach persistence. Re-read after acquiring the
    // fenced cycle, and fail closed if the account scope moved meanwhile.
    const eventSnapshot = await readEventSnapshot({
      source: input.source,
      pageSize: config.pageSize,
      maxPages: config.maxPagesPerResource,
      capThreshold: config.capThreshold
    });
    if (eventSnapshot.terminal !== undefined) return finishTerminal(eventSnapshot.terminal);
    if (!hasSameEventScope(discovery, eventSnapshot)) {
      const code =
        discovery.expectedEventCount === eventSnapshot.expectedEventCount
          ? "event_discovery_count_mismatch"
          : "event_discovery_total_changed";
      return finishTerminal(new SyncTerminal("partial", code));
    }
    eventIds = eventSnapshot.eventIds;

    for (const page of eventSnapshot.pages) {
      for (const record of page.items) {
        const sourceId = providerSourceId(record.id);
        if (sourceId === undefined || !eventIds.includes(sourceId)) continue;
        const value = stageRecord("events", record, input.mapper, undefined, {
          tenantKey: config.tenantKey,
          ...(input.sourceLocatorCipher === undefined ? {} : { cipher: input.sourceLocatorCipher })
        })[0];
        if (value === undefined) continue;
        await stage({
          ...value,
          ...(page.sourceUpdatedAt === undefined ? {} : { sourceUpdatedAt: page.sourceUpdatedAt }),
          ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor })
        });
      }
    }

    for (const resource of activeSourceResources) {
      if (resource === "events") continue;
      const scopes = resource === "shops" ? [undefined] : eventIds;
      for (const eventScopeId of scopes) {
        let page = 1;
        let cursor: string | undefined;
        const updatedAfter = await sourceUpdatedAfter(resource, eventScopeId);
        let complete = false;
        for (let count = 0; count < config.maxPagesPerResource; count += 1) {
          const result = await input.source.list({
            resource,
            page,
            perPage: config.pageSize,
            ...(eventScopeId === undefined ? {} : { eventId: eventScopeId }),
            ...(updatedAfter === undefined ? {} : { updatedAfter }),
            ...(cursor === undefined ? {} : { cursor })
          });
          if (result.total >= config.capThreshold)
            return finishTerminal(new SyncTerminal("cap_suspected", "provider_cap_suspected"));
          const records = mergeStaged(
            result.items.flatMap((record) =>
              stageRecord(resource, record, input.mapper, eventScopeId, {
                tenantKey: config.tenantKey,
                ...(input.sourceLocatorCipher === undefined
                  ? {}
                  : { cipher: input.sourceLocatorCipher })
              })
            )
          );
          for (const value of records)
            await stage({
              ...value,
              ...(result.sourceUpdatedAt === undefined
                ? {}
                : { sourceUpdatedAt: result.sourceUpdatedAt }),
              ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor })
            });
          if (result.nextPage === undefined) {
            if (result.page * config.pageSize < result.total)
              return finishTerminal(new SyncTerminal("partial", "pagination_incomplete"));
            complete = true;
            break;
          }
          if (result.nextPage <= page)
            return finishTerminal(new SyncTerminal("partial", "pagination_incomplete"));
          if (input.source.supportsCursorPagination === true) {
            if (result.nextCursor === undefined)
              return finishTerminal(new SyncTerminal("partial", "pagination_cursor_missing"));
            cursor = result.nextCursor;
          }
          page = result.nextPage;
        }
        if (!complete) return finishTerminal(new SyncTerminal("partial", "pagination_incomplete"));
      }
    }
    await input.writer.publishCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      publishedAt: iso(now)
    });
    return parseAnalyticsAccountSyncResult({
      tenantKey: config.tenantKey,
      cycleId: cycle.cycleId,
      status: "published",
      eventCount: eventIds.length,
      pageCount,
      projectionCount
    });
  } catch (error) {
    if (error instanceof TicketpayAnalyticsSourceCursorError)
      return finishTerminal(new SyncTerminal("partial", "source_cursor_unsupported"));
    await input.writer.failCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      failedAt: iso(now),
      errorCode: "sync_failed",
      status: "failed"
    });
    throw error;
  }
};

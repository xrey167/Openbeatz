import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  smallint,
  text,
  timestamp,
  unique,
  uuid
} from "drizzle-orm/pg-core";

/**
 * Typed query metadata for the SQL-first migration in `../migrations`.
 *
 * The migration remains canonical: it additionally owns RLS, PostgreSQL
 * roles, views, deferrable constraints, and database-side validation that
 * Drizzle cannot faithfully generate. This module is deliberately safe for
 * Drizzle selects/joins and schema-aware diagnostics, but it is not a second
 * migration generator.
 */
export const analyticsSchema = pgSchema("analytics");
export const securitySchema = pgSchema("security");

const timestamptz = <TName extends string>(name: TName) =>
  timestamp(name, { mode: "date", withTimezone: true });
const bigintExact = <TName extends string>(name: TName) => bigint(name, { mode: "bigint" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea"
});

export const analyticsResourceValues = [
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
] as const;

export const tpScopePolicy = analyticsSchema.table(
  "tp_scope_policy",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    eventScope: text("event_scope", { enum: ["all_visible_events", "allowlisted_events"] })
      .notNull()
      .default("all_visible_events"),
    scopeHash: text("scope_hash").notNull(),
    activeResources: text("active_resources").array().notNull(),
    discoveredAt: timestamptz("discovered_at").notNull(),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_scope_policy_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_scope_policy_tenant_source_scope_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.scopeHash
    )
  ]
);

export const tpSyncCycle = analyticsSchema.table(
  "tp_sync_cycle",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    scopePolicyRowId: uuid("scope_policy_row_id"),
    scopeHash: text("scope_hash").notNull(),
    fence: bigintExact("fence").notNull(),
    holderId: text("holder_id").notNull(),
    status: text("status", {
      enum: ["running", "published", "failed", "partial", "cap_suspected", "superseded"]
    }).notNull(),
    expectedEventCount: integer("expected_event_count"),
    discoveredEventCount: integer("discovered_event_count"),
    startedAt: timestamptz("started_at").notNull(),
    finishedAt: timestamptz("finished_at"),
    publishedAt: timestamptz("published_at"),
    errorCode: text("error_code"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_cycle_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_cycle_tenant_source_scope_fence_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.scopeHash,
      table.fence
    ),
    foreignKey({
      name: "tp_sync_cycle_scope_policy_tenant_fk",
      columns: [table.tenantKey, table.scopePolicyRowId],
      foreignColumns: [tpScopePolicy.tenantKey, tpScopePolicy.rowId]
    }),
    index("tp_sync_cycle_tenant_status_started_idx").on(
      table.tenantKey,
      table.status,
      table.startedAt.desc()
    )
  ]
);

export const tpSyncLease = analyticsSchema.table(
  "tp_sync_lease",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    holderId: text("holder_id").notNull(),
    fence: bigintExact("fence").notNull(),
    acquiredAt: timestamptz("acquired_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    renewedAt: timestamptz("renewed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    leasedUntil: timestamptz("leased_until").notNull(),
    releasedAt: timestamptz("released_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_lease_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_lease_tenant_source_unique").on(table.tenantKey, table.sourceSystem),
    index("tp_sync_lease_tenant_expiry_idx").on(
      table.tenantKey,
      table.sourceSystem,
      table.leasedUntil
    )
  ]
);

export const tpShopDim = analyticsSchema.table(
  "tp_shop_dim",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    displayName: text("display_name").notNull(),
    titleDe: text("title_de"),
    titleEn: text("title_en"),
    city: text("city"),
    countryCode: text("country_code"),
    postalCode: text("postal_code"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_shop_dim_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_shop_dim_tenant_source_id_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId
    ),
    foreignKey({
      name: "tp_shop_dim_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpEventDim = analyticsSchema.table(
  "tp_event_dim",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    shopRowId: uuid("shop_row_id"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    status: text("status"),
    startsAt: timestamptz("starts_at"),
    endsAt: timestamptz("ends_at"),
    venueName: text("venue_name"),
    venueAddress: text("venue_address"),
    homepageUrl: text("homepage_url"),
    logoUrl: text("logo_url"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_event_dim_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_event_dim_tenant_source_id_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId
    ),
    foreignKey({
      name: "tp_event_dim_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_event_dim_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_event_dim_tenant_shop_idx").on(table.tenantKey, table.shopRowId)
  ]
);

export const tpProductDim = analyticsSchema.table(
  "tp_product_dim",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    productType: text("product_type"),
    status: text("status"),
    articleGroupSourceId: text("article_group_source_id"),
    articleGroupName: text("article_group_name"),
    articleVariantSourceId: text("article_variant_source_id"),
    articleVariantName: text("article_variant_name"),
    listAmountCents: bigintExact("list_amount_cents"),
    posAmountCents: bigintExact("pos_amount_cents"),
    customerFeeCents: bigintExact("customer_fee_cents"),
    webmasterFeeCents: bigintExact("webmaster_fee_cents"),
    vatBasisPoints: integer("vat_basis_points"),
    salesStartAt: timestamptz("sales_start_at"),
    salesEndAt: timestamptz("sales_end_at"),
    validFromAt: timestamptz("valid_from_at"),
    validUntilAt: timestamptz("valid_until_at"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_product_dim_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_product_dim_tenant_source_id_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId
    ),
    foreignKey({
      name: "tp_product_dim_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_product_dim_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_product_dim_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_product_dim_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpCampaignDim = analyticsSchema.table(
  "tp_campaign_dim",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    eventRowId: uuid("event_row_id"),
    name: text("name").notNull(),
    description: text("description"),
    campaignLink: text("campaign_link"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_campaign_dim_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_campaign_dim_tenant_source_id_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId
    ),
    foreignKey({
      name: "tp_campaign_dim_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_campaign_dim_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_campaign_dim_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpCampaignMetricSnapshot = analyticsSchema.table(
  "tp_campaign_metric_snapshot",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    campaignRowId: uuid("campaign_row_id"),
    clicks: integer("clicks"),
    sales: integer("sales"),
    conversionRate: numeric("conversion_rate", { precision: 12, scale: 8 }),
    averageCartCents: bigintExact("average_cart_cents"),
    currencyCode: text("currency_code"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_campaign_metric_snapshot_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_campaign_metric_snapshot_tenant_source_observed_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId,
      table.observedAt
    ),
    foreignKey({
      name: "tp_campaign_metric_snapshot_campaign_tenant_fk",
      columns: [table.tenantKey, table.campaignRowId],
      foreignColumns: [tpCampaignDim.tenantKey, tpCampaignDim.rowId]
    }),
    foreignKey({
      name: "tp_campaign_metric_snapshot_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpOrderFact = analyticsSchema.table(
  "tp_order_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    status: text("status"),
    paid: boolean("paid"),
    channel: text("channel"),
    amountCents: bigintExact("amount_cents"),
    currencyCode: text("currency_code"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_order_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_order_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_order_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_order_fact_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_order_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_order_fact_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpTransactionFact = analyticsSchema.table(
  "tp_transaction_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    orderRowId: uuid("order_row_id"),
    amountSource: numeric("amount_source", { precision: 20, scale: 6 }),
    currencyCode: text("currency_code"),
    paymentHandleCategory: text("payment_handle_category"),
    channel: text("channel"),
    transactionType: text("transaction_type"),
    payoutState: text("payout_state"),
    payoutFlag: boolean("payout_flag"),
    countryCode: text("country_code"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_transaction_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_transaction_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_transaction_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_transaction_fact_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_transaction_fact_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpOrderFact.tenantKey, tpOrderFact.rowId]
    }),
    foreignKey({
      name: "tp_transaction_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_transaction_fact_tenant_order_idx").on(table.tenantKey, table.orderRowId)
  ]
);

export const tpTicketFact = analyticsSchema.table(
  "tp_ticket_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    orderRowId: uuid("order_row_id"),
    productSourceRef: text("product_source_ref"),
    status: text("status"),
    paid: boolean("paid"),
    validFromAt: timestamptz("valid_from_at"),
    validUntilAt: timestamptz("valid_until_at"),
    checkedInAt: timestamptz("checked_in_at"),
    checkedOutAt: timestamptz("checked_out_at"),
    ticketType: text("ticket_type"),
    sourceItemType: text("source_item_type"),
    priceCents: bigintExact("price_cents"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_ticket_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_ticket_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_ticket_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_ticket_fact_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpOrderFact.tenantKey, tpOrderFact.rowId]
    }),
    foreignKey({
      name: "tp_ticket_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_ticket_fact_tenant_order_idx").on(table.tenantKey, table.orderRowId)
  ]
);

export const tpSoldArticleFact = analyticsSchema.table(
  "tp_sold_article_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    importEnabled: boolean("import_enabled").notNull().default(false),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_sold_article_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sold_article_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_sold_article_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpCancellationFact = analyticsSchema.table(
  "tp_cancellation_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    relatedSourceHmac: text("related_source_hmac"),
    relatedType: text("related_type"),
    action: text("action"),
    cancellationType: text("cancellation_type"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_cancellation_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_cancellation_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_cancellation_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_cancellation_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_cancellation_fact_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpVisitorSnapshot = analyticsSchema.table(
  "tp_visitor_snapshot",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    eventRowId: uuid("event_row_id"),
    todayCount: integer("today_count"),
    yesterdayCount: integer("yesterday_count"),
    trailing7DayCount: integer("trailing_7_day_count"),
    trailing30DayCount: integer("trailing_30_day_count"),
    trailing90DayCount: integer("trailing_90_day_count"),
    totalCount: integer("total_count"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_visitor_snapshot_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_visitor_snapshot_tenant_source_observed_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId,
      table.observedAt
    ),
    foreignKey({
      name: "tp_visitor_snapshot_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_visitor_snapshot_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_visitor_snapshot_tenant_event_observed_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.observedAt.desc()
    )
  ]
);

export const tpEmployeeSummary = analyticsSchema.table(
  "tp_employee_summary",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceId: text("source_id").notNull(),
    shopRowId: uuid("shop_row_id"),
    employeeCount: integer("employee_count"),
    importEnabled: boolean("import_enabled").notNull().default(false),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_employee_summary_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_employee_summary_tenant_source_observed_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceId,
      table.observedAt
    ),
    foreignKey({
      name: "tp_employee_summary_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_employee_summary_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpVoucherSnapshot = analyticsSchema.table(
  "tp_voucher_snapshot",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    snapshotKey: text("snapshot_key").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    voucherStatus: text("voucher_status"),
    validityDay: date("validity_day"),
    voucherCount: integer("voucher_count").notNull(),
    balanceCents: bigintExact("balance_cents"),
    refundedCents: bigintExact("refunded_cents"),
    currencyCode: text("currency_code"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_voucher_snapshot_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_voucher_snapshot_tenant_source_observed_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.snapshotKey,
      table.observedAt
    ),
    foreignKey({
      name: "tp_voucher_snapshot_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_voucher_snapshot_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_voucher_snapshot_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_voucher_snapshot_tenant_event_observed_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.observedAt.desc()
    )
  ]
);

export const tpDonationFact = analyticsSchema.table(
  "tp_donation_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    orderRowId: uuid("order_row_id"),
    status: text("status"),
    amountSource: numeric("amount_source", { precision: 20, scale: 6 }),
    currencyCode: text("currency_code"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_donation_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_donation_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_donation_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_donation_fact_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_donation_fact_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpOrderFact.tenantKey, tpOrderFact.rowId]
    }),
    foreignKey({
      name: "tp_donation_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpFeeFact = analyticsSchema.table(
  "tp_fee_fact",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    sourceHmac: text("source_hmac").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    orderRowId: uuid("order_row_id"),
    feeName: text("fee_name"),
    feeType: text("fee_type"),
    amountSource: numeric("amount_source", { precision: 20, scale: 6 }),
    rate: numeric("rate", { precision: 14, scale: 8 }),
    quantity: numeric("quantity", { precision: 20, scale: 6 }),
    volumeAmountSource: numeric("volume_amount_source", { precision: 20, scale: 6 }),
    currencyCode: text("currency_code"),
    payoutFlag: boolean("payout_flag"),
    payoutState: text("payout_state"),
    sourceCreatedAt: timestamptz("source_created_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_fee_fact_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_fee_fact_tenant_source_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_fee_fact_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_fee_fact_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShopDim.tenantKey, tpShopDim.rowId]
    }),
    foreignKey({
      name: "tp_fee_fact_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpOrderFact.tenantKey, tpOrderFact.rowId]
    }),
    foreignKey({
      name: "tp_fee_fact_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const tpSyncRun = analyticsSchema.table(
  "tp_sync_run",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    syncCycleRowId: uuid("sync_cycle_row_id"),
    eventRowId: uuid("event_row_id"),
    resource: text("resource", { enum: analyticsResourceValues }).notNull(),
    status: text("status", {
      enum: ["running", "succeeded", "failed", "partial", "cap_suspected", "skipped"]
    }).notNull(),
    pageCount: integer("page_count").notNull().default(0),
    recordCount: integer("record_count").notNull().default(0),
    startedAt: timestamptz("started_at").notNull(),
    finishedAt: timestamptz("finished_at"),
    errorCode: text("error_code"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_run_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "tp_sync_run_cycle_tenant_fk",
      columns: [table.tenantKey, table.syncCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    foreignKey({
      name: "tp_sync_run_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    index("tp_sync_run_tenant_cycle_resource_idx").on(
      table.tenantKey,
      table.syncCycleRowId,
      table.resource
    )
  ]
);

export const tpSyncCursor = analyticsSchema.table(
  "tp_sync_cursor",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    resource: text("resource", { enum: analyticsResourceValues }).notNull(),
    eventRowId: uuid("event_row_id"),
    cursorValue: text("cursor_value"),
    cursorUpdatedAt: timestamptz("cursor_updated_at"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    lastPublishedCycleRowId: uuid("last_published_cycle_row_id")
  },
  (table) => [
    unique("tp_sync_cursor_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_cursor_tenant_resource_event_unique")
      .on(table.tenantKey, table.sourceSystem, table.resource, table.eventRowId)
      .nullsNotDistinct(),
    foreignKey({
      name: "tp_sync_cursor_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    foreignKey({
      name: "tp_sync_cursor_published_cycle_tenant_fk",
      columns: [table.tenantKey, table.lastPublishedCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    }),
    index("tp_sync_cursor_tenant_resource_idx").on(table.tenantKey, table.resource)
  ]
);

export const tpIngestProjection = analyticsSchema.table(
  "tp_ingest_projection",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    syncCycleRowId: uuid("sync_cycle_row_id").notNull(),
    resource: text("resource", { enum: analyticsResourceValues }).notNull(),
    pageNumber: integer("page_number").notNull(),
    pageDigest: text("page_digest").notNull(),
    pageCursorHmac: text("page_cursor_hmac"),
    projectionCount: integer("projection_count").notNull(),
    projectedRows: jsonb("projected_rows")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** AES-GCM locator envelopes only; promoted to security storage on publish. */
    sourceLocators: jsonb("source_locators")
      .notNull()
      .default(sql`'[]'::jsonb`),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_ingest_projection_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_ingest_projection_tenant_cycle_page_unique").on(
      table.tenantKey,
      table.syncCycleRowId,
      table.resource,
      table.pageNumber
    ),
    foreignKey({
      name: "tp_ingest_projection_cycle_tenant_fk",
      columns: [table.tenantKey, table.syncCycleRowId],
      foreignColumns: [tpSyncCycle.tenantKey, tpSyncCycle.rowId]
    })
  ]
);

export const financeReconciliation = analyticsSchema.table(
  "finance_reconciliation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    eventRowId: uuid("event_row_id"),
    currencyCode: text("currency_code").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    sourceAmountCents: bigintExact("source_amount_cents"),
    reconciledAmountCents: bigintExact("reconciled_amount_cents"),
    status: text("status", {
      enum: ["source_observed", "awaiting_reconciliation", "reconciled", "variance"]
    }).notNull(),
    revision: integer("revision").notNull().default(1),
    approvalStatus: text("approval_status", {
      enum: ["draft", "submitted", "approved", "rejected"]
    })
      .notNull()
      .default("draft"),
    approvedAt: timestamptz("approved_at"),
    evidenceReference: text("evidence_reference"),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    recordedAt: timestamptz("recorded_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("finance_reconciliation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("finance_reconciliation_tenant_event_period_revision_unique")
      .on(
        table.tenantKey,
        table.eventRowId,
        table.currencyCode,
        table.periodStart,
        table.periodEnd,
        table.revision
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "finance_reconciliation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEventDim.tenantKey, tpEventDim.rowId]
    }),
    index("finance_reconciliation_tenant_period_idx").on(
      table.tenantKey,
      table.periodStart,
      table.periodEnd
    )
  ]
);

export const securityAccount = securitySchema.table(
  "account",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    emailCanonical: text("email_canonical").notNull(),
    status: text("status", { enum: ["pending_verification", "active", "locked", "disabled"] })
      .notNull()
      .default("pending_verification"),
    emailVerifiedAt: timestamptz("email_verified_at"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    authEpoch: bigintExact("auth_epoch")
      .notNull()
      .default(sql`1`),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: timestamptz("locked_until"),
    disabledAt: timestamptz("disabled_at"),
    role: text("role", { enum: ["reader", "operator", "finance", "system"] })
      .notNull()
      .default("reader")
  },
  (table) => [
    unique("security_account_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("security_account_tenant_email_unique").on(table.tenantKey, table.emailCanonical),
    index("security_account_tenant_role_idx").on(table.tenantKey, table.role),
    index("security_account_lock_idx").on(table.tenantKey, table.lockedUntil)
  ]
);

export const securityPasswordCredential = securitySchema.table(
  "password_credential",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    accountRowId: uuid("account_row_id").notNull(),
    passwordHash: text("password_hash").notNull(),
    algorithm: text("algorithm", { enum: ["argon2id"] })
      .notNull()
      .default("argon2id"),
    passwordChangedAt: timestamptz("password_changed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    emailVerificationTokenHmac: text("email_verification_token_hmac"),
    emailVerificationExpiresAt: timestamptz("email_verification_expires_at"),
    emailVerificationConsumedAt: timestamptz("email_verification_consumed_at"),
    passwordResetTokenHmac: text("password_reset_token_hmac"),
    passwordResetExpiresAt: timestamptz("password_reset_expires_at"),
    passwordResetConsumedAt: timestamptz("password_reset_consumed_at")
  },
  (table) => [
    unique("security_password_credential_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("security_password_credential_tenant_account_unique").on(
      table.tenantKey,
      table.accountRowId
    ),
    foreignKey({
      name: "security_password_credential_account_tenant_fk",
      columns: [table.tenantKey, table.accountRowId],
      foreignColumns: [securityAccount.tenantKey, securityAccount.rowId]
    }),
    index("security_password_credential_verification_idx").on(
      table.tenantKey,
      table.emailVerificationTokenHmac
    ),
    index("security_password_credential_reset_idx").on(
      table.tenantKey,
      table.passwordResetTokenHmac
    )
  ]
);

export const securitySession = securitySchema.table(
  "session",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    accountRowId: uuid("account_row_id").notNull(),
    tokenHmac: text("token_hmac").notNull(),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    expiresAt: timestamptz("expires_at").notNull(),
    revokedAt: timestamptz("revoked_at"),
    lastSeenAt: timestamptz("last_seen_at"),
    csrfTokenHmac: text("csrf_token_hmac").notNull(),
    authEpoch: bigintExact("auth_epoch")
      .notNull()
      .default(sql`1`)
  },
  (table) => [
    unique("security_session_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("security_session_tenant_token_unique").on(table.tenantKey, table.tokenHmac),
    foreignKey({
      name: "security_session_account_tenant_fk",
      columns: [table.tenantKey, table.accountRowId],
      foreignColumns: [securityAccount.tenantKey, securityAccount.rowId]
    }),
    index("security_session_active_idx").on(table.tenantKey, table.tokenHmac)
  ]
);

export const secureSourceLocator = securitySchema.table(
  "secure_source_locator",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    resource: text("resource", {
      enum: ["orders", "transactions", "tickets", "cancellations", "vouchers", "donations", "fees"]
    }).notNull(),
    subjectHmac: text("subject_hmac").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    nonce: bytea("nonce").notNull(),
    authTag: bytea("auth_tag").notNull(),
    keyVersion: smallint("key_version").notNull(),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    expiresAt: timestamptz("expires_at")
  },
  (table) => [
    unique("secure_source_locator_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("secure_source_locator_tenant_subject_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.resource,
      table.subjectHmac
    ),
    index("secure_source_locator_tenant_subject_idx").on(
      table.tenantKey,
      table.resource,
      table.subjectHmac
    )
  ]
);

export const securityAuthAudit = securitySchema.table(
  "auth_audit",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    accountRowId: uuid("account_row_id"),
    action: text("action").notNull(),
    outcome: text("outcome", {
      enum: ["started", "succeeded", "failed", "skipped", "rejected"]
    }).notNull(),
    correlationId: text("correlation_id").notNull(),
    networkFingerprintHmac: text("network_fingerprint_hmac"),
    occurredAt: timestamptz("occurred_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    subjectHmac: text("subject_hmac"),
    metadata: jsonb("metadata")
      .notNull()
      .default(sql`'{}'::jsonb`)
  },
  (table) => [
    unique("security_auth_audit_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "security_auth_audit_account_tenant_fk",
      columns: [table.tenantKey, table.accountRowId],
      foreignColumns: [securityAccount.tenantKey, securityAccount.rowId]
    })
  ]
);

export const securityLiveAccessAudit = securitySchema.table(
  "live_access_audit",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    accountRowId: uuid("account_row_id").notNull(),
    sourceSystem: text("source_system", { enum: ["ticketpay"] })
      .notNull()
      .default("ticketpay"),
    resource: text("resource", {
      enum: ["orders", "transactions", "tickets", "cancellations", "vouchers", "donations", "fees"]
    }).notNull(),
    subjectHmac: text("subject_hmac").notNull(),
    correlationId: text("correlation_id").notNull(),
    outcome: text("outcome", { enum: ["succeeded", "failed", "blocked"] }).notNull(),
    occurredAt: timestamptz("occurred_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("security_live_access_audit_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "security_live_access_audit_account_tenant_fk",
      columns: [table.tenantKey, table.accountRowId],
      foreignColumns: [securityAccount.tenantKey, securityAccount.rowId]
    })
  ]
);

/**
 * Append-only evidence for owner-run retention maintenance. Application roles
 * never receive grants to this table; its migration-owned routine is the only
 * supported deletion path for terminal redacted staging projections.
 */
export const securityMaintenanceAudit = securitySchema.table(
  "maintenance_audit",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    operation: text("operation", { enum: ["purge_terminal_ingest_projection"] }).notNull(),
    retentionBefore: timestamptz("retention_before").notNull(),
    deletedProjectionCount: bigintExact("deleted_projection_count").notNull(),
    ticketReference: text("ticket_reference").notNull(),
    scriptSha256: text("script_sha256").notNull(),
    invokedBy: text("invoked_by").notNull(),
    routineOwner: text("routine_owner").notNull(),
    executedAt: timestamptz("executed_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("security_maintenance_audit_tenant_row_unique").on(table.tenantKey, table.rowId),
    index("security_maintenance_audit_tenant_executed_idx").on(table.tenantKey, table.executedAt)
  ]
);

/** All physical tables; intentionally excludes SQL views and PostgreSQL roles. */
export const analyticsStoreSchema = {
  tpScopePolicy,
  tpSyncCycle,
  tpSyncLease,
  tpShopDim,
  tpEventDim,
  tpProductDim,
  tpCampaignDim,
  tpCampaignMetricSnapshot,
  tpOrderFact,
  tpTransactionFact,
  tpTicketFact,
  tpSoldArticleFact,
  tpCancellationFact,
  tpVisitorSnapshot,
  tpEmployeeSummary,
  tpVoucherSnapshot,
  tpDonationFact,
  tpFeeFact,
  tpSyncRun,
  tpSyncCursor,
  tpIngestProjection,
  financeReconciliation,
  securityAccount,
  securityPasswordCredential,
  securitySession,
  secureSourceLocator,
  securityAuthAudit,
  securityLiveAccessAudit,
  securityMaintenanceAudit
} as const;

export type AnalyticsStoreSchema = typeof analyticsStoreSchema;
export type TpEventDimRow = typeof tpEventDim.$inferSelect;
export type TpOrderFactRow = typeof tpOrderFact.$inferSelect;
export type TpTransactionFactRow = typeof tpTransactionFact.$inferSelect;
export type TpTicketFactRow = typeof tpTicketFact.$inferSelect;
export type FinanceReconciliationRow = typeof financeReconciliation.$inferSelect;
export type SecurityAccountRow = typeof securityAccount.$inferSelect;
export type SecurityMaintenanceAuditRow = typeof securityMaintenanceAudit.$inferSelect;

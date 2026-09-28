import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  type AnyPgColumn,
  unique,
  uuid
} from "drizzle-orm/pg-core";

/**
 * This package owns an independent TicketPAY database. It intentionally does
 * not share a schema, migration chain, or checkpoint with Odoo, GET, or the
 * existing analytics store.
 */
export const ticketpaySchema = pgSchema("ticketpay");
export const ticketpayHistorySchema = pgSchema("ticketpay_history");
export const ticketpayLedgerSchema = pgSchema("ticketpay_ledger");
export const ticketpayAnalyticsSchema = pgSchema("ticketpay_analytics");
export const ticketpaySyncSchema = pgSchema("ticketpay_sync");

const timestamptz = <TName extends string>(name: TName) =>
  timestamp(name, { mode: "date", withTimezone: true });
const bigintExact = <TName extends string>(name: TName) => bigint(name, { mode: "bigint" });

/** Every actual TicketPAY export that currently has a physical mirror table. */
export const ticketpayResourceValues = [
  "shops",
  "events",
  "products",
  "campaigns",
  "shop_orders",
  "transactions",
  "tickets",
  "sold_articles",
  "cancellations",
  "shop_visitors",
  "employees",
  "vouchers",
  "paid_donations",
  "fees"
] as const;

export const ticketpayPostingKindValues = [
  "opening_balance",
  "order_created",
  "order_paid",
  "order_cancelled",
  "transaction_observed",
  "ticket_issued",
  "ticket_checked_in",
  "ticket_checked_out",
  "ticket_cancelled",
  "ticket_transferred_out",
  "ticket_transferred_in",
  "sold_article",
  "donation_paid",
  "fee_observed",
  "voucher_observed",
  "correction",
  "reversal"
] as const;

export const ticketpayFinancialStatusValues = [
  "source_observed",
  "awaiting_reconciliation",
  "reconciled",
  "variance"
] as const;

export const ticketpayFinanceApprovalStatusValues = [
  "draft",
  "submitted",
  "approved",
  "rejected"
] as const;

export const ticketpaySyncScope = ticketpaySyncSchema.table(
  "tp_sync_scope",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    discoveryMode: text("discovery_mode", { enum: ["all_account_events"] })
      .notNull()
      .default("all_account_events"),
    scopeHash: text("scope_hash").notNull(),
    activeResources: text("active_resources").array().notNull(),
    discoveredAt: timestamptz("discovered_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_scope_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_scope_tenant_hash_unique").on(table.tenantKey, table.scopeHash),
    index("tp_sync_scope_tenant_observed_idx").on(table.tenantKey, table.observedAt.desc())
  ]
);

export const syncRun = ticketpaySyncSchema.table(
  "tp_sync_run",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    scopeRowId: uuid("scope_row_id").notNull(),
    fence: bigintExact("fence").notNull(),
    status: text("status", {
      enum: ["running", "published", "failed", "partial", "cap_suspected", "superseded"]
    }).notNull(),
    startedAt: timestamptz("started_at").notNull(),
    finishedAt: timestamptz("finished_at"),
    publishedAt: timestamptz("published_at"),
    errorCode: text("error_code"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_run_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_run_tenant_scope_fence_unique").on(
      table.tenantKey,
      table.scopeRowId,
      table.fence
    ),
    foreignKey({
      name: "tp_sync_run_scope_tenant_fk",
      columns: [table.tenantKey, table.scopeRowId],
      foreignColumns: [ticketpaySyncScope.tenantKey, ticketpaySyncScope.rowId]
    }),
    index("tp_sync_run_tenant_status_started_idx").on(
      table.tenantKey,
      table.status,
      table.startedAt.desc()
    )
  ]
);

export const ticketpayResourceCapability = ticketpaySyncSchema.table(
  "tp_resource_capability",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: ticketpayResourceValues }).notNull(),
    importEnabled: boolean("import_enabled").notNull().default(false),
    contractState: text("contract_state", { enum: ["validated", "unverified", "disabled"] })
      .notNull()
      .default("unverified"),
    lastValidatedAt: timestamptz("last_validated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_resource_capability_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_resource_capability_tenant_resource_unique").on(table.tenantKey, table.resource)
  ]
);

export const ticketpaySyncCursor = ticketpaySyncSchema.table(
  "tp_sync_cursor",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: ticketpayResourceValues }).notNull(),
    eventSourceId: text("event_source_id"),
    cursorValue: text("cursor_value"),
    lastSourceUpdatedAt: timestamptz("last_source_updated_at"),
    lastSyncRunRowId: uuid("last_sync_run_row_id"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_sync_cursor_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_sync_cursor_tenant_resource_event_unique").on(
      table.tenantKey,
      table.resource,
      table.eventSourceId
    ),
    foreignKey({
      name: "tp_sync_cursor_run_tenant_fk",
      columns: [table.tenantKey, table.lastSyncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

/** Stable provider identity. `source_id` remains internal to this database. */
export const sourceRecord = ticketpayHistorySchema.table(
  "tp_source_record",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: ticketpayResourceValues }).notNull(),
    sourceId: text("source_id").notNull(),
    sourceHmac: text("source_hmac").notNull(),
    firstObservedAt: timestamptz("first_observed_at").notNull(),
    lastObservedAt: timestamptz("last_observed_at").notNull(),
    lastSourceUpdatedAt: timestamptz("last_source_updated_at"),
    lastSyncRunRowId: uuid("last_sync_run_row_id"),
    isSourceMissing: boolean("is_source_missing").notNull().default(false),
    missingObservedAt: timestamptz("missing_observed_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_source_record_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_source_record_tenant_resource_source_unique").on(
      table.tenantKey,
      table.resource,
      table.sourceId
    ),
    unique("tp_source_record_tenant_resource_hmac_unique").on(
      table.tenantKey,
      table.resource,
      table.sourceHmac
    ),
    foreignKey({
      name: "tp_source_record_sync_run_tenant_fk",
      columns: [table.tenantKey, table.lastSyncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    }),
    index("tp_source_record_tenant_resource_seen_idx").on(
      table.tenantKey,
      table.resource,
      table.lastObservedAt.desc()
    )
  ]
);

/** Immutable source-change history. It never stores a raw provider response. */
export const sourceRevision = ticketpayHistorySchema.table(
  "tp_source_revision",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    syncRunRowId: uuid("sync_run_row_id").notNull(),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at").notNull(),
    projectionHash: text("projection_hash").notNull(),
    changedFields: text("changed_fields")
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_source_revision_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_source_revision_tenant_row_record_unique").on(
      table.tenantKey,
      table.rowId,
      table.sourceRecordRowId
    ),
    unique("tp_source_revision_tenant_record_hash_unique").on(
      table.tenantKey,
      table.sourceRecordRowId,
      table.projectionHash
    ),
    foreignKey({
      name: "tp_source_revision_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "tp_source_revision_sync_run_tenant_fk",
      columns: [table.tenantKey, table.syncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    }),
    index("tp_source_revision_tenant_record_observed_idx").on(
      table.tenantKey,
      table.sourceRecordRowId,
      table.observedAt.desc()
    )
  ]
);

const mirrorIdentityColumns = () => ({
  rowId: uuid("row_id").defaultRandom().primaryKey(),
  tenantKey: text("tenant_key").notNull(),
  sourceRecordRowId: uuid("source_record_row_id").notNull(),
  sourceId: text("source_id").notNull(),
  lastRevisionRowId: uuid("last_revision_row_id").notNull(),
  sourceCreatedAt: timestamptz("source_created_at"),
  sourceUpdatedAt: timestamptz("source_updated_at"),
  observedAt: timestamptz("observed_at")
    .notNull()
    .default(sql`clock_timestamp()`),
  mappingVersion: integer("mapping_version").notNull().default(1)
});

type MirrorIdentityTable = {
  readonly tenantKey: AnyPgColumn;
  readonly rowId: AnyPgColumn;
  readonly sourceRecordRowId: AnyPgColumn;
  readonly sourceId: AnyPgColumn;
  readonly lastRevisionRowId: AnyPgColumn;
};

const mirrorIdentityConstraints = (table: MirrorIdentityTable, prefix: string) => [
  unique(`${prefix}_tenant_row_unique`).on(table.tenantKey, table.rowId),
  unique(`${prefix}_tenant_source_record_unique`).on(table.tenantKey, table.sourceRecordRowId),
  unique(`${prefix}_tenant_source_id_unique`).on(table.tenantKey, table.sourceId),
  foreignKey({
    name: `${prefix}_source_record_tenant_fk`,
    columns: [table.tenantKey, table.sourceRecordRowId],
    foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
  }),
  foreignKey({
    name: `${prefix}_source_revision_tenant_fk`,
    columns: [table.tenantKey, table.lastRevisionRowId, table.sourceRecordRowId],
    foreignColumns: [
      sourceRevision.tenantKey,
      sourceRevision.rowId,
      sourceRevision.sourceRecordRowId
    ]
  })
];

export const tpShop = ticketpaySchema.table(
  "tp_shop",
  {
    ...mirrorIdentityColumns(),
    name: text("name"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    title: text("title"),
    city: text("city"),
    country: text("country"),
    countryCode: text("country_code"),
    postalCode: text("postal_code"),
    status: text("status")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_shop"),
    index("tp_shop_tenant_name_idx").on(table.tenantKey, table.name)
  ]
);

export const tpEvent = ticketpaySchema.table(
  "tp_event",
  {
    ...mirrorIdentityColumns(),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    status: text("status"),
    startsAt: timestamptz("starts_at"),
    endsAt: timestamptz("ends_at"),
    locationName: text("location_name"),
    locationAddress: text("location_address"),
    homepage: text("homepage"),
    logoUrl: text("logo_url")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_event"),
    foreignKey({
      name: "tp_event_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    index("tp_event_tenant_start_idx").on(table.tenantKey, table.startsAt.desc())
  ]
);

export const tpProduct = ticketpaySchema.table(
  "tp_product",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    productType: text("product_type"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    status: text("status"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    posAmount: numeric("pos_amount"),
    posAmountCents: bigintExact("pos_amount_cents"),
    customerFeesCents: bigintExact("customer_fees_cents"),
    webmasterFeesCents: bigintExact("webmaster_fees_cents"),
    vatPercentage: numeric("vat_percentage"),
    articleGroup: jsonb("article_group"),
    articleVariant: jsonb("article_variant"),
    salesStart: timestamptz("sales_start"),
    salesEnd: timestamptz("sales_end"),
    validFrom: timestamptz("valid_from"),
    validUntil: timestamptz("valid_until")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_product"),
    foreignKey({
      name: "tp_product_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_product_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    index("tp_product_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpCampaign = ticketpaySchema.table(
  "tp_campaign",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    name: text("name"),
    nameDe: text("name_de"),
    nameEn: text("name_en"),
    description: text("description"),
    campaignLink: text("campaign_link"),
    clicks: integer("clicks"),
    sales: integer("sales"),
    conversionRate: numeric("conversion_rate"),
    /** Euros; TicketPAY reports the average cart in cents (mapping version 2 divides by 100). */
    averageCart: numeric("average_cart"),
    averageCartCents: bigintExact("average_cart_cents"),
    /** Euros; TicketPAY reports `revenue`/`sum_sales` in cents (mapping version 2 divides by 100). */
    revenue: numeric("revenue"),
    revenueCents: bigintExact("revenue_cents")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_campaign"),
    foreignKey({
      name: "tp_campaign_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    index("tp_campaign_tenant_event_idx").on(table.tenantKey, table.eventRowId)
  ]
);

export const tpShopOrder = ticketpaySchema.table(
  "tp_shop_order",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    parentOrderSourceId: text("parent_order_source_id"),
    parentOrderRowId: uuid("parent_order_row_id"),
    status: text("status"),
    paid: boolean("paid"),
    channel: text("channel"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    currencyCode: text("currency_code"),
    /** HMAC (`bill-number`) of the invoice number; the number itself is never stored. */
    billNumberHmac: text("bill_number_hmac"),
    /** TicketPAY payment method code (`payment_method`), e.g. `STDCC` or `KLPL`. */
    paymentMethodCode: text("payment_method_code"),
    /** HMAC (`promo-code`) of the redeemed code (`used_code`), trimmed and upper-cased. */
    usedCodeHmac: text("used_code_hmac"),
    /** Campaign the provider attributed the order to (`campaign`). */
    campaignCode: text("campaign_code"),
    /** Set only when exactly one campaign of the order's event matches `campaign_code`. */
    campaignRowId: uuid("campaign_row_id"),
    /** ISO 639-1 checkout language (`language`). */
    languageCode: text("language_code")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_shop_order"),
    foreignKey({
      name: "tp_shop_order_campaign_tenant_fk",
      columns: [table.tenantKey, table.campaignRowId],
      foreignColumns: [tpCampaign.tenantKey, tpCampaign.rowId]
    }),
    foreignKey({
      name: "tp_shop_order_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_shop_order_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_shop_order_parent_tenant_fk",
      columns: [table.tenantKey, table.parentOrderRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("tp_shop_order_tenant_event_created_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.sourceCreatedAt.desc()
    )
  ]
);

export const tpTransaction = ticketpaySchema.table(
  "tp_transaction",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    orderSourceId: text("order_source_id"),
    orderRowId: uuid("order_row_id"),
    status: text("status"),
    country: text("country"),
    /** Payment method code from `payment_handle`; only code-shaped values are kept. */
    paymentMethodCode: text("payment_method_code"),
    /** Human-readable payment method (`payment_handle_translated`). */
    paymentMethodLabel: text("payment_method_label"),
    channel: text("channel"),
    transactionType: text("transaction_type"),
    payout: boolean("payout"),
    payoutCompleted: boolean("payout_completed"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    currencyCode: text("currency_code")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_transaction"),
    foreignKey({
      name: "tp_transaction_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_transaction_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_transaction_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    }),
    index("tp_transaction_tenant_order_created_idx").on(
      table.tenantKey,
      table.orderRowId,
      table.sourceCreatedAt.desc()
    )
  ]
);

export const tpTicket = ticketpaySchema.table(
  "tp_ticket",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    orderSourceId: text("order_source_id"),
    orderRowId: uuid("order_row_id"),
    productSourceId: text("product_source_id"),
    productRowId: uuid("product_row_id"),
    status: text("status"),
    paid: boolean("paid"),
    checkedIn: boolean("checked_in"),
    checkedOut: boolean("checked_out"),
    checkedInAt: timestamptz("checked_in_at"),
    checkedOutAt: timestamptz("checked_out_at"),
    validFrom: timestamptz("valid_from"),
    validUntil: timestamptz("valid_until"),
    ticketType: text("ticket_type"),
    sourceItemType: text("source_item_type"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    price: numeric("price"),
    priceCents: bigintExact("price_cents"),
    /** Tenant HMAC of the barcode; equals get.get_ticket.barcode_hmac for the same ticket. */
    barcodeHmac: text("barcode_hmac"),
    /** HMAC (`ticket-external-id`) of the ticket id; equals get.get_ticket.external_id_hmac. */
    externalTicketIdHmac: text("external_ticket_id_hmac"),
    /** Predecessor ticket (`parent_id`) of a re-personalized or resold ticket. */
    parentTicketSourceId: text("parent_ticket_source_id"),
    parentTicketRowId: uuid("parent_ticket_row_id"),
    channel: text("channel"),
    personalize: boolean("personalize"),
    /** `closed`, `auto_closed`, `open` or `not_necessary`. */
    personalizeStatus: text("personalize_status"),
    personalizationDue: timestamptz("personalization_due"),
    ticketName: text("ticket_name"),
    originalPrice: numeric("original_price"),
    originalPriceCents: bigintExact("original_price_cents"),
    ticketFee: numeric("ticket_fee"),
    ticketFeeCents: bigintExact("ticket_fee_cents"),
    vatPercentage: numeric("vat_percentage")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_ticket"),
    index("tp_ticket_tenant_barcode_hmac_idx").on(table.tenantKey, table.barcodeHmac),
    index("tp_ticket_tenant_order_idx").on(table.tenantKey, table.orderRowId),
    index("tp_ticket_tenant_parent_ticket_idx").on(table.tenantKey, table.parentTicketRowId),
    index("tp_ticket_tenant_external_id_hmac_idx").on(table.tenantKey, table.externalTicketIdHmac),
    foreignKey({
      name: "tp_ticket_parent_ticket_tenant_fk",
      columns: [table.tenantKey, table.parentTicketRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    foreignKey({
      name: "tp_ticket_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_ticket_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_ticket_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    }),
    foreignKey({
      name: "tp_ticket_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [tpProduct.tenantKey, tpProduct.rowId]
    }),
    index("tp_ticket_tenant_event_checkin_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.checkedInAt.desc()
    )
  ]
);

export const tpSoldArticle = ticketpaySchema.table(
  "tp_sold_article",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    orderSourceId: text("order_source_id"),
    orderRowId: uuid("order_row_id"),
    productSourceId: text("product_source_id"),
    productRowId: uuid("product_row_id"),
    status: text("status"),
    channel: text("channel"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    currencyCode: text("currency_code")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_sold_article"),
    foreignKey({
      name: "tp_sold_article_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_sold_article_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    }),
    foreignKey({
      name: "tp_sold_article_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [tpProduct.tenantKey, tpProduct.rowId]
    })
  ]
);

export const tpCancellation = ticketpaySchema.table(
  "tp_cancellation",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    cancellationType: text("cancellation_type"),
    action: text("action"),
    relatedSourceId: text("related_source_id"),
    relatedResource: text("related_resource", {
      enum: ["shop_orders", "tickets", "transactions", "unknown"]
    }),
    /** Null unless an explicit, verified source relation resolves it. */
    relatedRecordRowId: uuid("related_record_row_id"),
    cancelledAt: timestamptz("cancelled_at")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_cancellation"),
    index("tp_cancellation_tenant_related_source_idx").on(table.tenantKey, table.relatedSourceId),
    foreignKey({
      name: "tp_cancellation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    index("tp_cancellation_tenant_event_cancelled_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.cancelledAt.desc()
    )
  ]
);

export const tpVisitorSnapshot = ticketpaySchema.table(
  "tp_visitor_snapshot",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    metricDate: date("metric_date"),
    today: integer("today"),
    yesterday: integer("yesterday"),
    last7Days: integer("last_7_days"),
    last30Days: integer("last_30_days"),
    last90Days: integer("last_90_days"),
    total: integer("total")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_visitor_snapshot"),
    foreignKey({
      name: "tp_visitor_snapshot_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_visitor_snapshot_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    index("tp_visitor_snapshot_tenant_event_observed_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.observedAt.desc()
    )
  ]
);

export const tpEmployee = ticketpaySchema.table(
  "tp_employee",
  {
    ...mirrorIdentityColumns(),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    status: text("status"),
    role: text("role")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_employee"),
    foreignKey({
      name: "tp_employee_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    })
  ]
);

export const tpVoucher = ticketpaySchema.table(
  "tp_voucher",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    status: text("status"),
    validFrom: timestamptz("valid_from"),
    validUntil: timestamptz("valid_until"),
    balance: numeric("balance"),
    balanceCents: bigintExact("balance_cents"),
    refundAmount: numeric("refund_amount"),
    refundAmountCents: bigintExact("refund_amount_cents"),
    currencyCode: text("currency_code")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_voucher"),
    foreignKey({
      name: "tp_voucher_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_voucher_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    })
  ]
);

export const tpDonation = ticketpaySchema.table(
  "tp_donation",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    orderSourceId: text("order_source_id"),
    orderRowId: uuid("order_row_id"),
    status: text("status"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    currencyCode: text("currency_code")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_donation"),
    foreignKey({
      name: "tp_donation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_donation_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_donation_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    })
  ]
);

export const tpFee = ticketpaySchema.table(
  "tp_fee",
  {
    ...mirrorIdentityColumns(),
    eventSourceId: text("event_source_id"),
    eventRowId: uuid("event_row_id"),
    shopSourceId: text("shop_source_id"),
    shopRowId: uuid("shop_row_id"),
    orderSourceId: text("order_source_id"),
    orderRowId: uuid("order_row_id"),
    status: text("status"),
    feeName: text("fee_name"),
    feeType: text("fee_type"),
    amount: numeric("amount"),
    amountCents: bigintExact("amount_cents"),
    rate: numeric("rate"),
    quantity: numeric("quantity"),
    volumeAmount: numeric("volume_amount"),
    volumeAmountCents: bigintExact("volume_amount_cents"),
    currencyCode: text("currency_code"),
    payout: boolean("payout"),
    payoutCompleted: boolean("payout_completed"),
    /** True when `rate` is a percentage rather than a fixed amount. */
    percentage: boolean("percentage")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "tp_fee"),
    index("tp_fee_tenant_order_idx").on(table.tenantKey, table.orderRowId),
    foreignKey({
      name: "tp_fee_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_fee_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_fee_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    })
  ]
);

export const postingGroup = ticketpayLedgerSchema.table(
  "tp_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    sourceRevisionRowId: uuid("source_revision_row_id").notNull(),
    eventRowId: uuid("event_row_id"),
    operationKind: text("operation_kind", { enum: ticketpayPostingKindValues }).notNull(),
    isOpeningBalance: boolean("is_opening_balance").notNull().default(false),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_posting_group_tenant_revision_operation_unique").on(
      table.tenantKey,
      table.sourceRevisionRowId,
      table.operationKind
    ),
    unique("tp_posting_group_tenant_row_origin_unique").on(
      table.tenantKey,
      table.rowId,
      table.sourceRecordRowId,
      table.sourceRevisionRowId
    ),
    foreignKey({
      name: "tp_posting_group_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "tp_posting_group_revision_tenant_fk",
      columns: [table.tenantKey, table.sourceRevisionRowId, table.sourceRecordRowId],
      foreignColumns: [
        sourceRevision.tenantKey,
        sourceRevision.rowId,
        sourceRevision.sourceRecordRowId
      ]
    }),
    foreignKey({
      name: "tp_posting_group_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    index("tp_posting_group_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc())
  ]
);

/**
 * Append-only, Navision-style entries. A TicketPAY backfill must use
 * `opening_balance`; it must never invent historical issue or transfer dates.
 */
export const postingLine = ticketpayLedgerSchema.table(
  "tp_posting_line",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    entryNo: bigintExact("entry_no")
      .notNull()
      .default(sql`nextval('ticketpay_ledger.tp_posting_line_entry_no_seq'::regclass)`),
    postingGroupRowId: uuid("posting_group_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    sourceRevisionRowId: uuid("source_revision_row_id").notNull(),
    eventRowId: uuid("event_row_id"),
    shopRowId: uuid("shop_row_id"),
    orderRowId: uuid("order_row_id"),
    transactionRowId: uuid("transaction_row_id"),
    ticketRowId: uuid("ticket_row_id"),
    productRowId: uuid("product_row_id"),
    cancellationRowId: uuid("cancellation_row_id"),
    voucherRowId: uuid("voucher_row_id"),
    donationRowId: uuid("donation_row_id"),
    feeRowId: uuid("fee_row_id"),
    postingKind: text("posting_kind", { enum: ticketpayPostingKindValues }).notNull(),
    postingLeg: integer("posting_leg").notNull().default(1),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    holderDelta: integer("holder_delta").notNull().default(0),
    checkInDelta: integer("check_in_delta").notNull().default(0),
    grossAmountCents: bigintExact("gross_amount_cents"),
    feeAmountCents: bigintExact("fee_amount_cents"),
    donationAmountCents: bigintExact("donation_amount_cents"),
    sourceAmount: numeric("source_amount"),
    currencyCode: text("currency_code"),
    financialStatus: text("financial_status", { enum: ticketpayFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    reversalOfRowId: uuid("reversal_of_row_id"),
    transferGroupId: uuid("transfer_group_id"),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("tp_posting_line_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_posting_line_tenant_entry_unique").on(table.tenantKey, table.entryNo),
    unique("tp_posting_line_tenant_revision_kind_leg_unique").on(
      table.tenantKey,
      table.sourceRevisionRowId,
      table.postingKind,
      table.postingLeg
    ),
    foreignKey({
      name: "tp_posting_line_group_tenant_fk",
      columns: [table.tenantKey, table.postingGroupRowId],
      foreignColumns: [postingGroup.tenantKey, postingGroup.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_group_origin_tenant_fk",
      columns: [
        table.tenantKey,
        table.postingGroupRowId,
        table.sourceRecordRowId,
        table.sourceRevisionRowId
      ],
      foreignColumns: [
        postingGroup.tenantKey,
        postingGroup.rowId,
        postingGroup.sourceRecordRowId,
        postingGroup.sourceRevisionRowId
      ]
    }),
    foreignKey({
      name: "tp_posting_line_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_revision_tenant_fk",
      columns: [table.tenantKey, table.sourceRevisionRowId],
      foreignColumns: [sourceRevision.tenantKey, sourceRevision.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_shop_tenant_fk",
      columns: [table.tenantKey, table.shopRowId],
      foreignColumns: [tpShop.tenantKey, tpShop.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_order_tenant_fk",
      columns: [table.tenantKey, table.orderRowId],
      foreignColumns: [tpShopOrder.tenantKey, tpShopOrder.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_transaction_tenant_fk",
      columns: [table.tenantKey, table.transactionRowId],
      foreignColumns: [tpTransaction.tenantKey, tpTransaction.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_ticket_tenant_fk",
      columns: [table.tenantKey, table.ticketRowId],
      foreignColumns: [tpTicket.tenantKey, tpTicket.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [tpProduct.tenantKey, tpProduct.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_cancellation_tenant_fk",
      columns: [table.tenantKey, table.cancellationRowId],
      foreignColumns: [tpCancellation.tenantKey, tpCancellation.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_voucher_tenant_fk",
      columns: [table.tenantKey, table.voucherRowId],
      foreignColumns: [tpVoucher.tenantKey, tpVoucher.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_donation_tenant_fk",
      columns: [table.tenantKey, table.donationRowId],
      foreignColumns: [tpDonation.tenantKey, tpDonation.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_fee_tenant_fk",
      columns: [table.tenantKey, table.feeRowId],
      foreignColumns: [tpFee.tenantKey, tpFee.rowId]
    }),
    foreignKey({
      name: "tp_posting_line_reversal_tenant_fk",
      columns: [table.tenantKey, table.reversalOfRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("tp_posting_line_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc()),
    index("tp_posting_line_tenant_ticket_effective_idx").on(
      table.tenantKey,
      table.ticketRowId,
      table.effectiveAt.desc()
    )
  ]
);

export const analyticsEventDailyMetric = ticketpayAnalyticsSchema.table(
  "tp_event_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    currencyCode: text("currency_code"),
    orderCount: integer("order_count").notNull().default(0),
    ticketIssuedCount: integer("ticket_issued_count").notNull().default(0),
    ticketCancelledCount: integer("ticket_cancelled_count").notNull().default(0),
    checkInCount: integer("check_in_count").notNull().default(0),
    visitorCount: integer("visitor_count"),
    grossAmountCents: bigintExact("gross_amount_cents")
      .notNull()
      .default(sql`0`),
    feeAmountCents: bigintExact("fee_amount_cents")
      .notNull()
      .default(sql`0`),
    donationAmountCents: bigintExact("donation_amount_cents")
      .notNull()
      .default(sql`0`),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("tp_event_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_event_daily_metric_tenant_date_event_currency_unique").on(
      table.tenantKey,
      table.metricDate,
      table.eventRowId,
      table.currencyCode
    ),
    foreignKey({
      name: "tp_event_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_event_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    }),
    index("tp_event_daily_metric_tenant_event_date_idx").on(
      table.tenantKey,
      table.eventRowId,
      table.metricDate.desc()
    )
  ]
);

export const analyticsProductDailyMetric = ticketpayAnalyticsSchema.table(
  "tp_product_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id"),
    productRowId: uuid("product_row_id").notNull(),
    currencyCode: text("currency_code"),
    soldCount: integer("sold_count").notNull().default(0),
    cancelledCount: integer("cancelled_count").notNull().default(0),
    checkedInCount: integer("checked_in_count").notNull().default(0),
    grossAmountCents: bigintExact("gross_amount_cents")
      .notNull()
      .default(sql`0`),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("tp_product_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_product_daily_metric_tenant_date_product_currency_unique").on(
      table.tenantKey,
      table.metricDate,
      table.productRowId,
      table.currencyCode
    ),
    foreignKey({
      name: "tp_product_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_product_daily_metric_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [tpProduct.tenantKey, tpProduct.rowId]
    }),
    foreignKey({
      name: "tp_product_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

export const analyticsCampaignDailyMetric = ticketpayAnalyticsSchema.table(
  "tp_campaign_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id"),
    campaignRowId: uuid("campaign_row_id").notNull(),
    clicks: integer("clicks").notNull().default(0),
    sales: integer("sales").notNull().default(0),
    conversionRate: numeric("conversion_rate"),
    revenueCents: bigintExact("revenue_cents"),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("tp_campaign_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_campaign_daily_metric_tenant_date_campaign_unique").on(
      table.tenantKey,
      table.metricDate,
      table.campaignRowId
    ),
    foreignKey({
      name: "tp_campaign_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_campaign_daily_metric_campaign_tenant_fk",
      columns: [table.tenantKey, table.campaignRowId],
      foreignColumns: [tpCampaign.tenantKey, tpCampaign.rowId]
    }),
    foreignKey({
      name: "tp_campaign_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

export const analyticsFinanceDailyMetric = ticketpayAnalyticsSchema.table(
  "tp_finance_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id"),
    currencyCode: text("currency_code").notNull(),
    sourceGrossAmountCents: bigintExact("source_gross_amount_cents")
      .notNull()
      .default(sql`0`),
    sourceFeeAmountCents: bigintExact("source_fee_amount_cents")
      .notNull()
      .default(sql`0`),
    sourceDonationAmountCents: bigintExact("source_donation_amount_cents")
      .notNull()
      .default(sql`0`),
    reconciledAmountCents: bigintExact("reconciled_amount_cents"),
    varianceAmountCents: bigintExact("variance_amount_cents"),
    financialStatus: text("financial_status", { enum: ticketpayFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("tp_finance_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_finance_daily_metric_tenant_date_event_currency_unique").on(
      table.tenantKey,
      table.metricDate,
      table.eventRowId,
      table.currencyCode
    ),
    foreignKey({
      name: "tp_finance_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    foreignKey({
      name: "tp_finance_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

/**
 * Manual finance confirmation remains separate from source observations. It
 * supports reporting, but it is neither a payment integration nor a GL entry.
 */
export const financeReconciliation = ticketpayAnalyticsSchema.table(
  "tp_finance_reconciliation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    currencyCode: text("currency_code").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    sourceAmountCents: bigintExact("source_amount_cents"),
    reconciledAmountCents: bigintExact("reconciled_amount_cents"),
    varianceAmountCents: bigintExact("variance_amount_cents"),
    financialStatus: text("financial_status", { enum: ticketpayFinancialStatusValues })
      .notNull()
      .default("awaiting_reconciliation"),
    approvalStatus: text("approval_status", { enum: ticketpayFinanceApprovalStatusValues })
      .notNull()
      .default("draft"),
    evidenceReference: text("evidence_reference"),
    revision: integer("revision").notNull().default(1),
    approvedAt: timestamptz("approved_at"),
    recordedAt: timestamptz("recorded_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("tp_finance_reconciliation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("tp_finance_reconciliation_tenant_period_revision_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.currencyCode,
      table.periodStart,
      table.periodEnd,
      table.revision
    ),
    foreignKey({
      name: "tp_finance_reconciliation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [tpEvent.tenantKey, tpEvent.rowId]
    }),
    index("tp_finance_reconciliation_tenant_recorded_idx").on(
      table.tenantKey,
      table.recordedAt.desc()
    )
  ]
);

/** All physical tables available to `drizzle(nodePgPool, { schema })`. */
export const ticketpayStoreSchema = {
  ticketpaySyncScope,
  syncRun,
  ticketpayResourceCapability,
  ticketpaySyncCursor,
  sourceRecord,
  sourceRevision,
  tpShop,
  tpEvent,
  tpProduct,
  tpCampaign,
  tpShopOrder,
  tpTransaction,
  tpTicket,
  tpSoldArticle,
  tpCancellation,
  tpVisitorSnapshot,
  tpEmployee,
  tpVoucher,
  tpDonation,
  tpFee,
  postingGroup,
  postingLine,
  analyticsEventDailyMetric,
  analyticsProductDailyMetric,
  analyticsCampaignDailyMetric,
  analyticsFinanceDailyMetric,
  financeReconciliation
} as const;

export type TicketpayStoreSchema = typeof ticketpayStoreSchema;

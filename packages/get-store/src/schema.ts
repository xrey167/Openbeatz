import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  type AnyPgColumn,
  unique,
  uuid
} from "drizzle-orm/pg-core";

/**
 * This package owns a GET-only PostgreSQL database. It intentionally has no
 * foreign key, migration chain, or checkpoint dependency on Odoo, TicketPAY,
 * or the legacy analytics store.
 */
export const getSchema = pgSchema("get");
export const getHistorySchema = pgSchema("get_history");
export const getLedgerSchema = pgSchema("get_ledger");
export const getAnalyticsSchema = pgSchema("get_analytics");
export const getSyncSchema = pgSchema("get_sync");

const timestamptz = <TName extends string>(name: TName) =>
  timestamp(name, { mode: "date", withTimezone: true });
const bigintExact = <TName extends string>(name: TName) => bigint(name, { mode: "bigint" });

/**
 * Contract-backed GET exports plus normalized child collections. A resource
 * with no account-wide safe enumeration (`tag_states`/`tag_overviews`) stays
 * disabled until the importer has an explicitly authorized selector.
 */
export const getResourceValues = [
  "projects",
  "sites",
  "areas",
  "companies",
  "units",
  "fields",
  "product_lists",
  "products",
  "product_variants",
  "accounting_categories",
  "tickets",
  "transactions",
  "transaction_items",
  "tax_rates",
  "tag_assignments",
  "tag_blacklists",
  "tag_changes",
  "tag_change_items",
  "ticket_changes",
  "ticket_change_items",
  "ticket_change_applies",
  "work_time_stamps",
  "work_times",
  "ticket_validations",
  "tag_states",
  "tag_overviews"
] as const;

export const getPostingKindValues = [
  "opening_balance",
  "project_observed",
  "site_activated",
  "site_archived",
  "company_observed",
  "product_defined",
  "product_variant_observed",
  "ticket_observed",
  "ticket_cancelled",
  "transaction_observed",
  "tag_accredited",
  "tag_assignment_revoked",
  "tag_blacklisted",
  "tag_change_requested",
  "tag_change_applied",
  "ticket_change_requested",
  "ticket_change_applied",
  "ticket_validated",
  "ticket_validation_reversed",
  "work_started",
  "work_ended",
  "work_recorded",
  "credit_balance_observed",
  "correction",
  "reversal"
] as const;

export const getFinancialStatusValues = [
  "source_observed",
  "awaiting_reconciliation",
  "reconciled",
  "variance"
] as const;

export const getFinanceApprovalStatusValues = [
  "draft",
  "submitted",
  "approved",
  "rejected"
] as const;

export const getSyncScope = getSyncSchema.table(
  "get_sync_scope",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    /** GET may only be fetched through an approved project-restricted request. */
    discoveryMode: text("discovery_mode", { enum: ["configured_project_allowlist"] })
      .notNull()
      .default("configured_project_allowlist"),
    scopeHash: text("scope_hash").notNull(),
    allowedProjectSourceIds: text("allowed_project_source_ids").array().notNull(),
    restrictedFetchVerified: boolean("restricted_fetch_verified").notNull().default(false),
    activeResources: text("active_resources").array().notNull(),
    discoveredAt: timestamptz("discovered_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("get_sync_scope_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_sync_scope_tenant_hash_unique").on(table.tenantKey, table.scopeHash),
    index("get_sync_scope_tenant_observed_idx").on(table.tenantKey, table.observedAt.desc())
  ]
);

export const syncRun = getSyncSchema.table(
  "get_sync_run",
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
    unique("get_sync_run_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_sync_run_tenant_scope_fence_unique").on(
      table.tenantKey,
      table.scopeRowId,
      table.fence
    ),
    foreignKey({
      name: "get_sync_run_scope_tenant_fk",
      columns: [table.tenantKey, table.scopeRowId],
      foreignColumns: [getSyncScope.tenantKey, getSyncScope.rowId]
    }),
    index("get_sync_run_tenant_status_started_idx").on(
      table.tenantKey,
      table.status,
      table.startedAt.desc()
    )
  ]
);

export const getResourceCapability = getSyncSchema.table(
  "get_resource_capability",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: getResourceValues }).notNull(),
    importEnabled: boolean("import_enabled").notNull().default(false),
    contractState: text("contract_state", { enum: ["validated", "unverified", "disabled"] })
      .notNull()
      .default("unverified"),
    /** Required for tag/session resources; it points to the approved selector policy, never raw tags. */
    selectorPolicyReference: text("selector_policy_reference"),
    lastValidatedAt: timestamptz("last_validated_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("get_resource_capability_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_resource_capability_tenant_resource_unique").on(table.tenantKey, table.resource)
  ]
);

export const getSyncCursor = getSyncSchema.table(
  "get_sync_cursor",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: getResourceValues }).notNull(),
    projectSourceId: text("project_source_id"),
    cursorValue: text("cursor_value"),
    lastSourceUpdatedAt: timestamptz("last_source_updated_at"),
    lastSyncRunRowId: uuid("last_sync_run_row_id"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("get_sync_cursor_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_sync_cursor_tenant_resource_project_unique")
      .on(table.tenantKey, table.resource, table.projectSourceId)
      .nullsNotDistinct(),
    foreignKey({
      name: "get_sync_cursor_run_tenant_fk",
      columns: [table.tenantKey, table.lastSyncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

/** Stable GET identity. The source ID is never exposed to reader views. */
export const sourceRecord = getHistorySchema.table(
  "get_source_record",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    resource: text("resource", { enum: getResourceValues }).notNull(),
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
    unique("get_source_record_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_source_record_tenant_resource_source_unique").on(
      table.tenantKey,
      table.resource,
      table.sourceId
    ),
    unique("get_source_record_tenant_resource_hmac_unique").on(
      table.tenantKey,
      table.resource,
      table.sourceHmac
    ),
    foreignKey({
      name: "get_source_record_sync_run_tenant_fk",
      columns: [table.tenantKey, table.lastSyncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    }),
    index("get_source_record_tenant_resource_seen_idx").on(
      table.tenantKey,
      table.resource,
      table.lastObservedAt.desc()
    )
  ]
);

/** Immutable allowlisted source history. It never stores provider raw JSON. */
export const sourceRevision = getHistorySchema.table(
  "get_source_revision",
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
    unique("get_source_revision_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_source_revision_tenant_row_record_unique").on(
      table.tenantKey,
      table.rowId,
      table.sourceRecordRowId
    ),
    unique("get_source_revision_tenant_record_hash_unique").on(
      table.tenantKey,
      table.sourceRecordRowId,
      table.projectionHash
    ),
    foreignKey({
      name: "get_source_revision_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "get_source_revision_sync_run_tenant_fk",
      columns: [table.tenantKey, table.syncRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    }),
    index("get_source_revision_tenant_record_observed_idx").on(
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

export const getProject = getSchema.table(
  "get_project",
  {
    ...mirrorIdentityColumns(),
    name: text("name"),
    shortId: text("short_id"),
    currencySymbol: text("currency_symbol"),
    beginsAt: timestamptz("begins_at"),
    endsAt: timestamptz("ends_at")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_project"),
    index("get_project_tenant_begin_idx").on(table.tenantKey, table.beginsAt.desc())
  ]
);

/** Unit rows are imported before companies; the company ID remains a source reference. */
export const getUnit = getSchema.table(
  "get_unit",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    parentUnitSourceId: text("parent_unit_source_id"),
    parentUnitRowId: uuid("parent_unit_row_id"),
    companySourceId: text("company_source_id"),
    name: text("name"),
    accessNumber: integer("access_number"),
    managerQuery: text("manager_query"),
    /** `provider` = read from the GET master-data endpoint; otherwise derived from mirrored movements. */
    derivation: text("derivation", { enum: ["provider", "transactions", "transaction_items"] })
      .notNull()
      .default("provider")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_unit"),
    foreignKey({
      name: "get_unit_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_unit_parent_tenant_fk",
      columns: [table.tenantKey, table.parentUnitRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("get_unit_tenant_project_idx").on(table.tenantKey, table.projectRowId)
  ]
);

export const getCompany = getSchema.table(
  "get_company",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    name: text("name"),
    countryIso: text("country_iso"),
    vatIdHmac: text("vat_id_hmac"),
    glnHmac: text("gln_hmac"),
    taxNumberHmac: text("tax_number_hmac")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_company"),
    foreignKey({
      name: "get_company_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_company_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    index("get_company_tenant_project_name_idx").on(table.tenantKey, table.projectRowId, table.name)
  ]
);

export const getArea = getSchema.table(
  "get_area",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    parentAreaSourceId: text("parent_area_source_id"),
    parentAreaRowId: uuid("parent_area_row_id"),
    areaKey: text("area_key"),
    name: text("name"),
    maxPaxCount: integer("max_pax_count"),
    countedWorkerTypes: text("counted_worker_types").array()
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_area"),
    foreignKey({
      name: "get_area_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_area_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_area_parent_tenant_fk",
      columns: [table.tenantKey, table.parentAreaRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("get_area_tenant_project_idx").on(table.tenantKey, table.projectRowId)
  ]
);

export const getSite = getSchema.table(
  "get_site",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    checkInAreaSourceId: text("check_in_area_source_id"),
    checkInAreaRowId: uuid("check_in_area_row_id"),
    checkOutAreaSourceId: text("check_out_area_source_id"),
    checkOutAreaRowId: uuid("check_out_area_row_id"),
    name: text("name"),
    status: text("status", { enum: ["Unknown", "Initialized", "Active", "Archived"] }).notNull(),
    /** `provider` = read from the GET master-data endpoint; otherwise derived from mirrored movements. */
    derivation: text("derivation", { enum: ["provider", "transactions", "transaction_items"] })
      .notNull()
      .default("provider")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_site"),
    foreignKey({
      name: "get_site_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_site_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_site_checkin_area_tenant_fk",
      columns: [table.tenantKey, table.checkInAreaRowId],
      foreignColumns: [getArea.tenantKey, getArea.rowId]
    }),
    foreignKey({
      name: "get_site_checkout_area_tenant_fk",
      columns: [table.tenantKey, table.checkOutAreaRowId],
      foreignColumns: [getArea.tenantKey, getArea.rowId]
    }),
    index("get_site_tenant_project_status_idx").on(
      table.tenantKey,
      table.projectRowId,
      table.status
    )
  ]
);

export const getField = getSchema.table(
  "get_field",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    fieldKey: text("field_key"),
    name: text("name"),
    description: text("description"),
    fieldType: text("field_type", { enum: ["Unknown", "Flag", "Counter"] }).notNull(),
    startBit: integer("start_bit").notNull(),
    numBits: integer("num_bits").notNull(),
    minValue: integer("min_value").notNull(),
    maxValue: integer("max_value").notNull()
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_field"),
    foreignKey({
      name: "get_field_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    })
  ]
);

export const getProductList = getSchema.table(
  "get_product_list",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    name: text("name")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_product_list"),
    foreignKey({
      name: "get_product_list_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_product_list_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    })
  ]
);

export const getProduct = getSchema.table(
  "get_product",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    productListSourceId: text("product_list_source_id"),
    productListRowId: uuid("product_list_row_id"),
    name: text("name"),
    color: text("color"),
    productType: text("product_type").notNull(),
    externalIdHmac: text("external_id_hmac"),
    eanHmac: text("ean_hmac"),
    productKey: text("product_key"),
    /** `provider` = read from the GET master-data endpoint; otherwise derived from mirrored movements. */
    derivation: text("derivation", { enum: ["provider", "transactions", "transaction_items"] })
      .notNull()
      .default("provider")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_product"),
    foreignKey({
      name: "get_product_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_product_list_tenant_fk",
      columns: [table.tenantKey, table.productListRowId],
      foreignColumns: [getProductList.tenantKey, getProductList.rowId]
    }),
    index("get_product_tenant_project_name_idx").on(table.tenantKey, table.projectRowId, table.name)
  ]
);

export const getProductVariant = getSchema.table(
  "get_product_variant",
  {
    ...mirrorIdentityColumns(),
    productSourceId: text("product_source_id").notNull(),
    productRowId: uuid("product_row_id").notNull(),
    variantOrdinal: integer("variant_ordinal").notNull(),
    externalIdHmac: text("external_id_hmac"),
    priceInCredits: numeric("price_in_credits"),
    giftPartCredits: numeric("gift_part_credits"),
    enableFieldQuery: boolean("enable_field_query"),
    accountingCategoryName: text("accounting_category_name"),
    taxRate: numeric("tax_rate").notNull(),
    isDefault: boolean("is_default"),
    variantKey: text("variant_key"),
    /** `provider` = read from the GET master-data endpoint; otherwise derived from mirrored movements. */
    derivation: text("derivation", { enum: ["provider", "transactions", "transaction_items"] })
      .notNull()
      .default("provider")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_product_variant"),
    foreignKey({
      name: "get_product_variant_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [getProduct.tenantKey, getProduct.rowId]
    }),
    unique("get_product_variant_tenant_product_ordinal_unique").on(
      table.tenantKey,
      table.productRowId,
      table.variantOrdinal
    )
  ]
);

export const getAccountingCategory = getSchema.table(
  "get_accounting_category",
  {
    ...mirrorIdentityColumns(),
    categoryKey: text("category_key"),
    name: text("name")
  },
  (table) => [...mirrorIdentityConstraints(table, "get_accounting_category")]
);

/**
 * Ticket PII and barcode values are HMACs only; no holder profile is mirrored.
 * Type name and alias are kept in clear text only for tickets an integration
 * imported (`source_name` like `TicketpayNewApi_<event>`); for hand-made
 * tickets they can carry company or person names and exist only as HMAC.
 */
export const getTicket = getSchema.table(
  "get_ticket",
  {
    ...mirrorIdentityColumns(),
    /** Derived from the GET request path, because the response omits projectId. */
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    externalIdHmac: text("external_id_hmac"),
    barcodeHmac: text("barcode_hmac"),
    masterBarcodeHmac: text("master_barcode_hmac"),
    ticketTypeName: text("ticket_type_name"),
    /** HMAC (`ticket-type-name`) of the type name, for every ticket. */
    ticketTypeNameHmac: text("ticket_type_name_hmac"),
    ticketTypeAlias: text("ticket_type_alias"),
    cancelled: boolean("cancelled").notNull(),
    /** Whether the holder entered a company; the company name itself is not stored. */
    hasCompanyName: boolean("has_company_name"),
    /** Integration name (`<Name>Api_<id>`) or `manual`; never a staff member's name. */
    sourceName: text("source_name"),
    realCredits: numeric("real_credits"),
    giftCredits: numeric("gift_credits")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_ticket"),
    foreignKey({
      name: "get_ticket_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    index("get_ticket_tenant_project_cancelled_idx").on(
      table.tenantKey,
      table.projectRowId,
      table.cancelled
    )
  ]
);

/**
 * A GET transaction. Its positions (`finances` in the GET OpenAPI contract)
 * live in `get_transaction_item`; the chip session is stored only as an HMAC.
 */
export const transaction = getSchema.table(
  "get_transaction",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    siteSourceId: text("site_source_id"),
    siteRowId: uuid("site_row_id"),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    siteName: text("site_name"),
    unitName: text("unit_name"),
    totalCreditsGross: numeric("total_credits_gross").notNull(),
    realCreditsGross: numeric("real_credits_gross").notNull(),
    giftCreditsGross: numeric("gift_credits_gross").notNull(),
    currencyValueGross: numeric("currency_value_gross").notNull(),
    status: text("status").notNull(),
    transactionAt: timestamptz("transaction_at"),
    serverReceivedAt: timestamptz("server_received_at").notNull(),
    receiptNumberHmac: text("receipt_number_hmac"),
    transactionType: text("transaction_type").notNull(),
    /** HMAC of the chip session (`tagSession`); joins a transaction to its tag assignment. */
    tagSessionHmac: text("tag_session_hmac"),
    /** Payment method of the transaction (`payment`: name, provider, brand, variant). */
    paymentName: text("payment_name"),
    paymentProvider: text("payment_provider"),
    paymentBrand: text("payment_brand"),
    paymentVariant: text("payment_variant")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_transaction"),
    foreignKey({
      name: "get_transaction_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_transaction_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    }),
    foreignKey({
      name: "get_transaction_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    index("get_transaction_tenant_project_received_idx").on(
      table.tenantKey,
      table.projectRowId,
      table.serverReceivedAt.desc()
    ),
    index("get_transaction_tenant_tag_session_idx").on(table.tenantKey, table.tagSessionHmac)
  ]
);

/**
 * One transaction position (`FinanceModel`): which product or variant was
 * sold, topped up, refunded or paid out, how many, and for how many credits.
 * Product, variant and accounting category are joined only by their GET ids.
 */
export const getTransactionItem = getSchema.table(
  "get_transaction_item",
  {
    ...mirrorIdentityColumns(),
    transactionSourceId: text("transaction_source_id").notNull(),
    transactionRowId: uuid("transaction_row_id").notNull(),
    itemOrdinal: integer("item_ordinal").notNull(),
    itemType: text("item_type").notNull(),
    productSourceId: text("product_source_id"),
    productRowId: uuid("product_row_id"),
    productVariantSourceId: text("product_variant_source_id"),
    productVariantRowId: uuid("product_variant_row_id"),
    productKey: text("product_key"),
    productVariantKey: text("product_variant_key"),
    /** Product EAN of a sale; always NULL for `TicketValidation`, whose `productEan` is the ticket barcode. */
    productEan: text("product_ean"),
    /** HMAC (`ticket-barcode`) of the scanned ticket of a `TicketValidation`; equals get_ticket.barcode_hmac. */
    ticketBarcodeHmac: text("ticket_barcode_hmac"),
    /** Position name; chip numbers in it are replaced by `[tag]`. */
    name: text("name"),
    itemCount: numeric("item_count"),
    itemTotalCreditsGross: numeric("item_total_credits_gross"),
    itemRealCreditsGross: numeric("item_real_credits_gross"),
    itemGiftCreditsGross: numeric("item_gift_credits_gross"),
    itemCurrencyValueGross: numeric("item_currency_value_gross"),
    taxRate: numeric("tax_rate"),
    taxRateName: text("tax_rate_name"),
    accountingCategorySourceId: text("accounting_category_source_id"),
    accountingCategoryRowId: uuid("accounting_category_row_id"),
    accountingCategoryName: text("accounting_category_name")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_transaction_item"),
    foreignKey({
      name: "get_transaction_item_parent_tenant_fk",
      columns: [table.tenantKey, table.transactionRowId],
      foreignColumns: [transaction.tenantKey, transaction.rowId]
    }),
    foreignKey({
      name: "get_transaction_item_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [getProduct.tenantKey, getProduct.rowId]
    }),
    foreignKey({
      name: "get_transaction_item_variant_tenant_fk",
      columns: [table.tenantKey, table.productVariantRowId],
      foreignColumns: [getProductVariant.tenantKey, getProductVariant.rowId]
    }),
    foreignKey({
      name: "get_transaction_item_accounting_category_tenant_fk",
      columns: [table.tenantKey, table.accountingCategoryRowId],
      foreignColumns: [getAccountingCategory.tenantKey, getAccountingCategory.rowId]
    }),
    unique("get_transaction_item_tenant_parent_ordinal_unique").on(
      table.tenantKey,
      table.transactionRowId,
      table.itemOrdinal
    ),
    index("get_transaction_item_tenant_product_idx").on(table.tenantKey, table.productRowId),
    index("get_transaction_item_tenant_ticket_barcode_idx").on(
      table.tenantKey,
      table.ticketBarcodeHmac
    )
  ]
);

/** GET tax rates belong to the account and are reused by every project. */
export const getTaxRate = getSchema.table(
  "get_tax_rate",
  {
    ...mirrorIdentityColumns(),
    name: text("name"),
    rate: numeric("rate").notNull()
  },
  (table) => [...mirrorIdentityConstraints(table, "get_tax_rate")]
);

/** The projects whose tax-rate endpoint returned a rate; one rate can serve many projects. */
export const getTaxRateProject = getSchema.table(
  "get_tax_rate_project",
  {
    rowId: uuid("row_id").primaryKey().defaultRandom(),
    tenantKey: text("tenant_key").notNull(),
    taxRateRowId: uuid("tax_rate_row_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    taxRateSourceId: text("tax_rate_source_id").notNull(),
    projectSourceId: text("project_source_id").notNull(),
    firstSeenAt: timestamptz("first_seen_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    lastSeenAt: timestamptz("last_seen_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_tax_rate_project_tenant_pair_unique").on(
      table.tenantKey,
      table.taxRateRowId,
      table.projectRowId
    ),
    foreignKey({
      name: "get_tax_rate_project_rate_tenant_fk",
      columns: [table.tenantKey, table.taxRateRowId],
      foreignColumns: [getTaxRate.tenantKey, getTaxRate.rowId]
    }),
    foreignKey({
      name: "get_tax_rate_project_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    index("get_tax_rate_project_tenant_project_idx").on(table.tenantKey, table.projectRowId)
  ]
);

export const getTagAssignment = getSchema.table(
  "get_tag_assignment",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    ticketSourceId: text("ticket_source_id"),
    ticketRowId: uuid("ticket_row_id"),
    tagSessionHmac: text("tag_session_hmac"),
    externalTicketIdHmac: text("external_ticket_id_hmac"),
    assignmentType: text("assignment_type", { enum: ["Accredit", "TicketScan"] }).notNull(),
    status: text("status", { enum: ["Ok", "Revoked"] }).notNull(),
    isIdentityProvider: boolean("is_identity_provider").notNull(),
    isPrimaryIdentity: boolean("is_primary_identity").notNull(),
    ticketTypeIdHmac: text("ticket_type_id_hmac"),
    ticketTypeKey: text("ticket_type_key")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_assignment"),
    foreignKey({
      name: "get_tag_assignment_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_tag_assignment_ticket_tenant_fk",
      columns: [table.tenantKey, table.ticketRowId],
      foreignColumns: [getTicket.tenantKey, getTicket.rowId]
    }),
    index("get_tag_assignment_tenant_project_status_idx").on(
      table.tenantKey,
      table.projectRowId,
      table.status
    )
  ]
);

export const getTagBlacklist = getSchema.table(
  "get_tag_blacklist",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    tagNumberHmac: text("tag_number_hmac"),
    tagSessionCounter: integer("tag_session_counter").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    blockOnSite: boolean("block_on_site"),
    blockOnline: boolean("block_online")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_blacklist"),
    foreignKey({
      name: "get_tag_blacklist_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_tag_blacklist_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    })
  ]
);

export const getTagChange = getSchema.table(
  "get_tag_change",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    transactionSourceId: text("transaction_source_id").notNull(),
    transactionRowId: uuid("transaction_row_id"),
    unitSourceId: text("unit_source_id").notNull(),
    unitRowId: uuid("unit_row_id"),
    siteSourceId: text("site_source_id").notNull(),
    siteRowId: uuid("site_row_id"),
    externalReferenceHmac: text("external_reference_hmac"),
    tagSessionHmac: text("tag_session_hmac"),
    referenceDate: text("reference_date").notNull(),
    cancellationRequested: boolean("cancellation_requested").notNull(),
    status: text("status", { enum: ["Pending", "Written", "Failed", "Cancelled"] }).notNull(),
    itemCount: integer("item_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_change"),
    foreignKey({
      name: "get_tag_change_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_tag_change_transaction_tenant_fk",
      columns: [table.tenantKey, table.transactionRowId],
      foreignColumns: [transaction.tenantKey, transaction.rowId]
    }),
    foreignKey({
      name: "get_tag_change_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_tag_change_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    })
  ]
);

export const getTagChangeItem = getSchema.table(
  "get_tag_change_item",
  {
    ...mirrorIdentityColumns(),
    tagChangeSourceId: text("tag_change_source_id").notNull(),
    tagChangeRowId: uuid("tag_change_row_id").notNull(),
    itemOrdinal: integer("item_ordinal").notNull(),
    referenceHmac: text("reference_hmac"),
    name: text("name"),
    taxRate: numeric("tax_rate").notNull(),
    accountingCategory: text("accounting_category"),
    changeCount: integer("change_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_change_item"),
    foreignKey({
      name: "get_tag_change_item_parent_tenant_fk",
      columns: [table.tenantKey, table.tagChangeRowId],
      foreignColumns: [getTagChange.tenantKey, getTagChange.rowId]
    }),
    unique("get_tag_change_item_tenant_parent_ordinal_unique").on(
      table.tenantKey,
      table.tagChangeRowId,
      table.itemOrdinal
    )
  ]
);

export const getTicketChange = getSchema.table(
  "get_ticket_change",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id").notNull(),
    unitRowId: uuid("unit_row_id"),
    siteSourceId: text("site_source_id").notNull(),
    siteRowId: uuid("site_row_id"),
    externalReferenceHmac: text("external_reference_hmac"),
    itemCount: integer("item_count").notNull().default(0),
    applyCount: integer("apply_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_ticket_change"),
    foreignKey({
      name: "get_ticket_change_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_ticket_change_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_ticket_change_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    })
  ]
);

export const getTicketChangeItem = getSchema.table(
  "get_ticket_change_item",
  {
    ...mirrorIdentityColumns(),
    ticketChangeSourceId: text("ticket_change_source_id").notNull(),
    ticketChangeRowId: uuid("ticket_change_row_id").notNull(),
    itemOrdinal: integer("item_ordinal").notNull(),
    referenceHmac: text("reference_hmac"),
    name: text("name"),
    taxRate: numeric("tax_rate").notNull(),
    accountingCategory: text("accounting_category"),
    changeCount: integer("change_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_ticket_change_item"),
    foreignKey({
      name: "get_ticket_change_item_parent_tenant_fk",
      columns: [table.tenantKey, table.ticketChangeRowId],
      foreignColumns: [getTicketChange.tenantKey, getTicketChange.rowId]
    }),
    unique("get_ticket_change_item_tenant_parent_ordinal_unique").on(
      table.tenantKey,
      table.ticketChangeRowId,
      table.itemOrdinal
    )
  ]
);

export const getTicketChangeApply = getSchema.table(
  "get_ticket_change_apply",
  {
    ...mirrorIdentityColumns(),
    ticketChangeSourceId: text("ticket_change_source_id").notNull(),
    ticketChangeRowId: uuid("ticket_change_row_id").notNull(),
    applyOrdinal: integer("apply_ordinal").notNull(),
    destinationTransactionSourceId: text("destination_transaction_source_id").notNull(),
    destinationTransactionRowId: uuid("destination_transaction_row_id"),
    appliedAt: timestamptz("applied_at").notNull(),
    tagSessionHmac: text("tag_session_hmac"),
    appliedOnline: boolean("applied_online").notNull(),
    tagChangeExternalReferenceHmac: text("tag_change_external_reference_hmac"),
    resultCount: integer("result_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_ticket_change_apply"),
    foreignKey({
      name: "get_ticket_change_apply_parent_tenant_fk",
      columns: [table.tenantKey, table.ticketChangeRowId],
      foreignColumns: [getTicketChange.tenantKey, getTicketChange.rowId]
    }),
    foreignKey({
      name: "get_ticket_change_apply_transaction_tenant_fk",
      columns: [table.tenantKey, table.destinationTransactionRowId],
      foreignColumns: [transaction.tenantKey, transaction.rowId]
    }),
    unique("get_ticket_change_apply_tenant_parent_ordinal_unique").on(
      table.tenantKey,
      table.ticketChangeRowId,
      table.applyOrdinal
    )
  ]
);

export const getWorkTimeStamp = getSchema.table(
  "get_work_time_stamp",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id").notNull(),
    unitRowId: uuid("unit_row_id"),
    siteSourceId: text("site_source_id"),
    siteRowId: uuid("site_row_id"),
    costCenterIdHmac: text("cost_center_id_hmac"),
    costCenterName: text("cost_center_name"),
    workerTagSessionHmac: text("worker_tag_session_hmac"),
    operatorTagSessionHmac: text("operator_tag_session_hmac"),
    stampType: text("stamp_type", { enum: ["Info", "Begin", "End"] }).notNull(),
    recordedAt: timestamptz("recorded_at").notNull(),
    rating: integer("rating").notNull()
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_work_time_stamp"),
    foreignKey({
      name: "get_work_time_stamp_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_work_time_stamp_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_work_time_stamp_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    })
  ]
);

export const getWorkTime = getSchema.table(
  "get_work_time",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    unitSourceId: text("unit_source_id").notNull(),
    unitRowId: uuid("unit_row_id"),
    workerTagSessionHmac: text("worker_tag_session_hmac"),
    beginStampSourceId: text("begin_stamp_source_id"),
    beginStampRowId: uuid("begin_stamp_row_id"),
    beginsAt: timestamptz("begins_at"),
    beginSiteSourceId: text("begin_site_source_id"),
    beginSiteRowId: uuid("begin_site_row_id"),
    beginCostCenterIdHmac: text("begin_cost_center_id_hmac"),
    endsAt: timestamptz("ends_at"),
    endStampSourceId: text("end_stamp_source_id"),
    endStampRowId: uuid("end_stamp_row_id"),
    endSiteSourceId: text("end_site_source_id"),
    endSiteRowId: uuid("end_site_row_id"),
    endCostCenterIdHmac: text("end_cost_center_id_hmac"),
    hours: numeric("hours"),
    seconds: integer("seconds"),
    rating: integer("rating")
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_work_time"),
    foreignKey({
      name: "get_work_time_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_work_time_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_work_time_begin_stamp_tenant_fk",
      columns: [table.tenantKey, table.beginStampRowId],
      foreignColumns: [getWorkTimeStamp.tenantKey, getWorkTimeStamp.rowId]
    }),
    foreignKey({
      name: "get_work_time_end_stamp_tenant_fk",
      columns: [table.tenantKey, table.endStampRowId],
      foreignColumns: [getWorkTimeStamp.tenantKey, getWorkTimeStamp.rowId]
    }),
    foreignKey({
      name: "get_work_time_begin_site_tenant_fk",
      columns: [table.tenantKey, table.beginSiteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    }),
    foreignKey({
      name: "get_work_time_end_site_tenant_fk",
      columns: [table.tenantKey, table.endSiteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    })
  ]
);

export const getTicketValidation = getSchema.table(
  "get_ticket_validation",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    ticketSourceId: text("ticket_source_id"),
    ticketRowId: uuid("ticket_row_id"),
    ticketTypeIdHmac: text("ticket_type_id_hmac"),
    barcodeHmac: text("barcode_hmac"),
    unitSourceId: text("unit_source_id"),
    unitRowId: uuid("unit_row_id"),
    siteSourceId: text("site_source_id"),
    siteRowId: uuid("site_row_id"),
    ticketDeclaredValid: boolean("ticket_declared_valid").notNull(),
    ticketValid: boolean("ticket_valid").notNull(),
    isReversal: boolean("is_reversal").notNull(),
    visits: integer("visits").notNull()
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_ticket_validation"),
    foreignKey({
      name: "get_ticket_validation_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_ticket_validation_ticket_tenant_fk",
      columns: [table.tenantKey, table.ticketRowId],
      foreignColumns: [getTicket.tenantKey, getTicket.rowId]
    }),
    foreignKey({
      name: "get_ticket_validation_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_ticket_validation_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    }),
    index("get_ticket_validation_tenant_project_observed_idx").on(
      table.tenantKey,
      table.projectRowId,
      table.observedAt.desc()
    )
  ]
);

/** Stable source identity comes from the explicitly requested tag/session selector. */
export const getTagState = getSchema.table(
  "get_tag_state",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    tagNumberHmac: text("tag_number_hmac"),
    sessionCounter: integer("session_counter"),
    rootTagNumberHmac: text("root_tag_number_hmac"),
    rootSessionCounter: integer("root_session_counter"),
    isRootTag: boolean("is_root_tag").notNull(),
    isBlocked: boolean("is_blocked").notNull(),
    lastStateAt: timestamptz("last_state_at"),
    managerGroup: integer("manager_group"),
    normalCredits: numeric("normal_credits"),
    pureGiftCredits: numeric("pure_gift_credits"),
    preGiftCredits: numeric("pre_gift_credits"),
    totalCredits: numeric("total_credits"),
    creditsForPayout: numeric("credits_for_payout"),
    projectFlagFieldCount: integer("project_flag_field_count").notNull().default(0),
    projectCounterFieldCount: integer("project_counter_field_count").notNull().default(0),
    projectTextFieldCount: integer("project_text_field_count").notNull().default(0)
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_state"),
    foreignKey({
      name: "get_tag_state_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    })
  ]
);

/** This is a point-in-time balance response, not a general tag directory. */
export const getTagOverview = getSchema.table(
  "get_tag_overview",
  {
    ...mirrorIdentityColumns(),
    projectSourceId: text("project_source_id").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    tagNumberHmac: text("tag_number_hmac"),
    sessionCounter: integer("session_counter").notNull(),
    availableCredits: numeric("available_credits").notNull(),
    lockedCredits: numeric("locked_credits").notNull()
  },
  (table) => [
    ...mirrorIdentityConstraints(table, "get_tag_overview"),
    foreignKey({
      name: "get_tag_overview_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    })
  ]
);

export const postingGroup = getLedgerSchema.table(
  "get_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    sourceRevisionRowId: uuid("source_revision_row_id").notNull(),
    projectRowId: uuid("project_row_id"),
    operationKind: text("operation_kind", { enum: getPostingKindValues }).notNull(),
    isOpeningBalance: boolean("is_opening_balance").notNull().default(false),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("get_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_posting_group_tenant_revision_operation_unique").on(
      table.tenantKey,
      table.sourceRevisionRowId,
      table.operationKind
    ),
    unique("get_posting_group_tenant_row_origin_unique").on(
      table.tenantKey,
      table.rowId,
      table.sourceRecordRowId,
      table.sourceRevisionRowId
    ),
    foreignKey({
      name: "get_posting_group_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "get_posting_group_revision_tenant_fk",
      columns: [table.tenantKey, table.sourceRevisionRowId, table.sourceRecordRowId],
      foreignColumns: [
        sourceRevision.tenantKey,
        sourceRevision.rowId,
        sourceRevision.sourceRecordRowId
      ]
    }),
    foreignKey({
      name: "get_posting_group_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    index("get_posting_group_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc())
  ]
);

/**
 * Append-only Navision-style GET movements. No product revenue is invented:
 * GET's current transaction contract has no line-to-product relationship.
 */
export const postingLine = getLedgerSchema.table(
  "get_posting_line",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    entryNo: bigintExact("entry_no")
      .notNull()
      .default(sql`nextval('get_ledger.get_posting_line_entry_no_seq'::regclass)`),
    postingGroupRowId: uuid("posting_group_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    sourceRevisionRowId: uuid("source_revision_row_id").notNull(),
    projectRowId: uuid("project_row_id"),
    siteRowId: uuid("site_row_id"),
    unitRowId: uuid("unit_row_id"),
    companyRowId: uuid("company_row_id"),
    productRowId: uuid("product_row_id"),
    ticketRowId: uuid("ticket_row_id"),
    transactionRowId: uuid("transaction_row_id"),
    tagAssignmentRowId: uuid("tag_assignment_row_id"),
    ticketValidationRowId: uuid("ticket_validation_row_id"),
    workTimeRowId: uuid("work_time_row_id"),
    postingKind: text("posting_kind", { enum: getPostingKindValues }).notNull(),
    postingLeg: integer("posting_leg").notNull().default(1),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    validationDelta: integer("validation_delta").notNull().default(0),
    creditDelta: numeric("credit_delta")
      .notNull()
      .default(sql`0`),
    currencyValueGross: numeric("currency_value_gross"),
    workSecondsDelta: integer("work_seconds_delta").notNull().default(0),
    currencySymbol: text("currency_symbol"),
    financialStatus: text("financial_status", { enum: getFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    reversalOfRowId: uuid("reversal_of_row_id"),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("get_posting_line_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_posting_line_tenant_entry_unique").on(table.tenantKey, table.entryNo),
    unique("get_posting_line_tenant_revision_kind_leg_unique").on(
      table.tenantKey,
      table.sourceRevisionRowId,
      table.postingKind,
      table.postingLeg
    ),
    foreignKey({
      name: "get_posting_line_group_tenant_fk",
      columns: [table.tenantKey, table.postingGroupRowId],
      foreignColumns: [postingGroup.tenantKey, postingGroup.rowId]
    }),
    foreignKey({
      name: "get_posting_line_group_origin_tenant_fk",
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
      name: "get_posting_line_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "get_posting_line_revision_tenant_fk",
      columns: [table.tenantKey, table.sourceRevisionRowId],
      foreignColumns: [sourceRevision.tenantKey, sourceRevision.rowId]
    }),
    foreignKey({
      name: "get_posting_line_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_posting_line_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    }),
    foreignKey({
      name: "get_posting_line_unit_tenant_fk",
      columns: [table.tenantKey, table.unitRowId],
      foreignColumns: [getUnit.tenantKey, getUnit.rowId]
    }),
    foreignKey({
      name: "get_posting_line_company_tenant_fk",
      columns: [table.tenantKey, table.companyRowId],
      foreignColumns: [getCompany.tenantKey, getCompany.rowId]
    }),
    foreignKey({
      name: "get_posting_line_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [getProduct.tenantKey, getProduct.rowId]
    }),
    foreignKey({
      name: "get_posting_line_ticket_tenant_fk",
      columns: [table.tenantKey, table.ticketRowId],
      foreignColumns: [getTicket.tenantKey, getTicket.rowId]
    }),
    foreignKey({
      name: "get_posting_line_transaction_tenant_fk",
      columns: [table.tenantKey, table.transactionRowId],
      foreignColumns: [transaction.tenantKey, transaction.rowId]
    }),
    foreignKey({
      name: "get_posting_line_tag_assignment_tenant_fk",
      columns: [table.tenantKey, table.tagAssignmentRowId],
      foreignColumns: [getTagAssignment.tenantKey, getTagAssignment.rowId]
    }),
    foreignKey({
      name: "get_posting_line_ticket_validation_tenant_fk",
      columns: [table.tenantKey, table.ticketValidationRowId],
      foreignColumns: [getTicketValidation.tenantKey, getTicketValidation.rowId]
    }),
    foreignKey({
      name: "get_posting_line_work_time_tenant_fk",
      columns: [table.tenantKey, table.workTimeRowId],
      foreignColumns: [getWorkTime.tenantKey, getWorkTime.rowId]
    }),
    foreignKey({
      name: "get_posting_line_reversal_tenant_fk",
      columns: [table.tenantKey, table.reversalOfRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("get_posting_line_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc())
  ]
);

export const analyticsProjectDailyMetric = getAnalyticsSchema.table(
  "get_project_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    currencySymbol: text("currency_symbol"),
    transactionCount: integer("transaction_count").notNull().default(0),
    ticketObservedCount: integer("ticket_observed_count").notNull().default(0),
    ticketCancelledCount: integer("ticket_cancelled_count").notNull().default(0),
    validationCount: integer("validation_count").notNull().default(0),
    validationReversalCount: integer("validation_reversal_count").notNull().default(0),
    creditDelta: numeric("credit_delta")
      .notNull()
      .default(sql`0`),
    currencyValueGross: numeric("currency_value_gross")
      .notNull()
      .default(sql`0`),
    workSeconds: bigintExact("work_seconds")
      .notNull()
      .default(sql`0`),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_project_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_project_daily_metric_tenant_date_project_currency_unique")
      .on(table.tenantKey, table.metricDate, table.projectRowId, table.currencySymbol)
      .nullsNotDistinct(),
    foreignKey({
      name: "get_project_daily_metric_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_project_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

export const analyticsSiteDailyMetric = getAnalyticsSchema.table(
  "get_site_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    siteRowId: uuid("site_row_id").notNull(),
    transactionCount: integer("transaction_count").notNull().default(0),
    validationCount: integer("validation_count").notNull().default(0),
    creditDelta: numeric("credit_delta")
      .notNull()
      .default(sql`0`),
    currencyValueGross: numeric("currency_value_gross")
      .notNull()
      .default(sql`0`),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_site_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_site_daily_metric_tenant_date_site_unique").on(
      table.tenantKey,
      table.metricDate,
      table.siteRowId
    ),
    foreignKey({
      name: "get_site_daily_metric_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_site_daily_metric_site_tenant_fk",
      columns: [table.tenantKey, table.siteRowId],
      foreignColumns: [getSite.tenantKey, getSite.rowId]
    }),
    foreignKey({
      name: "get_site_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

/** Product metrics intentionally stop at defined variants until GET proves sales item lines. */
export const analyticsProductDailyMetric = getAnalyticsSchema.table(
  "get_product_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    productRowId: uuid("product_row_id").notNull(),
    variantCount: integer("variant_count").notNull().default(0),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_product_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_product_daily_metric_tenant_date_product_unique").on(
      table.tenantKey,
      table.metricDate,
      table.productRowId
    ),
    foreignKey({
      name: "get_product_daily_metric_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_product_daily_metric_product_tenant_fk",
      columns: [table.tenantKey, table.productRowId],
      foreignColumns: [getProduct.tenantKey, getProduct.rowId]
    }),
    foreignKey({
      name: "get_product_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

export const analyticsFinanceDailyMetric = getAnalyticsSchema.table(
  "get_finance_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    currencySymbol: text("currency_symbol").notNull(),
    sourceCurrencyValueGross: numeric("source_currency_value_gross")
      .notNull()
      .default(sql`0`),
    sourceCreditValueGross: numeric("source_credit_value_gross")
      .notNull()
      .default(sql`0`),
    reconciledCurrencyValue: numeric("reconciled_currency_value"),
    varianceCurrencyValue: numeric("variance_currency_value"),
    financialStatus: text("financial_status", { enum: getFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    calculatedFromRunRowId: uuid("calculated_from_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_finance_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_finance_daily_metric_tenant_date_project_currency_unique").on(
      table.tenantKey,
      table.metricDate,
      table.projectRowId,
      table.currencySymbol
    ),
    foreignKey({
      name: "get_finance_daily_metric_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    }),
    foreignKey({
      name: "get_finance_daily_metric_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromRunRowId],
      foreignColumns: [syncRun.tenantKey, syncRun.rowId]
    })
  ]
);

export const financeReconciliation = getAnalyticsSchema.table(
  "get_finance_reconciliation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    projectRowId: uuid("project_row_id").notNull(),
    currencySymbol: text("currency_symbol").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    sourceAmount: numeric("source_amount"),
    reconciledAmount: numeric("reconciled_amount"),
    varianceAmount: numeric("variance_amount"),
    financialStatus: text("financial_status", { enum: getFinancialStatusValues }).notNull(),
    approvalStatus: text("approval_status", { enum: getFinanceApprovalStatusValues }).notNull(),
    evidenceReference: text("evidence_reference"),
    revision: integer("revision").notNull(),
    approvedAt: timestamptz("approved_at"),
    recordedAt: timestamptz("recorded_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("get_finance_reconciliation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("get_finance_reconciliation_tenant_project_period_revision_unique").on(
      table.tenantKey,
      table.projectRowId,
      table.currencySymbol,
      table.periodStart,
      table.periodEnd,
      table.revision
    ),
    foreignKey({
      name: "get_finance_reconciliation_project_tenant_fk",
      columns: [table.tenantKey, table.projectRowId],
      foreignColumns: [getProject.tenantKey, getProject.rowId]
    })
  ]
);

/** Tables intentionally exported for migration checks and bounded repositories. */
export const getStoreSchema = {
  getProject,
  getUnit,
  getCompany,
  getArea,
  getSite,
  getField,
  getProductList,
  getProduct,
  getProductVariant,
  getAccountingCategory,
  getTicket,
  transaction,
  getTransactionItem,
  getTaxRate,
  getTaxRateProject,
  getTagAssignment,
  getTagBlacklist,
  getTagChange,
  getTagChangeItem,
  getTicketChange,
  getTicketChangeItem,
  getTicketChangeApply,
  getWorkTimeStamp,
  getWorkTime,
  getTicketValidation,
  getTagState,
  getTagOverview
} as const;

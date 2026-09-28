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
  primaryKey,
  smallint,
  text,
  timestamp,
  type AnyPgColumn,
  unique,
  uuid
} from "drizzle-orm/pg-core";

/**
 * The canonical OpenBeatz Store is a separate, self-contained database. It
 * receives validated projections from GET and TicketPAY stores; it never uses
 * a cross-database FK or queries their API/database at SQL read time.
 */
export const openbeatzSchema = pgSchema("openbeatz");
export const openbeatzLinkSchema = pgSchema("openbeatz_link");
export const openbeatzLedgerSchema = pgSchema("openbeatz_ledger");
export const openbeatzAnalyticsSchema = pgSchema("openbeatz_analytics");
export const openbeatzSyncSchema = pgSchema("openbeatz_sync");
/**
 * Restricted schema of the identity resolution (migration 0006). Readers get
 * no grant here; they see only the identity views in `openbeatz_analytics`.
 */
export const openbeatzIdentitySchema = pgSchema("openbeatz_identity");

const timestamptz = <TName extends string>(name: TName) =>
  timestamp(name, { mode: "date", withTimezone: true });
const bigintExact = <TName extends string>(name: TName) => bigint(name, { mode: "bigint" });

export const openbeatzSourceSystemValues = ["get", "ticketpay", "sso"] as const;
export const openbeatzImportSystemValues = ["get", "ticketpay", "sso", "combined"] as const;

/** Source-resource names are namespaced, preventing accidental cross-provider joins. */
export const openbeatzSourceResourceValues = [
  "get:projects",
  "get:sites",
  "get:areas",
  "get:companies",
  "get:units",
  "get:fields",
  "get:product_lists",
  "get:products",
  "get:product_variants",
  "get:accounting_categories",
  "get:tickets",
  "get:transactions",
  "get:transaction_items",
  "get:tax_rates",
  "get:tag_assignments",
  "get:tag_blacklists",
  "get:tag_changes",
  "get:tag_change_items",
  "get:ticket_changes",
  "get:ticket_change_items",
  "get:ticket_change_applies",
  "get:work_time_stamps",
  "get:work_times",
  "get:ticket_validations",
  "get:tag_states",
  "get:tag_overviews",
  /** Derived master record per GET position key (`product_key`), migration 0008. */
  "get:position_keys",
  /** GET ticket type per project (type HMAC), migration 0008. */
  "get:ticket_types",
  "ticketpay:shops",
  "ticketpay:events",
  "ticketpay:products",
  "ticketpay:campaigns",
  "ticketpay:shop_orders",
  "ticketpay:transactions",
  "ticketpay:tickets",
  "ticketpay:sold_articles",
  "ticketpay:cancellations",
  "ticketpay:shop_visitors",
  "ticketpay:employees",
  "ticketpay:vouchers",
  "ticketpay:paid_donations",
  "ticketpay:fees",
  "sso:users"
] as const;

export const openbeatzPostingKindValues = [
  "opening_balance",
  "project_observed",
  "company_observed",
  "product_defined",
  "product_variant_observed",
  "ticket_observed",
  "ticket_issued",
  "ticket_cancelled",
  "ticket_transferred_out",
  "ticket_transferred_in",
  "ticket_checked_in",
  "ticket_checked_out",
  "order_created",
  "order_paid",
  "order_cancelled",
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
  "sold_article",
  "donation_paid",
  "fee_observed",
  "voucher_observed",
  "manual_correction",
  "reversal"
] as const;

export const openbeatzSourceRelationKindValues = [
  "customer",
  "item",
  "event",
  "order",
  "transaction",
  "ticket",
  "site",
  "unit",
  /** GET transaction → primary tag assignment of its chip session (migration 0009). */
  "tag_session"
] as const;

/** 50111 chip session: with an admission ticket, an assignment without ticket, or no assignment. */
export const openbeatzChipSessionKindValues = ["ticket", "no_ticket", "unassigned"] as const;

export const openbeatzSourceRelationMethodValues = ["source_verified", "manual_verified"] as const;
export const openbeatzSourceRelationStatusValues = ["active", "superseded", "rejected"] as const;

/**
 * Keys that may bridge TicketPAY and GET. Both are HMACs of a value that the
 * TicketPAY-to-GET ticket push writes to both systems: the admission barcode,
 * or the TicketPAY id stored as GET `externalId` / `externalTicketId`.
 */
export const openbeatzSourceBridgeKeyTypeValues = [
  "barcode_hmac",
  "external_ticket_id_hmac"
] as const;

/** Person roles of the identity resolution (one observation per source record and role). */
export const openbeatzIdentityRoleValues = [
  "buyer",
  "holder",
  "get_holder",
  "chip_user",
  "sso_account"
] as const;

export const openbeatzFinancialStatusValues = [
  "source_observed",
  "awaiting_reconciliation",
  "reconciled",
  "variance"
] as const;

export const openbeatzFinanceApprovalStatusValues = [
  "draft",
  "submitted",
  "approved",
  "rejected"
] as const;

/** Lifecycle of small master catalogs (festival, …). */
export const openbeatzMasterStatusValues = ["active", "inactive"] as const;

/** Verified link methods; `rule_verified` needs a stored rule decision as evidence. */
export const openbeatzLinkMethodValues = [
  "source_verified",
  "manual_verified",
  "rule_verified"
] as const;
export const openbeatzLinkStatusValues = ["active", "superseded", "rejected"] as const;

/** 50020 `event_kind`: only festival editions take part in edition comparisons. */
export const openbeatzEventKindValues = [
  "festival_edition",
  "test",
  "side_event",
  "other"
] as const;

/** 50023 `day_code`: festival weekdays plus arrival and departure days. */
export const openbeatzEventDayCodeValues = ["DO", "FR", "SA", "SO", "ANREISE", "ABREISE"] as const;

/** 50024 `reference_system`: external identifiers of one canonical event. */
export const openbeatzEventReferenceSystemValues = [
  "ticketpay_event",
  "ticketpay_shop",
  "get_project",
  "odoo_event",
  "odoo_analytic_account",
  "odoo_project",
  "odoo_budget",
  "analytics_tp_event_dim"
] as const;

/** 50024 `role` of a reference for its event. */
export const openbeatzEventReferenceRoleValues = [
  "primary_ticketing",
  "secondary_ticketing",
  "cashless_access",
  "accreditation",
  "finance",
  "marketing",
  "test"
] as const;

// ─── Item catalog values (migration 0008, docs/openbeatz-article-structure-plan.md §3) ───

/**
 * 50030 `item_kind`. `product` is deprecated (kept for compatibility, never
 * assigned again); the finer plan list replaces the segment plan's kinds.
 */
export const openbeatzItemKindValues = [
  "product",
  "admission",
  "service",
  "credit",
  "unknown",
  "accreditation",
  "camping",
  "accommodation",
  "rental",
  "add_on",
  "upgrade",
  "package",
  "food_beverage",
  "merchandise",
  "goods",
  "gift_credit",
  "deposit",
  "security_deposit",
  "voucher",
  "tip",
  "donation",
  "fee_customer",
  "fee_provider",
  "discount"
] as const;
export const openbeatzItemStatusValues = ["active", "inactive", "archived", "review"] as const;
/** `item`: own Odoo template; `collective`: via a collective item; `none`: not synced. */
export const openbeatzOdooSyncLevelValues = ["item", "collective", "none"] as const;
export const openbeatzItemVariantStatusValues = ["active", "blocked"] as const;
export const openbeatzOdooCreateVariantValues = ["always", "dynamic", "no_variant"] as const;
/** Release status of posting groups and matrices (Buchhaltung). */
export const openbeatzReleaseStatusValues = ["pruefung", "freigegeben"] as const;

/** 50033 `revenue_class` (segment plan §4.2), used by the customer KPIs. */
export const openbeatzRevenueClassValues = [
  "TICKET_ADMISSION",
  "TICKET_CAMPING",
  "TICKET_VIP",
  "TICKET_UPGRADE",
  "TICKET_ADDON",
  "EXPERIENCE",
  "PARKING",
  "MERCH",
  "FNB_BEVERAGE",
  "FNB_FOOD",
  "FNB_OTHER",
  "SERVICE",
  "DEPOSIT",
  "CASHLESS_TOPUP",
  "CASHLESS_PAYOUT",
  "CASHLESS_PRELOAD",
  "FEE",
  "TIP",
  "DONATION",
  "VOUCHER",
  "DISCOUNT",
  "ACCREDITATION",
  "TECHNICAL"
] as const;

/** 50055 `financial_treatment`: nothing but `revenue*` is ever treated as revenue automatically. */
export const openbeatzFinancialTreatmentValues = [
  "revenue",
  "revenue_split",
  "revenue_ancillary",
  "expense",
  "liability_passthrough",
  "revenue_reduction_or_marketing",
  "deposit_follows_supply",
  "security_deposit_liability",
  "voucher_undecided",
  "passthrough",
  "passthrough_after_reconciliation",
  "revenue_reduction",
  "none"
] as const;
export const openbeatzVatCalculationTypeValues = ["normal", "none", "follow_main_line"] as const;

/** 50041 `sales_channel`. */
export const openbeatzSalesChannelValues = [
  "presale_online",
  "box_office",
  "pos_onsite",
  "manager",
  "addon",
  "resale"
] as const;
/** 50042 `allocation_basis` of a package component. */
export const openbeatzAllocationBasisValues = [
  "fixed_amount",
  "share_basis_points",
  "standalone_price"
] as const;
/** 50043 `phase_class`, derived from the relative position of the phase. */
export const openbeatzPricePhaseClassValues = [
  "FRUEHBUCHER",
  "FRUEH",
  "MITTE",
  "SPAET",
  "LETZTE",
  "TAGESKASSE"
] as const;
/** 50044 `allotment_type`. */
export const openbeatzAllotmentTypeValues = [
  "PREISPHASE",
  "KAPAZITAET",
  "FREI-ALLGEMEIN",
  "GAESTELISTE",
  "GEWINNSPIEL",
  "INKLUSION",
  "AKKREDITIERUNG"
] as const;

/** 50032 `source_system_code`. */
export const openbeatzItemReferenceSystemValues = ["ticketpay", "get", "odoo", "manual"] as const;
/** 50032 `reference_type` (plan §5.1); category-level keys live in 50038. */
export const openbeatzItemReferenceTypeValues = [
  "tp_product",
  "tp_ticket",
  "tp_fee_type",
  "tp_voucher_pool",
  "tp_donation",
  "tp_sold_article",
  "get_product",
  "get_product_variant",
  "get_system_key",
  "get_item_type",
  "get_ticket_type",
  "odoo_template",
  "odoo_product",
  "manual"
] as const;
/** Reference types with a deterministic key: the only ones a rule may auto-link. */
export const openbeatzDeterministicItemReferenceTypeValues = [
  "tp_fee_type",
  "tp_voucher_pool",
  "tp_donation",
  "get_system_key",
  "get_item_type"
] as const;
export const openbeatzItemReferenceLinkMethodValues = [
  "source_verified",
  "manual_verified",
  "rule_verified",
  "rule_proposed"
] as const;
export const openbeatzItemReferenceStatusValues = [
  "proposed",
  "active",
  "rejected",
  "superseded"
] as const;

/** 50036 `match_field`; only the four deterministic fields may `auto_link`. */
export const openbeatzMappingMatchFieldValues = [
  "name_de",
  "article_group_id",
  "product_type",
  "fee_type_sign",
  "product_key",
  "product_variant_key",
  "item_type",
  "accounting_category_key",
  "ticket_type_name"
] as const;
export const openbeatzAutoLinkMatchFieldValues = [
  "fee_type_sign",
  "product_key",
  "product_variant_key",
  "item_type"
] as const;
export const openbeatzMappingMatchOperatorValues = ["equals", "regex"] as const;
export const openbeatzMappingResultModeValues = ["auto_link", "propose"] as const;
export const openbeatzMappingRuleStatusValues = ["draft", "approved", "retired"] as const;
export const openbeatzNormalizerCodeValues = ["N1", "N2"] as const;

/** 50037 `reason_code` (plan §5.5). */
export const openbeatzItemReviewReasonValues = [
  "new_proposal",
  "no_rule",
  "rule_conflict",
  "unknown_attribute_value",
  "vat_mismatch",
  "vat_review",
  "bundled_credit",
  "fee_vat_ambiguous",
  "zero_price_paid_item",
  "priced_free_item",
  "unpaid_checked_in",
  "pos_price_mismatch",
  "name_changed",
  "category_conflict",
  "new_source_key",
  "new_edition",
  "package_without_components",
  "missing_event",
  "missing_master",
  "privacy_block",
  "unresolved_amount",
  "no_sales"
] as const;
/** Reasons that always block the reconciliation of an edition. */
export const openbeatzBlockingItemReviewReasonValues = [
  "vat_mismatch",
  "vat_review",
  "bundled_credit",
  "privacy_block"
] as const;
export const openbeatzItemReviewStatusValues = [
  "open",
  "in_review",
  "accepted",
  "rejected",
  "deferred",
  "reopened"
] as const;
/** A role, never a person. */
export const openbeatzItemReviewRoleValues = ["TICKETING", "GASTRONOMIE", "BUCHHALTUNG"] as const;

/** 50038 `source_kind`. */
export const openbeatzSourceCategoryKindValues = [
  "tp_article_group",
  "get_accounting_category",
  "get_item_type",
  "tp_fee_type"
] as const;
export const openbeatzSourceCategoryStatusValues = [
  "proposed",
  "active",
  "superseded",
  "rejected"
] as const;

/** Item resolution of a posting line, separate from customer/event resolution. */
export const openbeatzItemResolutionValues = [
  "source_verified",
  "manual_verified",
  "rule_verified",
  "unresolved"
] as const;

export const importRun = openbeatzSyncSchema.table(
  "ob_import_run",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    sourceScopeHash: text("source_scope_hash").notNull(),
    fence: bigintExact("fence").notNull(),
    status: text("status", {
      enum: ["running", "published", "failed", "partial", "superseded"]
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
    unique("ob_import_run_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_import_run_tenant_system_scope_fence_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceScopeHash,
      table.fence
    ),
    index("ob_import_run_tenant_system_started_idx").on(
      table.tenantKey,
      table.sourceSystem,
      table.startedAt.desc()
    )
  ]
);

export const sourceCapability = openbeatzSyncSchema.table(
  "ob_source_capability",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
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
    unique("ob_source_capability_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_capability_tenant_system_resource_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceResource
    )
  ]
);

export const sourceCursor = openbeatzSyncSchema.table(
  "ob_source_cursor",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    cursorValue: text("cursor_value"),
    lastSourceUpdatedAt: timestamptz("last_source_updated_at"),
    lastImportRunRowId: uuid("last_import_run_row_id"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_source_cursor_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_cursor_tenant_system_resource_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceResource
    ),
    foreignKey({
      name: "ob_source_cursor_import_run_tenant_fk",
      columns: [table.tenantKey, table.lastImportRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

/** Stable pseudonymous identity for a record imported from one source store. */
export const sourceRecord = openbeatzLinkSchema.table(
  "ob_source_record",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    sourceRecordHmac: text("source_record_hmac").notNull(),
    firstObservedAt: timestamptz("first_observed_at").notNull(),
    lastObservedAt: timestamptz("last_observed_at").notNull(),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_source_record_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_record_tenant_system_resource_hmac_unique").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceResource,
      table.sourceRecordHmac
    ),
    index("ob_source_record_tenant_system_resource_seen_idx").on(
      table.tenantKey,
      table.sourceSystem,
      table.sourceResource,
      table.lastObservedAt.desc()
    )
  ]
);

/** Immutable source-store revision manifest; no raw source payload is copied here. */
export const sourceObservation = openbeatzLinkSchema.table(
  "ob_source_observation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    importRunRowId: uuid("import_run_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    sourceRevisionHash: text("source_revision_hash").notNull(),
    projectionHash: text("projection_hash").notNull(),
    sourceUpdatedAt: timestamptz("source_updated_at"),
    observedAt: timestamptz("observed_at").notNull(),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_source_observation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_observation_tenant_record_revision_unique").on(
      table.tenantKey,
      table.sourceRecordRowId,
      table.sourceRevisionHash
    ),
    foreignKey({
      name: "ob_source_observation_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_source_observation_import_run_tenant_fk",
      columns: [table.tenantKey, table.importRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_source_observation_tenant_record_observed_idx").on(
      table.tenantKey,
      table.sourceRecordRowId,
      table.observedAt.desc()
    )
  ]
);

/**
 * A proven relation inside one source system, such as TicketPAY ticket →
 * product or GET transaction → project. It is the evidence bridge from a
 * source fact to an item/event/customer source link; it never links GET
 * directly to TicketPAY.
 */
export const sourceRelation = openbeatzLinkSchema.table(
  "ob_source_relation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    fromSourceRecordRowId: uuid("from_source_record_row_id").notNull(),
    toSourceRecordRowId: uuid("to_source_record_row_id").notNull(),
    relationKind: text("relation_kind", { enum: openbeatzSourceRelationKindValues }).notNull(),
    relationMethod: text("relation_method", { enum: openbeatzSourceRelationMethodValues })
      .notNull()
      .default("source_verified"),
    relationStatus: text("relation_status", { enum: openbeatzSourceRelationStatusValues })
      .notNull()
      .default("active"),
    evidenceReference: text("evidence_reference"),
    relatedAt: timestamptz("related_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_source_relation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_relation_tenant_from_to_kind_unique").on(
      table.tenantKey,
      table.fromSourceRecordRowId,
      table.toSourceRecordRowId,
      table.relationKind
    ),
    foreignKey({
      name: "ob_source_relation_from_tenant_fk",
      columns: [table.tenantKey, table.fromSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_source_relation_to_tenant_fk",
      columns: [table.tenantKey, table.toSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    index("ob_source_relation_tenant_from_kind_idx").on(
      table.tenantKey,
      table.fromSourceRecordRowId,
      table.relationKind
    )
  ]
);

/**
 * The only link between TicketPAY and GET: a TicketPAY ticket to the GET ticket
 * (or GET tag assignment) created for it. Both sides must carry the same
 * bridge-key HMAC; a database trigger restricts the allowed resource pairs.
 * Postings on a bridged GET record may use a canonical master that is linked
 * to the TicketPAY side, and vice versa.
 */
export const sourceBridge = openbeatzLinkSchema.table(
  "ob_source_bridge",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    fromSourceRecordRowId: uuid("from_source_record_row_id").notNull(),
    toSourceRecordRowId: uuid("to_source_record_row_id").notNull(),
    bridgeKeyType: text("bridge_key_type", { enum: openbeatzSourceBridgeKeyTypeValues }).notNull(),
    bridgeKeyHmac: text("bridge_key_hmac").notNull(),
    relationMethod: text("relation_method", { enum: openbeatzSourceRelationMethodValues })
      .notNull()
      .default("source_verified"),
    relationStatus: text("relation_status", { enum: openbeatzSourceRelationStatusValues })
      .notNull()
      .default("active"),
    evidenceReference: text("evidence_reference"),
    verifiedAt: timestamptz("verified_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_source_bridge_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_bridge_tenant_from_to_type_unique").on(
      table.tenantKey,
      table.fromSourceRecordRowId,
      table.toSourceRecordRowId,
      table.bridgeKeyType
    ),
    foreignKey({
      name: "ob_source_bridge_from_tenant_fk",
      columns: [table.tenantKey, table.fromSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_source_bridge_to_tenant_fk",
      columns: [table.tenantKey, table.toSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    index("ob_source_bridge_tenant_to_idx").on(table.tenantKey, table.toSourceRecordRowId),
    index("ob_source_bridge_tenant_key_idx").on(
      table.tenantKey,
      table.bridgeKeyType,
      table.bridgeKeyHmac
    )
  ]
);

/** Canonical master data: it carries no external database primary key. */
export const customer = openbeatzSchema.table(
  "ob_customer",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerNo: bigintExact("customer_no")
      .notNull()
      .default(sql`nextval('openbeatz.ob_customer_no_seq'::regclass)`),
    displayName: text("display_name").notNull(),
    customerKind: text("customer_kind", { enum: ["organization", "person", "unknown"] })
      .notNull()
      .default("unknown"),
    /** `merged` customers point to their survivor; postings are never re-pointed. */
    status: text("status", { enum: ["active", "inactive", "archived", "merged"] })
      .notNull()
      .default("active"),
    countryCode: text("country_code"),
    sourceOfTruth: text("source_of_truth", { enum: ["manual", "get", "ticketpay", "mixed"] })
      .notNull()
      .default("manual"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    mergedIntoRowId: uuid("merged_into_row_id")
  },
  (table) => [
    unique("ob_customer_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_tenant_no_unique").on(table.tenantKey, table.customerNo),
    index("ob_customer_tenant_display_name_idx").on(table.tenantKey, table.displayName),
    foreignKey({
      name: "ob_customer_merged_into_tenant_fk",
      columns: [table.tenantKey, table.mergedIntoRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    })
  ]
);

/** 50022 OB Venue (Veranstaltungsort): business address only, maintained manually. */
export const venue = openbeatzSchema.table(
  "ob_venue",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    venueCode: text("venue_code").notNull(),
    description: text("description").notNull(),
    addressLine: text("address_line"),
    postalCode: text("postal_code"),
    city: text("city"),
    countryCode: text("country_code"),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    sourceReference: text("source_reference"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_venue_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_venue_tenant_code_unique").on(table.tenantKey, table.venueCode)
  ]
);

/** 50021 OB Festival: the brand whose yearly editions are `ob_event` rows. */
export const festival = openbeatzSchema.table(
  "ob_festival",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    festivalCode: text("festival_code").notNull(),
    description: text("description").notNull(),
    defaultVenueCode: text("default_venue_code"),
    status: text("status", { enum: openbeatzMasterStatusValues }).notNull().default("active"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_festival_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_festival_tenant_code_unique").on(table.tenantKey, table.festivalCode),
    foreignKey({
      name: "ob_festival_default_venue_tenant_fk",
      columns: [table.tenantKey, table.defaultVenueCode],
      foreignColumns: [venue.tenantKey, venue.venueCode]
    })
  ]
);

/**
 * 50020 OB Event: one festival edition (or a test, side or other event). A
 * canonical event is linked to a GET project and/or TicketPAY event only by an
 * explicit reference (50024) and source link.
 */
export const event = openbeatzSchema.table(
  "ob_event",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventNo: bigintExact("event_no")
      .notNull()
      .default(sql`nextval('openbeatz.ob_event_no_seq'::regclass)`),
    displayName: text("display_name").notNull(),
    status: text("status", { enum: ["planned", "active", "completed", "cancelled", "unknown"] })
      .notNull()
      .default("unknown"),
    startsAt: timestamptz("starts_at"),
    endsAt: timestamptz("ends_at"),
    sourceOfTruth: text("source_of_truth", { enum: ["manual", "get", "ticketpay", "mixed"] })
      .notNull()
      .default("manual"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    /** Required for, and only allowed on, `festival_edition` events. */
    festivalCode: text("festival_code"),
    editionYear: smallint("edition_year"),
    /** Tenant-wide unique edition code, e.g. `OB26` or `TEST-2024`. */
    editionCode: text("edition_code"),
    eventKind: text("event_kind", { enum: openbeatzEventKindValues }).notNull().default("other"),
    venueCode: text("venue_code"),
    timezone: text("timezone").notNull().default("Europe/Berlin"),
    presaleStartsAt: timestamptz("presale_starts_at"),
    presaleEndsAt: timestamptz("presale_ends_at")
  },
  (table) => [
    unique("ob_event_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_event_tenant_no_unique").on(table.tenantKey, table.eventNo),
    index("ob_event_tenant_starts_idx").on(table.tenantKey, table.startsAt.desc()),
    foreignKey({
      name: "ob_event_festival_tenant_fk",
      columns: [table.tenantKey, table.festivalCode],
      foreignColumns: [festival.tenantKey, festival.festivalCode]
    }),
    foreignKey({
      name: "ob_event_venue_tenant_fk",
      columns: [table.tenantKey, table.venueCode],
      foreignColumns: [venue.tenantKey, venue.venueCode]
    })
  ]
);

/** 50023 OB Event Day: translates day-of-validity attributes into real dates. */
export const eventDay = openbeatzSchema.table(
  "ob_event_day",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    dayDate: date("day_date").notNull(),
    dayCode: text("day_code", { enum: openbeatzEventDayCodeValues }).notNull(),
    /** Days relative to the first festival day (0); arrival is negative. */
    dayNo: smallint("day_no").notNull(),
    /** ISO weekday, 1 = Monday. */
    weekday: smallint("weekday").notNull(),
    isFestivalDay: boolean("is_festival_day").notNull(),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_event_day_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_event_day_tenant_event_date_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.dayDate
    ),
    unique("ob_event_day_tenant_event_day_no_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.dayNo
    ),
    foreignKey({
      name: "ob_event_day_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

// ─── Item catalog (migration 0008, docs/openbeatz-article-structure-plan.md §3) ───

const auditColumns = () => ({
  createdAt: timestamptz("created_at")
    .notNull()
    .default(sql`clock_timestamp()`),
  updatedAt: timestamptz("updated_at")
    .notNull()
    .default(sql`clock_timestamp()`),
  mappingVersion: integer("mapping_version").notNull().default(1)
});

/** Days relative to the festival start, e.g. `0110000` (bit(7)). */
const bit7 = customType<{ data: string; driverData: string }>({
  dataType: () => "bit(7)"
});

/** 50045 OB Unit of Measure (Einheit). */
export const unitOfMeasure = openbeatzSchema.table(
  "ob_unit_of_measure",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    unitCode: text("unit_code").notNull(),
    description: text("description").notNull(),
    descriptionEn: text("description_en"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_unit_of_measure_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_unit_of_measure_tenant_code_unique").on(table.tenantKey, table.unitCode)
  ]
);

/** 50057 OB Business Posting Group (Geschäftsbuchungsgruppe), from channel and issue type. */
export const businessPostingGroup = openbeatzLedgerSchema.table(
  "ob_business_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    businessPostingGroupCode: text("business_posting_group_code").notNull(),
    description: text("description").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_business_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_business_posting_group_tenant_code_unique").on(
      table.tenantKey,
      table.businessPostingGroupCode
    )
  ]
);

/** 50058 OB VAT Business Posting Group (Geschäfts-Umsatzsteuergruppe): INLAND, UNENTGELTLICH. */
export const vatBusinessPostingGroup = openbeatzLedgerSchema.table(
  "ob_vat_business_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    vatBusinessPostingGroupCode: text("vat_business_posting_group_code").notNull(),
    description: text("description").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_vat_business_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_vat_business_posting_group_tenant_code_unique").on(
      table.tenantKey,
      table.vatBusinessPostingGroupCode
    )
  ]
);

/** 50055 OB Product Posting Group (Produktbuchungsgruppe) with its financial treatment. */
export const productPostingGroup = openbeatzLedgerSchema.table(
  "ob_product_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    productPostingGroupCode: text("product_posting_group_code").notNull(),
    description: text("description").notNull(),
    financialTreatment: text("financial_treatment", {
      enum: openbeatzFinancialTreatmentValues
    }).notNull(),
    requiresFinanceApproval: boolean("requires_finance_approval").notNull().default(true),
    releaseStatus: text("release_status", { enum: openbeatzReleaseStatusValues })
      .notNull()
      .default("pruefung"),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_product_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_product_posting_group_tenant_code_unique").on(
      table.tenantKey,
      table.productPostingGroupCode
    )
  ]
);

/** 50056 OB VAT Product Posting Group (Umsatzsteuer-Produktgruppe). */
export const vatProductPostingGroup = openbeatzLedgerSchema.table(
  "ob_vat_product_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    vatProductPostingGroupCode: text("vat_product_posting_group_code").notNull(),
    description: text("description").notNull(),
    /** Empty for groups resolved per line (UST-HL) or still open (UST-OFFEN). */
    rateBasisPoints: integer("rate_basis_points"),
    /** Source rate spellings, e.g. TicketPAY 0.07 and GET "MwSt. 7%". */
    sourceRateValues: jsonb("source_rate_values")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Source rates in basis points accepted without a `vat_mismatch` (e.g. 0 for deposits). */
    acceptedSourceRates: jsonb("accepted_source_rates")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Blocked groups never post (UST-OFFEN, UST078). */
    postingBlocked: boolean("posting_blocked").notNull().default(false),
    releaseStatus: text("release_status", { enum: openbeatzReleaseStatusValues })
      .notNull()
      .default("pruefung"),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_vat_product_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_vat_product_posting_group_tenant_code_unique").on(
      table.tenantKey,
      table.vatProductPostingGroupCode
    )
  ]
);

/** 50046 OB Issue Type (Ausgabeart), each with default business and VAT business groups. */
export const issueType = openbeatzSchema.table(
  "ob_issue_type",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    issueTypeCode: text("issue_type_code").notNull(),
    description: text("description").notNull(),
    descriptionEn: text("description_en"),
    /** True for issue types without payment (FREI, GEWINNSPIEL, …). */
    isFreeIssue: boolean("is_free_issue").notNull().default(false),
    defaultBusinessPostingGroupCode: text("default_business_posting_group_code").notNull(),
    defaultVatBusinessPostingGroupCode: text("default_vat_business_posting_group_code").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_issue_type_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_issue_type_tenant_code_unique").on(table.tenantKey, table.issueTypeCode),
    foreignKey({
      name: "ob_issue_type_business_group_tenant_fk",
      columns: [table.tenantKey, table.defaultBusinessPostingGroupCode],
      foreignColumns: [
        businessPostingGroup.tenantKey,
        businessPostingGroup.businessPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_issue_type_vat_business_group_tenant_fk",
      columns: [table.tenantKey, table.defaultVatBusinessPostingGroupCode],
      foreignColumns: [
        vatBusinessPostingGroup.tenantKey,
        vatBusinessPostingGroup.vatBusinessPostingGroupCode
      ]
    })
  ]
);

/**
 * 50033 OB Item Category: a tree by accounting nature (level 1 to 4, level 3
 * is the leaf used by items). Defaults only pre-fill new items.
 */
export const itemCategory = openbeatzSchema.table(
  "ob_item_category",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    categoryCode: text("category_code").notNull(),
    parentCategoryRowId: uuid("parent_category_row_id"),
    level: smallint("level").notNull(),
    description: text("description").notNull(),
    descriptionEn: text("description_en"),
    defaultItemKind: text("default_item_kind", { enum: openbeatzItemKindValues }),
    defaultProductPostingGroupCode: text("default_product_posting_group_code"),
    defaultVatProductPostingGroupCode: text("default_vat_product_posting_group_code"),
    defaultBaseUnitCode: text("default_base_unit_code"),
    admissionRelevantDefault: boolean("admission_relevant_default").notNull().default(false),
    revenueClass: text("revenue_class", { enum: openbeatzRevenueClassValues }),
    odooCategoryPath: text("odoo_category_path"),
    requiresAnalytic: boolean("requires_analytic").notNull().default(false),
    segmentable: boolean("segmentable").notNull().default(true),
    validFrom: date("valid_from"),
    validUntil: date("valid_until"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_category_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_category_tenant_code_unique").on(table.tenantKey, table.categoryCode),
    foreignKey({
      name: "ob_item_category_parent_tenant_fk",
      columns: [table.tenantKey, table.parentCategoryRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    foreignKey({
      name: "ob_item_category_product_group_tenant_fk",
      columns: [table.tenantKey, table.defaultProductPostingGroupCode],
      foreignColumns: [productPostingGroup.tenantKey, productPostingGroup.productPostingGroupCode]
    }),
    foreignKey({
      name: "ob_item_category_vat_product_group_tenant_fk",
      columns: [table.tenantKey, table.defaultVatProductPostingGroupCode],
      foreignColumns: [
        vatProductPostingGroup.tenantKey,
        vatProductPostingGroup.vatProductPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_item_category_base_unit_tenant_fk",
      columns: [table.tenantKey, table.defaultBaseUnitCode],
      foreignColumns: [unitOfMeasure.tenantKey, unitOfMeasure.unitCode]
    }),
    index("ob_item_category_tenant_parent_idx").on(table.tenantKey, table.parentCategoryRowId)
  ]
);

/**
 * 50030 OB Item (Artikel): one business service across all sources and
 * editions. `item_no` stays the technical number; `item_code` is the readable
 * code (`AR-…`, automatic `AR-G000123`). Only packages are edition-bound.
 */
export const item = openbeatzSchema.table(
  "ob_item",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemNo: bigintExact("item_no")
      .notNull()
      .default(sql`nextval('openbeatz.ob_item_no_seq'::regclass)`),
    displayName: text("display_name").notNull(),
    itemKind: text("item_kind", { enum: openbeatzItemKindValues }).notNull().default("unknown"),
    /** New items start in `review`; `active` needs a released posting matrix. */
    status: text("status", { enum: openbeatzItemStatusValues }).notNull().default("review"),
    sourceOfTruth: text("source_of_truth", { enum: ["manual", "get", "ticketpay", "mixed"] })
      .notNull()
      .default("manual"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    /** Set by a trigger to `AR-G` + item_no when not given. */
    itemCode: text("item_code").notNull(),
    displayNameEn: text("display_name_en"),
    itemCategoryRowId: uuid("item_category_row_id").notNull(),
    productPostingGroupCode: text("product_posting_group_code").notNull(),
    vatProductPostingGroupCode: text("vat_product_posting_group_code").notNull(),
    baseUnitCode: text("base_unit_code").notNull(),
    admissionRelevant: boolean("admission_relevant").notNull().default(false),
    excludedFromCustomerKpi: boolean("excluded_from_customer_kpi").notNull().default(false),
    isSystemItem: boolean("is_system_item").notNull().default(false),
    /** Items with included components (packages, VIP tables with credit) split via 50042. */
    hasComponents: boolean("has_components").notNull().default(false),
    saleAllowed: boolean("sale_allowed").notNull().default(false),
    purchaseAllowed: boolean("purchase_allowed").notNull().default(false),
    odooSyncLevel: text("odoo_sync_level", { enum: openbeatzOdooSyncLevelValues })
      .notNull()
      .default("none"),
    collectiveItemRowId: uuid("collective_item_row_id"),
    editionEventRowId: uuid("edition_event_row_id"),
    predecessorItemRowId: uuid("predecessor_item_row_id"),
    blocked: boolean("blocked").notNull().default(false),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_item_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_tenant_no_unique").on(table.tenantKey, table.itemNo),
    unique("ob_item_tenant_code_unique").on(table.tenantKey, table.itemCode),
    index("ob_item_tenant_display_name_idx").on(table.tenantKey, table.displayName),
    index("ob_item_tenant_category_idx").on(table.tenantKey, table.itemCategoryRowId),
    foreignKey({
      name: "ob_item_category_tenant_fk",
      columns: [table.tenantKey, table.itemCategoryRowId],
      foreignColumns: [itemCategory.tenantKey, itemCategory.rowId]
    }),
    foreignKey({
      name: "ob_item_product_group_tenant_fk",
      columns: [table.tenantKey, table.productPostingGroupCode],
      foreignColumns: [productPostingGroup.tenantKey, productPostingGroup.productPostingGroupCode]
    }),
    foreignKey({
      name: "ob_item_vat_product_group_tenant_fk",
      columns: [table.tenantKey, table.vatProductPostingGroupCode],
      foreignColumns: [
        vatProductPostingGroup.tenantKey,
        vatProductPostingGroup.vatProductPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_item_base_unit_tenant_fk",
      columns: [table.tenantKey, table.baseUnitCode],
      foreignColumns: [unitOfMeasure.tenantKey, unitOfMeasure.unitCode]
    }),
    foreignKey({
      name: "ob_item_collective_tenant_fk",
      columns: [table.tenantKey, table.collectiveItemRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    foreignKey({
      name: "ob_item_edition_event_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_predecessor_tenant_fk",
      columns: [table.tenantKey, table.predecessorItemRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    })
  ]
);

/**
 * 50031 OB Item Variant: finance-neutral characteristics (area, day, size, …).
 * Every item has at least one variant; items without variant-forming
 * attributes have exactly `STANDARD`. Edition and price stage are no variant.
 */
export const itemVariant = openbeatzSchema.table(
  "ob_item_variant",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    variantCode: text("variant_code").notNull(),
    description: text("description"),
    descriptionEn: text("description_en"),
    /** Later a reference to 50040 OB Location (e.g. INFIELD, CAMPGROUND). */
    defaultLocationCode: text("default_location_code"),
    festivalDayMask: bit7("festival_day_mask"),
    status: text("status", { enum: openbeatzItemVariantStatusValues }).notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_variant_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_variant_tenant_item_row_unique").on(
      table.tenantKey,
      table.itemRowId,
      table.rowId
    ),
    unique("ob_item_variant_tenant_item_code_unique").on(
      table.tenantKey,
      table.itemRowId,
      table.variantCode
    ),
    foreignKey({
      name: "ob_item_variant_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    })
  ]
);

/** 50034 OB Item Attribute (Merkmal) with its Odoo variant creation mode. */
export const itemAttribute = openbeatzSchema.table(
  "ob_item_attribute",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    attributeCode: text("attribute_code").notNull(),
    description: text("description").notNull(),
    descriptionEn: text("description_en"),
    odooCreateVariant: text("odoo_create_variant", { enum: openbeatzOdooCreateVariantValues })
      .notNull()
      .default("dynamic"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_attribute_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_attribute_tenant_code_unique").on(table.tenantKey, table.attributeCode)
  ]
);

/** 50035 OB Item Attribute Value: the closed value list of an attribute. */
export const itemAttributeValue = openbeatzSchema.table(
  "ob_item_attribute_value",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    attributeCode: text("attribute_code").notNull(),
    valueCode: text("value_code").notNull(),
    description: text("description").notNull(),
    descriptionEn: text("description_en"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_attribute_value_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_attribute_value_tenant_code_unique").on(
      table.tenantKey,
      table.attributeCode,
      table.valueCode
    ),
    foreignKey({
      name: "ob_item_attribute_value_attribute_tenant_fk",
      columns: [table.tenantKey, table.attributeCode],
      foreignColumns: [itemAttribute.tenantKey, itemAttribute.attributeCode]
    })
  ]
);

/** 50039 OB Item Variant Attribute: one value per attribute and variant. */
export const itemVariantAttribute = openbeatzSchema.table(
  "ob_item_variant_attribute",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    itemVariantRowId: uuid("item_variant_row_id").notNull(),
    attributeCode: text("attribute_code").notNull(),
    valueCode: text("value_code").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_variant_attribute_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_variant_attribute_tenant_variant_attribute_unique").on(
      table.tenantKey,
      table.itemVariantRowId,
      table.attributeCode
    ),
    foreignKey({
      name: "ob_item_variant_attribute_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_variant_attribute_value_tenant_fk",
      columns: [table.tenantKey, table.attributeCode, table.valueCode],
      foreignColumns: [
        itemAttributeValue.tenantKey,
        itemAttributeValue.attributeCode,
        itemAttributeValue.valueCode
      ]
    }),
    index("ob_item_variant_attribute_tenant_item_idx").on(table.tenantKey, table.itemRowId)
  ]
);

/**
 * 50043 OB Price Phase: phase n of N of a price schema per edition. The
 * relative position (n − 1) / (N − 1) and the phase class are derived.
 */
export const pricePhase = openbeatzSchema.table(
  "ob_price_phase",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    schemaCode: text("schema_code").notNull(),
    phaseNo: smallint("phase_no").notNull(),
    phaseCount: smallint("phase_count").notNull(),
    /** The box office (Tageskasse) follows the last phase: phase_no = phase_count + 1. */
    isBoxOffice: boolean("is_box_office").notNull().default(false),
    relativePosition: numeric("relative_position", { precision: 4, scale: 3 }).notNull(),
    phaseClass: text("phase_class", { enum: openbeatzPricePhaseClassValues }).notNull(),
    firstSalesStart: timestamptz("first_sales_start"),
    lastSalesEnd: timestamptz("last_sales_end"),
    daysBeforeFestivalStart: integer("days_before_festival_start"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_price_phase_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_price_phase_tenant_event_row_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.rowId
    ),
    unique("ob_price_phase_tenant_event_schema_phase_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.schemaCode,
      table.phaseNo
    ),
    foreignKey({
      name: "ob_price_phase_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/** 50044 OB Allotment (Kontingent): planned quantities are maintained manually. */
export const allotment = openbeatzSchema.table(
  "ob_allotment",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    allotmentCode: text("allotment_code").notNull(),
    allotmentType: text("allotment_type", { enum: openbeatzAllotmentTypeValues }).notNull(),
    description: text("description"),
    parentAllotmentRowId: uuid("parent_allotment_row_id"),
    plannedQuantity: numeric("planned_quantity"),
    unitCode: text("unit_code").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_allotment_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_allotment_tenant_event_row_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.rowId
    ),
    unique("ob_allotment_tenant_event_code_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.allotmentCode
    ),
    foreignKey({
      name: "ob_allotment_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_allotment_parent_tenant_fk",
      columns: [table.tenantKey, table.eventRowId, table.parentAllotmentRowId],
      foreignColumns: [table.tenantKey, table.eventRowId, table.rowId]
    }),
    foreignKey({
      name: "ob_allotment_unit_tenant_fk",
      columns: [table.tenantKey, table.unitCode],
      foreignColumns: [unitOfMeasure.tenantKey, unitOfMeasure.unitCode]
    })
  ]
);

/** 50042 OB Item Package Component: splits packages into components with own tax. */
export const itemPackageComponent = openbeatzSchema.table(
  "ob_item_package_component",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    packageItemRowId: uuid("package_item_row_id").notNull(),
    componentItemRowId: uuid("component_item_row_id").notNull(),
    componentVariantRowId: uuid("component_variant_row_id"),
    quantity: numeric("quantity")
      .notNull()
      .default(sql`1`),
    allocationBasis: text("allocation_basis", { enum: openbeatzAllocationBasisValues }).notNull(),
    /** Cents for `fixed_amount`, basis points for `share_basis_points`, empty for `standalone_price`. */
    allocationValue: bigintExact("allocation_value"),
    eventRowId: uuid("event_row_id"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_package_component_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_package_component_tenant_line_unique")
      .on(
        table.tenantKey,
        table.packageItemRowId,
        table.componentItemRowId,
        table.componentVariantRowId,
        table.eventRowId
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_item_package_component_package_tenant_fk",
      columns: [table.tenantKey, table.packageItemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_package_component_component_tenant_fk",
      columns: [table.tenantKey, table.componentItemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_package_component_variant_tenant_fk",
      columns: [table.tenantKey, table.componentItemRowId, table.componentVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_package_component_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/**
 * 50059 OB General Posting Setup (Buchungsmatrix): business group × product
 * group × edition (empty = default for all editions).
 */
export const generalPostingSetup = openbeatzLedgerSchema.table(
  "ob_general_posting_setup",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    businessPostingGroupCode: text("business_posting_group_code").notNull(),
    productPostingGroupCode: text("product_posting_group_code").notNull(),
    eventRowId: uuid("event_row_id"),
    odooIncomeAccountCode: text("odoo_income_account_code"),
    odooExpenseAccountCode: text("odoo_expense_account_code"),
    odooLiabilityAccountCode: text("odoo_liability_account_code"),
    analyticPlanCode: text("analytic_plan_code"),
    revenuePositionCode: text("revenue_position_code"),
    releaseStatus: text("release_status", { enum: openbeatzReleaseStatusValues })
      .notNull()
      .default("pruefung"),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_general_posting_setup_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_general_posting_setup_tenant_key_unique")
      .on(
        table.tenantKey,
        table.businessPostingGroupCode,
        table.productPostingGroupCode,
        table.eventRowId
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_general_posting_setup_business_group_tenant_fk",
      columns: [table.tenantKey, table.businessPostingGroupCode],
      foreignColumns: [
        businessPostingGroup.tenantKey,
        businessPostingGroup.businessPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_general_posting_setup_product_group_tenant_fk",
      columns: [table.tenantKey, table.productPostingGroupCode],
      foreignColumns: [productPostingGroup.tenantKey, productPostingGroup.productPostingGroupCode]
    }),
    foreignKey({
      name: "ob_general_posting_setup_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/** 50060 OB VAT Posting Setup (Umsatzsteuer-Buchungsmatrix). */
export const vatPostingSetup = openbeatzLedgerSchema.table(
  "ob_vat_posting_setup",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    vatBusinessPostingGroupCode: text("vat_business_posting_group_code").notNull(),
    vatProductPostingGroupCode: text("vat_product_posting_group_code").notNull(),
    vatPercent: numeric("vat_percent", { precision: 5, scale: 2 }),
    vatCalculationType: text("vat_calculation_type", {
      enum: openbeatzVatCalculationTypeValues
    }).notNull(),
    odooSaleTaxXmlid: text("odoo_sale_tax_xmlid"),
    odooPurchaseTaxXmlid: text("odoo_purchase_tax_xmlid"),
    odooFiscalPositionXmlid: text("odoo_fiscal_position_xmlid"),
    releaseStatus: text("release_status", { enum: openbeatzReleaseStatusValues })
      .notNull()
      .default("pruefung"),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_vat_posting_setup_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_vat_posting_setup_tenant_key_unique").on(
      table.tenantKey,
      table.vatBusinessPostingGroupCode,
      table.vatProductPostingGroupCode
    ),
    foreignKey({
      name: "ob_vat_posting_setup_vat_business_group_tenant_fk",
      columns: [table.tenantKey, table.vatBusinessPostingGroupCode],
      foreignColumns: [
        vatBusinessPostingGroup.tenantKey,
        vatBusinessPostingGroup.vatBusinessPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_vat_posting_setup_vat_product_group_tenant_fk",
      columns: [table.tenantKey, table.vatProductPostingGroupCode],
      foreignColumns: [
        vatProductPostingGroup.tenantKey,
        vatProductPostingGroup.vatProductPostingGroupCode
      ]
    })
  ]
);

/**
 * 50036 OB Item Mapping Rule: rules are data, versioned and released per
 * edition under the four-eyes principle. Only deterministic keys may auto-link.
 */
export const itemMappingRule = openbeatzLinkSchema.table(
  "ob_item_mapping_rule",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    ruleCode: text("rule_code").notNull(),
    version: integer("version").notNull().default(1),
    priority: integer("priority").notNull(),
    sourceSystemCode: text("source_system_code", { enum: ["ticketpay", "get"] }).notNull(),
    referenceType: text("reference_type", { enum: openbeatzItemReferenceTypeValues }).notNull(),
    eventScopeRowId: uuid("event_scope_row_id"),
    matchField: text("match_field", { enum: openbeatzMappingMatchFieldValues }).notNull(),
    matchOperator: text("match_operator", { enum: openbeatzMappingMatchOperatorValues }).notNull(),
    matchPattern: text("match_pattern").notNull(),
    normalizerCode: text("normalizer_code", { enum: openbeatzNormalizerCodeValues }),
    guard: jsonb("guard")
      .notNull()
      .default(sql`'{}'::jsonb`),
    expectedVatBasisPoints: integer("expected_vat_basis_points"),
    targetItemRowId: uuid("target_item_row_id"),
    variantTemplate: text("variant_template"),
    attributeExtraction: jsonb("attribute_extraction")
      .notNull()
      .default(sql`'{}'::jsonb`),
    priceStageExtraction: jsonb("price_stage_extraction"),
    issueTypeExtraction: jsonb("issue_type_extraction"),
    salesChannelExtraction: jsonb("sales_channel_extraction"),
    resultMode: text("result_mode", { enum: openbeatzMappingResultModeValues }).notNull(),
    status: text("status", { enum: openbeatzMappingRuleStatusValues }).notNull().default("draft"),
    createdBy: text("created_by").notNull(),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    validFromMappingVersion: integer("valid_from_mapping_version").notNull().default(1),
    validUntilMappingVersion: integer("valid_until_mapping_version"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_mapping_rule_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_mapping_rule_tenant_code_version_unique").on(
      table.tenantKey,
      table.ruleCode,
      table.version
    ),
    foreignKey({
      name: "ob_item_mapping_rule_event_tenant_fk",
      columns: [table.tenantKey, table.eventScopeRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_mapping_rule_target_item_tenant_fk",
      columns: [table.tenantKey, table.targetItemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    })
  ]
);

/**
 * 50032 OB Item Reference: one source key (TicketPAY product, fee type, GET
 * product, system key, …) mapped to an item and, for priced products, its
 * variant, per edition. Never a barcode, chip id, voucher code or e-mail.
 */
export const itemReference = openbeatzLinkSchema.table(
  "ob_item_reference",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    itemVariantRowId: uuid("item_variant_row_id"),
    sourceSystemCode: text("source_system_code", {
      enum: openbeatzItemReferenceSystemValues
    }).notNull(),
    referenceType: text("reference_type", { enum: openbeatzItemReferenceTypeValues }).notNull(),
    referenceNo: text("reference_no").notNull(),
    referenceQualifier: text("reference_qualifier"),
    eventRowId: uuid("event_row_id"),
    sourceRecordRowId: uuid("source_record_row_id"),
    issueTypeCode: text("issue_type_code"),
    sourceNameSnapshot: text("source_name_snapshot"),
    observedNameHash: text("observed_name_hash"),
    linkMethod: text("link_method", { enum: openbeatzItemReferenceLinkMethodValues }).notNull(),
    mappingRuleRowId: uuid("mapping_rule_row_id"),
    status: text("status", { enum: openbeatzItemReferenceStatusValues })
      .notNull()
      .default("proposed"),
    validFrom: timestamptz("valid_from"),
    supersededAt: timestamptz("superseded_at"),
    evidenceReference: text("evidence_reference"),
    linkedBy: text("linked_by"),
    linkedAt: timestamptz("linked_at").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_reference_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_item_reference_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_reference_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_reference_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_reference_source_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_item_reference_issue_type_tenant_fk",
      columns: [table.tenantKey, table.issueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    }),
    foreignKey({
      name: "ob_item_reference_rule_tenant_fk",
      columns: [table.tenantKey, table.mappingRuleRowId],
      foreignColumns: [itemMappingRule.tenantKey, itemMappingRule.rowId]
    }),
    index("ob_item_reference_tenant_item_idx").on(table.tenantKey, table.itemRowId),
    index("ob_item_reference_tenant_key_idx").on(
      table.tenantKey,
      table.sourceSystemCode,
      table.referenceType,
      table.referenceNo
    )
  ]
);

/**
 * 50041 OB Item Sales Price: list values per item variant, edition, channel,
 * issue type and price stage. Never revenue: postings take prices from the source.
 */
export const itemSalesPrice = openbeatzSchema.table(
  "ob_item_sales_price",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    itemVariantRowId: uuid("item_variant_row_id").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    salesChannel: text("sales_channel", { enum: openbeatzSalesChannelValues }).notNull(),
    issueTypeCode: text("issue_type_code").notNull(),
    customerPriceGroupCode: text("customer_price_group_code"),
    pricePhaseRowId: uuid("price_phase_row_id"),
    priceStageNo: smallint("price_stage_no"),
    priceStageCount: smallint("price_stage_count"),
    priceStageLabelSource: text("price_stage_label_source"),
    unitPriceGrossCents: bigintExact("unit_price_gross_cents"),
    posPriceGrossCents: bigintExact("pos_price_gross_cents"),
    customerFeeGrossCents: bigintExact("customer_fee_gross_cents"),
    currencyKey: text("currency_key"),
    salesStart: timestamptz("sales_start"),
    salesEnd: timestamptz("sales_end"),
    validFrom: timestamptz("valid_from"),
    validUntil: timestamptz("valid_until"),
    allotmentRowId: uuid("allotment_row_id"),
    itemReferenceRowId: uuid("item_reference_row_id"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_sales_price_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_sales_price_tenant_reference_channel_unique").on(
      table.tenantKey,
      table.itemReferenceRowId,
      table.salesChannel
    ),
    foreignKey({
      name: "ob_item_sales_price_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_sales_price_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_sales_price_issue_type_tenant_fk",
      columns: [table.tenantKey, table.issueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    }),
    foreignKey({
      name: "ob_item_sales_price_phase_tenant_fk",
      columns: [table.tenantKey, table.eventRowId, table.pricePhaseRowId],
      foreignColumns: [pricePhase.tenantKey, pricePhase.eventRowId, pricePhase.rowId]
    }),
    foreignKey({
      name: "ob_item_sales_price_allotment_tenant_fk",
      columns: [table.tenantKey, table.eventRowId, table.allotmentRowId],
      foreignColumns: [allotment.tenantKey, allotment.eventRowId, allotment.rowId]
    }),
    foreignKey({
      name: "ob_item_sales_price_reference_tenant_fk",
      columns: [table.tenantKey, table.itemReferenceRowId],
      foreignColumns: [itemReference.tenantKey, itemReference.rowId]
    }),
    index("ob_item_sales_price_tenant_item_event_idx").on(
      table.tenantKey,
      table.itemRowId,
      table.eventRowId
    )
  ]
);

/**
 * 50037 OB Item Mapping Review Entry (Prüfliste): one open entry per source
 * key and reason (never per posting line); labels are masked, no personal data.
 */
export const itemMappingReview = openbeatzLinkSchema.table(
  "ob_item_mapping_review",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    /** Number series AP. */
    entryNo: bigintExact("entry_no")
      .notNull()
      .default(sql`nextval('openbeatz_link.ob_item_mapping_review_no_seq'::regclass)`),
    sourceSystemCode: text("source_system_code", {
      enum: openbeatzItemReferenceSystemValues
    }).notNull(),
    referenceType: text("reference_type").notNull(),
    referenceNo: text("reference_no").notNull(),
    referenceQualifier: text("reference_qualifier"),
    eventRowId: uuid("event_row_id"),
    sourceLabel: text("source_label"),
    observedMetrics: jsonb("observed_metrics")
      .notNull()
      .default(sql`'{}'::jsonb`),
    affectedAmountCents: bigintExact("affected_amount_cents"),
    affectedCredits: numeric("affected_credits"),
    proposedItemRowId: uuid("proposed_item_row_id"),
    proposedVariantCode: text("proposed_variant_code"),
    proposedIssueTypeCode: text("proposed_issue_type_code"),
    proposedCategoryCode: text("proposed_category_code"),
    proposedByRuleRowId: uuid("proposed_by_rule_row_id"),
    reasonCode: text("reason_code", { enum: openbeatzItemReviewReasonValues }).notNull(),
    status: text("status", { enum: openbeatzItemReviewStatusValues }).notNull().default("open"),
    assignedRole: text("assigned_role", { enum: openbeatzItemReviewRoleValues }),
    decidedBy: text("decided_by"),
    decidedAt: timestamptz("decided_at"),
    decisionNote: text("decision_note"),
    resultingReferenceRowId: uuid("resulting_reference_row_id"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_mapping_review_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_mapping_review_tenant_entry_unique").on(table.tenantKey, table.entryNo),
    foreignKey({
      name: "ob_item_mapping_review_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_mapping_review_item_tenant_fk",
      columns: [table.tenantKey, table.proposedItemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_mapping_review_issue_type_tenant_fk",
      columns: [table.tenantKey, table.proposedIssueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    }),
    foreignKey({
      name: "ob_item_mapping_review_category_tenant_fk",
      columns: [table.tenantKey, table.proposedCategoryCode],
      foreignColumns: [itemCategory.tenantKey, itemCategory.categoryCode]
    }),
    foreignKey({
      name: "ob_item_mapping_review_rule_tenant_fk",
      columns: [table.tenantKey, table.proposedByRuleRowId],
      foreignColumns: [itemMappingRule.tenantKey, itemMappingRule.rowId]
    }),
    foreignKey({
      name: "ob_item_mapping_review_reference_tenant_fk",
      columns: [table.tenantKey, table.resultingReferenceRowId],
      foreignColumns: [itemReference.tenantKey, itemReference.rowId]
    }),
    index("ob_item_mapping_review_tenant_status_idx").on(
      table.tenantKey,
      table.status,
      table.reasonCode
    )
  ]
);

/**
 * 50038 OB Source Category Mapping: category-level source keys (TicketPAY
 * article group id, GET accounting category with item type, GET item type,
 * TicketPAY fee type). Only pre-fills categories of new items.
 */
export const sourceCategoryMap = openbeatzLinkSchema.table(
  "ob_source_category_map",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceSystemCode: text("source_system_code", { enum: ["ticketpay", "get"] }).notNull(),
    sourceKind: text("source_kind", { enum: openbeatzSourceCategoryKindValues }).notNull(),
    sourceKey: text("source_key").notNull(),
    sourceQualifier: text("source_qualifier"),
    itemCategoryRowId: uuid("item_category_row_id"),
    revenueClass: text("revenue_class", { enum: openbeatzRevenueClassValues }),
    /** Only the FREE TICKETS article group sets an issue type instead of a category. */
    issueTypeCode: text("issue_type_code"),
    linkMethod: text("link_method", { enum: openbeatzLinkMethodValues }).notNull(),
    evidenceReference: text("evidence_reference"),
    status: text("status", { enum: openbeatzSourceCategoryStatusValues })
      .notNull()
      .default("proposed"),
    supersededAt: timestamptz("superseded_at"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_source_category_map_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_source_category_map_category_tenant_fk",
      columns: [table.tenantKey, table.itemCategoryRowId],
      foreignColumns: [itemCategory.tenantKey, itemCategory.rowId]
    }),
    foreignKey({
      name: "ob_source_category_map_issue_type_tenant_fk",
      columns: [table.tenantKey, table.issueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    })
  ]
);

/** Lookup table of the name normalizer N1 (no table number), e.g. spelling variants. */
export const itemNameSynonym = openbeatzLinkSchema.table(
  "ob_item_name_synonym",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    normalizerCode: text("normalizer_code", { enum: openbeatzNormalizerCodeValues })
      .notNull()
      .default("N1"),
    fromText: text("from_text").notNull(),
    toText: text("to_text").notNull(),
    ...auditColumns()
  },
  (table) => [
    unique("ob_item_name_synonym_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_name_synonym_tenant_from_unique").on(
      table.tenantKey,
      table.normalizerCode,
      table.fromText
    )
  ]
);

type SourceLinkTable = {
  readonly tenantKey: AnyPgColumn;
  readonly rowId: AnyPgColumn;
  readonly sourceRecordRowId: AnyPgColumn;
};

const sourceLinkConstraints = (table: SourceLinkTable, prefix: string) => [
  unique(`${prefix}_tenant_row_unique`).on(table.tenantKey, table.rowId),
  foreignKey({
    name: `${prefix}_source_record_tenant_fk`,
    columns: [table.tenantKey, table.sourceRecordRowId],
    foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
  })
];

/**
 * No fuzzy match may create one of these links. `rule_verified` links come
 * only from the identity resolution: exact multi-attribute HMAC equality with
 * a stored decision, evidenced by an active `ob_identity_cluster_member`.
 */
export const customerSourceLink = openbeatzLinkSchema.table(
  "ob_customer_source_link",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    linkMethod: text("link_method", {
      enum: ["source_verified", "manual_verified", "rule_verified"]
    }).notNull(),
    linkStatus: text("link_status", { enum: ["active", "superseded", "rejected"] })
      .notNull()
      .default("active"),
    evidenceReference: text("evidence_reference"),
    linkedBy: text("linked_by"),
    linkedAt: timestamptz("linked_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1),
    identityMemberRowId: uuid("identity_member_row_id"),
    identityRole: text("identity_role", { enum: openbeatzIdentityRoleValues })
  },
  (table) => [
    ...sourceLinkConstraints(table, "ob_customer_source_link"),
    unique("ob_customer_source_link_tenant_customer_source_unique").on(
      table.tenantKey,
      table.customerRowId,
      table.sourceRecordRowId
    ),
    foreignKey({
      name: "ob_customer_source_link_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    })
  ]
);

export const itemSourceLink = openbeatzLinkSchema.table(
  "ob_item_source_link",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    linkMethod: text("link_method", { enum: openbeatzLinkMethodValues }).notNull(),
    linkStatus: text("link_status", { enum: ["active", "superseded", "rejected"] })
      .notNull()
      .default("active"),
    evidenceReference: text("evidence_reference"),
    linkedBy: text("linked_by"),
    linkedAt: timestamptz("linked_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1),
    /** Variant proven by this link (must belong to the item). */
    itemVariantRowId: uuid("item_variant_row_id"),
    /** The active 50032 reference this link was generated from (required for rule_verified). */
    itemReferenceRowId: uuid("item_reference_row_id")
  },
  (table) => [
    ...sourceLinkConstraints(table, "ob_item_source_link"),
    unique("ob_item_source_link_tenant_item_source_unique").on(
      table.tenantKey,
      table.itemRowId,
      table.sourceRecordRowId
    ),
    foreignKey({
      name: "ob_item_source_link_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_source_link_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_source_link_reference_tenant_fk",
      columns: [table.tenantKey, table.itemReferenceRowId],
      foreignColumns: [itemReference.tenantKey, itemReference.rowId]
    })
  ]
);

export const eventSourceLink = openbeatzLinkSchema.table(
  "ob_event_source_link",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    linkMethod: text("link_method", { enum: openbeatzLinkMethodValues }).notNull(),
    linkStatus: text("link_status", { enum: ["active", "superseded", "rejected"] })
      .notNull()
      .default("active"),
    evidenceReference: text("evidence_reference"),
    linkedBy: text("linked_by"),
    linkedAt: timestamptz("linked_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    ...sourceLinkConstraints(table, "ob_event_source_link"),
    unique("ob_event_source_link_tenant_event_source_unique").on(
      table.tenantKey,
      table.eventRowId,
      table.sourceRecordRowId
    ),
    foreignKey({
      name: "ob_event_source_link_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/**
 * 50024 OB Event Reference: an external identifier (TicketPAY event, GET
 * project, Odoo object) of one canonical event. Event and project IDs are not
 * personal data. An external ID points to exactly one event per validity
 * window (exclusion constraint), and `rule_verified` needs `rule:` evidence.
 */
export const eventReference = openbeatzLinkSchema.table(
  "ob_event_reference",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    referenceSystem: text("reference_system", {
      enum: openbeatzEventReferenceSystemValues
    }).notNull(),
    referenceNo: text("reference_no").notNull(),
    referenceLabel: text("reference_label"),
    role: text("role", { enum: openbeatzEventReferenceRoleValues }).notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    validFrom: timestamptz("valid_from"),
    validTo: timestamptz("valid_to"),
    /** Optional pseudonymous source record (`ticketpay:events`, `get:projects`, `ticketpay:shops`). */
    sourceRecordRowId: uuid("source_record_row_id"),
    linkMethod: text("link_method", { enum: openbeatzLinkMethodValues }).notNull(),
    evidenceReference: text("evidence_reference"),
    linkStatus: text("link_status", { enum: openbeatzLinkStatusValues })
      .notNull()
      .default("active"),
    linkedBy: text("linked_by"),
    linkedAt: timestamptz("linked_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_event_reference_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_event_reference_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_event_reference_source_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    index("ob_event_reference_tenant_event_idx").on(table.tenantKey, table.eventRowId),
    index("ob_event_reference_tenant_system_no_idx").on(
      table.tenantKey,
      table.referenceSystem,
      table.referenceNo
    )
  ]
);

/**
 * 50111 OB Chip Session (migration 0009). One GET tag session per project,
 * keyed by its HMAC: the primary tag assignment (primary identity, otherwise
 * the first assignment with an admission ticket), its GET ticket and the
 * bridged TicketPAY ticket, with counts. Written by the projector; it carries
 * no personal data and no chip number.
 */
export const chipSession = openbeatzSchema.table(
  "ob_chip_session",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    tagSessionHmac: text("tag_session_hmac").notNull(),
    /** `get:projects` source record of the session. */
    projectSourceRecordRowId: uuid("project_source_record_row_id").notNull(),
    eventRowId: uuid("event_row_id"),
    sessionKind: text("session_kind", { enum: openbeatzChipSessionKindValues }).notNull(),
    /** `get:tag_assignments` source record the transactions of the session relate to. */
    primaryAssignmentRecordRowId: uuid("primary_assignment_record_row_id"),
    /** `get:tickets` source record of the primary assignment. */
    primaryTicketRecordRowId: uuid("primary_ticket_record_row_id"),
    /** `ticketpay:tickets` source record bridged to the primary GET ticket. */
    bridgedTicketRecordRowId: uuid("bridged_ticket_record_row_id"),
    assignmentCount: integer("assignment_count").notNull().default(0),
    ticketCount: integer("ticket_count").notNull().default(0),
    transactionCount: integer("transaction_count").notNull().default(0),
    firstTransactionAt: timestamptz("first_transaction_at"),
    lastTransactionAt: timestamptz("last_transaction_at"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_chip_session_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_chip_session_tenant_project_session_unique").on(
      table.tenantKey,
      table.projectSourceRecordRowId,
      table.tagSessionHmac
    ),
    foreignKey({
      name: "ob_chip_session_project_record_tenant_fk",
      columns: [table.tenantKey, table.projectSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_chip_session_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_chip_session_assignment_record_tenant_fk",
      columns: [table.tenantKey, table.primaryAssignmentRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_chip_session_ticket_record_tenant_fk",
      columns: [table.tenantKey, table.primaryTicketRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_chip_session_bridged_record_tenant_fk",
      columns: [table.tenantKey, table.bridgedTicketRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    index("ob_chip_session_tenant_event_idx").on(table.tenantKey, table.eventRowId),
    index("ob_chip_session_tenant_assignment_idx").on(
      table.tenantKey,
      table.primaryAssignmentRecordRowId
    )
  ]
);

export const postingGroup = openbeatzLedgerSchema.table(
  "ob_posting_group",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceObservationRowId: uuid("source_observation_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    eventRowId: uuid("event_row_id"),
    operationKind: text("operation_kind", { enum: openbeatzPostingKindValues }).notNull(),
    isOpeningBalance: boolean("is_opening_balance").notNull().default(false),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_posting_group_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_posting_group_tenant_observation_operation_unique").on(
      table.tenantKey,
      table.sourceObservationRowId,
      table.operationKind
    ),
    unique("ob_posting_group_tenant_row_origin_unique").on(
      table.tenantKey,
      table.rowId,
      table.sourceObservationRowId
    ),
    foreignKey({
      name: "ob_posting_group_observation_tenant_fk",
      columns: [table.tenantKey, table.sourceObservationRowId],
      foreignColumns: [sourceObservation.tenantKey, sourceObservation.rowId]
    }),
    foreignKey({
      name: "ob_posting_group_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    index("ob_posting_group_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc())
  ]
);

/**
 * One immutable, Navision-style ledger across GET and TicketPAY. Canonical
 * references are nullable: a source fact stays useful even before it has a
 * verified customer/item/event link.
 */
export const postingLine = openbeatzLedgerSchema.table(
  "ob_posting_line",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    entryNo: bigintExact("entry_no")
      .notNull()
      .default(sql`nextval('openbeatz_ledger.ob_posting_line_entry_no_seq'::regclass)`),
    postingGroupRowId: uuid("posting_group_row_id").notNull(),
    sourceObservationRowId: uuid("source_observation_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    customerRowId: uuid("customer_row_id"),
    itemRowId: uuid("item_row_id"),
    eventRowId: uuid("event_row_id"),
    relationResolution: text("relation_resolution", {
      enum: ["source_verified", "manual_verified", "rule_verified", "unresolved"]
    })
      .notNull()
      .default("unresolved"),
    postingKind: text("posting_kind", { enum: openbeatzPostingKindValues }).notNull(),
    postingLeg: integer("posting_leg").notNull().default(1),
    customerDelta: integer("customer_delta").notNull().default(0),
    itemQuantityDelta: numeric("item_quantity_delta")
      .notNull()
      .default(sql`0`),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    validationDelta: integer("validation_delta").notNull().default(0),
    creditDelta: numeric("credit_delta")
      .notNull()
      .default(sql`0`),
    sourceAmount: numeric("source_amount"),
    currencyKey: text("currency_key"),
    normalizedAmountCents: bigintExact("normalized_amount_cents"),
    normalizationState: text("normalization_state", {
      enum: ["not_applicable", "source_only", "normalized_verified"]
    })
      .notNull()
      .default("source_only"),
    financialStatus: text("financial_status", { enum: openbeatzFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    reversalOfRowId: uuid("reversal_of_row_id"),
    effectiveAt: timestamptz("effective_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    /**
     * Resolution of item and variant only; `relation_resolution` keeps covering
     * customer and event, so a known event with an unknown item is possible.
     */
    itemResolution: text("item_resolution", { enum: openbeatzItemResolutionValues })
      .notNull()
      .default("unresolved"),
    itemVariantRowId: uuid("item_variant_row_id"),
    unitCode: text("unit_code"),
    /** From the source line, never from the list price. */
    unitPriceCents: bigintExact("unit_price_cents"),
    issueTypeCode: text("issue_type_code"),
    businessPostingGroupCode: text("business_posting_group_code"),
    productPostingGroupCodeSnapshot: text("product_posting_group_code_snapshot"),
    vatProductPostingGroupCodeSnapshot: text("vat_product_posting_group_code_snapshot"),
    sourceVatRateBasisPoints: integer("source_vat_rate_basis_points"),
    /** Category at posting time; later re-hangings do not move the past. */
    itemCategoryCodeSnapshot: text("item_category_code_snapshot"),
    pricePhaseClassSnapshot: text("price_phase_class_snapshot", {
      enum: openbeatzPricePhaseClassValues
    }),
    itemSalesPriceRowId: uuid("item_sales_price_row_id"),
    /** Evidence of the item: an active 50032 reference matching the fact. */
    itemReferenceRowId: uuid("item_reference_row_id"),
    /**
     * Source key of the fact the reference path was resolved from (fee type,
     * system key, item type, product id; masked ticket-type name). The
     * reference proves the line only when its reference_no and qualifier are
     * exactly this key.
     */
    itemReferenceKeyNo: text("item_reference_key_no"),
    itemReferenceKeyQualifier: text("item_reference_key_qualifier"),
    /** Reversal, take-back and re-resolution lines point to their origin. */
    appliesToPostingLineRowId: uuid("applies_to_posting_line_row_id"),
    /** E.g. NULLPREIS-UNGEKLAERT, REDUZIERT, FREIARTIKEL-MIT-PREIS, UNBEZAHLT-EINGECHECKT. */
    valueReasonCode: text("value_reason_code")
  },
  (table) => [
    unique("ob_posting_line_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_posting_line_tenant_entry_unique").on(table.tenantKey, table.entryNo),
    unique("ob_posting_line_tenant_observation_kind_leg_unique").on(
      table.tenantKey,
      table.sourceObservationRowId,
      table.postingKind,
      table.postingLeg
    ),
    foreignKey({
      name: "ob_posting_line_group_tenant_fk",
      columns: [table.tenantKey, table.postingGroupRowId],
      foreignColumns: [postingGroup.tenantKey, postingGroup.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_group_origin_tenant_fk",
      columns: [table.tenantKey, table.postingGroupRowId, table.sourceObservationRowId],
      foreignColumns: [
        postingGroup.tenantKey,
        postingGroup.rowId,
        postingGroup.sourceObservationRowId
      ]
    }),
    foreignKey({
      name: "ob_posting_line_observation_tenant_fk",
      columns: [table.tenantKey, table.sourceObservationRowId],
      foreignColumns: [sourceObservation.tenantKey, sourceObservation.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_reversal_tenant_fk",
      columns: [table.tenantKey, table.reversalOfRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_item_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_unit_tenant_fk",
      columns: [table.tenantKey, table.unitCode],
      foreignColumns: [unitOfMeasure.tenantKey, unitOfMeasure.unitCode]
    }),
    foreignKey({
      name: "ob_posting_line_issue_type_tenant_fk",
      columns: [table.tenantKey, table.issueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    }),
    foreignKey({
      name: "ob_posting_line_business_group_tenant_fk",
      columns: [table.tenantKey, table.businessPostingGroupCode],
      foreignColumns: [
        businessPostingGroup.tenantKey,
        businessPostingGroup.businessPostingGroupCode
      ]
    }),
    foreignKey({
      name: "ob_posting_line_sales_price_tenant_fk",
      columns: [table.tenantKey, table.itemSalesPriceRowId],
      foreignColumns: [itemSalesPrice.tenantKey, itemSalesPrice.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_item_reference_tenant_fk",
      columns: [table.tenantKey, table.itemReferenceRowId],
      foreignColumns: [itemReference.tenantKey, itemReference.rowId]
    }),
    foreignKey({
      name: "ob_posting_line_applies_to_tenant_fk",
      columns: [table.tenantKey, table.appliesToPostingLineRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("ob_posting_line_tenant_effective_idx").on(table.tenantKey, table.effectiveAt.desc()),
    index("ob_posting_line_tenant_customer_effective_idx").on(
      table.tenantKey,
      table.customerRowId,
      table.effectiveAt.desc()
    ),
    index("ob_posting_line_tenant_item_effective_idx").on(
      table.tenantKey,
      table.itemRowId,
      table.effectiveAt.desc()
    )
  ]
);

export const analyticsCustomerDailyMetric = openbeatzAnalyticsSchema.table(
  "ob_customer_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    currencyKey: text("currency_key"),
    movementCount: integer("movement_count").notNull().default(0),
    itemQuantityDelta: numeric("item_quantity_delta")
      .notNull()
      .default(sql`0`),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    sourceAmount: numeric("source_amount")
      .notNull()
      .default(sql`0`),
    normalizedAmountCents: bigintExact("normalized_amount_cents"),
    calculatedFromImportRunRowId: uuid("calculated_from_import_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_customer_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_daily_metric_tenant_date_customer_system_currency_unique")
      .on(
        table.tenantKey,
        table.metricDate,
        table.customerRowId,
        table.sourceSystem,
        table.currencyKey
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_customer_daily_metric_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_daily_metric_import_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromImportRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

export const analyticsItemDailyMetric = openbeatzAnalyticsSchema.table(
  "ob_item_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    itemRowId: uuid("item_row_id").notNull(),
    eventRowId: uuid("event_row_id"),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    currencyKey: text("currency_key"),
    movementCount: integer("movement_count").notNull().default(0),
    itemQuantityDelta: numeric("item_quantity_delta")
      .notNull()
      .default(sql`0`),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    sourceAmount: numeric("source_amount")
      .notNull()
      .default(sql`0`),
    normalizedAmountCents: bigintExact("normalized_amount_cents"),
    calculatedFromImportRunRowId: uuid("calculated_from_import_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    itemVariantRowId: uuid("item_variant_row_id"),
    issueTypeCode: text("issue_type_code"),
    pricePhaseClass: text("price_phase_class", { enum: openbeatzPricePhaseClassValues })
  },
  (table) => [
    unique("ob_item_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_daily_metric_tenant_dimension_unique")
      .on(
        table.tenantKey,
        table.metricDate,
        table.itemRowId,
        table.itemVariantRowId,
        table.eventRowId,
        table.issueTypeCode,
        table.pricePhaseClass,
        table.sourceSystem,
        table.currencyKey
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_item_daily_metric_variant_tenant_fk",
      columns: [table.tenantKey, table.itemRowId, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.itemRowId, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_item_daily_metric_issue_type_tenant_fk",
      columns: [table.tenantKey, table.issueTypeCode],
      foreignColumns: [issueType.tenantKey, issueType.issueTypeCode]
    }),
    foreignKey({
      name: "ob_item_daily_metric_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_item_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_item_daily_metric_import_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromImportRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

export const analyticsEventDailyMetric = openbeatzAnalyticsSchema.table(
  "ob_event_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    currencyKey: text("currency_key"),
    movementCount: integer("movement_count").notNull().default(0),
    ticketDelta: integer("ticket_delta").notNull().default(0),
    validationDelta: integer("validation_delta").notNull().default(0),
    itemQuantityDelta: numeric("item_quantity_delta")
      .notNull()
      .default(sql`0`),
    sourceAmount: numeric("source_amount")
      .notNull()
      .default(sql`0`),
    normalizedAmountCents: bigintExact("normalized_amount_cents"),
    calculatedFromImportRunRowId: uuid("calculated_from_import_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_event_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_event_daily_metric_tenant_date_event_system_currency_unique")
      .on(
        table.tenantKey,
        table.metricDate,
        table.eventRowId,
        table.sourceSystem,
        table.currencyKey
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_event_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_event_daily_metric_import_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromImportRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

export const analyticsFinanceDailyMetric = openbeatzAnalyticsSchema.table(
  "ob_finance_daily_metric",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    metricDate: date("metric_date").notNull(),
    eventRowId: uuid("event_row_id"),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    currencyKey: text("currency_key").notNull(),
    sourceAmount: numeric("source_amount")
      .notNull()
      .default(sql`0`),
    normalizedAmountCents: bigintExact("normalized_amount_cents"),
    reconciledAmount: numeric("reconciled_amount"),
    varianceAmount: numeric("variance_amount"),
    financialStatus: text("financial_status", { enum: openbeatzFinancialStatusValues })
      .notNull()
      .default("source_observed"),
    calculatedFromImportRunRowId: uuid("calculated_from_import_run_row_id").notNull(),
    calculatedAt: timestamptz("calculated_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_finance_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_finance_daily_metric_tenant_date_event_system_currency_unique")
      .on(
        table.tenantKey,
        table.metricDate,
        table.eventRowId,
        table.sourceSystem,
        table.currencyKey
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_finance_daily_metric_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_finance_daily_metric_import_run_tenant_fk",
      columns: [table.tenantKey, table.calculatedFromImportRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

export const financeReconciliation = openbeatzAnalyticsSchema.table(
  "ob_finance_reconciliation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    eventRowId: uuid("event_row_id"),
    sourceSystem: text("source_system", { enum: openbeatzImportSystemValues }).notNull(),
    currencyKey: text("currency_key").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    sourceAmount: numeric("source_amount"),
    reconciledAmount: numeric("reconciled_amount"),
    varianceAmount: numeric("variance_amount"),
    financialStatus: text("financial_status", { enum: openbeatzFinancialStatusValues }).notNull(),
    approvalStatus: text("approval_status", {
      enum: openbeatzFinanceApprovalStatusValues
    }).notNull(),
    evidenceReference: text("evidence_reference"),
    revision: integer("revision").notNull(),
    approvedAt: timestamptz("approved_at"),
    recordedAt: timestamptz("recorded_at").notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_finance_reconciliation_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_finance_reconciliation_tenant_event_system_period_revision_unique")
      .on(
        table.tenantKey,
        table.eventRowId,
        table.sourceSystem,
        table.currencyKey,
        table.periodStart,
        table.periodEnd,
        table.revision
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_finance_reconciliation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

// ─── Identity resolution (migration 0006, docs/openbeatz-identity-resolution-spec.md) ───

/** 50011 OB Customer Identity: verified SSO identities only; no e-mail, name or DOB identities. */
export const customerIdentity = openbeatzSchema.table(
  "ob_customer_identity",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    identityType: text("identity_type", { enum: ["sso_user"] }).notNull(),
    identityHmac: text("identity_hmac").notNull(),
    verifiedBy: text("verified_by", { enum: ["sso_login", "sso_order"] }).notNull(),
    firstSeenAt: timestamptz("first_seen_at").notNull(),
    lastSeenAt: timestamptz("last_seen_at").notNull(),
    status: text("status", { enum: ["active", "superseded"] })
      .notNull()
      .default("active"),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_customer_identity_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_customer_identity_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    })
  ]
);

/** 50061 OB Identity Observation: one person mention per source record and role. */
export const identityObservation = openbeatzIdentitySchema.table(
  "ob_identity_observation",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    sourceObservationRowId: uuid("source_observation_row_id").notNull(),
    role: text("role", { enum: openbeatzIdentityRoleValues }).notNull(),
    eventRowId: uuid("event_row_id"),
    /**
     * Pseudonymous `ticketpay:events` / `get:projects` record of the event
     * context. Canonical events are linked manually; until then G5 and the
     * per-event sentinel detector use this structural reference.
     */
    eventSourceRecordRowId: uuid("event_source_record_row_id"),
    admissionBarcodeHmac: text("admission_barcode_hmac"),
    admitted: boolean("admitted").notNull().default(false),
    parentObservationRowId: uuid("parent_observation_row_id"),
    observedAt: timestamptz("observed_at").notNull(),
    normalizerVersion: integer("normalizer_version").notNull(),
    qualityFlags: text("quality_flags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    phoneType: text("phone_type", { enum: ["mobile", "fixed_line", "other"] }),
    status: text("status", { enum: ["active", "superseded", "erased"] })
      .notNull()
      .default("active"),
    supersededAt: timestamptz("superseded_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_identity_observation_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_identity_observation_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_identity_observation_source_observation_tenant_fk",
      columns: [table.tenantKey, table.sourceObservationRowId],
      foreignColumns: [sourceObservation.tenantKey, sourceObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_observation_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_identity_observation_event_record_tenant_fk",
      columns: [table.tenantKey, table.eventSourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_identity_observation_parent_tenant_fk",
      columns: [table.tenantKey, table.parentObservationRowId],
      foreignColumns: [table.tenantKey, table.rowId]
    }),
    index("ob_identity_observation_tenant_record_idx").on(table.tenantKey, table.sourceRecordRowId)
  ]
);

/** 50062 OB Identity Key: domain-separated HMAC keys of an observation (never raw values). */
export const identityKey = openbeatzIdentitySchema.table(
  "ob_identity_key",
  {
    tenantKey: text("tenant_key").notNull(),
    observationRowId: uuid("observation_row_id").notNull(),
    keyDomain: text("key_domain").notNull(),
    keyHmac: text("key_hmac").notNull(),
    keyUse: text("key_use", { enum: ["auto", "review", "stat", "guard"] }).notNull(),
    normalizerVersion: integer("normalizer_version").notNull()
  },
  (table) => [
    primaryKey({
      name: "ob_identity_key_pk",
      columns: [table.tenantKey, table.observationRowId, table.keyDomain]
    }),
    foreignKey({
      name: "ob_identity_key_observation_tenant_fk",
      columns: [table.tenantKey, table.observationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    index("ob_identity_key_tenant_domain_hmac_idx").on(
      table.tenantKey,
      table.keyDomain,
      table.keyHmac
    )
  ]
);

/** 50063 OB Identity Key Statistic: rewritten per run, strictly before any edge. */
export const identityKeyStat = openbeatzIdentitySchema.table(
  "ob_identity_key_stat",
  {
    tenantKey: text("tenant_key").notNull(),
    keyDomain: text("key_domain").notNull(),
    keyHmac: text("key_hmac").notNull(),
    observationCount: integer("observation_count").notNull(),
    distinctGiven: integer("distinct_given").notNull(),
    distinctFamily: integer("distinct_family").notNull(),
    distinctDob: integer("distinct_dob").notNull(),
    distinctEvent: integer("distinct_event").notNull(),
    shared: boolean("shared").notNull(),
    groupFlag: boolean("group_flag").notNull(),
    hot: boolean("hot").notNull(),
    computedInRunRowId: uuid("computed_in_run_row_id").notNull()
  },
  (table) => [
    primaryKey({
      name: "ob_identity_key_stat_pk",
      columns: [table.tenantKey, table.keyDomain, table.keyHmac]
    }),
    foreignKey({
      name: "ob_identity_key_stat_run_tenant_fk",
      columns: [table.tenantKey, table.computedInRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

/** 50018 OB Identity Edge (match candidate): append-only decision log. */
export const identityEdge = openbeatzIdentitySchema.table(
  "ob_identity_edge",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    aObservationRowId: uuid("a_observation_row_id").notNull(),
    bObservationRowId: uuid("b_observation_row_id").notNull(),
    ruleId: text("rule_id").notNull(),
    ruleVersion: integer("rule_version").notNull(),
    matchedKeyDomains: text("matched_key_domains")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    decision: text("decision", { enum: ["auto_link", "review", "guard_blocked"] }).notNull(),
    guardReason: text("guard_reason"),
    reviewStatus: text("review_status", { enum: ["pending", "accepted", "rejected"] }),
    reviewPriority: integer("review_priority"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamptz("reviewed_at"),
    evidenceReference: text("evidence_reference"),
    createdInRunRowId: uuid("created_in_run_row_id").notNull(),
    status: text("status", { enum: ["active", "superseded"] })
      .notNull()
      .default("active"),
    supersededAt: timestamptz("superseded_at"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_identity_edge_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_identity_edge_a_tenant_fk",
      columns: [table.tenantKey, table.aObservationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_edge_b_tenant_fk",
      columns: [table.tenantKey, table.bObservationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_edge_run_tenant_fk",
      columns: [table.tenantKey, table.createdInRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_identity_edge_tenant_review_idx").on(
      table.tenantKey,
      table.reviewStatus,
      table.reviewPriority
    )
  ]
);

/** 50064 OB Identity Cannot-Link: a pair that must never share a customer. */
export const identityCannotLink = openbeatzIdentitySchema.table(
  "ob_identity_cannot_link",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    aObservationRowId: uuid("a_observation_row_id").notNull(),
    bObservationRowId: uuid("b_observation_row_id").notNull(),
    reason: text("reason", {
      enum: ["review_rejected", "sso_conflict", "customer_request", "event_concurrency"]
    }).notNull(),
    evidenceReference: text("evidence_reference").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_identity_cannot_link_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_identity_cannot_link_tenant_pair_unique").on(
      table.tenantKey,
      table.aObservationRowId,
      table.bObservationRowId
    ),
    foreignKey({
      name: "ob_identity_cannot_link_a_tenant_fk",
      columns: [table.tenantKey, table.aObservationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_cannot_link_b_tenant_fk",
      columns: [table.tenantKey, table.bObservationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    })
  ]
);

/** 50065 OB Identity Cluster: one natural person per generation, mapped to a customer. */
export const identityCluster = openbeatzIdentitySchema.table(
  "ob_identity_cluster",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    generation: integer("generation").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    verification: text("verification", {
      enum: ["rule_verified", "manual_verified", "sso_verified"]
    }).notNull(),
    anchorObservationRowId: uuid("anchor_observation_row_id").notNull(),
    memberCount: integer("member_count").notNull(),
    createdInRunRowId: uuid("created_in_run_row_id").notNull(),
    retiredInRunRowId: uuid("retired_in_run_row_id"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_identity_cluster_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_identity_cluster_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_identity_cluster_anchor_tenant_fk",
      columns: [table.tenantKey, table.anchorObservationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_cluster_created_run_tenant_fk",
      columns: [table.tenantKey, table.createdInRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    foreignKey({
      name: "ob_identity_cluster_retired_run_tenant_fk",
      columns: [table.tenantKey, table.retiredInRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_identity_cluster_tenant_customer_idx").on(table.tenantKey, table.customerRowId)
  ]
);

/** 50066 OB Identity Cluster Member. */
export const identityClusterMember = openbeatzIdentitySchema.table(
  "ob_identity_cluster_member",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    clusterRowId: uuid("cluster_row_id").notNull(),
    observationRowId: uuid("observation_row_id").notNull(),
    joinedViaEdgeRowId: uuid("joined_via_edge_row_id"),
    generation: integer("generation").notNull(),
    status: text("status", { enum: ["active", "superseded"] })
      .notNull()
      .default("active"),
    supersededAt: timestamptz("superseded_at"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_identity_cluster_member_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_identity_cluster_member_cluster_tenant_fk",
      columns: [table.tenantKey, table.clusterRowId],
      foreignColumns: [identityCluster.tenantKey, identityCluster.rowId]
    }),
    foreignKey({
      name: "ob_identity_cluster_member_observation_tenant_fk",
      columns: [table.tenantKey, table.observationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_identity_cluster_member_edge_tenant_fk",
      columns: [table.tenantKey, table.joinedViaEdgeRowId],
      foreignColumns: [identityEdge.tenantKey, identityEdge.rowId]
    }),
    index("ob_identity_cluster_member_tenant_cluster_idx").on(table.tenantKey, table.clusterRowId)
  ]
);

/** 50019 OB Customer Merge Log (Zusammenführungsposten): append-only. */
export const customerMergeLog = openbeatzIdentitySchema.table(
  "ob_customer_merge_log",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    runRowId: uuid("run_row_id").notNull(),
    kind: text("kind", { enum: ["merge", "split", "sso_attach", "sso_split", "erase"] }).notNull(),
    survivingCustomerRowId: uuid("surviving_customer_row_id").notNull(),
    otherCustomerRowId: uuid("other_customer_row_id"),
    causeEdgeRowId: uuid("cause_edge_row_id"),
    cannotLinkRowId: uuid("cannot_link_row_id"),
    fromGeneration: integer("from_generation").notNull(),
    toGeneration: integer("to_generation").notNull(),
    occurredAt: timestamptz("occurred_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_customer_merge_log_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_customer_merge_log_run_tenant_fk",
      columns: [table.tenantKey, table.runRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    foreignKey({
      name: "ob_customer_merge_log_surviving_tenant_fk",
      columns: [table.tenantKey, table.survivingCustomerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_merge_log_other_tenant_fk",
      columns: [table.tenantKey, table.otherCustomerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_merge_log_edge_tenant_fk",
      columns: [table.tenantKey, table.causeEdgeRowId],
      foreignColumns: [identityEdge.tenantKey, identityEdge.rowId]
    }),
    foreignKey({
      name: "ob_customer_merge_log_cannot_link_tenant_fk",
      columns: [table.tenantKey, table.cannotLinkRowId],
      foreignColumns: [identityCannotLink.tenantKey, identityCannotLink.rowId]
    })
  ]
);

/** Identity-resolution tables (restricted schema plus 50011). */
export const openbeatzIdentityTables = {
  customerIdentity,
  identityObservation,
  identityKey,
  identityKeyStat,
  identityEdge,
  identityCannotLink,
  identityCluster,
  identityClusterMember,
  customerMergeLog
} as const;

/** Current canonical master tables only; other layers have their own schemas. */
export const openbeatzStoreSchema = { customer, item, event } as const;

/** Item catalog (migration 0008): 50030 extension, 50031–50039, 50041–50046, 50055–50060. */
export const openbeatzItemCatalogTables = {
  item,
  itemVariant,
  itemReference,
  itemCategory,
  itemAttribute,
  itemAttributeValue,
  itemMappingRule,
  itemMappingReview,
  sourceCategoryMap,
  itemVariantAttribute,
  itemSalesPrice,
  itemPackageComponent,
  pricePhase,
  allotment,
  unitOfMeasure,
  issueType,
  itemNameSynonym,
  productPostingGroup,
  vatProductPostingGroup,
  businessPostingGroup,
  vatBusinessPostingGroup,
  generalPostingSetup,
  vatPostingSetup
} as const;

/** Event master (migration 0007): 50020 extension plus 50021–50024. */
export const openbeatzEventMasterTables = {
  venue,
  festival,
  event,
  eventDay,
  eventReference
} as const;

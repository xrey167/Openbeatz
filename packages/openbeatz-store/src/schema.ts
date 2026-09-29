import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  foreignKey,
  index,
  integer,
  interval,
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

export const openbeatzFinanceCloseStatusValues = [
  "open",
  "festival_done",
  "payout_running",
  "closed"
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

export const openbeatzCustomerStatusValues = [
  "active",
  "inactive",
  "archived",
  "merged",
  "restricted",
  "erased"
] as const;
export const openbeatzCustomerSourceOfTruthValues = [
  "manual",
  "get",
  "ticketpay",
  "mixed",
  "sso",
  "odoo"
] as const;
export const openbeatzCustomerClassValues = [
  "consumer",
  "guest_only",
  "accredited",
  "organization",
  "internal",
  "test"
] as const;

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
    status: text("status", { enum: openbeatzCustomerStatusValues }).notNull().default("active"),
    countryCode: text("country_code"),
    sourceOfTruth: text("source_of_truth", { enum: openbeatzCustomerSourceOfTruthValues })
      .notNull()
      .default("manual"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1),
    mergedIntoRowId: uuid("merged_into_row_id"),
    /** Customer card (migration 0011): class with hard exclusions for accredited, internal and test. */
    customerClass: text("customer_class", { enum: openbeatzCustomerClassValues })
      .notNull()
      .default("consumer"),
    customerClassSource: text("customer_class_source", { enum: ["derived", "manual"] })
      .notNull()
      .default("derived"),
    /** Privacy fields are changed only by the privacy functions (guard trigger). */
    blockedScope: text("blocked_scope", { enum: ["", "marketing", "profiling", "all"] })
      .notNull()
      .default(""),
    restrictedAt: timestamptz("restricted_at"),
    restrictionReason: text("restriction_reason", { enum: ["art18", "dispute", "legal_hold"] }),
    marketingObjectionAt: timestamptz("marketing_objection_at"),
    profilingObjectionAt: timestamptz("profiling_objection_at"),
    erasedAt: timestamptz("erased_at"),
    createdAt: timestamptz("created_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    lastModifiedAt: timestamptz("last_modified_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    createdInRunRowId: uuid("created_in_run_row_id"),
    lastProfileRunRowId: uuid("last_profile_run_row_id"),
    privacyBlocked: boolean("privacy_blocked").generatedAlwaysAs(
      sql`(status IN ('restricted', 'erased') OR blocked_scope = 'all')`
    ),
    marketingBlocked: boolean("marketing_blocked").generatedAlwaysAs(
      sql`(status IN ('restricted', 'erased') OR blocked_scope = 'all' OR marketing_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing'))`
    ),
    profilingBlocked: boolean("profiling_blocked").generatedAlwaysAs(
      sql`(status IN ('restricted', 'erased') OR blocked_scope = 'all' OR marketing_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing') OR profiling_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing', 'profiling'))`
    ),
    isTest: boolean("is_test").generatedAlwaysAs(sql`(customer_class = 'test')`),
    isInternal: boolean("is_internal").generatedAlwaysAs(sql`(customer_class = 'internal')`)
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
    presaleEndsAt: timestamptz("presale_ends_at"),
    /** Business-day cutoff (local time): activity before it belongs to the previous business day. */
    businessDayCutoff: interval("business_day_cutoff").notNull().default("05:00:00"),
    financeCloseStatus: text("finance_close_status", { enum: openbeatzFinanceCloseStatusValues })
      .notNull()
      .default("open"),
    financeClosedAt: timestamptz("finance_closed_at")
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

// ---------------------------------------------------------------------------
// Analytics foundation (migration 0010): calculation versions and runs, gated
// publication, coverage, dimensions, quality gates and the fact tables. All
// analytics tables are written only by `openbeatz_analytics_job`.
// ---------------------------------------------------------------------------

export const openbeatzCalcVersionStatusValues = ["draft", "approved", "retired"] as const;
export const openbeatzRecencyBasisValues = ["last_paid_order", "last_attended_edition"] as const;
export const openbeatzFrequencyBasisValues = [
  "editions_purchased",
  "editions_attended",
  "orders"
] as const;
export const openbeatzMonetaryBasisValues = ["ticket_net", "ticket_net_plus_cashless"] as const;
export const openbeatzSoldTicketRuleValues = ["price_gt_0", "no_parent"] as const;
export const openbeatzResalePolicyValues = ["separate", "exclude"] as const;
export const openbeatzCarryover2020PolicyValues = [
  "invitation",
  "exchange_sale",
  "exclude_from_kpi"
] as const;
export const openbeatzCustomerFeeBasisValues = ["ticket_fee", "ticket_fee_plus_fee_types"] as const;
export const openbeatzAddonAttributionValues = ["parent_order", "own_order"] as const;
export const openbeatzDepositMemoPolicyValues = ["exclude", "count_quantity"] as const;
export const openbeatzActiveDefinitionValues = ["buyer_or_participant", "buyer_only"] as const;

export const openbeatzCalcJobValues = [
  "analytics_prepare",
  "stage_extract",
  "dim_refresh",
  "fact_ticketpay",
  "fact_get",
  "fact_admission",
  "agg_build",
  "reconciliation",
  "quality_gate",
  "publish",
  "customer_map",
  "lifecycle_project",
  "customer_event_stats",
  "customer_lifecycle",
  "cohort_stats",
  "customer_kpi",
  "publish_customer",
  "segment_eval",
  "segment_export",
  "report_publish",
  "privacy_execute",
  "retention_purge",
  "purge_calc_run",
  /** Customer card (migration 0011). */
  "customer_attributes",
  "odoo_contact_sync",
  "consent_project",
  "engagement_import",
  "profile_export"
] as const;
export const openbeatzCalcRunStatusValues = [
  "running",
  "gates_failed",
  "published",
  "unchanged",
  "failed",
  "superseded"
] as const;
export const openbeatzCalcGateStatusValues = ["pending", "passed", "failed"] as const;
export const openbeatzCalcPartitionOutcomeValues = ["built", "unchanged", "skipped"] as const;

export const openbeatzCheckinSourceValues = ["tp_flag", "get", "both", "none"] as const;
export const openbeatzCheckinTimestampSourceValues = ["none", "get"] as const;
export const openbeatzKpiGrainValues = [
  "edition",
  "edition_day",
  "customer",
  "customer_edition",
  "cohort"
] as const;
export const openbeatzKpiAdditiveValues = ["full", "over_dimensions_only", "none"] as const;
export const openbeatzKpiStatusValues = ["active", "planned", "retired"] as const;
export const openbeatzQualityCheckClassValues = [
  "reconciliation",
  "quality_gate",
  "privacy_gate"
] as const;
export const openbeatzQualityCheckScopeValues = ["edition", "all"] as const;
export const openbeatzQualityCheckSeverityValues = ["blocking", "warning"] as const;
export const openbeatzQualityCheckStatusValues = ["active", "planned", "retired"] as const;
export const openbeatzQualityResultValues = ["pass", "warn", "fail", "not_measurable"] as const;
export const openbeatzControlMeasureValues = [
  "row_count",
  "sum_amount_cents",
  "sum_real_credits",
  "sum_gift_credits",
  "sum_money"
] as const;
export const openbeatzRevenueRelevanceValues = [
  "revenue",
  "revenue_reduction",
  "revenue_ancillary",
  "liability",
  "passthrough",
  "deposit",
  "tip",
  "memo",
  "expense"
] as const;
export const openbeatzAmountUnitValues = ["EUR_CENT", "CREDIT_REAL", "CREDIT_GIFT"] as const;
export const openbeatzDaypartValues = [
  "NIGHT",
  "MORNING",
  "MIDDAY",
  "AFTERNOON",
  "EVENING",
  "LATE"
] as const;

export const openbeatzFactExclusionReasonValues = [
  "test_event",
  "test_item",
  "reference_event_only",
  "accreditation",
  "crew_no_ticket",
  "carryover_2020"
] as const;
export const openbeatzFactOccurredAtQualityValues = [
  "exact",
  "derived_from_successor",
  "last_update_proxy",
  "edition_only"
] as const;
export const openbeatzPaymentKindValues = [
  "payment",
  "refund",
  "derived_payment",
  "get_topup_money",
  "get_direct_payment",
  "get_payout"
] as const;
export const openbeatzPosLineKindValues = ["sale", "return", "memo"] as const;
export const openbeatzPosCategoryResolutionValues = [
  "item",
  "source_category",
  "unresolved"
] as const;
export const openbeatzCreditMovementKindValues = [
  "topup_pos",
  "preload_online",
  "preload_ticket",
  "gift_at_entry",
  "api_correction",
  "money_transfer",
  "restore_out",
  "restore_in",
  "payout_online"
] as const;
export const openbeatzCheckinKindValues = [
  "tp_flag",
  "get_validation",
  "get_access_check",
  "get_assignment_scan"
] as const;
export const openbeatzAdmissionOriginValues = ["ticketpay", "get_only"] as const;
export const openbeatzVisitStatusValues = ["visited", "not_visited", "not_determinable"] as const;
export const openbeatzChipSessionClassValues = [
  "purchase_order",
  "invitation",
  "resale_other",
  "get_own_ticket",
  "no_ticket",
  "no_assignment"
] as const;

/** 50007 OB KPI Calc Version: every rule and threshold is a parameter of one version. */
export const kpiCalcVersion = openbeatzAnalyticsSchema.table(
  "ob_kpi_calc_version",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calcVersionCode: text("calc_version_code").notNull(),
    description: text("description"),
    recencyBasis: text("recency_basis", { enum: openbeatzRecencyBasisValues })
      .notNull()
      .default("last_paid_order"),
    recencyThresholds: integer("recency_thresholds").array().notNull(),
    frequencyBasis: text("frequency_basis", { enum: openbeatzFrequencyBasisValues })
      .notNull()
      .default("editions_purchased"),
    frequencyThresholds: integer("frequency_thresholds").array().notNull(),
    monetaryBasis: text("monetary_basis", { enum: openbeatzMonetaryBasisValues })
      .notNull()
      .default("ticket_net"),
    monetaryWindowEditions: smallint("monetary_window_editions").notNull().default(3),
    monetaryThresholdsCents: bigintExact("monetary_thresholds_cents").array().notNull(),
    earlyBirdDaysAfterPresaleStart: integer("early_bird_days_after_presale_start")
      .notNull()
      .default(30),
    groupMinTickets: integer("group_min_tickets").notNull().default(4),
    ageBandScheme: text("age_band_scheme").notNull().default("standard"),
    soldTicketRule: text("sold_ticket_rule", { enum: openbeatzSoldTicketRuleValues })
      .notNull()
      .default("price_gt_0"),
    claimedCountsAsSold: boolean("claimed_counts_as_sold").notNull().default(true),
    includeVouchered: boolean("include_vouchered").notNull().default(false),
    resaleVolumePolicy: text("resale_volume_policy", { enum: openbeatzResalePolicyValues })
      .notNull()
      .default("separate"),
    carryover2020Policy: text("carryover_2020_policy", {
      enum: openbeatzCarryover2020PolicyValues
    })
      .notNull()
      .default("invitation"),
    customerFeeBasis: text("customer_fee_basis", { enum: openbeatzCustomerFeeBasisValues })
      .notNull()
      .default("ticket_fee"),
    admissionCategoryCodes: text("admission_category_codes")
      .array()
      .notNull()
      .default(sql`'{}'`),
    admissionCategoryPaths: text("admission_category_paths")
      .array()
      .notNull()
      .default(sql`'{}'`),
    visitSources: text("visit_sources")
      .array()
      .notNull()
      .default(
        sql`'{tp_flag,get_validation,get_access_check,get_assignment_scan,get_chip_transaction}'`
      ),
    addonAttribution: text("addon_attribution", { enum: openbeatzAddonAttributionValues })
      .notNull()
      .default("parent_order"),
    creditCentFactor: integer("credit_cent_factor").notNull().default(100),
    giftCreditPolicy: text("gift_credit_policy", { enum: ["separate"] })
      .notNull()
      .default("separate"),
    depositMemoPolicy: text("deposit_memo_policy", { enum: openbeatzDepositMemoPolicyValues })
      .notNull()
      .default("exclude"),
    activeDefinition: text("active_definition", { enum: openbeatzActiveDefinitionValues })
      .notNull()
      .default("buyer_or_participant"),
    earlyBirdMaxPriceTierRelative: numeric("early_bird_max_price_tier_relative", {
      precision: 4,
      scale: 3
    })
      .notNull()
      .default("0.5"),
    minCellSize: integer("min_cell_size").notNull().default(5),
    minPatternSize: integer("min_pattern_size").notNull().default(10),
    clvHorizonEditions: smallint("clv_horizon_editions").notNull().default(3),
    status: text("status", { enum: openbeatzCalcVersionStatusValues }).notNull().default("draft"),
    isDefault: boolean("is_default").notNull().default(false),
    approvedBy: text("approved_by"),
    approvedAt: timestamptz("approved_at"),
    approvalEvidence: text("approval_evidence"),
    ...auditColumns()
  },
  (table) => [
    unique("ob_kpi_calc_version_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_kpi_calc_version_tenant_code_unique").on(table.tenantKey, table.calcVersionCode)
  ]
);

/** 50049: first matching pattern line maps a three-digit RFM code to a segment. */
export const kpiCalcVersionRfmMap = openbeatzAnalyticsSchema.table(
  "ob_kpi_calc_version_rfm_map",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calcVersionCode: text("calc_version_code").notNull(),
    lineNo: smallint("line_no").notNull(),
    rfmPattern: text("rfm_pattern").notNull(),
    segmentCode: text("segment_code").notNull()
  },
  (table) => [
    unique("ob_kpi_calc_version_rfm_map_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_kpi_calc_version_rfm_map_tenant_version_line_unique").on(
      table.tenantKey,
      table.calcVersionCode,
      table.lineNo
    ),
    foreignKey({
      name: "ob_kpi_calc_version_rfm_map_version_tenant_fk",
      columns: [table.tenantKey, table.calcVersionCode],
      foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
    })
  ]
);

/**
 * 50008 OB Calc Run: one run of one analytics job. The fence is assigned by a
 * trigger under an advisory lock and is strictly monotonic per fence scope.
 */
export const calcRun = openbeatzSyncSchema.table(
  "ob_calc_run",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    jobCode: text("job_code", { enum: openbeatzCalcJobValues }).notNull(),
    fenceScope: text("fence_scope").notNull(),
    fence: bigintExact("fence")
      .notNull()
      .default(sql`0`),
    inputSourceRuns: text("input_source_runs")
      .array()
      .notNull()
      .default(sql`'{}'`),
    inputImportRunRowIds: uuid("input_import_run_row_ids")
      .array()
      .notNull()
      .default(sql`'{}'`),
    inputCalcRunRowIds: uuid("input_calc_run_row_ids")
      .array()
      .notNull()
      .default(sql`'{}'`),
    identityGeneration: integer("identity_generation"),
    /** Identity resolution run whose customers this run describes (migration 0011). */
    irRunRowId: uuid("ir_run_row_id"),
    asOf: timestamptz("as_of").notNull(),
    calcVersionCode: text("calc_version_code"),
    inputFingerprint: text("input_fingerprint"),
    jobVersion: text("job_version").notNull(),
    errorCode: text("error_code"),
    status: text("status", { enum: openbeatzCalcRunStatusValues }).notNull().default("running"),
    startedAt: timestamptz("started_at").notNull(),
    finishedAt: timestamptz("finished_at"),
    publishedAt: timestamptz("published_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_calc_run_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_calc_run_tenant_scope_fence_unique").on(
      table.tenantKey,
      table.fenceScope,
      table.fence
    ),
    index("ob_calc_run_tenant_job_started_idx").on(
      table.tenantKey,
      table.jobCode,
      table.startedAt.desc()
    ),
    foreignKey({
      name: "ob_calc_run_version_tenant_fk",
      columns: [table.tenantKey, table.calcVersionCode],
      foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
    }),
    foreignKey({
      name: "ob_calc_run_ir_run_tenant_fk",
      columns: [table.tenantKey, table.irRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

/** 50048: one row per run, object number and edition; the gate result decides publication. */
export const calcRunPartition = openbeatzSyncSchema.table(
  "ob_calc_run_partition",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    objectNo: integer("object_no").notNull(),
    editionEventRowId: uuid("edition_event_row_id").notNull(),
    sourceWatermark: timestamptz("source_watermark"),
    sourceRowCount: bigintExact("source_row_count"),
    rowCount: bigintExact("row_count")
      .notNull()
      .default(sql`0`),
    contentHash: text("content_hash"),
    gateStatus: text("gate_status", { enum: openbeatzCalcGateStatusValues })
      .notNull()
      .default("pending"),
    outcome: text("outcome", { enum: openbeatzCalcPartitionOutcomeValues })
      .notNull()
      .default("built")
  },
  (table) => [
    unique("ob_calc_run_partition_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_calc_run_partition_tenant_run_object_edition_unique").on(
      table.tenantKey,
      table.calcRunRowId,
      table.objectNo,
      table.editionEventRowId
    ),
    foreignKey({
      name: "ob_calc_run_partition_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_calc_run_partition_event_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/**
 * 50075: pointer to the published run of one partition. It is written only by
 * `publish_calc_run`; the `v_fact_*` views read facts through it.
 */
export const calcPartitionCurrent = openbeatzAnalyticsSchema.table(
  "ob_calc_partition_current",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    objectNo: integer("object_no").notNull(),
    calcVersionCode: text("calc_version_code").notNull(),
    editionEventRowId: uuid("edition_event_row_id").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    publishedAt: timestamptz("published_at").notNull()
  },
  (table) => [
    unique("ob_calc_partition_current_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_calc_partition_current_tenant_partition_unique").on(
      table.tenantKey,
      table.objectNo,
      table.calcVersionCode,
      table.editionEventRowId
    ),
    index("ob_calc_partition_current_tenant_run_idx").on(table.tenantKey, table.calcRunRowId),
    foreignKey({
      name: "ob_calc_partition_current_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_calc_partition_current_version_tenant_fk",
      columns: [table.tenantKey, table.calcVersionCode],
      foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
    }),
    foreignKey({
      name: "ob_calc_partition_current_event_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/** 50067 OB Dim Date: calendar dimension filled from 2019 through 2031. */
export const dimDate = openbeatzAnalyticsSchema.table(
  "ob_dim_date",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calendarDate: date("calendar_date", { mode: "string" }).notNull(),
    isoYear: smallint("iso_year").notNull(),
    isoWeek: smallint("iso_week").notNull(),
    weekdayNo: smallint("weekday_no").notNull(),
    weekdayCaption: text("weekday_caption").notNull(),
    monthNo: smallint("month_no").notNull(),
    quarterNo: smallint("quarter_no").notNull(),
    isWeekend: boolean("is_weekend").notNull(),
    isPublicHolidayBy: boolean("is_public_holiday_by").notNull().default(false)
  },
  (table) => [
    unique("ob_dim_date_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_dim_date_tenant_date_unique").on(table.tenantKey, table.calendarDate)
  ]
);

/** 50068 OB Dim Hour: clock hour with daypart and position inside the 05:00 business day. */
export const dimHour = openbeatzAnalyticsSchema.table(
  "ob_dim_hour",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    hourNo: smallint("hour_no").notNull(),
    daypartCode: text("daypart_code", { enum: openbeatzDaypartValues }).notNull(),
    businessHourNo: smallint("business_hour_no").notNull()
  },
  (table) => [
    unique("ob_dim_hour_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_dim_hour_tenant_hour_unique").on(table.tenantKey, table.hourNo)
  ]
);

/** 50069 OB Edition Data Coverage: which signals exist for an edition in one run. */
export const editionDataCoverage = openbeatzAnalyticsSchema.table(
  "ob_edition_data_coverage",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    editionEventRowId: uuid("edition_event_row_id").notNull(),
    editionSeq: smallint("edition_seq").notNull(),
    eventKind: text("event_kind", { enum: openbeatzEventKindValues }).notNull(),
    ticketpayLoaded: boolean("ticketpay_loaded").notNull().default(false),
    getProjectRowId: uuid("get_project_row_id"),
    paymentsObservedFrom: date("payments_observed_from", { mode: "string" }),
    paymentCoveragePct: numeric("payment_coverage_pct", { precision: 5, scale: 2 }),
    hasTicketLineage: boolean("has_ticket_lineage").notNull().default(false),
    hasTicketFee: boolean("has_ticket_fee").notNull().default(false),
    hasOriginalPrice: boolean("has_original_price").notNull().default(false),
    hasPaymentMethodCode: boolean("has_payment_method_code").notNull().default(false),
    checkinSource: text("checkin_source", { enum: openbeatzCheckinSourceValues })
      .notNull()
      .default("none"),
    checkinTimestampSource: text("checkin_timestamp_source", {
      enum: openbeatzCheckinTimestampSourceValues
    })
      .notNull()
      .default("none"),
    hasGetCashless: boolean("has_get_cashless").notNull().default(false),
    creditNormalizationVerified: boolean("credit_normalization_verified").notNull().default(false),
    payoutOpen: boolean("payout_open").notNull().default(false),
    carryover2020TicketCount: integer("carryover_2020_ticket_count").notNull().default(0),
    campingBundledInAdmission: boolean("camping_bundled_in_admission").notNull().default(false),
    parkingChannel: text("parking_channel"),
    presaleStartDate: date("presale_start_date", { mode: "string" }),
    realPresaleStartDate: date("real_presale_start_date", { mode: "string" }),
    leftCensored: boolean("left_censored").notNull().default(false),
    editionClosed: boolean("edition_closed").notNull().default(false),
    referenceEventRowIds: uuid("reference_event_row_ids")
      .array()
      .notNull()
      .default(sql`'{}'`),
    identityRunRowId: uuid("identity_run_row_id"),
    holderObservationSharePct: numeric("holder_observation_share_pct", {
      precision: 5,
      scale: 2
    }),
    personalizedStatusSharePct: numeric("personalized_status_share_pct", {
      precision: 5,
      scale: 2
    }),
    bridgeSharePct: numeric("bridge_share_pct", { precision: 5, scale: 2 }),
    cashlessAttributedSharePct: numeric("cashless_attributed_share_pct", {
      precision: 5,
      scale: 2
    })
  },
  (table) => [
    unique("ob_edition_data_coverage_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_edition_data_coverage_tenant_run_edition_unique").on(
      table.tenantKey,
      table.calcRunRowId,
      table.editionEventRowId
    ),
    foreignKey({
      name: "ob_edition_data_coverage_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_edition_data_coverage_event_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/** 50070 OB Amount Type: every amount kind states whether it is revenue, passthrough or memo. */
export const amountType = openbeatzSchema.table(
  "ob_amount_type",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    amountTypeCode: text("amount_type_code").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    unit: text("unit", { enum: openbeatzAmountUnitValues }).notNull(),
    revenueRelevance: text("revenue_relevance", {
      enum: openbeatzRevenueRelevanceValues
    }).notNull(),
    signRule: text("sign_rule").notNull(),
    categoryCode: text("category_code"),
    futurePostingKind: text("future_posting_kind"),
    description: text("description").notNull()
  },
  (table) => [
    unique("ob_amount_type_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_amount_type_tenant_code_unique").on(table.tenantKey, table.amountTypeCode)
  ]
);

/** 50071 OB KPI Definition: which measure exists in which version and how far it is additive. */
export const kpiDefinition = openbeatzAnalyticsSchema.table(
  "ob_kpi_definition",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    kpiCode: text("kpi_code").notNull(),
    calcVersionCode: text("calc_version_code").notNull(),
    caption: text("caption").notNull(),
    grain: text("grain", { enum: openbeatzKpiGrainValues }).notNull(),
    unit: text("unit").notNull(),
    additive: text("additive", { enum: openbeatzKpiAdditiveValues }).notNull(),
    sourceView: text("source_view"),
    definitionReference: text("definition_reference"),
    requires: text("requires")
      .array()
      .notNull()
      .default(sql`'{}'`),
    purposeCode: text("purpose_code"),
    coverageSignal: text("coverage_signal"),
    status: text("status", { enum: openbeatzKpiStatusValues }).notNull().default("active")
  },
  (table) => [
    unique("ob_kpi_definition_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_kpi_definition_tenant_code_version_unique").on(
      table.tenantKey,
      table.kpiCode,
      table.calcVersionCode
    ),
    foreignKey({
      name: "ob_kpi_definition_version_tenant_fk",
      columns: [table.tenantKey, table.calcVersionCode],
      foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
    })
  ]
);

/** 50072 OB Quality Check: catalog of reconciliation, quality and privacy gates. */
export const qualityCheck = openbeatzAnalyticsSchema.table(
  "ob_quality_check",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    checkCode: text("check_code").notNull(),
    checkClass: text("check_class", { enum: openbeatzQualityCheckClassValues }).notNull(),
    scope: text("scope", { enum: openbeatzQualityCheckScopeValues }).notNull(),
    severity: text("severity", { enum: openbeatzQualityCheckSeverityValues }).notNull(),
    description: text("description").notNull(),
    toleranceAbsolute: numeric("tolerance_abs", { precision: 20, scale: 4 }),
    tolerancePercent: numeric("tolerance_pct", { precision: 8, scale: 4 }),
    expectedReference: text("expected_reference"),
    /** Name of a function in the analytics schema; never free-form SQL. */
    checkFunction: text("check_function"),
    appliesToJob: text("applies_to_job", { enum: openbeatzCalcJobValues }),
    status: text("status", { enum: openbeatzQualityCheckStatusValues }).notNull().default("planned")
  },
  (table) => [
    unique("ob_quality_check_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_quality_check_tenant_code_unique").on(table.tenantKey, table.checkCode)
  ]
);

/** 50073 OB Quality Check Result: append only, one row per run, rule, edition and dimension key. */
export const qualityCheckResult = openbeatzAnalyticsSchema.table(
  "ob_quality_check_result",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    checkCode: text("check_code").notNull(),
    editionEventRowId: uuid("edition_event_row_id"),
    dimensionKey: text("dimension_key").notNull().default(""),
    leftValue: numeric("left_value", { precision: 24, scale: 4 }),
    rightValue: numeric("right_value", { precision: 24, scale: 4 }),
    difference: numeric("difference", { precision: 24, scale: 4 }),
    unit: text("unit"),
    result: text("result", { enum: openbeatzQualityResultValues }).notNull(),
    reasonCode: text("reason_code"),
    checkedRowCount: bigintExact("checked_row_count"),
    failedRowCount: bigintExact("failed_row_count"),
    checkedAt: timestamptz("checked_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_quality_check_result_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_quality_check_result_tenant_run_check_key_unique")
      .on(
        table.tenantKey,
        table.calcRunRowId,
        table.checkCode,
        table.editionEventRowId,
        table.dimensionKey
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "ob_quality_check_result_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_quality_check_result_check_tenant_fk",
      columns: [table.tenantKey, table.checkCode],
      foreignColumns: [qualityCheck.tenantKey, qualityCheck.checkCode]
    }),
    foreignKey({
      name: "ob_quality_check_result_event_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    })
  ]
);

/** 50074 OB Source Control Total: values the projector writes at import, used by Q-01, Q-05, Q-06. */
export const sourceControlTotal = openbeatzAnalyticsSchema.table(
  "ob_source_control_total",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    importRunRowId: uuid("import_run_row_id").notNull(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    sourceResource: text("source_resource", { enum: openbeatzSourceResourceValues }).notNull(),
    sourceEventKey: text("source_event_key").notNull().default(""),
    measureCode: text("measure_code", { enum: openbeatzControlMeasureValues }).notNull(),
    value: numeric("value", { precision: 24, scale: 4 }).notNull(),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_source_control_total_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_source_control_total_tenant_run_measure_unique").on(
      table.tenantKey,
      table.importRunRowId,
      table.sourceSystem,
      table.sourceResource,
      table.sourceEventKey,
      table.measureCode
    ),
    foreignKey({
      name: "ob_source_control_total_import_run_tenant_fk",
      columns: [table.tenantKey, table.importRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    })
  ]
);

/** Columns shared by all fact tables (50076–50084). */
const factCommonColumns = () => ({
  rowId: uuid("row_id").defaultRandom().primaryKey(),
  tenantKey: text("tenant_key").notNull(),
  calcRunRowId: uuid("calc_run_row_id").notNull(),
  calcVersionCode: text("calc_version_code").notNull(),
  editionEventRowId: uuid("edition_event_row_id").notNull(),
  sourceRecordRowId: uuid("source_record_row_id").notNull(),
  sourceObservationRowId: uuid("source_observation_row_id"),
  legNo: smallint("leg_no").notNull().default(0),
  isExcluded: boolean("is_excluded").notNull().default(false),
  exclusionReason: text("exclusion_reason", { enum: openbeatzFactExclusionReasonValues }),
  occurredAtQuality: text("occurred_at_quality", { enum: openbeatzFactOccurredAtQualityValues })
    .notNull()
    .default("exact"),
  /** MD5 hex digest over the business columns; identical input yields an identical hash. */
  rowHash: text("row_hash").notNull(),
  mappingVersion: integer("mapping_version").notNull().default(1)
});

type FactCommonTable = { [Key in keyof ReturnType<typeof factCommonColumns>]: AnyPgColumn };

/** Keys, indexes and foreign keys that every fact table carries. */
const factCommonConstraints = (prefix: string, table: FactCommonTable) => [
  unique(`${prefix}_tenant_row_unique`).on(table.tenantKey, table.rowId),
  unique(`${prefix}_tenant_run_source_leg_unique`).on(
    table.tenantKey,
    table.calcRunRowId,
    table.sourceRecordRowId,
    table.legNo
  ),
  index(`${prefix}_tenant_run_edition_idx`).on(
    table.tenantKey,
    table.calcRunRowId,
    table.editionEventRowId
  ),
  foreignKey({
    name: `${prefix}_run_tenant_fk`,
    columns: [table.tenantKey, table.calcRunRowId],
    foreignColumns: [calcRun.tenantKey, calcRun.rowId]
  }),
  foreignKey({
    name: `${prefix}_version_tenant_fk`,
    columns: [table.tenantKey, table.calcVersionCode],
    foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
  }),
  foreignKey({
    name: `${prefix}_edition_tenant_fk`,
    columns: [table.tenantKey, table.editionEventRowId],
    foreignColumns: [event.tenantKey, event.rowId]
  }),
  foreignKey({
    name: `${prefix}_source_record_tenant_fk`,
    columns: [table.tenantKey, table.sourceRecordRowId],
    foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
  }),
  foreignKey({
    name: `${prefix}_source_observation_tenant_fk`,
    columns: [table.tenantKey, table.sourceObservationRowId],
    foreignColumns: [sourceObservation.tenantKey, sourceObservation.rowId]
  })
];

/** 50076 OB Fact Sales Order: one TicketPAY order. */
export const factSalesOrder = openbeatzAnalyticsSchema.table(
  "ob_fact_sales_order",
  {
    ...factCommonColumns(),
    orderRecordRowId: uuid("order_record_row_id").notNull(),
    attributedOrderRecordRowId: uuid("attributed_order_record_row_id").notNull(),
    parentOrderClass: text("parent_order_class"),
    orderClass: text("order_class").notNull(),
    channelCode: text("channel_code"),
    saleKindCode: text("sale_kind_code"),
    isMainOrder: boolean("is_main_order").notNull().default(false),
    isGuestList: boolean("is_guest_list").notNull().default(false),
    isVariance: boolean("is_variance").notNull().default(false),
    /** Evidence only, never a revenue measure. */
    orderAmountCents: bigintExact("order_amount_cents"),
    resaleVolumeCents: bigintExact("resale_volume_cents")
      .notNull()
      .default(sql`0`),
    repersonalizationFeeCents: bigintExact("repersonalization_fee_cents")
      .notNull()
      .default(sql`0`),
    soldTicketCount: integer("sold_ticket_count").notNull().default(0),
    soldAdmissionCount: integer("sold_admission_count").notNull().default(0),
    ticketRevenueCents: bigintExact("ticket_revenue_cents")
      .notNull()
      .default(sql`0`),
    customerFeeCents: bigintExact("customer_fee_cents"),
    paymentMethodCode: text("payment_method_code"),
    hasPaymentTransaction: boolean("has_payment_transaction").notNull().default(false),
    hasPromoCode: boolean("has_promo_code").notNull().default(false),
    campaignRowId: uuid("campaign_row_id"),
    languageCode: text("language_code"),
    orderCreatedAt: timestamptz("order_created_at"),
    calendarDate: date("calendar_date", { mode: "string" }),
    daysBeforeStart: integer("days_before_start"),
    daysAfterPresaleStart: integer("days_after_presale_start")
  },
  (table) => [
    ...factCommonConstraints("ob_fact_sales_order", table),
    index("ob_fact_sales_order_tenant_order_idx").on(table.tenantKey, table.orderRecordRowId)
  ]
);

/** 50077 OB Fact Ticket Line: one TicketPAY ticket. */
export const factTicketLine = openbeatzAnalyticsSchema.table(
  "ob_fact_ticket_line",
  {
    ...factCommonColumns(),
    ticketRecordRowId: uuid("ticket_record_row_id").notNull(),
    orderRecordRowId: uuid("order_record_row_id"),
    attributedOrderRecordRowId: uuid("attributed_order_record_row_id"),
    parentTicketRecordRowId: uuid("parent_ticket_record_row_id"),
    getTicketRecordRowId: uuid("get_ticket_record_row_id"),
    itemRowId: uuid("item_row_id"),
    itemVariantRowId: uuid("item_variant_row_id"),
    itemCategoryRowId: uuid("item_category_row_id"),
    isAdmission: boolean("is_admission").notNull().default(false),
    issueTypeCode: text("issue_type_code"),
    pricePhaseRowId: uuid("price_phase_row_id"),
    priceTierNo: smallint("price_tier_no"),
    priceTierDenominator: smallint("price_tier_denominator"),
    priceTierRelative: numeric("price_tier_relative", { precision: 4, scale: 3 }),
    channelCode: text("channel_code"),
    ticketChannelCode: text("ticket_channel_code"),
    paymentMethodCode: text("payment_method_code"),
    saleKindCode: text("sale_kind_code"),
    orderStatus: text("order_status"),
    ticketStatus: text("ticket_status"),
    isSold: boolean("is_sold").notNull().default(false),
    wasSoldOrigin: boolean("was_sold_origin").notNull().default(false),
    isValidTicket: boolean("is_valid_ticket").notNull().default(false),
    isValidAdmission: boolean("is_valid_admission").notNull().default(false),
    isInvitation: boolean("is_invitation").notNull().default(false),
    isFree: boolean("is_free").notNull().default(false),
    isWithdrawn: boolean("is_withdrawn").notNull().default(false),
    ticketCancelKind: text("ticket_cancel_kind"),
    orderCancelled: boolean("order_cancelled").notNull().default(false),
    transferOutKind: text("transfer_out_kind"),
    transferInKind: text("transfer_in_kind"),
    isCarryover2020: boolean("is_carryover_2020").notNull().default(false),
    holderRoleEligible: boolean("holder_role_eligible").notNull().default(false),
    statusConflictGet: boolean("status_conflict_get").notNull().default(false),
    ticketRevenueCents: bigintExact("ticket_revenue_cents")
      .notNull()
      .default(sql`0`),
    originRevenueCents: bigintExact("origin_revenue_cents")
      .notNull()
      .default(sql`0`),
    originCustomerFeeCents: bigintExact("origin_customer_fee_cents"),
    originDiscountCents: bigintExact("origin_discount_cents"),
    listPriceCents: bigintExact("list_price_cents"),
    originalPriceCents: bigintExact("original_price_cents"),
    discountCents: bigintExact("discount_cents"),
    customerFeeCents: bigintExact("customer_fee_cents"),
    ticketCreatedAt: timestamptz("ticket_created_at"),
    /** Approximation through the source update timestamp. */
    statusChangedAt: timestamptz("status_changed_at"),
    calendarDate: date("calendar_date", { mode: "string" }),
    daysBeforeStart: integer("days_before_start"),
    daysAfterPresaleStart: integer("days_after_presale_start")
  },
  (table) => [
    ...factCommonConstraints("ob_fact_ticket_line", table),
    index("ob_fact_ticket_line_tenant_ticket_idx").on(table.tenantKey, table.ticketRecordRowId),
    foreignKey({
      name: "ob_fact_ticket_line_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_fact_ticket_line_item_variant_tenant_fk",
      columns: [table.tenantKey, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_fact_ticket_line_item_category_tenant_fk",
      columns: [table.tenantKey, table.itemCategoryRowId],
      foreignColumns: [itemCategory.tenantKey, itemCategory.rowId]
    }),
    foreignKey({
      name: "ob_fact_ticket_line_price_phase_tenant_fk",
      columns: [table.tenantKey, table.pricePhaseRowId],
      foreignColumns: [pricePhase.tenantKey, pricePhase.rowId]
    })
  ]
);

/** 50078 OB Fact Fee Line: one TicketPAY fee. */
export const factFeeLine = openbeatzAnalyticsSchema.table(
  "ob_fact_fee_line",
  {
    ...factCommonColumns(),
    orderRecordRowId: uuid("order_record_row_id"),
    feeType: text("fee_type").notNull(),
    feeItemRowId: uuid("fee_item_row_id"),
    direction: text("direction"),
    categoryCode: text("category_code"),
    /** Sign as in the source. */
    sourceAmountCents: bigintExact("source_amount_cents").notNull(),
    /** Only filled when the fee type is approved in 50105. */
    openbeatzAmountCents: bigintExact("openbeatz_amount_cents"),
    directionStatus: text("direction_status"),
    isPercentage: boolean("is_percentage").notNull().default(false),
    calendarDate: date("calendar_date", { mode: "string" })
  },
  (table) => [
    ...factCommonConstraints("ob_fact_fee_line", table),
    foreignKey({
      name: "ob_fact_fee_line_fee_item_tenant_fk",
      columns: [table.tenantKey, table.feeItemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    })
  ]
);

/** 50079 OB Fact Payment: one money movement. */
export const factPayment = openbeatzAnalyticsSchema.table(
  "ob_fact_payment",
  {
    ...factCommonColumns(),
    sourceSystem: text("source_system", { enum: openbeatzSourceSystemValues }).notNull(),
    paymentKind: text("payment_kind", { enum: openbeatzPaymentKindValues }).notNull(),
    paymentMethodCode: text("payment_method_code"),
    /** Only the TicketPAY payment country. */
    countryCode: text("country_code"),
    /** Sign from the point of view of OpenBeatz. */
    amountCents: bigintExact("amount_cents").notNull(),
    orderRecordRowId: uuid("order_record_row_id"),
    transactionRecordRowId: uuid("transaction_record_row_id"),
    calendarDate: date("calendar_date", { mode: "string" }),
    businessDate: date("business_date", { mode: "string" })
  },
  (table) => [...factCommonConstraints("ob_fact_payment", table)]
);

/** 50080 OB Fact POS Line: one GET line with goods reference. */
export const factPosLine = openbeatzAnalyticsSchema.table(
  "ob_fact_pos_line",
  {
    ...factCommonColumns(),
    transactionRecordRowId: uuid("transaction_record_row_id").notNull(),
    chipSessionRecordRowId: uuid("chip_session_record_row_id"),
    locationOperatorRowId: uuid("location_operator_row_id"),
    locationSiteRowId: uuid("location_site_row_id"),
    transactionType: text("transaction_type"),
    lineKind: text("line_kind", { enum: openbeatzPosLineKindValues }).notNull(),
    amountTypeCode: text("amount_type_code").notNull(),
    itemRowId: uuid("item_row_id"),
    itemVariantRowId: uuid("item_variant_row_id"),
    itemCategoryRowId: uuid("item_category_row_id").notNull(),
    categoryResolution: text("category_resolution", {
      enum: openbeatzPosCategoryResolutionValues
    }).notNull(),
    sourceAccountingCategoryRowId: uuid("source_accounting_category_row_id"),
    revenueClass: text("revenue_class"),
    isRevenue: boolean("is_revenue").notNull().default(false),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull().default("0"),
    /** Debit positive, return negative. */
    creditsReal: numeric("credits_real", { precision: 14, scale: 2 }).notNull().default("0"),
    creditsGift: numeric("credits_gift", { precision: 14, scale: 2 }).notNull().default("0"),
    /** Only with verified credit normalization. */
    realAmountCents: bigintExact("real_amount_cents"),
    directMoneyCents: bigintExact("direct_money_cents"),
    transactionAt: timestamptz("transaction_at"),
    calendarDate: date("calendar_date", { mode: "string" }),
    businessDate: date("business_date", { mode: "string" }),
    businessHourNo: smallint("business_hour_no"),
    festivalDayNo: smallint("festival_day_no")
  },
  (table) => [
    ...factCommonConstraints("ob_fact_pos_line", table),
    index("ob_fact_pos_line_tenant_transaction_idx").on(
      table.tenantKey,
      table.transactionRecordRowId
    ),
    foreignKey({
      name: "ob_fact_pos_line_amount_type_tenant_fk",
      columns: [table.tenantKey, table.amountTypeCode],
      foreignColumns: [amountType.tenantKey, amountType.amountTypeCode]
    }),
    foreignKey({
      name: "ob_fact_pos_line_item_tenant_fk",
      columns: [table.tenantKey, table.itemRowId],
      foreignColumns: [item.tenantKey, item.rowId]
    }),
    foreignKey({
      name: "ob_fact_pos_line_item_variant_tenant_fk",
      columns: [table.tenantKey, table.itemVariantRowId],
      foreignColumns: [itemVariant.tenantKey, itemVariant.rowId]
    }),
    foreignKey({
      name: "ob_fact_pos_line_item_category_tenant_fk",
      columns: [table.tenantKey, table.itemCategoryRowId],
      foreignColumns: [itemCategory.tenantKey, itemCategory.rowId]
    })
  ]
);

/** 50081 OB Fact Credit Movement: one GET line without goods reference. */
export const factCreditMovement = openbeatzAnalyticsSchema.table(
  "ob_fact_credit_movement",
  {
    ...factCommonColumns(),
    movementKind: text("movement_kind", { enum: openbeatzCreditMovementKindValues }).notNull(),
    /** From the point of view of the chip; inflow positive. */
    realCreditDelta: numeric("real_credit_delta", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    giftCreditDelta: numeric("gift_credit_delta", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    moneyCents: bigintExact("money_cents"),
    paymentMethodCode: text("payment_method_code"),
    chipSessionRecordRowId: uuid("chip_session_record_row_id"),
    transactionAt: timestamptz("transaction_at"),
    businessDate: date("business_date", { mode: "string" })
  },
  (table) => [...factCommonConstraints("ob_fact_credit_movement", table)]
);

/** 50082 OB Fact Check-in Event: one entry event. */
export const factCheckinEvent = openbeatzAnalyticsSchema.table(
  "ob_fact_checkin_event",
  {
    ...factCommonColumns(),
    checkinKind: text("checkin_kind", { enum: openbeatzCheckinKindValues }).notNull(),
    admissionRecordRowId: uuid("admission_record_row_id").notNull(),
    isAdmissionCategory: boolean("is_admission_category").notNull().default(false),
    chipSessionRecordRowId: uuid("chip_session_record_row_id"),
    /** Missing for `tp_flag` and `get_assignment_scan`, whose day assignment has no time. */
    checkinAt: timestamptz("checkin_at"),
    businessDate: date("business_date", { mode: "string" }),
    festivalDayNo: smallint("festival_day_no")
  },
  (table) => [...factCommonConstraints("ob_fact_checkin_event", table)]
);

/** 50083 OB Fact Admission: one entry entitlement, accumulating snapshot. */
export const factAdmission = openbeatzAnalyticsSchema.table(
  "ob_fact_admission",
  {
    ...factCommonColumns(),
    admissionRecordRowId: uuid("admission_record_row_id").notNull(),
    bridgedGetTicketRecordRowId: uuid("bridged_get_ticket_record_row_id"),
    admissionOrigin: text("admission_origin", { enum: openbeatzAdmissionOriginValues }).notNull(),
    isAdmissionCategory: boolean("is_admission_category").notNull().default(false),
    isValid: boolean("is_valid").notNull().default(false),
    getCancelled: boolean("get_cancelled").notNull().default(false),
    statusConflict: boolean("status_conflict").notNull().default(false),
    primaryChipSessionRecordRowId: uuid("primary_chip_session_record_row_id"),
    primaryAssignmentRecordRowId: uuid("primary_assignment_record_row_id"),
    secondaryAssignmentCount: integer("secondary_assignment_count").notNull().default(0),
    checkedInTicketpay: boolean("checked_in_tp").notNull().default(false),
    /** Empty when no GET project is loaded. */
    checkedInGet: boolean("checked_in_get"),
    firstCheckinAt: timestamptz("first_checkin_at"),
    lastCheckinAt: timestamptz("last_checkin_at"),
    checkinDayCount: smallint("checkin_day_count").notNull().default(0),
    visitStatus: text("visit_status", { enum: openbeatzVisitStatusValues }).notNull(),
    visitSource: text("visit_source"),
    holderRoleEligible: boolean("holder_role_eligible").notNull().default(false)
  },
  (table) => [
    ...factCommonConstraints("ob_fact_admission", table),
    index("ob_fact_admission_tenant_admission_idx").on(table.tenantKey, table.admissionRecordRowId)
  ]
);

/** 50084 OB Fact Chip Session: one GET day session per project. */
export const factChipSession = openbeatzAnalyticsSchema.table(
  "ob_fact_chip_session",
  {
    ...factCommonColumns(),
    chipSessionRecordRowId: uuid("chip_session_record_row_id").notNull(),
    primaryAssignmentRecordRowId: uuid("primary_assignment_record_row_id"),
    primaryAdmissionRecordRowId: uuid("primary_admission_record_row_id"),
    sessionClass: text("session_class", { enum: openbeatzChipSessionClassValues }).notNull(),
    firstTransactionAt: timestamptz("first_transaction_at"),
    lastTransactionAt: timestamptz("last_transaction_at"),
    activeBusinessDays: smallint("active_business_days").notNull().default(0),
    posTransactionCount: integer("pos_transaction_count").notNull().default(0),
    spendCreditsReal: numeric("spend_credits_real", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    spendCreditsGift: numeric("spend_credits_gift", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    /** Only revenue lines. */
    spendRealCents: bigintExact("spend_real_cents"),
    depositNetCredits: numeric("deposit_net_credits", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    tipCredits: numeric("tip_credits", { precision: 14, scale: 2 }).notNull().default("0"),
    topupPosReal: numeric("topup_pos_real", { precision: 14, scale: 2 }).notNull().default("0"),
    preloadOnlineReal: numeric("preload_online_real", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    preloadTicketReal: numeric("preload_ticket_real", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    giftReceived: numeric("gift_received", { precision: 14, scale: 2 }).notNull().default("0"),
    payoutReal: numeric("payout_real", { precision: 14, scale: 2 }).notNull().default("0"),
    openRealCredits: numeric("open_real_credits", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    openGiftCredits: numeric("open_gift_credits", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    restoreCount: smallint("restore_count").notNull().default(0),
    restoredFromSessionRecordRowId: uuid("restored_from_session_record_row_id")
  },
  (table) => [
    ...factCommonConstraints("ob_fact_chip_session", table),
    index("ob_fact_chip_session_tenant_session_idx").on(
      table.tenantKey,
      table.chipSessionRecordRowId
    )
  ]
);

/** Analytics foundation (migration 0010): 50007–50008, 50048–50049, 50067–50084. */
export const openbeatzAnalyticsFoundationTables = {
  kpiCalcVersion,
  kpiCalcVersionRfmMap,
  calcRun,
  calcRunPartition,
  calcPartitionCurrent,
  dimDate,
  dimHour,
  editionDataCoverage,
  amountType,
  kpiDefinition,
  qualityCheck,
  qualityCheckResult,
  sourceControlTotal,
  factSalesOrder,
  factTicketLine,
  factFeeLine,
  factPayment,
  factPosLine,
  factCreditMovement,
  factCheckinEvent,
  factAdmission,
  factChipSession
} as const;

/* ------------------------------------------------------------------------ *
 * Customer card (migration 0011)
 * ------------------------------------------------------------------------ */

export const openbeatzPurposeCodeValues = [
  "FIN_RECON",
  "EVENT_OPS",
  "ANALYTICS_AGG",
  "MKT_SEGMENT",
  "MKT_NEWSLETTER",
  "MKT_PERSONAL",
  "SUPPORT",
  "PRIVACY"
] as const;
export const openbeatzLegalBasisValues = ["a", "b", "c", "f", "f_or_a"] as const;
export const openbeatzPrivacyClassValues = ["K1", "K2", "K3", "K4"] as const;
export const openbeatzAttributeValueTypeValues = ["code", "bool", "int"] as const;
export const openbeatzAttributeOrderingModeValues = ["edition_first", "precedence_first"] as const;
/** Roles that may appear as source of an attribute entry (50012). */
export const openbeatzAttributeSourceRoleValues = [
  "buyer",
  "holder",
  "get_holder",
  "chip_user",
  "sso_account",
  "odoo",
  "manual",
  "derived"
] as const;
export const openbeatzAttributeEntryTypeValues = [
  "observed",
  "cleared",
  "correction",
  "erased"
] as const;
export const openbeatzConsentChannelValues = ["email", "sms", "whatsapp"] as const;
export const openbeatzConsentRecordKindValues = [
  "consent",
  "suppression",
  "suppression_lifted",
  "doi",
  "unsubscribe",
  "preference"
] as const;
export const openbeatzEngagementEventTypeValues = [
  "accepted",
  "delivered",
  "soft_bounce",
  "hard_bounce",
  "open",
  "click",
  "reply",
  "complaint",
  "provider_timeout",
  "unsubscribe",
  "attribution"
] as const;
export const openbeatzPrivacyRequestKindValues = [
  "access",
  "rectification",
  "erasure",
  "restriction",
  "lift_restriction",
  "objection_profiling",
  "objection_marketing"
] as const;
export const openbeatzPrivacyRequestStatusValues = [
  "open",
  "in_progress",
  "completed",
  "rejected"
] as const;

/** 50005 OB Processing Purpose: purposes with retention, legal basis and minimum age. */
export const processingPurpose = openbeatzSchema.table(
  "ob_processing_purpose",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    purposeCode: text("purpose_code").notNull(),
    description: text("description").notNull(),
    isMarketing: boolean("is_marketing").notNull().default(false),
    profiling: boolean("profiling").notNull().default(false),
    minAgeYears: smallint("min_age_years"),
    minCellSize: integer("min_cell_size"),
    legalBasisCode: text("legal_basis_code", { enum: openbeatzLegalBasisValues }).notNull(),
    requiresDoi: boolean("requires_doi").notNull().default(false),
    allowedSensitivity: text("allowed_sensitivity")
      .array()
      .notNull()
      .default(sql`'{K3,K4}'::text[]`),
    retentionMonths: integer("retention_months"),
    active: boolean("active").notNull().default(true),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_processing_purpose_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_processing_purpose_tenant_code_unique").on(table.tenantKey, table.purposeCode)
  ]
);

/** 50006 OB Customer Attribute Def: catalog of derivable attributes and their source ranking. */
export const customerAttributeDef = openbeatzSchema.table(
  "ob_customer_attribute_def",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    attributeCode: text("attribute_code").notNull(),
    description: text("description").notNull(),
    valueType: text("value_type", { enum: openbeatzAttributeValueTypeValues }).notNull(),
    allowedValues: text("allowed_values").array(),
    intMin: integer("int_min"),
    intMax: integer("int_max"),
    sensitivity: text("sensitivity", { enum: openbeatzPrivacyClassValues }).notNull(),
    /** Full role name to rank; equal ranks are allowed and produce conflicts on differing values. */
    sourceRank: jsonb("source_rank")
      .notNull()
      .default(sql`'{}'::jsonb`),
    orderingMode: text("ordering_mode", { enum: openbeatzAttributeOrderingModeValues })
      .notNull()
      .default("precedence_first"),
    retentionMonths: integer("retention_months").notNull(),
    defaultPurposeCode: text("default_purpose_code").notNull(),
    requiresEvent: boolean("requires_event").notNull().default(false),
    active: boolean("active").notNull().default(true),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_customer_attribute_def_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_attribute_def_tenant_code_unique").on(table.tenantKey, table.attributeCode),
    foreignKey({
      name: "ob_customer_attribute_def_purpose_tenant_fk",
      columns: [table.tenantKey, table.defaultPurposeCode],
      foreignColumns: [processingPurpose.tenantKey, processingPurpose.purposeCode]
    })
  ]
);

/** 50009 OB Postal Area: two-digit postal area to country, state and centroid (no street or city). */
export const postalArea = openbeatzSchema.table(
  "ob_postal_area",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    countryCode: text("country_code").notNull(),
    postalArea2: text("postal_area2").notNull(),
    stateCode: text("state_code"),
    centroidLatitude: numeric("centroid_latitude", { precision: 9, scale: 6 }),
    centroidLongitude: numeric("centroid_longitude", { precision: 9, scale: 6 }),
    licenseReference: text("license_reference").notNull(),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_postal_area_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_postal_area_tenant_country_area_unique").on(
      table.tenantKey,
      table.countryCode,
      table.postalArea2
    )
  ]
);

/**
 * 50067 OB Observation Attribute: coded attribute of one identity observation.
 * Written only by the identity resolution run; no reader role gets SELECT.
 */
export const observationAttribute = openbeatzIdentitySchema.table(
  "ob_observation_attribute",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    observationRowId: uuid("observation_row_id").notNull(),
    attributeCode: text("attribute_code").notNull(),
    eventRowId: uuid("event_row_id"),
    valueCode: text("value_code"),
    valueBool: boolean("value_bool"),
    valueInt: integer("value_int"),
    qualityFlags: text("quality_flags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    normalizerVersion: integer("normalizer_version").notNull(),
    irRunRowId: uuid("ir_run_row_id").notNull(),
    derivedAt: timestamptz("derived_at")
      .notNull()
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_observation_attribute_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_observation_attribute_observation_tenant_fk",
      columns: [table.tenantKey, table.observationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_observation_attribute_definition_tenant_fk",
      columns: [table.tenantKey, table.attributeCode],
      foreignColumns: [customerAttributeDef.tenantKey, customerAttributeDef.attributeCode]
    }),
    foreignKey({
      name: "ob_observation_attribute_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_observation_attribute_run_tenant_fk",
      columns: [table.tenantKey, table.irRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_observation_attribute_tenant_observation_idx").on(
      table.tenantKey,
      table.observationRowId
    )
  ]
);

/**
 * 50068 OB Consent Source Signal: evidence of a source flag, never a right to send.
 * The `ds_confirmation` text is reduced to a value class and never forwarded.
 */
export const consentSourceSignal = openbeatzIdentitySchema.table(
  "ob_consent_source_signal",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    observationRowId: uuid("observation_row_id").notNull(),
    sourceRecordRowId: uuid("source_record_row_id").notNull(),
    role: text("role", { enum: ["buyer", "holder"] }).notNull(),
    sourceField: text("source_field", {
      enum: ["order.newsletter", "ticket.newsletter", "ticket.ds_confirmation"]
    }).notNull(),
    signal: text("signal", { enum: ["checked", "unchecked", "value_class"] }).notNull(),
    valueClass: text("value_class"),
    sourceObservedAt: timestamptz("source_observed_at").notNull(),
    evidenceStatus: text("evidence_status", { enum: ["source_flag_unverified"] })
      .notNull()
      .default("source_flag_unverified"),
    forwardedRunRowId: uuid("forwarded_run_row_id"),
    forwardOutcome: text("forward_outcome", {
      enum: [
        "ledger_legacy",
        "skipped_objection",
        "skipped_minor",
        "skipped_unknown_age",
        "not_forwarded"
      ]
    })
  },
  (table) => [
    unique("ob_consent_source_signal_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_consent_source_signal_observation_tenant_fk",
      columns: [table.tenantKey, table.observationRowId],
      foreignColumns: [identityObservation.tenantKey, identityObservation.rowId]
    }),
    foreignKey({
      name: "ob_consent_source_signal_record_tenant_fk",
      columns: [table.tenantKey, table.sourceRecordRowId],
      foreignColumns: [sourceRecord.tenantKey, sourceRecord.rowId]
    }),
    foreignKey({
      name: "ob_consent_source_signal_run_tenant_fk",
      columns: [table.tenantKey, table.forwardedRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_consent_source_signal_tenant_observation_idx").on(
      table.tenantKey,
      table.observationRowId
    )
  ]
);

/** 50012 OB Customer Attribute Entry: append-only attribute ledger per resolved customer. */
export const customerAttributeEntry = openbeatzSchema.table(
  "ob_customer_attribute_entry",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    entryNo: bigintExact("entry_no").generatedAlwaysAsIdentity().notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    attributeCode: text("attribute_code").notNull(),
    eventRowId: uuid("event_row_id"),
    entryType: text("entry_type", { enum: openbeatzAttributeEntryTypeValues }).notNull(),
    valueCode: text("value_code"),
    valueBool: boolean("value_bool"),
    valueInt: integer("value_int"),
    sourceRole: text("source_role", { enum: openbeatzAttributeSourceRoleValues }).notNull(),
    observationAttributeRowId: uuid("observation_attribute_row_id"),
    candidateCount: integer("candidate_count").notNull().default(1),
    conflictFlag: boolean("conflict_flag").notNull().default(false),
    purposeCode: text("purpose_code").notNull(),
    retentionUntil: date("retention_until", { mode: "string" }).notNull(),
    reversesEntryNo: bigintExact("reverses_entry_no"),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    observedAt: timestamptz("observed_at").notNull()
  },
  (table) => [
    unique("ob_customer_attribute_entry_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_attribute_entry_tenant_no_unique").on(table.tenantKey, table.entryNo),
    foreignKey({
      name: "ob_customer_attribute_entry_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_definition_tenant_fk",
      columns: [table.tenantKey, table.attributeCode],
      foreignColumns: [customerAttributeDef.tenantKey, customerAttributeDef.attributeCode]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_event_tenant_fk",
      columns: [table.tenantKey, table.eventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_observation_attribute_tenant_fk",
      columns: [table.tenantKey, table.observationAttributeRowId],
      foreignColumns: [observationAttribute.tenantKey, observationAttribute.rowId]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_purpose_tenant_fk",
      columns: [table.tenantKey, table.purposeCode],
      foreignColumns: [processingPurpose.tenantKey, processingPurpose.purposeCode]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_reverses_tenant_fk",
      columns: [table.tenantKey, table.reversesEntryNo],
      foreignColumns: [table.tenantKey, table.entryNo]
    }),
    foreignKey({
      name: "ob_customer_attribute_entry_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    index("ob_customer_attribute_entry_tenant_customer_attribute_idx").on(
      table.tenantKey,
      table.customerRowId,
      table.attributeCode,
      table.entryNo.desc()
    )
  ]
);

/** 50069 OB Customer Odoo Link: customer to `res.partner`, identified by number only. */
export const customerOdooLink = openbeatzLinkSchema.table(
  "ob_customer_odoo_link",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    odooDatabase: text("odoo_database").notNull(),
    odooPartnerId: integer("odoo_partner_id").notNull(),
    externalId: text("external_id").notNull(),
    linkMethod: text("link_method", {
      enum: ["ingestion_ack", "dedupe_review", "manual_verified", "sso_partner"]
    }).notNull(),
    status: text("status", { enum: ["active", "superseded", "rejected"] }).notNull(),
    linkedAt: timestamptz("linked_at").notNull(),
    supersededAt: timestamptz("superseded_at"),
    evidenceReference: text("evidence_reference").notNull()
  },
  (table) => [
    unique("ob_customer_odoo_link_tenant_row_unique").on(table.tenantKey, table.rowId),
    foreignKey({
      name: "ob_customer_odoo_link_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    index("ob_customer_odoo_link_tenant_customer_idx").on(table.tenantKey, table.customerRowId)
  ]
);

/** 50013 OB Customer Consent Projection: read-only projection of the Odoo consent ledger. */
export const customerConsentProjection = openbeatzSchema.table(
  "ob_customer_consent_projection",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    entryNo: bigintExact("entry_no").generatedAlwaysAsIdentity().notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    odooLinkRowId: uuid("odoo_link_row_id").notNull(),
    recordKind: text("record_kind", { enum: openbeatzConsentRecordKindValues }).notNull(),
    channel: text("channel", { enum: openbeatzConsentChannelValues }).notNull(),
    odooPurpose: text("odoo_purpose"),
    status: text("status", {
      enum: ["granted", "denied", "revoked", "unknown", "suppressed", "lifted"]
    }),
    evidenceStatus: text("evidence_status", { enum: ["verified", "legacy_unverified"] }),
    consentSource: text("consent_source"),
    processingSource: text("processing_source"),
    legalBasis: text("legal_basis"),
    textVersion: text("text_version"),
    textSha256: text("text_sha256"),
    doiStatus: text("doi_status", {
      enum: ["none", "pending", "confirmed", "expired", "not_required"]
    }),
    suppressionReason: text("suppression_reason", {
      enum: ["hard_bounce", "soft_bounce_rule", "manual", "provider", "complaint"]
    }),
    unsubscribeSource: text("unsubscribe_source", {
      enum: ["link", "reply", "manual", "complaint", "form", "blacklist", "objection"]
    }),
    preferenceCode: text("preference_code"),
    odooOccurredAt: timestamptz("odoo_occurred_at").notNull(),
    odooRevokedAt: timestamptz("odoo_revoked_at"),
    odooReference: text("odoo_reference").notNull(),
    importRunRowId: uuid("import_run_row_id").notNull()
  },
  (table) => [
    unique("ob_customer_consent_projection_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_consent_projection_ref_unique").on(
      table.tenantKey,
      table.odooReference,
      table.recordKind
    ),
    foreignKey({
      name: "ob_customer_consent_projection_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_consent_projection_link_tenant_fk",
      columns: [table.tenantKey, table.odooLinkRowId],
      foreignColumns: [customerOdooLink.tenantKey, customerOdooLink.rowId]
    }),
    foreignKey({
      name: "ob_customer_consent_projection_run_tenant_fk",
      columns: [table.tenantKey, table.importRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_customer_consent_projection_tenant_customer_idx").on(
      table.tenantKey,
      table.customerRowId,
      table.channel
    )
  ]
);

/** 50070 OB Customer Engagement Entry: delivery and interaction codes only, no content or address. */
export const customerEngagementEntry = openbeatzSchema.table(
  "ob_customer_engagement_entry",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    odooLinkRowId: uuid("odoo_link_row_id").notNull(),
    channel: text("channel", { enum: openbeatzConsentChannelValues }).notNull(),
    eventType: text("event_type", { enum: openbeatzEngagementEventTypeValues }).notNull(),
    campaignCode: text("campaign_code"),
    attributedRevenueCents: bigintExact("attributed_revenue_cents"),
    odooReference: text("odoo_reference").notNull(),
    occurredAt: timestamptz("occurred_at").notNull(),
    importRunRowId: uuid("import_run_row_id").notNull()
  },
  (table) => [
    unique("ob_customer_engagement_entry_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_engagement_entry_ref_unique").on(
      table.tenantKey,
      table.odooReference,
      table.eventType
    ),
    foreignKey({
      name: "ob_customer_engagement_entry_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_engagement_entry_link_tenant_fk",
      columns: [table.tenantKey, table.odooLinkRowId],
      foreignColumns: [customerOdooLink.tenantKey, customerOdooLink.rowId]
    }),
    foreignKey({
      name: "ob_customer_engagement_entry_run_tenant_fk",
      columns: [table.tenantKey, table.importRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_customer_engagement_entry_tenant_customer_idx").on(
      table.tenantKey,
      table.customerRowId,
      table.occurredAt.desc()
    )
  ]
);

/** 50014 OB Privacy Request: Art. 15, 16, 17, 18 and 21 requests; no personal data, only counts. */
export const privacyRequest = openbeatzSchema.table(
  "ob_privacy_request",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    requestNo: bigintExact("request_no").generatedAlwaysAsIdentity().notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    requestKind: text("request_kind", { enum: openbeatzPrivacyRequestKindValues }).notNull(),
    status: text("status", { enum: openbeatzPrivacyRequestStatusValues }).notNull().default("open"),
    receivedAt: timestamptz("received_at").notNull(),
    dueAt: date("due_at", { mode: "string" }).notNull(),
    completedAt: timestamptz("completed_at"),
    /** Opaque reference of the case in the ticket system; never a mail address or a name. */
    caseReference: text("case_reference").notNull(),
    restrictionReason: text("restriction_reason", { enum: ["art18", "dispute", "legal_hold"] }),
    resultCounts: jsonb("result_counts")
      .notNull()
      .default(sql`'{}'::jsonb`),
    lastAccessReportAt: timestamptz("last_access_report_at"),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_privacy_request_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_privacy_request_tenant_no_unique").on(table.tenantKey, table.requestNo),
    foreignKey({
      name: "ob_privacy_request_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    index("ob_privacy_request_tenant_customer_idx").on(table.tenantKey, table.customerRowId)
  ]
);

/** 50015 OB Customer KPI Snapshot: calculated card values per customer and calc run. */
export const customerKpiSnapshot = openbeatzAnalyticsSchema.table(
  "ob_customer_kpi_snapshot",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    irRunRowId: uuid("ir_run_row_id"),
    calcVersionCode: text("calc_version_code").notNull(),
    asOf: timestamptz("as_of").notNull(),
    lifecycleStage: text("lifecycle_stage").notNull(),
    lifecycleStagePrev: text("lifecycle_stage_prev"),
    lifecycleChangedAt: date("lifecycle_changed_at", { mode: "string" }),
    isProspect: boolean("is_prospect").notNull().default(false),
    primaryRole: text("primary_role"),
    firstEditionNo: integer("first_edition_no"),
    lastEditionNo: integer("last_edition_no"),
    editionsPurchasedCount: integer("editions_purchased_count").notNull().default(0),
    editionsParticipatedCount: integer("editions_participated_count").notNull().default(0),
    editionsAttendedCount: integer("editions_attended_count").notNull().default(0),
    recencyEditions: integer("recency_editions"),
    recencyDays: integer("recency_days"),
    frequencyValue: integer("frequency_value"),
    monetaryCents: bigintExact("monetary_cents"),
    rScore: smallint("r_score"),
    fScore: smallint("f_score"),
    mScore: smallint("m_score"),
    rfmCode: text("rfm_code"),
    rfmSegmentCode: text("rfm_segment_code"),
    clvRealizedCents: bigintExact("clv_realized_cents"),
    clvBand: text("clv_band"),
    hasTicketpay: boolean("has_ticketpay").notNull().default(false),
    hasGetTicket: boolean("has_get_ticket").notNull().default(false),
    hasChip: boolean("has_chip").notNull().default(false),
    retentionUntil: date("retention_until", { mode: "string" }).notNull()
  },
  (table) => [
    unique("ob_customer_kpi_snapshot_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_kpi_snapshot_tenant_run_customer_unique").on(
      table.tenantKey,
      table.calcRunRowId,
      table.customerRowId
    ),
    foreignKey({
      name: "ob_customer_kpi_snapshot_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_kpi_snapshot_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_customer_kpi_snapshot_ir_run_tenant_fk",
      columns: [table.tenantKey, table.irRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    foreignKey({
      name: "ob_customer_kpi_snapshot_version_tenant_fk",
      columns: [table.tenantKey, table.calcVersionCode],
      foreignColumns: [kpiCalcVersion.tenantKey, kpiCalcVersion.calcVersionCode]
    }),
    index("ob_customer_kpi_snapshot_tenant_customer_idx").on(
      table.tenantKey,
      table.customerRowId,
      table.asOf.desc()
    )
  ]
);

/** 50016 OB Customer Event Stat: purchase and participation per customer and edition. */
export const customerEventStat = openbeatzAnalyticsSchema.table(
  "ob_customer_event_stat",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    customerRowId: uuid("customer_row_id").notNull(),
    editionEventRowId: uuid("edition_event_row_id").notNull(),
    calcRunRowId: uuid("calc_run_row_id").notNull(),
    irRunRowId: uuid("ir_run_row_id"),
    editionNo: integer("edition_no").notNull(),
    boughtFlag: boolean("bought_flag").notNull().default(false),
    heldFlag: boolean("held_flag").notNull().default(false),
    attendedFlag: boolean("attended_flag").notNull().default(false),
    attendanceMeasurable: boolean("attendance_measurable").notNull().default(false),
    ordersCount: integer("orders_count").notNull().default(0),
    ticketsBoughtCount: integer("tickets_bought_count").notNull().default(0),
    ticketsHeldCount: integer("tickets_held_count").notNull().default(0),
    ticketNetCents: bigintExact("ticket_net_cents")
      .notNull()
      .default(sql`0`),
    cashlessSpendCents: bigintExact("cashless_spend_cents"),
    ticketsForOthers: integer("tickets_for_others").notNull().default(0),
    distinctOtherHolders: integer("distinct_other_holders").notNull().default(0),
    repersonalizedOutToOther: integer("repersonalized_out_to_other").notNull().default(0),
    retentionUntil: date("retention_until", { mode: "string" }).notNull()
  },
  (table) => [
    unique("ob_customer_event_stat_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_customer_event_stat_tenant_run_customer_edition_unique").on(
      table.tenantKey,
      table.calcRunRowId,
      table.customerRowId,
      table.editionEventRowId
    ),
    foreignKey({
      name: "ob_customer_event_stat_customer_tenant_fk",
      columns: [table.tenantKey, table.customerRowId],
      foreignColumns: [customer.tenantKey, customer.rowId]
    }),
    foreignKey({
      name: "ob_customer_event_stat_edition_tenant_fk",
      columns: [table.tenantKey, table.editionEventRowId],
      foreignColumns: [event.tenantKey, event.rowId]
    }),
    foreignKey({
      name: "ob_customer_event_stat_run_tenant_fk",
      columns: [table.tenantKey, table.calcRunRowId],
      foreignColumns: [calcRun.tenantKey, calcRun.rowId]
    }),
    foreignKey({
      name: "ob_customer_event_stat_ir_run_tenant_fk",
      columns: [table.tenantKey, table.irRunRowId],
      foreignColumns: [importRun.tenantKey, importRun.rowId]
    }),
    index("ob_customer_event_stat_tenant_customer_idx").on(table.tenantKey, table.customerRowId)
  ]
);

/** Customer card (migration 0011): tables 50005, 50006, 50009, 50012 to 50016, 50067 to 50070. */
export const openbeatzCustomerCardTables = {
  processingPurpose,
  customerAttributeDef,
  postalArea,
  observationAttribute,
  consentSourceSignal,
  customerAttributeEntry,
  customerOdooLink,
  customerConsentProjection,
  customerEngagementEntry,
  privacyRequest,
  customerKpiSnapshot,
  customerEventStat
} as const;

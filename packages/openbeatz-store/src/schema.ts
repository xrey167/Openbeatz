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
  primaryKey,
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
  "unit"
] as const;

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

/** Canonical item master: products, admissions, services, or controlled unknowns. */
export const item = openbeatzSchema.table(
  "ob_item",
  {
    rowId: uuid("row_id").defaultRandom().primaryKey(),
    tenantKey: text("tenant_key").notNull(),
    itemNo: bigintExact("item_no")
      .notNull()
      .default(sql`nextval('openbeatz.ob_item_no_seq'::regclass)`),
    displayName: text("display_name").notNull(),
    itemKind: text("item_kind", { enum: ["product", "admission", "service", "credit", "unknown"] })
      .notNull()
      .default("unknown"),
    status: text("status", { enum: ["active", "inactive", "archived"] })
      .notNull()
      .default("active"),
    baseUnit: text("base_unit"),
    sourceOfTruth: text("source_of_truth", { enum: ["manual", "get", "ticketpay", "mixed"] })
      .notNull()
      .default("manual"),
    observedAt: timestamptz("observed_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_item_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_tenant_no_unique").on(table.tenantKey, table.itemNo),
    index("ob_item_tenant_display_name_idx").on(table.tenantKey, table.displayName)
  ]
);

/** A canonical event can be explicitly linked to a GET project and/or TicketPAY event. */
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
    mappingVersion: integer("mapping_version").notNull().default(1)
  },
  (table) => [
    unique("ob_event_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_event_tenant_no_unique").on(table.tenantKey, table.eventNo),
    index("ob_event_tenant_starts_idx").on(table.tenantKey, table.startsAt.desc())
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
    linkMethod: text("link_method", { enum: ["source_verified", "manual_verified"] }).notNull(),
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
    linkMethod: text("link_method", { enum: ["source_verified", "manual_verified"] }).notNull(),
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
    mappingVersion: integer("mapping_version").notNull().default(1)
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
      .default(sql`clock_timestamp()`)
  },
  (table) => [
    unique("ob_item_daily_metric_tenant_row_unique").on(table.tenantKey, table.rowId),
    unique("ob_item_daily_metric_tenant_date_item_event_system_currency_unique")
      .on(
        table.tenantKey,
        table.metricDate,
        table.itemRowId,
        table.eventRowId,
        table.sourceSystem,
        table.currencyKey
      )
      .nullsNotDistinct(),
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

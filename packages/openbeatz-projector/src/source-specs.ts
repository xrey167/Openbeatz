/**
 * Source resources the projector mirrors into `ob_source_record`, with the
 * relations it derives from their parent columns. The source-record HMAC is
 * the loader's construction `hmac("source:<system>:<resource>", source_id)`
 * (`@openbeatz/source-store-loader`, pseudonym.ts); the projector re-computes
 * it for every row and refuses to continue on a mismatch (wrong secret).
 */
export type SourceSystem = "ticketpay" | "get";

/** Relation kinds the projector writes (migration 0003 plus `tag_session`, 0009). */
export type ProjectedRelationKind = "order" | "item" | "event" | "ticket" | "transaction";

export interface RelationSpec {
  readonly kind: ProjectedRelationKind;
  /** Mirror column holding the parent's source id. */
  readonly column: string;
  /** Store resource of the parent (e.g. `shop_orders`). */
  readonly target: string;
  /** The column may be missing in an older store schema (then no relation is written). */
  readonly optional?: boolean;
  /**
   * An empty column keeps the relations of this kind instead of clearing them,
   * because another step writes them (GET positions without product id relate
   * to their position key).
   */
  readonly keepWhenEmpty?: boolean;
}

/** A relation whose target resource is named by another column (TicketPAY cancellations). */
export interface DynamicRelationSpec {
  readonly column: string;
  readonly resourceColumn: string;
  readonly targets: Readonly<Record<string, { kind: ProjectedRelationKind; target: string }>>;
}

export interface ResourceSpec {
  readonly system: SourceSystem;
  /** Resource name in the source store (`tp_source_record.resource`). */
  readonly storeResource: string;
  /** Mirror table. */
  readonly table: string;
  readonly relations: readonly RelationSpec[];
  readonly dynamicRelations?: readonly DynamicRelationSpec[];
}

export const sourceRecordTable = (system: SourceSystem): string =>
  system === "ticketpay" ? "ticketpay_history.tp_source_record" : "get_history.get_source_record";
export const sourceRevisionTable = (system: SourceSystem): string =>
  system === "ticketpay"
    ? "ticketpay_history.tp_source_revision"
    : "get_history.get_source_revision";
export const syncRunTable = (system: SourceSystem): string =>
  system === "ticketpay" ? "ticketpay_sync.tp_sync_run" : "get_sync.get_sync_run";

/** OpenBeatz resource name, e.g. `ticketpay:shop_orders`. */
export const obResource = (system: SourceSystem, storeResource: string): string =>
  `${system}:${storeResource}`;

/** HMAC domain of a source record (identical to the loader). */
export const sourceDomain = (system: SourceSystem, storeResource: string) =>
  `source:${system}:${storeResource}` as const;

const tpEvent: RelationSpec = { kind: "event", column: "event_source_id", target: "events" };
const tpOrder: RelationSpec = { kind: "order", column: "order_source_id", target: "shop_orders" };
const getEvent: RelationSpec = { kind: "event", column: "project_source_id", target: "projects" };

/** TicketPAY resources in dependency order (parents first). */
export const TICKETPAY_SPECS: readonly ResourceSpec[] = [
  { system: "ticketpay", storeResource: "shops", table: "ticketpay.tp_shop", relations: [] },
  { system: "ticketpay", storeResource: "events", table: "ticketpay.tp_event", relations: [] },
  {
    system: "ticketpay",
    storeResource: "products",
    table: "ticketpay.tp_product",
    relations: [tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "campaigns",
    table: "ticketpay.tp_campaign",
    relations: [tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "shop_orders",
    table: "ticketpay.tp_shop_order",
    relations: [
      tpEvent,
      // Add-on, manager and resale orders point at their parent order.
      { kind: "order", column: "parent_order_source_id", target: "shop_orders" }
    ]
  },
  {
    system: "ticketpay",
    storeResource: "tickets",
    table: "ticketpay.tp_ticket",
    relations: [
      tpOrder,
      { kind: "item", column: "product_source_id", target: "products" },
      tpEvent,
      // Successor → predecessor (ticketpay-store 0007, audit H2).
      { kind: "ticket", column: "parent_ticket_source_id", target: "tickets", optional: true }
    ]
  },
  {
    system: "ticketpay",
    storeResource: "transactions",
    table: "ticketpay.tp_transaction",
    relations: [tpOrder, tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "fees",
    table: "ticketpay.tp_fee",
    relations: [tpOrder, tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "cancellations",
    table: "ticketpay.tp_cancellation",
    relations: [tpEvent],
    dynamicRelations: [
      {
        column: "related_source_id",
        resourceColumn: "related_resource",
        targets: {
          tickets: { kind: "ticket", target: "tickets" },
          shop_orders: { kind: "order", target: "shop_orders" },
          transactions: { kind: "transaction", target: "transactions" }
        }
      }
    ]
  },
  {
    system: "ticketpay",
    storeResource: "vouchers",
    table: "ticketpay.tp_voucher",
    relations: [tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "shop_visitors",
    table: "ticketpay.tp_visitor_snapshot",
    relations: [tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "sold_articles",
    table: "ticketpay.tp_sold_article",
    relations: [tpOrder, { kind: "item", column: "product_source_id", target: "products" }, tpEvent]
  },
  {
    system: "ticketpay",
    storeResource: "paid_donations",
    table: "ticketpay.tp_donation",
    relations: [tpOrder, tpEvent]
  },
  { system: "ticketpay", storeResource: "employees", table: "ticketpay.tp_employee", relations: [] }
];

/**
 * GET resources in dependency order. Transaction → chip session
 * (`tag_session`) and position → product or position key are derived by the
 * projection job itself; the direct position → project event relation of the
 * audit's interim solution is not needed with the multi-hop path
 * `GET-ITEM-EVENT` (migration 0009).
 */
export const GET_SPECS: readonly ResourceSpec[] = [
  { system: "get", storeResource: "projects", table: "get.get_project", relations: [] },
  {
    system: "get",
    storeResource: "accounting_categories",
    table: "get.get_accounting_category",
    relations: []
  },
  { system: "get", storeResource: "tax_rates", table: "get.get_tax_rate", relations: [] },
  { system: "get", storeResource: "companies", table: "get.get_company", relations: [getEvent] },
  { system: "get", storeResource: "units", table: "get.get_unit", relations: [getEvent] },
  { system: "get", storeResource: "areas", table: "get.get_area", relations: [getEvent] },
  { system: "get", storeResource: "sites", table: "get.get_site", relations: [getEvent] },
  { system: "get", storeResource: "fields", table: "get.get_field", relations: [getEvent] },
  {
    system: "get",
    storeResource: "product_lists",
    table: "get.get_product_list",
    relations: [getEvent]
  },
  { system: "get", storeResource: "products", table: "get.get_product", relations: [getEvent] },
  {
    system: "get",
    storeResource: "product_variants",
    table: "get.get_product_variant",
    relations: [{ kind: "item", column: "product_source_id", target: "products" }]
  },
  { system: "get", storeResource: "tickets", table: "get.get_ticket", relations: [getEvent] },
  {
    system: "get",
    storeResource: "tag_assignments",
    table: "get.get_tag_assignment",
    relations: [{ kind: "ticket", column: "ticket_source_id", target: "tickets" }, getEvent]
  },
  {
    system: "get",
    storeResource: "transactions",
    table: "get.get_transaction",
    relations: [getEvent]
  },
  {
    system: "get",
    storeResource: "transaction_items",
    table: "get.get_transaction_item",
    relations: [
      { kind: "transaction", column: "transaction_source_id", target: "transactions" },
      { kind: "item", column: "product_source_id", target: "products", keepWhenEmpty: true }
    ]
  }
];

/** Derived GET master record per (project, product_key, product_variant_key) of positions without product id (audit H12). */
export const POSITION_KEY_RESOURCE = "position_keys";

/** Source id of a derived position key; UUIDs and keys never contain `|`. */
export const positionKeySourceId = (
  projectSourceId: string,
  productKey: string,
  productVariantKey: string | null
): string => `${projectSourceId}|${productKey}|${productVariantKey ?? ""}`;

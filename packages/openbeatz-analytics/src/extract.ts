import type { Queryable } from "./db.js";
import type {
  CustomerRow,
  EditionInfo,
  EventMapping,
  EventRole,
  IdentityData,
  ItemInfo,
  KpiVersion,
  OrderRow,
  ProductRow,
  SourceData,
  TicketRow
} from "./model.js";

const num = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);
const str = (value: unknown): string | null =>
  typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "bigint"
      ? value.toString()
      : null;

interface Row {
  readonly [column: string]: unknown;
}

const rows = async (client: Queryable, sql: string, values: unknown[] = []): Promise<Row[]> =>
  (await client.query<Row>(sql, values)).rows;

export interface TicketpayRows {
  readonly tickets: readonly (TicketRow & { readonly hmac: string | null })[];
  readonly orders: readonly (OrderRow & { readonly hmac: string | null })[];
  readonly products: readonly (ProductRow & { readonly hmac: string | null })[];
  readonly ordersWithPayment: ReadonlySet<string>;
}

/** Reads the TicketPAY Store (tenant set on the client). Keys and HMACs stay in memory. */
export const readTicketpay = async (client: Queryable): Promise<TicketpayRows> => {
  const tickets = await rows(
    client,
    `SELECT t.source_id, r.source_hmac AS hmac, t.event_source_id, t.order_source_id, t.product_source_id,
            t.parent_ticket_source_id, t.status, COALESCE(t.checked_in, false) AS checked_in, t.price_cents,
            t.original_price_cents, t.ticket_fee_cents, t.channel, t.source_created_at, t.source_updated_at
       FROM ticketpay.tp_ticket t
       LEFT JOIN ticketpay_history.tp_source_record r
         ON r.tenant_key = t.tenant_key AND r.row_id = t.source_record_row_id
      ORDER BY t.source_id`
  );
  const orders = await rows(
    client,
    `SELECT o.source_id, r.source_hmac AS hmac, o.event_source_id, o.parent_order_source_id, o.status, o.paid,
            o.channel, o.amount_cents, o.payment_method_code, (o.used_code_hmac IS NOT NULL) AS has_used_code,
            o.language_code, o.source_created_at
       FROM ticketpay.tp_shop_order o
       LEFT JOIN ticketpay_history.tp_source_record r
         ON r.tenant_key = o.tenant_key AND r.row_id = o.source_record_row_id
      ORDER BY o.source_id`
  );
  const products = await rows(
    client,
    `SELECT p.source_id, r.source_hmac AS hmac, p.amount_cents
       FROM ticketpay.tp_product p
       LEFT JOIN ticketpay_history.tp_source_record r
         ON r.tenant_key = p.tenant_key AND r.row_id = p.source_record_row_id
      ORDER BY p.source_id`
  );
  const payments = await rows(
    client,
    `SELECT DISTINCT order_source_id FROM ticketpay.tp_transaction
      WHERE lower(transaction_type) = 'payment' AND order_source_id IS NOT NULL`
  );
  return {
    tickets: tickets.map((row) => ({
      sourceId: String(row["source_id"]),
      hmac: str(row["hmac"]),
      recordRowId: null,
      eventSourceId: str(row["event_source_id"]),
      orderSourceId: str(row["order_source_id"]),
      productSourceId: str(row["product_source_id"]),
      parentTicketSourceId: str(row["parent_ticket_source_id"]),
      status: str(row["status"]),
      checkedIn: row["checked_in"] === true,
      priceCents: num(row["price_cents"]),
      originalPriceCents: num(row["original_price_cents"]),
      ticketFeeCents: num(row["ticket_fee_cents"]),
      channel: str(row["channel"]),
      createdAt: (row["source_created_at"] as Date | null) ?? null,
      updatedAt: (row["source_updated_at"] as Date | null) ?? null
    })),
    orders: orders.map((row) => ({
      sourceId: String(row["source_id"]),
      hmac: str(row["hmac"]),
      recordRowId: null,
      eventSourceId: str(row["event_source_id"]),
      parentOrderSourceId: str(row["parent_order_source_id"]),
      status: str(row["status"]),
      paid: typeof row["paid"] === "boolean" ? row["paid"] : null,
      channel: str(row["channel"]),
      amountCents: num(row["amount_cents"]),
      paymentMethodCode: str(row["payment_method_code"]),
      hasUsedCode: row["has_used_code"] === true,
      languageCode: str(row["language_code"]),
      createdAt: (row["source_created_at"] as Date | null) ?? null
    })),
    products: products.map((row) => ({
      sourceId: String(row["source_id"]),
      hmac: str(row["hmac"]),
      recordRowId: null,
      amountCents: num(row["amount_cents"])
    })),
    ordersWithPayment: new Set(payments.map((row) => String(row["order_source_id"])))
  };
};

const editionNoOf = (code: unknown, year: unknown): number | null => {
  const match = typeof code === "string" ? /^OB(\d+)$/.exec(code) : null;
  if (match?.[1] !== undefined) return Number.parseInt(match[1], 10);
  return typeof year === "number" ? year - 2000 : null;
};

const ROLE: Readonly<Record<string, EventRole>> = {
  primary_ticketing: "primary",
  secondary_ticketing: "secondary",
  test: "test"
};

export interface OpenbeatzRows {
  readonly editions: readonly EditionInfo[];
  readonly eventBySourceId: ReadonlyMap<string, EventMapping>;
  readonly recordByHmac: {
    readonly tickets: ReadonlyMap<string, string>;
    readonly orders: ReadonlyMap<string, string>;
    readonly products: ReadonlyMap<string, string>;
  };
  readonly itemByProductRecord: ReadonlyMap<string, ItemInfo>;
  readonly customers: ReadonlyMap<string, CustomerRow>;
  readonly identity: IdentityData;
  readonly importRunRowId: string | null;
}

/** Reads the OpenBeatz Store: events, links, catalogue, customers and the identity result. */
export const readOpenbeatz = async (client: Queryable): Promise<OpenbeatzRows> => {
  const events = await rows(
    client,
    `SELECT row_id, event_kind, edition_code, edition_year, starts_at, ends_at, presale_starts_at, timezone
       FROM openbeatz.ob_event`
  );
  const editionByRow = new Map<string, EditionInfo>(
    events.map((row) => [
      String(row["row_id"]),
      {
        eventRowId: String(row["row_id"]),
        eventKind: String(row["event_kind"]),
        editionNo: editionNoOf(row["edition_code"], row["edition_year"]),
        startsAt: (row["starts_at"] as Date | null) ?? null,
        endsAt: (row["ends_at"] as Date | null) ?? null,
        presaleStartsAt: (row["presale_starts_at"] as Date | null) ?? null,
        timezone: typeof row["timezone"] === "string" ? row["timezone"] : "UTC"
      }
    ])
  );
  const references = await rows(
    client,
    `SELECT event_row_id, reference_no, role FROM openbeatz_link.ob_event_reference
      WHERE reference_system = 'ticketpay_event' AND link_status = 'active'
      ORDER BY reference_no, role`
  );
  const eventBySourceId = new Map<string, EventMapping>();
  for (const reference of references) {
    const edition = editionByRow.get(String(reference["event_row_id"]));
    const role = ROLE[String(reference["role"])];
    if (edition === undefined || role === undefined) continue;
    const key = String(reference["reference_no"]);
    const existing = eventBySourceId.get(key);
    if (existing === undefined || (existing.role !== "primary" && role === "primary"))
      eventBySourceId.set(key, { edition, role: edition.eventKind === "test" ? "test" : role });
  }

  const records = await rows(
    client,
    `SELECT source_resource, source_record_hmac, row_id FROM openbeatz_link.ob_source_record
      WHERE source_system = 'ticketpay'
        AND source_resource IN ('ticketpay:tickets', 'ticketpay:shop_orders', 'ticketpay:products')`
  );
  const byResource = (resource: string): Map<string, string> =>
    new Map(
      records
        .filter((row) => row["source_resource"] === resource)
        .map((row) => [String(row["source_record_hmac"]), String(row["row_id"])])
    );

  const itemRows = await rows(
    client,
    `SELECT l.source_record_row_id, i.row_id AS item_row_id, i.item_category_row_id, c.category_code,
            i.admission_relevant, i.excluded_from_customer_kpi
       FROM openbeatz_link.ob_item_source_link l
       JOIN openbeatz.ob_item i ON i.tenant_key = l.tenant_key AND i.row_id = l.item_row_id
       JOIN openbeatz.ob_item_category c ON c.tenant_key = i.tenant_key AND c.row_id = i.item_category_row_id
      WHERE l.link_status = 'active'
      ORDER BY l.linked_at, l.row_id`
  );
  const itemByProductRecord = new Map<string, ItemInfo>(
    itemRows.map((row) => [
      String(row["source_record_row_id"]),
      {
        itemRowId: String(row["item_row_id"]),
        categoryRowId: String(row["item_category_row_id"]),
        categoryCode: String(row["category_code"]),
        admissionRelevant: row["admission_relevant"] === true,
        excludedFromCustomerKpi: row["excluded_from_customer_kpi"] === true
      }
    ])
  );

  const customerRows = await rows(
    client,
    `SELECT row_id, status, customer_class, merged_into_row_id, privacy_blocked, profiling_blocked, is_test, is_internal
       FROM openbeatz.ob_customer`
  );
  const customers = new Map<string, CustomerRow>(
    customerRows.map((row) => [
      String(row["row_id"]),
      {
        rowId: String(row["row_id"]),
        status: String(row["status"]),
        customerClass: String(row["customer_class"]),
        mergedIntoRowId: str(row["merged_into_row_id"]),
        privacyBlocked: row["privacy_blocked"] === true,
        profilingBlocked: row["profiling_blocked"] === true,
        isTest: row["is_test"] === true,
        isInternal: row["is_internal"] === true
      }
    ])
  );

  const identityRows = await rows(
    client,
    `SELECT o.source_record_row_id, o.role, c.customer_row_id, c.generation, c.created_in_run_row_id
       FROM openbeatz_identity.ob_identity_observation o
       JOIN openbeatz_identity.ob_identity_cluster_member m
         ON m.tenant_key = o.tenant_key AND m.observation_row_id = o.row_id AND m.status = 'active'
       JOIN openbeatz_identity.ob_identity_cluster c
         ON c.tenant_key = m.tenant_key AND c.row_id = m.cluster_row_id AND c.retired_in_run_row_id IS NULL
      WHERE o.status = 'active' AND o.role IN ('buyer', 'holder', 'chip_user') AND c.customer_row_id IS NOT NULL
      ORDER BY c.generation, o.row_id`
  );
  const buyerByRecord = new Map<string, string>();
  const holderByRecord = new Map<string, string>();
  const chipUsers = new Set<string>();
  let generation: number | null = null;
  let irRunRowId: string | null = null;
  for (const row of identityRows) {
    const customer = String(row["customer_row_id"]);
    const record = String(row["source_record_row_id"]);
    if (row["role"] === "buyer" && !buyerByRecord.has(record)) buyerByRecord.set(record, customer);
    if (row["role"] === "holder" && !holderByRecord.has(record))
      holderByRecord.set(record, customer);
    if (row["role"] === "chip_user") chipUsers.add(customer);
    const rowGeneration = Number(row["generation"]);
    if (generation === null || rowGeneration >= generation) {
      generation = rowGeneration;
      irRunRowId = str(row["created_in_run_row_id"]);
    }
  }
  const [identityRun] =
    irRunRowId === null
      ? []
      : await rows(client, "SELECT status FROM openbeatz_sync.ob_import_run WHERE row_id = $1", [
          irRunRowId
        ]);
  const [quality] = await rows(
    client,
    `SELECT clusters_breaking_g1, clusters_breaking_g5 FROM openbeatz_analytics.v_openbeatz_identity_quality`
  );
  const protectionBreaches =
    quality === undefined
      ? null
      : Number(quality["clusters_breaking_g1"]) + Number(quality["clusters_breaking_g5"]);
  const [run] = await rows(
    client,
    `SELECT row_id FROM openbeatz_sync.ob_import_run
      WHERE source_system = 'ticketpay' AND status = 'published'
      ORDER BY published_at DESC, row_id LIMIT 1`
  );

  return {
    editions: [...editionByRow.values()],
    eventBySourceId,
    recordByHmac: {
      tickets: byResource("ticketpay:tickets"),
      orders: byResource("ticketpay:shop_orders"),
      products: byResource("ticketpay:products")
    },
    itemByProductRecord,
    customers,
    identity: {
      buyerByRecord,
      holderByRecord,
      chipUsers,
      generation,
      irRunRowId,
      irRunPublished: identityRun !== undefined && identityRun["status"] === "published",
      protectionBreaches
    },
    importRunRowId: run === undefined ? null : String(run["row_id"])
  };
};

/** Joins both stores: source rows get the OpenBeatz record ids through their HMACs. */
export const assembleSourceData = (
  ticketpay: TicketpayRows,
  openbeatz: OpenbeatzRows
): SourceData => {
  const link = <T extends { hmac: string | null }>(
    row: T,
    map: ReadonlyMap<string, string>
  ): Omit<T, "hmac"> & { recordRowId: string | null } => {
    const { hmac, ...rest } = row;
    return { ...rest, recordRowId: hmac === null ? null : (map.get(hmac) ?? null) };
  };
  const tickets = ticketpay.tickets.map((row) => link(row, openbeatz.recordByHmac.tickets));
  const orders = new Map<string, OrderRow>(
    ticketpay.orders.map((row) => [row.sourceId, link(row, openbeatz.recordByHmac.orders)])
  );
  const products = new Map<string, ProductRow>(
    ticketpay.products.map((row) => [row.sourceId, link(row, openbeatz.recordByHmac.products)])
  );
  const editions = openbeatz.editions;
  const mappedEvent = (id: string | null): boolean =>
    id !== null && openbeatz.eventBySourceId.has(id);
  return {
    editions,
    eventBySourceId: openbeatz.eventBySourceId,
    tickets,
    orders,
    products,
    ordersWithPayment: ticketpay.ordersWithPayment,
    itemByProductRecord: openbeatz.itemByProductRecord,
    customers: openbeatz.customers,
    identity: openbeatz.identity,
    importRunRowId: openbeatz.importRunRowId,
    unmapped: {
      ticketsWithoutRecord: tickets.filter((ticket) => ticket.recordRowId === null).length,
      ordersWithoutRecord: [...orders.values()].filter((order) => order.recordRowId === null)
        .length,
      ticketsWithoutEvent: tickets.filter((ticket) => !mappedEvent(ticket.eventSourceId)).length,
      ordersWithoutEvent: [...orders.values()].filter((order) => !mappedEvent(order.eventSourceId))
        .length
    }
  };
};

/** KPI calculation version with its RFM map; `null` when it does not exist. Approval is checked by the caller. */
export const readKpiVersion = async (
  client: Queryable,
  tenantKey: string,
  code: string
): Promise<(KpiVersion & { readonly status: string; readonly approved: boolean }) | null> => {
  const [row] = await rows(
    client,
    `SELECT * FROM openbeatz_analytics.ob_kpi_calc_version WHERE tenant_key = $1 AND calc_version_code = $2`,
    [tenantKey, code]
  );
  if (row === undefined) return null;
  const map = await rows(
    client,
    `SELECT line_no, rfm_pattern, segment_code FROM openbeatz_analytics.ob_kpi_calc_version_rfm_map
      WHERE tenant_key = $1 AND calc_version_code = $2 ORDER BY line_no`,
    [tenantKey, code]
  );
  const numbers = (value: unknown): number[] =>
    Array.isArray(value) ? value.map((entry) => Number(entry)) : [];
  return {
    code,
    status: String(row["status"]),
    approved:
      row["status"] === "approved" && row["approved_by"] !== null && row["approved_at"] !== null,
    recencyThresholds: numbers(row["recency_thresholds"]),
    frequencyThresholds: numbers(row["frequency_thresholds"]),
    monetaryThresholdsCents: numbers(row["monetary_thresholds_cents"]),
    monetaryWindowEditions: Number(row["monetary_window_editions"]),
    soldTicketRule: String(row["sold_ticket_rule"]),
    claimedCountsAsSold: row["claimed_counts_as_sold"] === true,
    includeVouchered: row["include_vouchered"] === true,
    carryover2020Policy: String(row["carryover_2020_policy"]),
    resaleVolumePolicy: String(row["resale_volume_policy"]),
    addonAttribution: String(row["addon_attribution"]),
    admissionCategoryCodes: Array.isArray(row["admission_category_codes"])
      ? (row["admission_category_codes"] as unknown[]).map(String)
      : [],
    groupMinTickets: Number(row["group_min_tickets"]),
    minCellSize: Number(row["min_cell_size"]),
    activeDefinition: String(row["active_definition"]),
    clvHorizonEditions: Number(row["clv_horizon_editions"]),
    rfmMap: map.map((line) => ({
      lineNo: Number(line["line_no"]),
      pattern: String(line["rfm_pattern"]),
      segmentCode: String(line["segment_code"])
    }))
  };
};

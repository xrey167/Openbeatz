import { rowHash } from "./hash.js";
import type {
  EditionInfo,
  Facts,
  FactRow,
  KpiVersion,
  OrderRow,
  SourceData,
  TicketLine,
  TicketRow
} from "./model.js";
import {
  calendarDate,
  cancelKindOf,
  daysBetween,
  isValidTicket,
  orderClassOf,
  paymentMethodOf,
  saleKindOf,
  soldFlags,
  transferInKindOf,
  transferOutKindOf
} from "./rules.js";

const FACT_KINDS = new Set(["festival_edition", "test"]);

const withHash = (columns: Record<string, unknown>, editionEventRowId: string): FactRow => {
  const row_hash = rowHash(columns);
  return { ...columns, edition_event_row_id: editionEventRowId, row_hash };
};

interface DateContext {
  readonly calendarDate: string | null;
  readonly daysBeforeStart: number | null;
  readonly daysAfterPresaleStart: number | null;
}

const dateContext = (edition: EditionInfo, at: Date | null): DateContext => {
  if (at === null)
    return { calendarDate: null, daysBeforeStart: null, daysAfterPresaleStart: null };
  const day = calendarDate(at, edition.timezone);
  return {
    calendarDate: day,
    daysBeforeStart:
      edition.startsAt === null
        ? null
        : daysBetween(day, calendarDate(edition.startsAt, edition.timezone)),
    daysAfterPresaleStart:
      edition.presaleStartsAt === null
        ? null
        : daysBetween(calendarDate(edition.presaleStartsAt, edition.timezone), day)
  };
};

const attributedOrder = (
  order: OrderRow | undefined,
  data: SourceData,
  version: KpiVersion
): OrderRow | undefined => {
  if (
    order !== undefined &&
    order.channel === "addon" &&
    order.parentOrderSourceId !== null &&
    version.addonAttribution === "parent_order"
  )
    return data.orders.get(order.parentOrderSourceId) ?? order;
  return order;
};

/**
 * Builds the sales-order and ticket-line facts of all festival editions and
 * test events (spec 4.3 to 4.12). Rows of other event kinds and rows without
 * a mapped event or source record are counted, not written.
 */
export const buildFacts = (data: SourceData, version: KpiVersion): Facts => {
  const skipped = { unmappedEvent: 0, unmappedRecord: 0, otherEventKind: 0, unclassifiedOrders: 0 };
  const sourceRowCounts = new Map<string, { tickets: number; orders: number }>();
  const counts = (edition: EditionInfo): { tickets: number; orders: number } => {
    const existing = sourceRowCounts.get(edition.eventRowId);
    if (existing !== undefined) return existing;
    const created = { tickets: 0, orders: 0 };
    sourceRowCounts.set(edition.eventRowId, created);
    return created;
  };

  const lines: TicketLine[] = [];
  const linesByOrder = new Map<string, TicketLine[]>();
  for (const ticket of data.tickets) {
    const mapping =
      ticket.eventSourceId === null ? undefined : data.eventBySourceId.get(ticket.eventSourceId);
    if (mapping === undefined) {
      skipped.unmappedEvent += 1;
      continue;
    }
    if (!FACT_KINDS.has(mapping.edition.eventKind)) {
      skipped.otherEventKind += 1;
      continue;
    }
    counts(mapping.edition).tickets += 1;
    if (ticket.recordRowId === null) {
      skipped.unmappedRecord += 1;
      continue;
    }
    const line = ticketLine(ticket, ticket.recordRowId, mapping, data, version);
    lines.push(line);
    if (ticket.orderSourceId !== null) {
      const list = linesByOrder.get(ticket.orderSourceId) ?? [];
      list.push(line);
      linesByOrder.set(ticket.orderSourceId, list);
    }
  }

  const salesOrders: FactRow[] = [];
  for (const order of data.orders.values()) {
    const mapping =
      order.eventSourceId === null ? undefined : data.eventBySourceId.get(order.eventSourceId);
    if (mapping === undefined) {
      skipped.unmappedEvent += 1;
      continue;
    }
    if (!FACT_KINDS.has(mapping.edition.eventKind)) {
      skipped.otherEventKind += 1;
      continue;
    }
    counts(mapping.edition).orders += 1;
    if (order.recordRowId === null) {
      skipped.unmappedRecord += 1;
      continue;
    }
    const orderClass = orderClassOf(order.status, order.paid, order.channel);
    if (orderClass === null) {
      skipped.unclassifiedOrders += 1;
      continue;
    }
    salesOrders.push(
      salesOrder(order, order.recordRowId, orderClass, mapping, linesByOrder, data, version)
    );
  }
  return { salesOrders, ticketLines: lines, sourceRowCounts, skipped };
};

const exclusionOf = (mapping: { role: string; edition: EditionInfo }): string | null =>
  mapping.role === "test" || mapping.edition.eventKind === "test"
    ? "test_event"
    : mapping.role === "secondary"
      ? "reference_event_only"
      : null;

const ticketLine = (
  ticket: TicketRow,
  recordRowId: string,
  mapping: { role: "primary" | "secondary" | "test"; edition: EditionInfo },
  data: SourceData,
  version: KpiVersion
): TicketLine => {
  const order = ticket.orderSourceId === null ? undefined : data.orders.get(ticket.orderSourceId);
  const orderClass =
    order === undefined ? null : orderClassOf(order.status, order.paid, order.channel);
  const attributed = attributedOrder(order, data, version);
  const product =
    ticket.productSourceId === null ? undefined : data.products.get(ticket.productSourceId);
  const item =
    product?.recordRowId === null || product === undefined
      ? undefined
      : data.itemByProductRecord.get(product.recordRowId);
  const isAdmission =
    item === undefined
      ? false
      : version.admissionCategoryCodes.length > 0
        ? version.admissionCategoryCodes.includes(item.categoryCode)
        : item.admissionRelevant;
  const hasParent = ticket.parentTicketSourceId !== null;
  const saleKind = saleKindOf({
    eventKind: mapping.edition.eventKind,
    orderStatus: order?.status ?? null,
    orderPaid: order?.paid ?? null,
    orderChannel: order?.channel ?? null,
    orderClass,
    ticketStatus: ticket.status,
    ticketChannel: ticket.channel,
    hasParentTicket: hasParent,
    productAmountCents: product?.amountCents ?? null,
    priceCents: ticket.priceCents
  });
  const { isSold, wasSoldOrigin } = soldFlags(
    saleKind,
    ticket.status,
    ticket.priceCents,
    hasParent,
    version
  );
  const exclusion = exclusionOf(mapping);
  const validTicket = isValidTicket(ticket.status);
  const cancelKind = cancelKindOf(ticket.status);
  const dates = dateContext(mapping.edition, ticket.createdAt);
  const price = ticket.priceCents ?? 0;
  const discount =
    ticket.originalPriceCents === null ? null : Math.max(ticket.originalPriceCents - price, 0);
  const columns = {
    source_record_row_id: recordRowId,
    ticket_record_row_id: recordRowId,
    order_record_row_id: order?.recordRowId ?? null,
    attributed_order_record_row_id: attributed?.recordRowId ?? null,
    parent_ticket_record_row_id: null,
    get_ticket_record_row_id: null,
    leg_no: 0,
    is_excluded: exclusion !== null,
    exclusion_reason: exclusion,
    occurred_at_quality:
      cancelKind !== null
        ? "last_update_proxy"
        : ticket.createdAt === null
          ? "edition_only"
          : "exact",
    item_row_id: item?.itemRowId ?? null,
    item_variant_row_id: null,
    item_category_row_id: item?.categoryRowId ?? null,
    is_admission: isAdmission,
    channel_code: order?.channel ?? null,
    ticket_channel_code: ticket.channel,
    payment_method_code: paymentMethodOf(order?.paymentMethodCode ?? null, null, saleKind),
    sale_kind_code: saleKind,
    order_status: order?.status ?? null,
    ticket_status: ticket.status,
    is_sold: isSold,
    was_sold_origin: wasSoldOrigin,
    is_valid_ticket: validTicket,
    is_valid_admission: validTicket && isAdmission,
    is_invitation: saleKind === "INVITATION",
    is_free: saleKind === "FREE",
    is_withdrawn: saleKind === "WITHDRAWN",
    ticket_cancel_kind: cancelKind,
    order_cancelled: orderClass === "cancelled",
    transfer_out_kind: transferOutKindOf(ticket.status),
    transfer_in_kind: transferInKindOf(order?.channel ?? null, ticket.channel),
    is_carryover_2020: false,
    holder_role_eligible: validTicket,
    status_conflict_get: false,
    ticket_revenue_cents: isSold ? price : 0,
    origin_revenue_cents: wasSoldOrigin ? price : 0,
    origin_customer_fee_cents: wasSoldOrigin ? ticket.ticketFeeCents : null,
    origin_discount_cents: wasSoldOrigin ? discount : null,
    list_price_cents: product?.amountCents ?? null,
    original_price_cents: ticket.originalPriceCents,
    discount_cents: isSold ? discount : null,
    customer_fee_cents: isSold ? ticket.ticketFeeCents : null,
    ticket_created_at: ticket.createdAt,
    status_changed_at: cancelKind === null ? null : ticket.updatedAt,
    calendar_date: dates.calendarDate,
    days_before_start: dates.daysBeforeStart,
    days_after_presale_start: dates.daysAfterPresaleStart
  };
  return {
    row: withHash(columns, mapping.edition.eventRowId),
    ticket,
    mapping,
    saleKind,
    isSold,
    isAdmission,
    isValidAdmission: validTicket && isAdmission,
    isExcluded: exclusion !== null,
    buyerRecordRowId: attributed?.recordRowId ?? null
  };
};

const mostFrequent = (values: readonly (string | null)[]): string | null => {
  const tally = new Map<string, number>();
  for (const value of values) if (value !== null) tally.set(value, (tally.get(value) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of [...tally].sort(([a], [b]) => (a < b ? -1 : 1)))
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  return best;
};

const salesOrder = (
  order: OrderRow,
  recordRowId: string,
  orderClass: NonNullable<ReturnType<typeof orderClassOf>>,
  mapping: { role: "primary" | "secondary" | "test"; edition: EditionInfo },
  linesByOrder: ReadonlyMap<string, readonly TicketLine[]>,
  data: SourceData,
  version: KpiVersion
): FactRow => {
  const lines = linesByOrder.get(order.sourceId) ?? [];
  const sold = lines.filter((line) => line.isSold);
  const attributed = attributedOrder(order, data, version);
  const parent =
    order.parentOrderSourceId === null ? undefined : data.orders.get(order.parentOrderSourceId);
  const parentClass =
    parent === undefined ? null : orderClassOf(parent.status, parent.paid, parent.channel);
  const exclusion = exclusionOf(mapping);
  const dates = dateContext(mapping.edition, order.createdAt);
  const amount = order.amountCents;
  const columns = {
    source_record_row_id: recordRowId,
    order_record_row_id: recordRowId,
    attributed_order_record_row_id: attributed?.recordRowId ?? recordRowId,
    parent_order_class: parentClass,
    order_class: orderClass,
    leg_no: 0,
    is_excluded: exclusion !== null,
    exclusion_reason: exclusion,
    occurred_at_quality: order.createdAt === null ? "edition_only" : "exact",
    channel_code: order.channel,
    sale_kind_code: mostFrequent(lines.map((line) => line.saleKind)),
    is_main_order:
      orderClass === "sale" &&
      (order.channel === "shop" || order.channel === "manager") &&
      sold.length > 0,
    is_guest_list: orderClass === "free_quota",
    is_variance: false,
    order_amount_cents: amount,
    resale_volume_cents:
      order.channel === "resale_payment" &&
      orderClass === "sale" &&
      version.resaleVolumePolicy === "separate"
        ? (amount ?? 0)
        : 0,
    repersonalization_fee_cents:
      order.channel === "personalization_payment" && orderClass === "sale" ? (amount ?? 0) : 0,
    sold_ticket_count: sold.length,
    sold_admission_count: sold.filter((line) => line.isAdmission).length,
    ticket_revenue_cents: sold.reduce((sum, line) => sum + (line.ticket.priceCents ?? 0), 0),
    customer_fee_cents:
      sold.length === 0
        ? null
        : sold.reduce((sum, line) => sum + (line.ticket.ticketFeeCents ?? 0), 0),
    payment_method_code: paymentMethodOf(
      order.paymentMethodCode,
      null,
      mostFrequent(lines.map((line) => line.saleKind)) as ReturnType<typeof saleKindOf>
    ),
    has_payment_transaction: data.ordersWithPayment.has(order.sourceId),
    has_promo_code: order.hasUsedCode,
    campaign_row_id: null,
    language_code: order.languageCode,
    order_created_at: order.createdAt,
    calendar_date: dates.calendarDate,
    days_before_start: dates.daysBeforeStart,
    days_after_presale_start: dates.daysAfterPresaleStart
  };
  return withHash(columns, mapping.edition.eventRowId);
};

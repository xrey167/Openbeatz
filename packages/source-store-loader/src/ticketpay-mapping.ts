import type {
  TicketpayCampaign,
  TicketpayCancellation,
  TicketpayEvent,
  TicketpayFee,
  TicketpayOrder,
  TicketpayProduct,
  TicketpayShop,
  TicketpayTicket,
  TicketpayTransaction,
  TicketpayVisitorSnapshot,
  TicketpayVoucher
} from "@openbeatz/ticketpay-client";

import type { MirrorRow } from "./mirror.js";
import type { Pseudonymizer } from "./pseudonym.js";
import {
  bool,
  cents,
  decimal,
  displayUrl,
  enumValue,
  euroFromCents,
  integer,
  jsonObject,
  languageCode,
  boundedText,
  providerCode,
  requireSourceId,
  sourceId,
  text,
  timestamp,
  wholeCents
} from "./values.js";

/** Upper bound of `tp_shop_order.campaign_code` (CHECK `tp_shop_order_campaign_code_valid`). */
export const CAMPAIGN_CODE_MAX_LENGTH = 200;

/**
 * Allowlisted TicketPAY projections for `@openbeatz/ticketpay-store`. Names,
 * e-mail addresses, phone numbers, postal addresses, barcodes, voucher codes,
 * PINs, IBANs, customer IPs and ticket links never reach the store. Redeemed
 * codes, invoice numbers and barcodes are kept only as domain HMACs.
 */
type Row<T> = (record: T, pseudonyms: Pseudonymizer) => MirrorRow;

const base = (
  resource: string,
  record: {
    readonly id?: string | number | undefined;
    readonly created_iso?: string | undefined;
    readonly updated_iso?: string | undefined;
  },
  pseudonyms: Pseudonymizer,
  id: string = requireSourceId(record.id, `TicketPAY ${resource}`)
) => ({
  sourceId: id,
  sourceHmac: pseudonyms.hmac(`source:ticketpay:${resource}`, id),
  sourceCreatedAt: timestamp(record.created_iso),
  sourceUpdatedAt: timestamp(record.updated_iso)
});

const localized = (value: unknown): string | null => {
  if (typeof value === "string") return text(value);
  const object = jsonObject(value);
  if (object === null) return null;
  return text(object.de) ?? text(object.en) ?? text(Object.values(object)[0]);
};

export const ticketpayShopRow: Row<TicketpayShop> = (record, pseudonyms) => ({
  ...base("shops", record, pseudonyms),
  columns: {
    name: text(record.name),
    name_de: text(record.name_de),
    name_en: text(record.name_en),
    title: localized(record.title),
    city: text(record.city),
    country: text(record.country),
    country_code: text(record.country_code),
    postal_code: text(record.postal_code) ?? text(record.zip),
    status: text(record.status)
  }
});

export const ticketpayEventRow: Row<TicketpayEvent> = (record, pseudonyms) => ({
  ...base("events", record, pseudonyms),
  columns: {
    shop_source_id: sourceId(record.shop_id),
    name_de: text(record.name_de),
    name_en: text(record.name_en),
    status: text(record.status),
    starts_at: timestamp(record.start_time),
    ends_at: timestamp(record.end_time),
    location_name: text(record.location_name),
    location_address: text(record.location_address),
    homepage: displayUrl(record.homepage),
    logo_url: displayUrl(record.logo_url)
  }
});

export const ticketpayProductRow: Row<TicketpayProduct> = (record, pseudonyms) => ({
  ...base("products", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    shop_source_id: sourceId(record.shop_id),
    product_type: text(record.type),
    name_de: text(record.name_de),
    name_en: text(record.name_en),
    status: text(record.status),
    amount: decimal(record.amount),
    amount_cents: integer(record.amount_cents) ?? cents(record.amount),
    pos_amount: decimal(record.pos_amount),
    pos_amount_cents: integer(record.pos_amount_cents) ?? cents(record.pos_amount),
    customer_fees_cents: integer(record.customer_fees),
    webmaster_fees_cents: integer(record.webmaster_fees),
    vat_percentage: decimal(record.vat_percentage),
    article_group: jsonObject(record.article_group),
    article_variant: jsonObject(record.article_variant),
    sales_start: timestamp(record.sales_start),
    sales_end: timestamp(record.sales_end),
    valid_from: timestamp(record.valid_from),
    valid_until: timestamp(record.valid_until)
  }
});

export const ticketpayCampaignRow: Row<TicketpayCampaign> = (record, pseudonyms) => ({
  ...base("campaigns", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    name: text(record.name),
    name_de: text(record.name_de),
    name_en: text(record.name_en),
    description: text(record.description),
    campaign_link: displayUrl(record.campaign_link ?? record.link),
    clicks: integer(record.clicks ?? record.count_clicks),
    sales: integer(record.sales ?? record.count_sales),
    conversion_rate: decimal(record.conversion_rate),
    ...ticketpayCampaignAmounts(record)
  }
});

/**
 * Campaign revenue and average cart (audit H16). TicketPAY reports `revenue`,
 * `sum_sales` and `average_cart` in cents; the euro columns are derived by
 * dividing by 100, never by multiplying the cents again.
 */
export const ticketpayCampaignAmounts = (
  record: Pick<
    TicketpayCampaign,
    "revenue" | "revenue_cents" | "sum_sales" | "average_cart" | "average_cart_cents"
  >
): {
  revenue: string | null;
  revenue_cents: number | null;
  average_cart: string | null;
  average_cart_cents: number | null;
} => {
  const revenueCents =
    integer(record.revenue_cents) ?? wholeCents(record.sum_sales) ?? wholeCents(record.revenue);
  const averageCartCents = integer(record.average_cart_cents) ?? wholeCents(record.average_cart);
  return {
    revenue: euroFromCents(revenueCents),
    revenue_cents: revenueCents,
    average_cart: euroFromCents(averageCartCents),
    average_cart_cents: averageCartCents
  };
};

export const ticketpayOrderRow: Row<TicketpayOrder> = (record, pseudonyms) => ({
  ...base("shop_orders", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    shop_source_id: sourceId(record.shop_id),
    parent_order_source_id: sourceId(record.parent_id),
    status: text(record.status),
    paid: bool(record.paid),
    channel: text(record.channel),
    amount: decimal(record.amount),
    amount_cents: integer(record.amount_cents) ?? cents(record.amount),
    currency_code: text(record.currency),
    bill_number_hmac: pseudonyms.optional("bill-number", record.bill_number),
    payment_method_code: providerCode(record.payment_method),
    used_code_hmac: promoCodeHmac(record.used_code, pseudonyms),
    campaign_code: boundedText(record.campaign, CAMPAIGN_CODE_MAX_LENGTH),
    language_code: languageCode(record.language)
  }
});

/** Redeemed codes are compared case-insensitively: trimmed and upper-cased before hashing. */
export const promoCodeHmac = (value: unknown, pseudonyms: Pseudonymizer): string | null => {
  const code = text(value);
  return code === null ? null : pseudonyms.hmac("promo-code", code.toUpperCase());
};

export const ticketpayTicketRow: Row<TicketpayTicket> = (record, pseudonyms) => ({
  ...base("tickets", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    shop_source_id: sourceId(record.shop_id),
    order_source_id: sourceId(record.shop_order_id ?? record.order_id),
    product_source_id: sourceId(record.source_item_id ?? record.product_id ?? record.article_id),
    status: text(record.status),
    paid: bool(record.paid),
    checked_in: bool(record.checked_in),
    checked_out: bool(record.checked_out),
    checked_in_at: timestamp(record.checked_in_iso),
    checked_out_at: timestamp(record.checked_out_iso),
    valid_from: timestamp(record.valid_from),
    valid_until: timestamp(record.valid_until),
    ticket_type: text(record.ticket_type),
    source_item_type: text(record.source_item_type),
    amount: decimal(record.amount),
    amount_cents: integer(record.amount_cents) ?? cents(record.amount),
    price: decimal(record.price),
    price_cents: integer(record.price_cents) ?? cents(record.price),
    barcode_hmac: ticketpayBarcodeHmac(record, pseudonyms),
    // GET's `externalId` of a ticket pushed by TicketPAY is this ticket id.
    external_ticket_id_hmac: pseudonyms.hmac(
      "ticket-external-id",
      requireSourceId(record.id, "TicketPAY tickets")
    ),
    parent_ticket_source_id: sourceId(record.parent_id),
    channel: enumValue(record.channel),
    personalize: bool(record.personalize),
    personalize_status: enumValue(record.personalize_status),
    personalization_due: timestamp(record.personalization_due),
    ticket_name: text(record.ticket_name),
    original_price: decimal(record.original_price),
    original_price_cents: cents(record.original_price),
    ticket_fee: decimal(record.ticket_fee),
    // TicketPAY liefert ticket_fee bereits in Cent (490 = 4,90 Euro), nicht in Euro.
    ticket_fee_cents: wholeCents(record.ticket_fee),
    vat_percentage: decimal(record.vat_percentage)
  }
});

export const ticketpayTransactionRow: Row<TicketpayTransaction> = (record, pseudonyms) => ({
  ...base("transactions", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    shop_source_id: sourceId(record.shop_id),
    order_source_id: sourceId(record.shop_order_id),
    status: text(record.status),
    country: text(record.country),
    // `payment_handle` is the payment method code (e.g. `STDCC`); only
    // code-shaped values are kept, a free-form handle never reaches the store.
    payment_method_code: providerCode(record.payment_handle),
    payment_method_label:
      text(record.payment_handle_translated) ?? text(record.payment_handle_type),
    channel: text(record.channel),
    transaction_type: text(record.transaction_type),
    payout: bool(record.payout),
    payout_completed: bool(record.payout_done ?? record.payout_completed),
    amount: decimal(record.amount),
    amount_cents: integer(record.amount_cents) ?? cents(record.amount),
    currency_code: text(record.currency)
  }
});

export const ticketpayFeeRow: Row<TicketpayFee> = (record, pseudonyms) => ({
  ...base("fees", record, pseudonyms),
  columns: {
    event_source_id: sourceId(record.event_id),
    shop_source_id: sourceId(record.shop_id),
    order_source_id: sourceId(record.shop_order_id ?? record.order_id),
    status: text(record.status),
    fee_name: text(record.fee_name),
    fee_type: text(record.fee_type),
    amount: decimal(record.amount),
    amount_cents: integer(record.amount_cents) ?? cents(record.amount),
    rate: decimal(record.rate),
    quantity: decimal(record.quantity),
    volume_amount: decimal(record.volume_amount),
    volume_amount_cents: integer(record.volume_amount_cents) ?? cents(record.volume_amount),
    currency_code: text(record.currency),
    payout: bool(record.payout),
    payout_completed: bool(record.payout_done ?? record.payout_completed),
    percentage: bool(record.percentage)
  }
});

const cancelledResource = (type: string | null): string | null => {
  switch (type?.toLowerCase()) {
    case "ticket":
    case "tickets":
      return "tickets";
    case "order":
    case "shop_order":
    case "shoporder":
      return "shop_orders";
    default:
      return null;
  }
};

export const ticketpayCancellationRow: Row<TicketpayCancellation> = (record, pseudonyms) => {
  const type = text(record.cancellation_type) ?? text(record.type);
  return {
    ...base("cancellations", record, pseudonyms),
    columns: {
      event_source_id: sourceId(record.event_id),
      cancellation_type: type,
      action: text(record.action),
      related_source_id: sourceId(
        record.related_to ?? record.related_id ?? record.related_record_id
      ),
      related_resource: cancelledResource(type),
      cancelled_at: timestamp(record.cancelled_iso) ?? timestamp(record.created_iso)
    }
  };
};

export const ticketpayVoucherRow: Row<TicketpayVoucher> = (record, pseudonyms) => {
  const raw = record as TicketpayVoucher & {
    readonly saldo?: unknown;
    readonly refundable_amount?: unknown;
  };
  const balance = record.balance ?? raw.saldo;
  const refund = record.refund_amount ?? raw.refundable_amount;
  return {
    ...base("vouchers", record, pseudonyms),
    columns: {
      event_source_id: sourceId(record.event_id),
      shop_source_id: sourceId(record.shop_id),
      status: text(record.status),
      valid_from: timestamp(record.valid_from),
      valid_until: timestamp(record.valid_until),
      balance: decimal(balance),
      balance_cents: integer(record.balance_cents) ?? cents(balance),
      refund_amount: decimal(refund),
      refund_amount_cents: integer(record.refund_amount_cents) ?? cents(refund),
      currency_code: text(record.currency)
    }
  };
};

/** Visitor counters are a snapshot per event and observation day. */
export const ticketpayVisitorSnapshotRow = (
  record: TicketpayVisitorSnapshot,
  pseudonyms: Pseudonymizer,
  observedOn: string
): MirrorRow => {
  const eventId = requireSourceId(record.event_id, "TicketPAY visitor snapshot");
  const id = `${eventId}:${observedOn}`;
  return {
    ...base("shop_visitors", record, pseudonyms, id),
    columns: {
      event_source_id: eventId,
      shop_source_id: sourceId(record.shop_id),
      metric_date: observedOn,
      today: integer(record.today ?? record.visitors_today),
      yesterday: integer(record.yesterday ?? record.visitors_yesterday),
      last_7_days: integer(record.last_7_days ?? record.visitors_last_7_days),
      last_30_days: integer(record.last_30_days ?? record.visitors_last_30_days),
      last_90_days: integer(record.last_90_days ?? record.visitors_last_90_days),
      total: integer(record.total ?? record.visitors_total)
    }
  };
};

/** Bridge key of a TicketPAY ticket, shared with the GET loader's barcode HMAC. */
export const ticketpayBarcodeHmac = (
  record: TicketpayTicket,
  pseudonyms: Pseudonymizer
): string | null =>
  pseudonyms.optional(
    "ticket-barcode",
    record.barcode_value ?? record.qrcode_value ?? record.ticketnumber ?? record.barcode
  );

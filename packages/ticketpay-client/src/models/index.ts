import {
  isWithSchema,
  parseWithSchema,
  type Page,
  createCursor
} from "@openbeatz/integration-core";
import { z } from "zod";

export const TICKETPAY_DEFAULT_PAGE_SIZE = 100;

/**
 * TicketPAY reports at most this `total` and refuses offset pages beyond its
 * export limit (HTTP 502). A page reporting this total is truncated, so a
 * complete export must be split into smaller `created_iso` time windows.
 */
export const TICKETPAY_TOTAL_CAP = 10_000;

export const ticketpayRecordSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    created_iso: z.string().datetime({ offset: true }).optional(),
    updated_iso: z.string().datetime({ offset: true }).optional(),
    event_id: z.union([z.string(), z.number()]).optional(),
    shop_id: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional()
  })
  .passthrough();

/** A forward-compatible TicketPAY export record. */
export type TicketpayRecord = z.infer<typeof ticketpayRecordSchema>;
export const parseTicketpayRecord = (input: unknown): TicketpayRecord =>
  parseWithSchema(ticketpayRecordSchema, input, "TicketPAY record");
export const isTicketpayRecord = isWithSchema<TicketpayRecord>(ticketpayRecordSchema);

/** Group or variant details embedded in the TicketPAY product export. */
export const ticketpayArticleMetadataSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    name_de: z.string().nullable().optional(),
    name_en: z.string().nullable().optional(),
    priority: z.number().optional(),
    slug: z.string().optional()
  })
  .passthrough();
export type TicketpayArticleMetadata = z.infer<typeof ticketpayArticleMetadataSchema>;
export const parseTicketpayArticleMetadata = (input: unknown): TicketpayArticleMetadata =>
  parseWithSchema(ticketpayArticleMetadataSchema, input, "TicketPAY article metadata");
export const isTicketpayArticleMetadata = isWithSchema<TicketpayArticleMetadata>(
  ticketpayArticleMetadataSchema
);

/**
 * TicketPAY has returned article metadata as an object. Some export variants
 * document the same value as JSON text, so the record boundary tolerates that
 * representation without turning it into an analytics payload automatically.
 */
export const ticketpayArticleMetadataValueSchema = z.union([
  ticketpayArticleMetadataSchema,
  z.string().trim().min(1)
]);
export type TicketpayArticleMetadataValue = z.infer<typeof ticketpayArticleMetadataValueSchema>;
export const parseTicketpayArticleMetadataValue = (input: unknown): TicketpayArticleMetadataValue =>
  parseWithSchema(ticketpayArticleMetadataValueSchema, input, "TicketPAY article metadata value");
export const isTicketpayArticleMetadataValue = isWithSchema<TicketpayArticleMetadataValue>(
  ticketpayArticleMetadataValueSchema
);

export const ticketpayProductSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  type: z.string().optional(),
  name_de: z.string().optional(),
  name_en: z.string().nullable().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amount_cents: z.number().int().optional(),
  pos_amount: z.union([z.string(), z.number()]).optional(),
  pos_amount_cents: z.number().int().optional(),
  customer_fees: z.number().int().optional(),
  webmaster_fees: z.number().int().optional(),
  vat_percentage: z.number().optional(),
  article_group: ticketpayArticleMetadataValueSchema.nullable().optional(),
  article_variant: ticketpayArticleMetadataValueSchema.nullable().optional(),
  sales_start: z.string().datetime({ offset: true }).optional(),
  sales_end: z.string().datetime({ offset: true }).optional(),
  valid_from: z.string().datetime({ offset: true }).optional(),
  valid_until: z.string().datetime({ offset: true }).optional()
});
export type TicketpayProduct = z.infer<typeof ticketpayProductSchema>;
export const parseTicketpayProduct = (input: unknown): TicketpayProduct =>
  parseWithSchema(ticketpayProductSchema, input, "TicketPAY product");
export const isTicketpayProduct = isWithSchema<TicketpayProduct>(ticketpayProductSchema);

export const ticketpayEventSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  name_de: z.string().optional(),
  name_en: z.string().nullable().optional(),
  start_time: z.string().datetime({ offset: true }).optional(),
  end_time: z.string().datetime({ offset: true }).optional(),
  location_name: z.string().nullable().optional(),
  location_address: z.string().nullable().optional(),
  homepage: z.string().nullable().optional(),
  logo_url: z.string().nullable().optional()
});
export type TicketpayEvent = z.infer<typeof ticketpayEventSchema>;
export const parseTicketpayEvent = (input: unknown): TicketpayEvent =>
  parseWithSchema(ticketpayEventSchema, input, "TicketPAY event");
export const isTicketpayEvent = isWithSchema<TicketpayEvent>(ticketpayEventSchema);

export const ticketpayOrderSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  /** Customer e-mail as documented (`mail`); never validated as an address, only carried. */
  mail: z.string().nullable().optional(),
  /** Legacy alias some integrations used; TicketPAY documents `mail`. */
  email: z.string().nullable().optional(),
  paid: z.boolean().optional(),
  /** SSO subject; `null` for guest checkouts, which is the common case. */
  sso_user_id: z.string().nullable().optional(),
  /**
   * Payment method code of the order, e.g. `STDCC`, `KLPL`, `KLPN`, `TPEOB`,
   * `KLPOT`, `TPCCVC`, `TPCCMC`, `TPESU`, `TPCCLY`, `TPEVK`, `IPID`. Set for
   * every paid order; the only payment source for events without transactions.
   */
  payment_method: z.string().nullable().optional(),
  /** Invoice number. Sensitive: store only as an HMAC. */
  bill_number: z.string().nullable().optional(),
  /** Parent order of an add-on, personalization or resale payment order. */
  parent_id: z.union([z.string(), z.number()]).nullable().optional(),
  /** `shop`, `manager`, `addon`, `personalization_payment` or `resale_payment`. */
  channel: z.string().nullable().optional(),
  /** Redeemed promotion or voucher code. Sensitive: store only as an HMAC. */
  used_code: z.string().nullable().optional(),
  /** Campaign the order was attributed to (campaign id or campaign key). */
  campaign: z.union([z.string(), z.number()]).nullable().optional(),
  /** Checkout language, an ISO 639-1 code such as `de` or `en`. */
  language: z.string().nullable().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amount_cents: z.number().int().optional(),
  currency: z.string().nullable().optional()
});
export type TicketpayOrder = z.infer<typeof ticketpayOrderSchema>;
export const parseTicketpayOrder = (input: unknown): TicketpayOrder =>
  parseWithSchema(ticketpayOrderSchema, input, "TicketPAY order");
export const isTicketpayOrder = isWithSchema<TicketpayOrder>(ticketpayOrderSchema);

export const ticketpayTransactionSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  shop_order_id: z.union([z.string(), z.number()]).optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amount_cents: z.number().int().optional(),
  currency: z.string().optional(),
  /** Payment method code, the same code family as `order.payment_method`. */
  payment_handle: z.string().nullable().optional(),
  /** Documented human-readable payment method, e.g. "Paypal". */
  payment_handle_translated: z.string().nullable().optional(),
  /** Legacy name; TicketPAY documents `payment_handle_translated`. */
  payment_handle_type: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  channel: z.string().nullable().optional(),
  transaction_type: z.string().nullable().optional(),
  payout: z.boolean().optional(),
  /** Documented payout completion flag. */
  payout_done: z.boolean().optional(),
  /** Legacy name; TicketPAY documents `payout_done`. */
  payout_completed: z.boolean().optional(),
  country: z.string().nullable().optional()
});
export type TicketpayTransaction = z.infer<typeof ticketpayTransactionSchema>;
export const parseTicketpayTransaction = (input: unknown): TicketpayTransaction =>
  parseWithSchema(ticketpayTransactionSchema, input, "TicketPAY transaction");
export const isTicketpayTransaction = isWithSchema<TicketpayTransaction>(
  ticketpayTransactionSchema
);

const ticketpaySourceIdSchema = z.union([z.string().trim().min(1), z.number().int()]);
const ticketpayDecimalSchema = z.union([z.number().finite(), z.string().trim().min(1)]);
const ticketpayNullableTextSchema = z.string().nullable().optional();
const ticketpayNullableDateTimeSchema = z.string().datetime({ offset: true }).nullable().optional();

/** Concrete, forward-compatible contract for the shops export. */
export const ticketpayShopSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  name: ticketpayNullableTextSchema,
  name_de: ticketpayNullableTextSchema,
  name_en: ticketpayNullableTextSchema,
  /** Localized title; the live export returns an object such as `{ de: "…" }`. */
  title: z
    .union([z.string(), z.record(z.string(), z.string().nullable())])
    .nullable()
    .optional(),
  city: ticketpayNullableTextSchema,
  country: ticketpayNullableTextSchema,
  country_code: ticketpayNullableTextSchema,
  postal_code: ticketpayNullableTextSchema,
  zip: ticketpayNullableTextSchema
});
export type TicketpayShop = z.infer<typeof ticketpayShopSchema>;
export const parseTicketpayShop = (input: unknown): TicketpayShop =>
  parseWithSchema(ticketpayShopSchema, input, "TicketPAY shop");
export const isTicketpayShop = isWithSchema<TicketpayShop>(ticketpayShopSchema);

/** Concrete, forward-compatible contract for the campaigns export. */
export const ticketpayCampaignSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  event_id: ticketpaySourceIdSchema.optional(),
  name: ticketpayNullableTextSchema,
  name_de: ticketpayNullableTextSchema,
  name_en: ticketpayNullableTextSchema,
  description: ticketpayNullableTextSchema,
  campaign_link: ticketpayNullableTextSchema,
  link: ticketpayNullableTextSchema,
  clicks: z.number().int().nonnegative().nullish(),
  sales: z.number().int().nonnegative().nullish(),
  /** Documented live counters; older events report `null` when a campaign had no visits. */
  count_clicks: z.number().int().nonnegative().nullish(),
  count_sales: z.number().int().nonnegative().nullish(),
  sum_sales: ticketpayDecimalSchema.nullish(),
  conversion: ticketpayDecimalSchema.nullish(),
  conversion_rate: ticketpayDecimalSchema.nullish(),
  average_cart: ticketpayDecimalSchema.nullish(),
  average_cart_cents: z.number().int().nullish(),
  /**
   * Campaign revenue and average cart. TicketPAY reports both in **cents**
   * although the names suggest euros (`sum_sales` likewise); consumers must
   * not multiply them by 100 again.
   */
  revenue: ticketpayDecimalSchema.nullish(),
  revenue_cents: z.number().int().nullish()
});
export type TicketpayCampaign = z.infer<typeof ticketpayCampaignSchema>;
export const parseTicketpayCampaign = (input: unknown): TicketpayCampaign =>
  parseWithSchema(ticketpayCampaignSchema, input, "TicketPAY campaign");
export const isTicketpayCampaign = isWithSchema<TicketpayCampaign>(ticketpayCampaignSchema);

/** A timestamped metric view embedded in or returned alongside a campaign record. */
export const ticketpayCampaignMetricSchema = ticketpayCampaignSchema.extend({
  observed_iso: ticketpayNullableDateTimeSchema,
  measured_iso: ticketpayNullableDateTimeSchema
});
export type TicketpayCampaignMetric = z.infer<typeof ticketpayCampaignMetricSchema>;
export const parseTicketpayCampaignMetric = (input: unknown): TicketpayCampaignMetric =>
  parseWithSchema(ticketpayCampaignMetricSchema, input, "TicketPAY campaign metric");
export const isTicketpayCampaignMetric = isWithSchema<TicketpayCampaignMetric>(
  ticketpayCampaignMetricSchema
);

/** Concrete, forward-compatible contract for ticket exports. */
export const ticketpayTicketSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  shop_order_id: ticketpaySourceIdSchema.optional(),
  order_id: ticketpaySourceIdSchema.optional(),
  /** The sold product: `source_item_id` with `source_item_type` (e.g. `EventTicket`). */
  source_item_id: ticketpaySourceIdSchema.nullable().optional(),
  source_item_type: z.string().nullable().optional(),
  ticket_name: z.string().nullable().optional(),
  /**
   * Predecessor ticket of a re-personalized or resold ticket. The successor
   * hangs on the original order with price 0; the paying order is the
   * `personalization_payment` or `resale_payment` order.
   */
  parent_id: ticketpaySourceIdSchema.nullable().optional(),
  /** Sales channel of the ticket (same values as the order channel). */
  channel: ticketpayNullableTextSchema,
  /** Whether the ticket must be personalized. */
  personalize: z.boolean().nullable().optional(),
  /** `closed`, `auto_closed`, `open` or `not_necessary`. */
  personalize_status: ticketpayNullableTextSchema,
  /** Deadline for the personalization. */
  personalization_due: ticketpayNullableTextSchema,
  product_id: ticketpaySourceIdSchema.optional(),
  article_id: ticketpaySourceIdSchema.optional(),
  paid: z.boolean().optional(),
  checked_in: z.boolean().optional(),
  checked_out: z.boolean().optional(),
  checked_in_iso: ticketpayNullableDateTimeSchema,
  checked_out_iso: ticketpayNullableDateTimeSchema,
  valid_from: ticketpayNullableDateTimeSchema,
  valid_until: ticketpayNullableDateTimeSchema,
  ticket_type: ticketpayNullableTextSchema,
  type: ticketpayNullableTextSchema,
  /**
   * Admission barcode (`barcode_value`, identical to `qrcode_value` and
   * `ticketnumber` in the live export). It equals `barcode` of the GET ticket
   * pushed by TicketPAY, whose `externalId` is this ticket's `id`. Sensitive:
   * HMAC it before persisting and never log or display it.
   */
  barcode_value: ticketpayNullableTextSchema,
  qrcode_value: ticketpayNullableTextSchema,
  ticketnumber: ticketpayNullableTextSchema,
  /** Legacy field name; TicketPAY documents `barcode_value`. */
  barcode: ticketpayNullableTextSchema,
  /** List price of the product before discounts, in euros. */
  original_price: ticketpayDecimalSchema.nullable().optional(),
  /** Customer ticket fee charged on top of `price`, in euros. */
  ticket_fee: ticketpayDecimalSchema.nullable().optional(),
  vat_percentage: ticketpayDecimalSchema.nullable().optional(),
  amount: ticketpayDecimalSchema.optional(),
  amount_cents: z.number().int().optional(),
  price: ticketpayDecimalSchema.optional(),
  price_cents: z.number().int().optional()
});
export type TicketpayTicket = z.infer<typeof ticketpayTicketSchema>;
export const parseTicketpayTicket = (input: unknown): TicketpayTicket =>
  parseWithSchema(ticketpayTicketSchema, input, "TicketPAY ticket");
export const isTicketpayTicket = isWithSchema<TicketpayTicket>(ticketpayTicketSchema);

/** Concrete, forward-compatible contract for cancellations. */
export const ticketpayCancellationSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  /** Documented id of the cancelled record. */
  related_to: ticketpaySourceIdSchema.optional(),
  used_by_type: ticketpayNullableTextSchema,
  related_id: ticketpaySourceIdSchema.optional(),
  related_record_id: ticketpaySourceIdSchema.optional(),
  cancellation_type: ticketpayNullableTextSchema,
  type: ticketpayNullableTextSchema,
  action: ticketpayNullableTextSchema,
  cancelled_iso: ticketpayNullableDateTimeSchema
});
export type TicketpayCancellation = z.infer<typeof ticketpayCancellationSchema>;
export const parseTicketpayCancellation = (input: unknown): TicketpayCancellation =>
  parseWithSchema(ticketpayCancellationSchema, input, "TicketPAY cancellation");
export const isTicketpayCancellation = isWithSchema<TicketpayCancellation>(
  ticketpayCancellationSchema
);

/** Concrete, forward-compatible contract for event-scoped visitor snapshots. */
export const ticketpayVisitorSnapshotSchema = ticketpayRecordSchema.extend({
  event_id: ticketpaySourceIdSchema.optional(),
  shop_id: ticketpaySourceIdSchema.optional(),
  today: z.number().int().nonnegative().optional(),
  yesterday: z.number().int().nonnegative().optional(),
  last_7_days: z.number().int().nonnegative().optional(),
  last_30_days: z.number().int().nonnegative().optional(),
  last_90_days: z.number().int().nonnegative().optional(),
  total: z.number().int().nonnegative().optional(),
  visitors_today: z.number().int().nonnegative().optional(),
  visitors_yesterday: z.number().int().nonnegative().optional(),
  visitors_last_7_days: z.number().int().nonnegative().optional(),
  visitors_last_30_days: z.number().int().nonnegative().optional(),
  visitors_last_90_days: z.number().int().nonnegative().optional(),
  visitors_total: z.number().int().nonnegative().optional()
});
export type TicketpayVisitorSnapshot = z.infer<typeof ticketpayVisitorSnapshotSchema>;
export const parseTicketpayVisitorSnapshot = (input: unknown): TicketpayVisitorSnapshot =>
  parseWithSchema(ticketpayVisitorSnapshotSchema, input, "TicketPAY visitor snapshot");
export const isTicketpayVisitorSnapshot = isWithSchema<TicketpayVisitorSnapshot>(
  ticketpayVisitorSnapshotSchema
);

/** Concrete, forward-compatible contract for vouchers; analytics persists only aggregates. */
export const ticketpayVoucherSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema.optional(),
  event_id: ticketpaySourceIdSchema.optional(),
  shop_id: ticketpaySourceIdSchema.optional(),
  valid_from: ticketpayNullableDateTimeSchema,
  valid_until: ticketpayNullableDateTimeSchema,
  balance: ticketpayDecimalSchema.optional(),
  balance_cents: z.number().int().optional(),
  refund_amount: ticketpayDecimalSchema.optional(),
  refund_amount_cents: z.number().int().optional(),
  currency: ticketpayNullableTextSchema
});
export type TicketpayVoucher = z.infer<typeof ticketpayVoucherSchema>;
export const parseTicketpayVoucher = (input: unknown): TicketpayVoucher =>
  parseWithSchema(ticketpayVoucherSchema, input, "TicketPAY voucher");
export const isTicketpayVoucher = isWithSchema<TicketpayVoucher>(ticketpayVoucherSchema);

/** Concrete, forward-compatible contract for paid donations. */
export const ticketpayDonationSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  shop_order_id: ticketpaySourceIdSchema.optional(),
  order_id: ticketpaySourceIdSchema.optional(),
  amount: ticketpayDecimalSchema.optional(),
  amount_cents: z.number().int().optional(),
  currency: ticketpayNullableTextSchema
});
export type TicketpayDonation = z.infer<typeof ticketpayDonationSchema>;
export const parseTicketpayDonation = (input: unknown): TicketpayDonation =>
  parseWithSchema(ticketpayDonationSchema, input, "TicketPAY donation");
export const isTicketpayDonation = isWithSchema<TicketpayDonation>(ticketpayDonationSchema);

/** Concrete, forward-compatible contract for fee exports. */
export const ticketpayFeeSchema = ticketpayRecordSchema.extend({
  id: ticketpaySourceIdSchema,
  /** `null` for fees that are not tied to an order. */
  shop_order_id: ticketpaySourceIdSchema.nullable().optional(),
  order_id: ticketpaySourceIdSchema.optional(),
  fee_name: ticketpayNullableTextSchema,
  fee_type: ticketpayNullableTextSchema,
  amount: ticketpayDecimalSchema.optional(),
  amount_cents: z.number().int().optional(),
  rate: ticketpayDecimalSchema.optional(),
  quantity: ticketpayDecimalSchema.optional(),
  volume_amount: ticketpayDecimalSchema.optional(),
  volume_amount_cents: z.number().int().optional(),
  currency: ticketpayNullableTextSchema,
  payout: z.boolean().optional(),
  payout_done: z.boolean().optional(),
  payout_completed: z.boolean().optional(),
  percentage: z.boolean().optional()
});
export type TicketpayFee = z.infer<typeof ticketpayFeeSchema>;
export const parseTicketpayFee = (input: unknown): TicketpayFee =>
  parseWithSchema(ticketpayFeeSchema, input, "TicketPAY fee");
export const isTicketpayFee = isWithSchema<TicketpayFee>(ticketpayFeeSchema);

/**
 * These resources returned no inspectable row. They are configuration contracts
 * rather than record schemas, deliberately preventing an accidental importer.
 */
export const ticketpayDisabledResourceContractSchema = z
  .object({
    resource: z.enum(["sold_articles", "employees"]),
    enabled: z.literal(false),
    reason: z.literal("unverified_source_contract")
  })
  .strict();
export type TicketpayDisabledResourceContract = z.infer<
  typeof ticketpayDisabledResourceContractSchema
>;
export const parseTicketpayDisabledResourceContract = (
  input: unknown
): TicketpayDisabledResourceContract =>
  parseWithSchema(
    ticketpayDisabledResourceContractSchema,
    input,
    "TicketPAY disabled resource contract"
  );
export const isTicketpayDisabledResourceContract = isWithSchema<TicketpayDisabledResourceContract>(
  ticketpayDisabledResourceContractSchema
);
export const ticketpaySoldArticlesDisabledContract: TicketpayDisabledResourceContract = {
  resource: "sold_articles",
  enabled: false,
  reason: "unverified_source_contract"
};
export const ticketpayEmployeesDisabledContract: TicketpayDisabledResourceContract = {
  resource: "employees",
  enabled: false,
  reason: "unverified_source_contract"
};

export interface TicketpayPageRequest {
  /** One-based TicketPAY page number. Omit to request the first page. */
  readonly page?: number;
  readonly perPage?: number;
}
export const ticketpayPageRequestSchema = z.object({
  page: z.number().int().positive().optional(),
  perPage: z.number().int().positive().max(500).optional()
});
export const parseTicketpayPageRequest = (input: unknown): TicketpayPageRequest =>
  parseWithSchema(
    ticketpayPageRequestSchema,
    input,
    "TicketPAY page request"
  ) as TicketpayPageRequest;
export const isTicketpayPageRequest = isWithSchema<TicketpayPageRequest>(
  ticketpayPageRequestSchema as z.ZodType<TicketpayPageRequest>
);

export interface TicketpayExportFilter extends TicketpayPageRequest {
  readonly from?: string;
  readonly to?: string;
  readonly filterBy?: "updated_iso" | "created_iso";
  readonly timePeriod?: string;
  readonly timeRange?: string;
  readonly id?: string | number;
  readonly shopId?: string | number;
  readonly eventId?: string | number;
  readonly status?: string;
}
export const ticketpayExportFilterSchema = ticketpayPageRequestSchema.extend({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  filterBy: z.enum(["updated_iso", "created_iso"]).optional(),
  timePeriod: z.string().min(1).optional(),
  timeRange: z.string().min(1).optional(),
  id: z.union([z.string(), z.number()]).optional(),
  shopId: z.union([z.string(), z.number()]).optional(),
  eventId: z.union([z.string(), z.number()]).optional(),
  status: z.string().min(1).optional()
});
export const parseTicketpayExportFilter = (input: unknown): TicketpayExportFilter =>
  parseWithSchema(
    ticketpayExportFilterSchema,
    input,
    "TicketPAY export filter"
  ) as TicketpayExportFilter;
export const isTicketpayExportFilter = isWithSchema<TicketpayExportFilter>(
  ticketpayExportFilterSchema as z.ZodType<TicketpayExportFilter>
);

export interface TicketpayOrderFilter extends TicketpayExportFilter {
  readonly email?: string;
  readonly ssoUserId?: string;
}
export const ticketpayOrderFilterSchema = ticketpayExportFilterSchema.extend({
  email: z.string().email().optional(),
  ssoUserId: z.string().min(1).optional()
});
export const parseTicketpayOrderFilter = (input: unknown): TicketpayOrderFilter =>
  parseWithSchema(
    ticketpayOrderFilterSchema,
    input,
    "TicketPAY order filter"
  ) as TicketpayOrderFilter;
export const isTicketpayOrderFilter = isWithSchema<TicketpayOrderFilter>(
  ticketpayOrderFilterSchema as z.ZodType<TicketpayOrderFilter>
);

export interface TicketpayTransactionFilter extends TicketpayExportFilter {
  readonly shopOrderId?: string | number;
}
export const ticketpayTransactionFilterSchema = ticketpayExportFilterSchema.extend({
  shopOrderId: z.union([z.string(), z.number()]).optional()
});
export const parseTicketpayTransactionFilter = (input: unknown): TicketpayTransactionFilter =>
  parseWithSchema(
    ticketpayTransactionFilterSchema,
    input,
    "TicketPAY transaction filter"
  ) as TicketpayTransactionFilter;
export const isTicketpayTransactionFilter = isWithSchema<TicketpayTransactionFilter>(
  ticketpayTransactionFilterSchema as z.ZodType<TicketpayTransactionFilter>
);

/** Accepts every documented export filter, including the order and transaction extensions. */
export const ticketpayAnyExportFilterSchema = ticketpayExportFilterSchema.extend({
  email: z.string().email().optional(),
  ssoUserId: z.string().min(1).optional(),
  shopOrderId: z.union([z.string(), z.number()]).optional()
});

/**
 * Internal high-risk lookup boundary used only by the server-side analytics
 * live proxy. It deliberately names fixed exports instead of accepting a URL
 * or arbitrary query object from an API caller.
 */
export const ticketpayLiveDetailResourceSchema = z.enum([
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "vouchers",
  "donations",
  "fees"
]);
export type TicketpayLiveDetailResource = z.infer<typeof ticketpayLiveDetailResourceSchema>;
export const parseTicketpayLiveDetailResource = (input: unknown): TicketpayLiveDetailResource =>
  parseWithSchema(ticketpayLiveDetailResourceSchema, input, "TicketPAY live detail resource");
export const isTicketpayLiveDetailResource = isWithSchema<TicketpayLiveDetailResource>(
  ticketpayLiveDetailResourceSchema
);

export const ticketpayLiveDetailRequestSchema = z
  .object({
    resource: ticketpayLiveDetailResourceSchema,
    sourceId: z.string().trim().min(1).max(500),
    eventId: z.string().trim().min(1).max(500)
  })
  .strict();
export type TicketpayLiveDetailRequest = z.infer<typeof ticketpayLiveDetailRequestSchema>;
export const parseTicketpayLiveDetailRequest = (input: unknown): TicketpayLiveDetailRequest =>
  parseWithSchema(ticketpayLiveDetailRequestSchema, input, "TicketPAY live detail request");
export const isTicketpayLiveDetailRequest = isWithSchema<TicketpayLiveDetailRequest>(
  ticketpayLiveDetailRequestSchema
);

export interface TicketpayPage<T> extends Page<T> {
  readonly total: number;
  readonly page: number;
  readonly size: number;
  /** True when `total` hit the provider cap; the real count is unknown and larger. */
  readonly capped?: boolean;
  readonly nextPage?: number;
}

export const createTicketpayPageSchema = <T extends z.ZodType>(itemSchema: T) =>
  z.object({
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    size: z.number().int().nonnegative(),
    data: z.array(itemSchema)
  });

export const toTicketpayPage = <T>(
  payload: {
    readonly total: number;
    readonly page: number;
    readonly size: number;
    readonly data: T[];
  },
  requestedPageSize: number
): TicketpayPage<T> => {
  const nextPage =
    payload.data.length > 0 && payload.page * requestedPageSize < payload.total
      ? payload.page + 1
      : undefined;
  return {
    items: payload.data,
    total: payload.total,
    page: payload.page,
    size: payload.size,
    capped: payload.total >= TICKETPAY_TOTAL_CAP,
    ...(nextPage === undefined ? {} : { nextPage, nextCursor: createCursor(String(nextPage)) })
  };
};

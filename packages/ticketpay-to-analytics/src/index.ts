import { createHmac } from "node:crypto";

import { z } from "zod";

import type {
  TicketpayCampaign,
  TicketpayCampaignMetric,
  TicketpayCancellation,
  TicketpayDonation,
  TicketpayEvent,
  TicketpayFee,
  TicketpayOrder,
  TicketpayProduct,
  TicketpayRecord,
  TicketpayShop,
  TicketpayTicket,
  TicketpayTransaction,
  TicketpayVisitorSnapshot,
  TicketpayVoucher
} from "@openbeatz/ticketpay-client";

const ticketpaySourceIdSchema = z.string().trim().min(1).max(500);
const ticketpayIsoDateTimeSchema = z.string().datetime({ offset: true });
const ticketpayDecimalStringSchema = z.string().trim().min(1).max(100);

const ticketpayProjectionCommonSchema = z.object({
  tenantKey: z.string().trim().min(1).max(200),
  sourceSystem: z.literal("ticketpay"),
  sourceCreatedAt: ticketpayIsoDateTimeSchema.optional(),
  sourceUpdatedAt: ticketpayIsoDateTimeSchema.optional(),
  observedAt: ticketpayIsoDateTimeSchema,
  mappingVersion: z.string().trim().min(1).max(100)
});

export const ticketpayShopProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("shop"),
    sourceId: ticketpaySourceIdSchema,
    name: z.string().trim().min(1).max(1_000).optional(),
    nameDe: z.string().trim().min(1).max(1_000).optional(),
    nameEn: z.string().trim().min(1).max(1_000).optional(),
    title: z.string().trim().min(1).max(1_000).optional(),
    city: z.string().trim().min(1).max(500).optional(),
    country: z.string().trim().min(1).max(100).optional(),
    countryCode: z.string().trim().min(1).max(32).optional(),
    postalCode: z.string().trim().min(1).max(32).optional()
  })
  .strict();
export type TicketpayShopProjection = z.infer<typeof ticketpayShopProjectionSchema>;

export const ticketpayEventProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("event"),
    sourceId: ticketpaySourceIdSchema,
    shopSourceId: ticketpaySourceIdSchema.optional(),
    nameDe: z.string().trim().min(1).max(1_000).optional(),
    nameEn: z.string().trim().min(1).max(1_000).optional(),
    status: z.string().trim().min(1).max(100).optional(),
    startsAt: ticketpayIsoDateTimeSchema.optional(),
    endsAt: ticketpayIsoDateTimeSchema.optional(),
    locationName: z.string().trim().min(1).max(1_000).optional(),
    locationAddress: z.string().trim().min(1).max(2_000).optional(),
    homepage: z.string().url().optional(),
    logoUrl: z.string().url().optional()
  })
  .strict();
export type TicketpayEventProjection = z.infer<typeof ticketpayEventProjectionSchema>;

export const ticketpayProductProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("product"),
    sourceId: ticketpaySourceIdSchema,
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    nameDe: z.string().trim().min(1).max(1_000).optional(),
    nameEn: z.string().trim().min(1).max(1_000).optional(),
    productType: z.string().trim().min(1).max(100).optional(),
    status: z.string().trim().min(1).max(100).optional(),
    articleGroupSourceId: ticketpaySourceIdSchema.optional(),
    articleGroupNameDe: z.string().trim().min(1).max(1_000).optional(),
    articleGroupNameEn: z.string().trim().min(1).max(1_000).optional(),
    articleVariantSourceId: ticketpaySourceIdSchema.optional(),
    articleVariantNameDe: z.string().trim().min(1).max(1_000).optional(),
    articleVariantNameEn: z.string().trim().min(1).max(1_000).optional(),
    listedAmountCents: z.number().int().optional(),
    posAmountCents: z.number().int().optional(),
    customerFeesCents: z.number().int().optional(),
    webmasterFeesCents: z.number().int().optional(),
    vatPercentage: z.number().finite().optional(),
    salesStart: ticketpayIsoDateTimeSchema.optional(),
    salesEnd: ticketpayIsoDateTimeSchema.optional(),
    validFrom: ticketpayIsoDateTimeSchema.optional(),
    validUntil: ticketpayIsoDateTimeSchema.optional()
  })
  .strict();
export type TicketpayProductProjection = z.infer<typeof ticketpayProductProjectionSchema>;

export const ticketpayCampaignProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("campaign"),
    sourceId: ticketpaySourceIdSchema,
    eventSourceId: ticketpaySourceIdSchema.optional(),
    name: z.string().trim().min(1).max(1_000).optional(),
    nameDe: z.string().trim().min(1).max(1_000).optional(),
    nameEn: z.string().trim().min(1).max(1_000).optional(),
    campaignLink: z.string().url().optional()
  })
  .strict();
export type TicketpayCampaignProjection = z.infer<typeof ticketpayCampaignProjectionSchema>;

export const ticketpayCampaignMetricProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("campaign_metric_snapshot"),
    campaignSourceId: ticketpaySourceIdSchema,
    eventSourceId: ticketpaySourceIdSchema.optional(),
    clicks: z.number().int().nonnegative().optional(),
    sales: z.number().int().nonnegative().optional(),
    conversion: ticketpayDecimalStringSchema.optional(),
    conversionRate: ticketpayDecimalStringSchema.optional(),
    averageCart: ticketpayDecimalStringSchema.optional(),
    averageCartCents: z.number().int().optional(),
    revenue: ticketpayDecimalStringSchema.optional(),
    revenueCents: z.number().int().optional()
  })
  .strict();
export type TicketpayCampaignMetricProjection = z.infer<
  typeof ticketpayCampaignMetricProjectionSchema
>;

export const ticketpayOrderProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("order"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    status: z.string().trim().min(1).max(100).optional(),
    paid: z.boolean().optional(),
    channel: z.string().trim().min(1).max(100).optional(),
    amountCents: z.number().int().optional(),
    sourceAmount: ticketpayDecimalStringSchema.optional(),
    currency: z.string().trim().min(1).max(32).optional()
  })
  .strict();
export type TicketpayOrderProjection = z.infer<typeof ticketpayOrderProjectionSchema>;

export const ticketpayTransactionProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("transaction"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    orderHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    status: z.string().trim().min(1).max(100).optional(),
    sourceAmount: ticketpayDecimalStringSchema.optional(),
    amountCents: z.number().int().optional(),
    currency: z.string().trim().min(1).max(32).optional(),
    paymentHandleCategory: z.string().trim().min(1).max(100).optional(),
    channel: z.string().trim().min(1).max(100).optional(),
    transactionType: z.string().trim().min(1).max(100).optional(),
    payout: z.boolean().optional(),
    payoutCompleted: z.boolean().optional(),
    country: z.string().trim().min(1).max(100).optional()
  })
  .strict();
export type TicketpayTransactionProjection = z.infer<typeof ticketpayTransactionProjectionSchema>;

export const ticketpayTicketProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("ticket"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    orderHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    productSourceId: ticketpaySourceIdSchema.optional(),
    status: z.string().trim().min(1).max(100).optional(),
    paid: z.boolean().optional(),
    checkedIn: z.boolean().optional(),
    checkedOut: z.boolean().optional(),
    checkedInAt: ticketpayIsoDateTimeSchema.optional(),
    checkedOutAt: ticketpayIsoDateTimeSchema.optional(),
    validFrom: ticketpayIsoDateTimeSchema.optional(),
    validUntil: ticketpayIsoDateTimeSchema.optional(),
    ticketType: z.string().trim().min(1).max(100).optional(),
    sourceItemType: z.string().trim().min(1).max(100).optional(),
    sourceAmount: ticketpayDecimalStringSchema.optional(),
    amountCents: z.number().int().optional(),
    priceCents: z.number().int().optional()
  })
  .strict();
export type TicketpayTicketProjection = z.infer<typeof ticketpayTicketProjectionSchema>;

export const ticketpayCancellationProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("cancellation"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    relatedSourceHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    cancellationType: z.string().trim().min(1).max(100).optional(),
    action: z.string().trim().min(1).max(100).optional()
  })
  .strict();
export type TicketpayCancellationProjection = z.infer<typeof ticketpayCancellationProjectionSchema>;

export const ticketpayVisitorSnapshotProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("visitor_snapshot"),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    today: z.number().int().nonnegative().optional(),
    yesterday: z.number().int().nonnegative().optional(),
    last7Days: z.number().int().nonnegative().optional(),
    last30Days: z.number().int().nonnegative().optional(),
    last90Days: z.number().int().nonnegative().optional(),
    total: z.number().int().nonnegative().optional()
  })
  .strict();
export type TicketpayVisitorSnapshotProjection = z.infer<
  typeof ticketpayVisitorSnapshotProjectionSchema
>;

export const ticketpayVoucherSnapshotProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("voucher_snapshot"),
    /** Present only when the provider supplied a stable voucher identifier. */
    sourceHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    status: z.string().trim().min(1).max(100).optional(),
    validFromDate: z.string().date().optional(),
    validUntilDate: z.string().date().optional(),
    count: z.number().int().positive(),
    balanceCents: z.number().int().optional(),
    refundAmountCents: z.number().int().optional(),
    currency: z.string().trim().min(1).max(32).optional()
  })
  .strict();
export type TicketpayVoucherSnapshotProjection = z.infer<
  typeof ticketpayVoucherSnapshotProjectionSchema
>;

export const ticketpayDonationProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("donation"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    orderHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    status: z.string().trim().min(1).max(100).optional(),
    sourceAmount: ticketpayDecimalStringSchema.optional(),
    amountCents: z.number().int().optional(),
    currency: z.string().trim().min(1).max(32).optional()
  })
  .strict();
export type TicketpayDonationProjection = z.infer<typeof ticketpayDonationProjectionSchema>;

export const ticketpayFeeProjectionSchema = ticketpayProjectionCommonSchema
  .extend({
    resource: z.literal("fee"),
    sourceHmac: z.string().regex(/^[a-f0-9]{64}$/),
    eventSourceId: ticketpaySourceIdSchema.optional(),
    shopSourceId: ticketpaySourceIdSchema.optional(),
    orderHmac: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    status: z.string().trim().min(1).max(100).optional(),
    feeName: z.string().trim().min(1).max(1_000).optional(),
    feeType: z.string().trim().min(1).max(100).optional(),
    sourceAmount: ticketpayDecimalStringSchema.optional(),
    amountCents: z.number().int().optional(),
    rate: ticketpayDecimalStringSchema.optional(),
    quantity: ticketpayDecimalStringSchema.optional(),
    volumeAmount: ticketpayDecimalStringSchema.optional(),
    volumeAmountCents: z.number().int().optional(),
    currency: z.string().trim().min(1).max(32).optional(),
    payout: z.boolean().optional(),
    payoutCompleted: z.boolean().optional()
  })
  .strict();
export type TicketpayFeeProjection = z.infer<typeof ticketpayFeeProjectionSchema>;

export const ticketpayAnalyticsProjectionSchema = z.discriminatedUnion("resource", [
  ticketpayShopProjectionSchema,
  ticketpayEventProjectionSchema,
  ticketpayProductProjectionSchema,
  ticketpayCampaignProjectionSchema,
  ticketpayCampaignMetricProjectionSchema,
  ticketpayOrderProjectionSchema,
  ticketpayTransactionProjectionSchema,
  ticketpayTicketProjectionSchema,
  ticketpayCancellationProjectionSchema,
  ticketpayVisitorSnapshotProjectionSchema,
  ticketpayVoucherSnapshotProjectionSchema,
  ticketpayDonationProjectionSchema,
  ticketpayFeeProjectionSchema
]);
export type TicketpayAnalyticsProjection = z.infer<typeof ticketpayAnalyticsProjectionSchema>;

const parseSchema = <T>(schema: z.ZodType<T>, input: unknown, label: string): T => {
  const result = schema.safeParse(input);
  if (!result.success) throw new TypeError(`${label} failed validation`);
  return result.data;
};

const isSchema = <T>(schema: z.ZodType<T>, input: unknown): input is T =>
  schema.safeParse(input).success;

export const parseTicketpayShopProjection = (input: unknown): TicketpayShopProjection =>
  parseSchema(ticketpayShopProjectionSchema, input, "TicketPAY shop projection");
export const isTicketpayShopProjection = (input: unknown): input is TicketpayShopProjection =>
  isSchema(ticketpayShopProjectionSchema, input);
export const parseTicketpayEventProjection = (input: unknown): TicketpayEventProjection =>
  parseSchema(ticketpayEventProjectionSchema, input, "TicketPAY event projection");
export const isTicketpayEventProjection = (input: unknown): input is TicketpayEventProjection =>
  isSchema(ticketpayEventProjectionSchema, input);
export const parseTicketpayProductProjection = (input: unknown): TicketpayProductProjection =>
  parseSchema(ticketpayProductProjectionSchema, input, "TicketPAY product projection");
export const isTicketpayProductProjection = (input: unknown): input is TicketpayProductProjection =>
  isSchema(ticketpayProductProjectionSchema, input);
export const parseTicketpayCampaignProjection = (input: unknown): TicketpayCampaignProjection =>
  parseSchema(ticketpayCampaignProjectionSchema, input, "TicketPAY campaign projection");
export const isTicketpayCampaignProjection = (
  input: unknown
): input is TicketpayCampaignProjection => isSchema(ticketpayCampaignProjectionSchema, input);
export const parseTicketpayCampaignMetricProjection = (
  input: unknown
): TicketpayCampaignMetricProjection =>
  parseSchema(
    ticketpayCampaignMetricProjectionSchema,
    input,
    "TicketPAY campaign metric projection"
  );
export const isTicketpayCampaignMetricProjection = (
  input: unknown
): input is TicketpayCampaignMetricProjection =>
  isSchema(ticketpayCampaignMetricProjectionSchema, input);
export const parseTicketpayOrderProjection = (input: unknown): TicketpayOrderProjection =>
  parseSchema(ticketpayOrderProjectionSchema, input, "TicketPAY order projection");
export const isTicketpayOrderProjection = (input: unknown): input is TicketpayOrderProjection =>
  isSchema(ticketpayOrderProjectionSchema, input);
export const parseTicketpayTransactionProjection = (
  input: unknown
): TicketpayTransactionProjection =>
  parseSchema(ticketpayTransactionProjectionSchema, input, "TicketPAY transaction projection");
export const isTicketpayTransactionProjection = (
  input: unknown
): input is TicketpayTransactionProjection => isSchema(ticketpayTransactionProjectionSchema, input);
export const parseTicketpayTicketProjection = (input: unknown): TicketpayTicketProjection =>
  parseSchema(ticketpayTicketProjectionSchema, input, "TicketPAY ticket projection");
export const isTicketpayTicketProjection = (input: unknown): input is TicketpayTicketProjection =>
  isSchema(ticketpayTicketProjectionSchema, input);
export const parseTicketpayCancellationProjection = (
  input: unknown
): TicketpayCancellationProjection =>
  parseSchema(ticketpayCancellationProjectionSchema, input, "TicketPAY cancellation projection");
export const isTicketpayCancellationProjection = (
  input: unknown
): input is TicketpayCancellationProjection =>
  isSchema(ticketpayCancellationProjectionSchema, input);
export const parseTicketpayVisitorSnapshotProjection = (
  input: unknown
): TicketpayVisitorSnapshotProjection =>
  parseSchema(
    ticketpayVisitorSnapshotProjectionSchema,
    input,
    "TicketPAY visitor snapshot projection"
  );
export const isTicketpayVisitorSnapshotProjection = (
  input: unknown
): input is TicketpayVisitorSnapshotProjection =>
  isSchema(ticketpayVisitorSnapshotProjectionSchema, input);
export const parseTicketpayVoucherSnapshotProjection = (
  input: unknown
): TicketpayVoucherSnapshotProjection =>
  parseSchema(
    ticketpayVoucherSnapshotProjectionSchema,
    input,
    "TicketPAY voucher snapshot projection"
  );
export const isTicketpayVoucherSnapshotProjection = (
  input: unknown
): input is TicketpayVoucherSnapshotProjection =>
  isSchema(ticketpayVoucherSnapshotProjectionSchema, input);
export const parseTicketpayDonationProjection = (input: unknown): TicketpayDonationProjection =>
  parseSchema(ticketpayDonationProjectionSchema, input, "TicketPAY donation projection");
export const isTicketpayDonationProjection = (
  input: unknown
): input is TicketpayDonationProjection => isSchema(ticketpayDonationProjectionSchema, input);
export const parseTicketpayFeeProjection = (input: unknown): TicketpayFeeProjection =>
  parseSchema(ticketpayFeeProjectionSchema, input, "TicketPAY fee projection");
export const isTicketpayFeeProjection = (input: unknown): input is TicketpayFeeProjection =>
  isSchema(ticketpayFeeProjectionSchema, input);

/** Parses the strict, persistence-safe analytics projection boundary. */
export const parseTicketpayAnalyticsProjection = (input: unknown): TicketpayAnalyticsProjection =>
  parseSchema(ticketpayAnalyticsProjectionSchema, input, "TicketPAY analytics projection");
export const isTicketpayAnalyticsProjection = (
  input: unknown
): input is TicketpayAnalyticsProjection => isSchema(ticketpayAnalyticsProjectionSchema, input);

export const ticketpayAnalyticsEnabledResourceSchema = z.enum([
  "shops",
  "events",
  "products",
  "campaigns",
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "shop_visitors",
  "vouchers",
  "donations",
  "fees"
]);
export type TicketpayAnalyticsEnabledResource = z.infer<
  typeof ticketpayAnalyticsEnabledResourceSchema
>;
export const ticketpayAnalyticsDisabledResources = ["sold_articles", "employees"] as const;
export type TicketpayAnalyticsDisabledResource =
  (typeof ticketpayAnalyticsDisabledResources)[number];
export const parseTicketpayAnalyticsEnabledResource = (
  input: unknown
): TicketpayAnalyticsEnabledResource => {
  const result = ticketpayAnalyticsEnabledResourceSchema.safeParse(input);
  if (!result.success) throw new TypeError("TicketPAY analytics resource is disabled or unknown");
  return result.data;
};
export const isTicketpayAnalyticsEnabledResource = (
  input: unknown
): input is TicketpayAnalyticsEnabledResource =>
  isSchema(ticketpayAnalyticsEnabledResourceSchema, input);

const ticketpayAnalyticsHmacResourceSchema = z.enum([
  "order",
  "transaction",
  "ticket",
  "cancellation",
  "voucher",
  "donation",
  "fee",
  "related_reference"
]);
export type TicketpayAnalyticsHmacResource = z.infer<typeof ticketpayAnalyticsHmacResourceSchema>;

export const ticketpayAnalyticsHmacInputSchema = z
  .object({
    tenantKey: z.string().trim().min(1).max(200),
    resource: ticketpayAnalyticsHmacResourceSchema,
    sourceId: ticketpaySourceIdSchema,
    secret: z.string().min(16).max(4_096)
  })
  .strict();
export type TicketpayAnalyticsHmacInput = z.infer<typeof ticketpayAnalyticsHmacInputSchema>;
export const parseTicketpayAnalyticsHmacInput = (input: unknown): TicketpayAnalyticsHmacInput =>
  parseSchema(ticketpayAnalyticsHmacInputSchema, input, "TicketPAY analytics HMAC input");
export const isTicketpayAnalyticsHmacInput = (
  input: unknown
): input is TicketpayAnalyticsHmacInput => isSchema(ticketpayAnalyticsHmacInputSchema, input);

/**
 * Derives a stable opaque identifier. The raw TicketPAY ID is never included in
 * its result or any error message, and each tenant/resource namespace differs.
 */
export const deriveTicketpayAnalyticsHmac = (input: TicketpayAnalyticsHmacInput): string => {
  const parsed = parseTicketpayAnalyticsHmacInput(input);
  return createHmac("sha256", parsed.secret)
    .update(`${parsed.tenantKey}\u0000ticketpay\u0000${parsed.resource}\u0000${parsed.sourceId}`)
    .digest("hex");
};

const ticketpayAnalyticsMapperConfigSchema = z
  .object({
    tenantKey: z.string().trim().min(1).max(200),
    hmacSecret: z.string().min(16).max(4_096),
    mappingVersion: z.string().trim().min(1).max(100).optional(),
    observedAt: ticketpayIsoDateTimeSchema.optional()
  })
  .strict();
export type TicketpayAnalyticsMapperConfig = z.infer<typeof ticketpayAnalyticsMapperConfigSchema>;
export const parseTicketpayAnalyticsMapperConfig = (
  input: unknown
): TicketpayAnalyticsMapperConfig =>
  parseSchema(ticketpayAnalyticsMapperConfigSchema, input, "TicketPAY analytics mapper config");
export const isTicketpayAnalyticsMapperConfig = (
  input: unknown
): input is TicketpayAnalyticsMapperConfig => isSchema(ticketpayAnalyticsMapperConfigSchema, input);

export interface TicketpayAnalyticsMapper {
  projectShop(record: TicketpayShop): TicketpayShopProjection;
  projectEvent(record: TicketpayEvent): TicketpayEventProjection;
  projectProduct(record: TicketpayProduct): TicketpayProductProjection;
  projectCampaign(record: TicketpayCampaign): TicketpayCampaignProjection;
  projectCampaignMetric(record: TicketpayCampaignMetric): TicketpayCampaignMetricProjection;
  projectOrder(record: TicketpayOrder): TicketpayOrderProjection;
  projectTransaction(record: TicketpayTransaction): TicketpayTransactionProjection;
  projectTicket(record: TicketpayTicket): TicketpayTicketProjection;
  projectCancellation(record: TicketpayCancellation): TicketpayCancellationProjection;
  projectVisitorSnapshot(record: TicketpayVisitorSnapshot): TicketpayVisitorSnapshotProjection;
  projectVoucherSnapshot(record: TicketpayVoucher): TicketpayVoucherSnapshotProjection;
  projectDonation(record: TicketpayDonation): TicketpayDonationProjection;
  projectFee(record: TicketpayFee): TicketpayFeeProjection;
}

type MetadataProjection = {
  readonly sourceId?: string;
  readonly nameDe?: string;
  readonly nameEn?: string;
};

const optional = <T>(key: string, value: T | undefined): Record<string, T> =>
  value === undefined ? {} : { [key]: value };

const sourceId = (value: string | number | null | undefined): string | undefined => {
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }
  return undefined;
};

const requireSourceId = (value: string | number | undefined, resource: string): string => {
  const result = sourceId(value);
  if (result === undefined) throw new TypeError(`TicketPAY ${resource} requires a source ID`);
  return result;
};

const safeText = (value: string | null | undefined): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const sourceDecimal = (value: string | number | null | undefined): string | undefined => {
  if (typeof value === "number") return String(value);
  return safeText(value ?? undefined);
};

/**
 * TicketPAY reports campaign `revenue`, `sum_sales` and `average_cart` in
 * cents (audit H16). The cent value is taken as is (rounded to whole cents)
 * and the euro value is derived from it, never multiplied again.
 */
export const ticketpayCampaignCents = (
  ...values: readonly (string | number | null | undefined)[]
): number | undefined => {
  for (const value of values) {
    const decimal = sourceDecimal(value);
    if (decimal === undefined || !/^-?\d+(\.\d+)?$/.test(decimal)) continue;
    const rounded = Math.round(Number(decimal));
    if (Number.isSafeInteger(rounded)) return rounded;
  }
  return undefined;
};

const euroFromCents = (value: number | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const absolute = Math.abs(value);
  return `${value < 0 ? "-" : ""}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
};

/**
 * A payment method code such as `STDCC`, checked as delivered (two to eight
 * upper-case letters, the store's rule); free-form handles and payment
 * references are not codes.
 */
const paymentMethodCode = (value: string | null | undefined): string | undefined => {
  const code = safeText(value);
  return code !== undefined && /^[A-Z]{2,8}$/.test(code) ? code : undefined;
};

/** Provider times are source metadata, never the time our import observed a row. */
const sourceCreatedAt = (record: TicketpayRecord): string | undefined => record.created_iso;

const sourceUpdatedAt = (record: TicketpayRecord): string | undefined => record.updated_iso;

const datePart = (value: string | null | undefined): string | undefined =>
  typeof value === "string" ? value.slice(0, 10) : undefined;

/** Retains only a credential-free HTTPS display URL, never a provider query string. */
export const sanitizeTicketpayDisplayUrl = (
  value: string | null | undefined
): string | undefined => {
  const text = safeText(value);
  if (text === undefined) return undefined;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "https:") return undefined;
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return undefined;
  }
};

const metadataProjection = (value: unknown): MetadataProjection => {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch {
      return {};
    }
  }
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return {};
  const metadata = candidate as Record<string, unknown>;
  return {
    ...optional(
      "sourceId",
      typeof metadata.id === "string" || typeof metadata.id === "number"
        ? sourceId(metadata.id)
        : undefined
    ),
    ...optional(
      "nameDe",
      typeof metadata.name_de === "string" ? safeText(metadata.name_de) : undefined
    ),
    ...optional(
      "nameEn",
      typeof metadata.name_en === "string" ? safeText(metadata.name_en) : undefined
    )
  };
};

/**
 * Creates a mapper for already validated TicketPAY source records. It only
 * builds explicit, allowlisted objects; it never copies or logs arbitrary input.
 */
export const createTicketpayAnalyticsMapper = (
  input: TicketpayAnalyticsMapperConfig
): TicketpayAnalyticsMapper => {
  const config = parseTicketpayAnalyticsMapperConfig(input);
  const fallbackObservedAt = config.observedAt ?? new Date().toISOString();
  const common = (resource: string, record: TicketpayRecord): Record<string, unknown> => ({
    resource,
    tenantKey: config.tenantKey,
    sourceSystem: "ticketpay",
    // `observedAt` is deliberately set by the sync invocation. A provider's
    // `updated_iso` may be old on a successfully re-read row and must not make
    // freshness or snapshot history appear stale.
    observedAt: fallbackObservedAt,
    mappingVersion: config.mappingVersion ?? "ticketpay-analytics-v1",
    ...optional("sourceCreatedAt", sourceCreatedAt(record)),
    ...optional("sourceUpdatedAt", sourceUpdatedAt(record))
  });
  const hmac = (resource: TicketpayAnalyticsHmacResource, id: string | number): string =>
    deriveTicketpayAnalyticsHmac({
      tenantKey: config.tenantKey,
      resource,
      sourceId: requireSourceId(id, resource),
      secret: config.hmacSecret
    });
  const orderHmac = (id: string | number | null | undefined): Record<string, string> =>
    id === undefined || id === null ? {} : optional("orderHmac", hmac("order", id));

  return {
    projectShop: (record) =>
      ticketpayShopProjectionSchema.parse({
        ...common("shop", record),
        sourceId: requireSourceId(record.id, "shop"),
        ...optional("name", safeText(record.name)),
        ...optional("nameDe", safeText(record.name_de)),
        ...optional("nameEn", safeText(record.name_en)),
        // The live export localizes the title as `{ de: "…" }`.
        ...optional(
          "title",
          typeof record.title === "string"
            ? safeText(record.title)
            : safeText(record.title?.de ?? record.title?.en ?? Object.values(record.title ?? {})[0])
        ),
        ...optional("city", safeText(record.city)),
        ...optional("country", safeText(record.country)),
        ...optional("countryCode", safeText(record.country_code)),
        ...optional("postalCode", safeText(record.postal_code) ?? safeText(record.zip))
      }),
    projectEvent: (record) =>
      ticketpayEventProjectionSchema.parse({
        ...common("event", record),
        sourceId: requireSourceId(record.id, "event"),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...optional("nameDe", safeText(record.name_de)),
        ...optional("nameEn", safeText(record.name_en)),
        ...optional("status", safeText(record.status)),
        ...optional("startsAt", record.start_time),
        ...optional("endsAt", record.end_time),
        ...optional("locationName", safeText(record.location_name)),
        ...optional("locationAddress", safeText(record.location_address)),
        ...optional("homepage", sanitizeTicketpayDisplayUrl(record.homepage)),
        ...optional("logoUrl", sanitizeTicketpayDisplayUrl(record.logo_url))
      }),
    projectProduct: (record) => {
      const articleGroup = metadataProjection(record.article_group);
      const articleVariant = metadataProjection(record.article_variant);
      return ticketpayProductProjectionSchema.parse({
        ...common("product", record),
        sourceId: requireSourceId(record.id, "product"),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...optional("nameDe", safeText(record.name_de)),
        ...optional("nameEn", safeText(record.name_en)),
        ...optional("productType", safeText(record.type)),
        ...optional("status", safeText(record.status)),
        ...optional("articleGroupSourceId", articleGroup.sourceId),
        ...optional("articleGroupNameDe", articleGroup.nameDe),
        ...optional("articleGroupNameEn", articleGroup.nameEn),
        ...optional("articleVariantSourceId", articleVariant.sourceId),
        ...optional("articleVariantNameDe", articleVariant.nameDe),
        ...optional("articleVariantNameEn", articleVariant.nameEn),
        ...optional("listedAmountCents", record.amount_cents),
        ...optional("posAmountCents", record.pos_amount_cents),
        ...optional("customerFeesCents", record.customer_fees),
        ...optional("webmasterFeesCents", record.webmaster_fees),
        ...optional("vatPercentage", record.vat_percentage),
        ...optional("salesStart", record.sales_start),
        ...optional("salesEnd", record.sales_end),
        ...optional("validFrom", record.valid_from),
        ...optional("validUntil", record.valid_until)
      });
    },
    projectCampaign: (record) =>
      ticketpayCampaignProjectionSchema.parse({
        ...common("campaign", record),
        sourceId: requireSourceId(record.id, "campaign"),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("name", safeText(record.name)),
        ...optional("nameDe", safeText(record.name_de)),
        ...optional("nameEn", safeText(record.name_en)),
        ...optional(
          "campaignLink",
          sanitizeTicketpayDisplayUrl(record.campaign_link) ??
            sanitizeTicketpayDisplayUrl(record.link)
        )
      }),
    projectCampaignMetric: (record) => {
      const revenueCents = ticketpayCampaignCents(
        record.revenue_cents,
        record.sum_sales,
        record.revenue
      );
      const averageCartCents = ticketpayCampaignCents(
        record.average_cart_cents,
        record.average_cart
      );
      return ticketpayCampaignMetricProjectionSchema.parse({
        ...common("campaign_metric_snapshot", record),
        campaignSourceId: requireSourceId(record.id, "campaign metric"),
        observedAt: fallbackObservedAt,
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("clicks", record.clicks ?? record.count_clicks ?? undefined),
        ...optional("sales", record.sales ?? record.count_sales ?? undefined),
        ...optional("conversion", sourceDecimal(record.conversion)),
        ...optional("conversionRate", sourceDecimal(record.conversion_rate)),
        ...optional("averageCart", euroFromCents(averageCartCents)),
        ...optional("averageCartCents", averageCartCents),
        ...optional("revenue", euroFromCents(revenueCents)),
        ...optional("revenueCents", revenueCents)
      });
    },
    projectOrder: (record) =>
      ticketpayOrderProjectionSchema.parse({
        ...common("order", record),
        sourceHmac: hmac("order", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...optional("status", safeText(record.status)),
        ...optional("paid", record.paid),
        ...optional("channel", safeText(record.channel)),
        ...optional("amountCents", record.amount_cents),
        ...optional("sourceAmount", sourceDecimal(record.amount)),
        ...optional("currency", safeText(record.currency))
      }),
    projectTransaction: (record) =>
      ticketpayTransactionProjectionSchema.parse({
        ...common("transaction", record),
        sourceHmac: hmac("transaction", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...orderHmac(record.shop_order_id),
        ...optional("status", safeText(record.status)),
        ...optional("sourceAmount", sourceDecimal(record.amount)),
        ...optional("amountCents", record.amount_cents),
        ...optional("currency", safeText(record.currency)),
        // Same priority as the TicketPAY store's payment_method_label: the
        // documented translation first, then the legacy name, then the code.
        ...optional(
          "paymentHandleCategory",
          safeText(record.payment_handle_translated) ??
            safeText(record.payment_handle_type) ??
            paymentMethodCode(record.payment_handle)
        ),
        ...optional("channel", safeText(record.channel)),
        ...optional("transactionType", safeText(record.transaction_type)),
        ...optional("payout", record.payout),
        ...optional("payoutCompleted", record.payout_completed ?? record.payout_done),
        ...optional("country", safeText(record.country))
      }),
    projectTicket: (record) => {
      const explicitOrderId = record.order_id ?? record.shop_order_id;
      // TicketPAY documents the sold product as `source_item_id`.
      const explicitProductId = record.product_id ?? record.article_id ?? record.source_item_id;
      return ticketpayTicketProjectionSchema.parse({
        ...common("ticket", record),
        sourceHmac: hmac("ticket", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...orderHmac(explicitOrderId),
        ...optional("productSourceId", sourceId(explicitProductId)),
        ...optional("status", safeText(record.status)),
        ...optional("paid", record.paid),
        ...optional("checkedIn", record.checked_in),
        ...optional("checkedOut", record.checked_out),
        ...optional("checkedInAt", record.checked_in_iso ?? undefined),
        ...optional("checkedOutAt", record.checked_out_iso ?? undefined),
        ...optional("validFrom", record.valid_from ?? undefined),
        ...optional("validUntil", record.valid_until ?? undefined),
        ...optional("ticketType", safeText(record.ticket_type) ?? safeText(record.type)),
        ...optional("sourceItemType", safeText(record.source_item_type)),
        ...optional("sourceAmount", sourceDecimal(record.amount) ?? sourceDecimal(record.price)),
        ...optional("amountCents", record.amount_cents),
        ...optional("priceCents", record.price_cents)
      });
    },
    projectCancellation: (record) => {
      const relatedId = record.related_id ?? record.related_record_id ?? record.related_to;
      return ticketpayCancellationProjectionSchema.parse({
        ...common("cancellation", record),
        sourceHmac: hmac("cancellation", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...(relatedId === undefined
          ? {}
          : optional("relatedSourceHmac", hmac("related_reference", relatedId))),
        ...optional(
          "cancellationType",
          safeText(record.cancellation_type) ?? safeText(record.type)
        ),
        ...optional("action", safeText(record.action))
      });
    },
    projectVisitorSnapshot: (record) =>
      ticketpayVisitorSnapshotProjectionSchema.parse({
        ...common("visitor_snapshot", record),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...optional("today", record.today ?? record.visitors_today),
        ...optional("yesterday", record.yesterday ?? record.visitors_yesterday),
        ...optional("last7Days", record.last_7_days ?? record.visitors_last_7_days),
        ...optional("last30Days", record.last_30_days ?? record.visitors_last_30_days),
        ...optional("last90Days", record.last_90_days ?? record.visitors_last_90_days),
        ...optional("total", record.total ?? record.visitors_total)
      }),
    projectVoucherSnapshot: (record) =>
      ticketpayVoucherSnapshotProjectionSchema.parse({
        ...common("voucher_snapshot", record),
        ...(record.id === undefined ? {} : optional("sourceHmac", hmac("voucher", record.id))),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...optional("status", safeText(record.status)),
        ...optional("validFromDate", datePart(record.valid_from)),
        ...optional("validUntilDate", datePart(record.valid_until)),
        count: 1,
        ...optional("balanceCents", record.balance_cents),
        ...optional("refundAmountCents", record.refund_amount_cents),
        ...optional("currency", safeText(record.currency))
      }),
    projectDonation: (record) => {
      const explicitOrderId = record.order_id ?? record.shop_order_id;
      return ticketpayDonationProjectionSchema.parse({
        ...common("donation", record),
        sourceHmac: hmac("donation", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...orderHmac(explicitOrderId),
        ...optional("status", safeText(record.status)),
        ...optional("sourceAmount", sourceDecimal(record.amount)),
        ...optional("amountCents", record.amount_cents),
        ...optional("currency", safeText(record.currency))
      });
    },
    projectFee: (record) => {
      const explicitOrderId = record.order_id ?? record.shop_order_id;
      return ticketpayFeeProjectionSchema.parse({
        ...common("fee", record),
        sourceHmac: hmac("fee", record.id),
        ...optional("eventSourceId", sourceId(record.event_id)),
        ...optional("shopSourceId", sourceId(record.shop_id)),
        ...orderHmac(explicitOrderId),
        ...optional("status", safeText(record.status)),
        ...optional("feeName", safeText(record.fee_name)),
        ...optional("feeType", safeText(record.fee_type)),
        ...optional("sourceAmount", sourceDecimal(record.amount)),
        ...optional("amountCents", record.amount_cents),
        ...optional("rate", sourceDecimal(record.rate)),
        ...optional("quantity", sourceDecimal(record.quantity)),
        ...optional("volumeAmount", sourceDecimal(record.volume_amount)),
        ...optional("volumeAmountCents", record.volume_amount_cents),
        ...optional("currency", safeText(record.currency)),
        ...optional("payout", record.payout),
        ...optional("payoutCompleted", record.payout_completed ?? record.payout_done)
      });
    }
  };
};

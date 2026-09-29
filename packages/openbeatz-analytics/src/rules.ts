/**
 * Calculation rules of the analytics lifecycle specification (sections 4.3 to
 * 4.10). Pure functions: no database, no clock.
 */

export type OrderClass =
  | "sale"
  | "voucher_sale"
  | "pending_payment"
  | "free_quota"
  | "withdrawn"
  | "not_concluded"
  | "cancelled";

export type SaleKind =
  | "FIRST_SALE"
  | "ADDON_SALE"
  | "BACKOFFICE_SALE"
  | "VOUCHER_SALE"
  | "PENDING_PAYMENT"
  | "INVITATION"
  | "FREE"
  | "RESALE_SUCCESSOR"
  | "REPERS_SUCCESSOR"
  | "OTHER_SUCCESSOR"
  | "WITHDRAWN"
  | "CANCELLED_ORDER"
  | "NOT_CONCLUDED"
  | "TEST";

const NOT_CONCLUDED = new Set([
  "timedout",
  "aborted",
  "declined",
  "reserved",
  "payment_required",
  "created"
]);

/** Order class (spec 4.3); `null` for an unknown status (quality gate Q-09). */
export const orderClassOf = (
  status: string | null,
  paid: boolean | null,
  channel: string | null
): OrderClass | null => {
  if (status === "uninvited") return "withdrawn";
  if (status === "invited" || status === "free" || channel === "sponsor") return "free_quota";
  if (status === "approved") return paid === true ? "sale" : "pending_payment";
  if (status === "vouchered") return "voucher_sale";
  if (status === "refunded" || status === "chargeback_settled") return "cancelled";
  if (status !== null && NOT_CONCLUDED.has(status)) return "not_concluded";
  return null;
};

export interface SaleKindInput {
  readonly eventKind: string;
  readonly orderStatus: string | null;
  readonly orderPaid: boolean | null;
  readonly orderChannel: string | null;
  readonly orderClass: OrderClass | null;
  readonly ticketStatus: string | null;
  readonly ticketChannel: string | null;
  readonly hasParentTicket: boolean;
  readonly productAmountCents: number | null;
  readonly priceCents: number | null;
}

/** Origin of a ticket (spec 4.4); the first matching branch wins, `null` is unclassified. */
export const saleKindOf = (input: SaleKindInput): SaleKind | null => {
  const { orderStatus: o, ticketStatus: t } = input;
  const paidApproved = o === "approved" && input.orderPaid === true;
  if (input.eventKind === "test") return "TEST";
  if (input.orderChannel === "resale_payment") return "RESALE_SUCCESSOR";
  if (input.ticketChannel === "personalization_payment") return "REPERS_SUCCESSOR";
  if (input.hasParentTicket) return "OTHER_SUCCESSOR";
  if (o === "uninvited" || t === "uninvited") return "WITHDRAWN";
  if (o === "invited" || input.orderChannel === "sponsor" || t === "invited") return "INVITATION";
  if (o === "free" || t === "free") return "FREE";
  const shopLike =
    input.orderChannel === "shop" ||
    input.orderChannel === "addon" ||
    input.orderChannel === "manager";
  if (paidApproved && shopLike && input.productAmountCents === 0 && input.priceCents === 0)
    return "FREE";
  if (paidApproved && input.orderChannel === "shop") return "FIRST_SALE";
  if (paidApproved && input.orderChannel === "addon") return "ADDON_SALE";
  if (paidApproved && input.orderChannel === "manager") return "BACKOFFICE_SALE";
  if (o === "vouchered") return "VOUCHER_SALE";
  if (o === "approved") return "PENDING_PAYMENT";
  if (o === "refunded" || o === "chargeback_settled") return "CANCELLED_ORDER";
  if (input.orderClass === "not_concluded") return "NOT_CONCLUDED";
  return null;
};

export interface SoldRuleVersion {
  readonly soldTicketRule: string;
  readonly claimedCountsAsSold: boolean;
  readonly includeVouchered: boolean;
  readonly carryover2020Policy: string;
}

export interface SoldFlags {
  readonly isSold: boolean;
  readonly wasSoldOrigin: boolean;
}

/** `is_sold` and `was_sold_origin` (spec 4.4, audit 4.2). */
export const soldFlags = (
  saleKind: SaleKind | null,
  ticketStatus: string | null,
  priceCents: number | null,
  hasParentTicket: boolean,
  version: SoldRuleVersion,
  isCarryover2020 = false
): SoldFlags => {
  const priceRule =
    version.soldTicketRule === "no_parent" ? !hasParentTicket : (priceCents ?? 0) > 0;
  const soldStatus =
    ticketStatus === "approved" ||
    ticketStatus === "sold" ||
    ticketStatus === "repersonalized" ||
    (ticketStatus === "claimed" && version.claimedCountsAsSold);
  const saleOrigin =
    saleKind === "FIRST_SALE" ||
    saleKind === "ADDON_SALE" ||
    saleKind === "BACKOFFICE_SALE" ||
    (saleKind === "VOUCHER_SALE" && version.includeVouchered);
  const carryoverOut = isCarryover2020 && version.carryover2020Policy === "exclude_from_kpi";
  return {
    isSold: saleOrigin && soldStatus && priceRule && !carryoverOut,
    wasSoldOrigin:
      saleOrigin &&
      priceRule &&
      (soldStatus || ticketStatus === "deactivated" || ticketStatus === "refunded") &&
      !carryoverOut
  };
};

/** Valid ticket entitlement without the GET cross-check (spec 4.5). */
export const isValidTicket = (status: string | null): boolean =>
  status === "approved" ||
  status === "invited" ||
  status === "free" ||
  status === "payment_required";

/** Cancellation kind of a ticket (spec 4.7). */
export const cancelKindOf = (status: string | null): "deactivated" | "refunded" | null =>
  status === "deactivated" ? "deactivated" : status === "refunded" ? "refunded" : null;

/** Transfer out of the original holder (spec 4.8, 4.9). */
export const transferOutKindOf = (status: string | null): "resale" | "repersonalization" | null =>
  status === "sold" ? "resale" : status === "repersonalized" ? "repersonalization" : null;

/** Transfer in of a successor ticket (spec 4.8, 4.9). */
export const transferInKindOf = (
  orderChannel: string | null,
  ticketChannel: string | null
): "resale" | "repersonalization" | null =>
  orderChannel === "resale_payment"
    ? "resale"
    : ticketChannel === "personalization_payment"
      ? "repersonalization"
      : null;

/** Payment method code with the fallbacks of spec 4.12. */
export const paymentMethodOf = (
  orderCode: string | null,
  transactionCode: string | null,
  saleKind: SaleKind | null
): string =>
  orderCode ??
  transactionCode ??
  (saleKind === "INVITATION" || saleKind === "FREE" || saleKind === "WITHDRAWN"
    ? "NONE"
    : "UNKNOWN");

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export const calendarDate = (instant: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(instant);
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

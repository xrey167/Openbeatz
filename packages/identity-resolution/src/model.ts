import type { IdentityDomain } from "./keys.js";
import type { NormalizedEmail, NormalizedName, NormalizedPhone, QualityFlag } from "./normalize.js";

export const IDENTITY_ROLES = [
  "buyer",
  "holder",
  "get_holder",
  "chip_user",
  "sso_account"
] as const;
export type IdentityRole = (typeof IDENTITY_ROLES)[number];

export type IdentitySourceSystem = "ticketpay" | "get" | "sso";

/** Source resource of each role (§1, enforced again by a trigger in 0006). */
export const ROLE_RESOURCE: Readonly<
  Record<IdentityRole, { readonly system: IdentitySourceSystem; readonly resource: string }>
> = {
  buyer: { system: "ticketpay", resource: "shop_orders" },
  holder: { system: "ticketpay", resource: "tickets" },
  get_holder: { system: "get", resource: "tickets" },
  chip_user: { system: "get", resource: "tag_assignments" },
  sso_account: { system: "sso", resource: "users" }
};

/**
 * One person mention in one source record and role. Normalized values stay
 * in memory for the run; only HMAC keys, flags and structure are persisted.
 */
export interface Observation {
  /** Stable, input-order independent id: `${role}:${sourceHmac}`. */
  readonly key: string;
  readonly role: IdentityRole;
  readonly sourceSystem: IdentitySourceSystem;
  /** Namespaced resource, e.g. `ticketpay:shop_orders`. */
  readonly sourceResource: string;
  readonly sourceId: string;
  /** Same construction as the source-store loader: HMAC(`source:<system>:<resource>`, id). */
  readonly sourceHmac: string;
  /** Event context, e.g. `ticketpay:118605` or `get:<project id>`. */
  readonly eventKey: string | null;
  /**
   * Event key G5 compares admissions under: the canonical `event:<row id>` when
   * the source event is linked to an `ob_event`, the source event key otherwise.
   */
  readonly concurrencyEventKey: string | null;
  readonly eventStartDate: string | null;
  /** TicketPAY order id the observation belongs to (buyer and holder). */
  readonly orderId: string | null;
  /** Ticket context for R7: the TicketPAY ticket id, or `get:<ticket id>` when unbridged. */
  readonly ticketContext: string | null;
  /** Structural chain (never person matching): TicketPAY ticket, GET ticket, shared barcode HMAC. */
  readonly chain: {
    readonly tpTicketId: string | null;
    readonly getTicketId: string | null;
    /** Set only when both tickets carry this same barcode HMAC (the bridge key). */
    readonly bridgeBarcodeHmac: string | null;
  };
  /** Existing `ticket-barcode` HMAC of the admission ticket, for G5. */
  readonly admissionBarcodeHmac: string | null;
  admitted: boolean;
  parentKey: string | null;
  readonly observedAt: string;
  readonly flags: Set<QualityFlag>;
  readonly name: NormalizedName | null;
  readonly email: NormalizedEmail | null;
  dob: string | null;
  readonly phone: NormalizedPhone | null;
  /** `${country}|${zip}`. */
  readonly zipKey: string | null;
  /** `${country}|${zip}|${street}|${houseNo}`. */
  readonly address: string | null;
  readonly ssoSubject: string | null;
  /** SSO login: the e-mail was verified by the identity provider. */
  readonly emailVerified: boolean;
  keys: Map<IdentityDomain, string>;
}

export const RULE_IDS = [
  "R0_SSO",
  "R2_SAME_ORDER_SELF",
  "R7_CHIP_SAME_TICKET",
  "R4_EMAIL_GIVEN_DOB",
  "R3_EMAIL_FULLNAME",
  "R5_NAME_DOB_MOBILE",
  "R6_NAME_DOB_ZIP",
  "R8_NAME_MOBILE",
  "R9_NAME_CHANGE",
  "R10_NAME_ADDRESS",
  "R11_NAME_DOB",
  "R12_VARIANTS",
  "MANUAL"
] as const;
export type RuleId = (typeof RULE_IDS)[number];

/** Rule priority = processing order; the edge carries the lowest applicable rule. */
export const RULE_PRIORITY: Readonly<Record<RuleId, number>> = {
  R0_SSO: 0,
  R2_SAME_ORDER_SELF: 1,
  R7_CHIP_SAME_TICKET: 2,
  R4_EMAIL_GIVEN_DOB: 3,
  R3_EMAIL_FULLNAME: 4,
  R5_NAME_DOB_MOBILE: 5,
  R6_NAME_DOB_ZIP: 6,
  R8_NAME_MOBILE: 7,
  R9_NAME_CHANGE: 8,
  R10_NAME_ADDRESS: 9,
  R11_NAME_DOB: 10,
  R12_VARIANTS: 11,
  MANUAL: 12
};

export const RULE_VERSION = 1;

export type EdgeDecision = "auto_link" | "review" | "guard_blocked";
export type ReviewStatus = "pending" | "accepted" | "rejected";

export const GUARD_REASONS = [
  "dob_conflict",
  "given_conflict",
  "sso_conflict",
  "cannot_link",
  "event_concurrency",
  "size_cap",
  "big_bridge",
  "bridge",
  "organization"
] as const;
export type GuardReason = (typeof GUARD_REASONS)[number];

/** Guard id per reason, for reporting (G1–G9). */
export const GUARD_ID: Readonly<Record<GuardReason, string>> = {
  dob_conflict: "G1",
  given_conflict: "G2",
  sso_conflict: "G3",
  cannot_link: "G4",
  event_concurrency: "G5",
  size_cap: "G6",
  big_bridge: "G7",
  bridge: "G8",
  organization: "G9"
};

export interface Edge {
  /** Observation keys with `a < b`. */
  readonly a: string;
  readonly b: string;
  rule: RuleId;
  readonly ruleVersion: number;
  readonly matchedKeyDomains: readonly IdentityDomain[];
  /** HMAC of the deciding key (ordering only; never persisted). */
  readonly sortKey: string;
  decision: EdgeDecision;
  guardReason: GuardReason | null;
  reviewStatus: ReviewStatus | null;
  reviewPriority: number | null;
  /** R6 edges that would be auto if promoted. */
  readonly shadowAuto: boolean;
  /** Only one guard (or only the missing DOB) prevented an auto link. */
  nearMiss: boolean;
  /** Set for decisions carried over from the store (manual review). */
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  evidenceReference?: string | null;
}

export type CannotLinkReason =
  "review_rejected" | "sso_conflict" | "customer_request" | "event_concurrency";

export interface CannotLink {
  readonly a: string;
  readonly b: string;
  readonly reason: CannotLinkReason;
  readonly evidenceReference: string;
}

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const orderedPair = (x: string, y: string): readonly [string, string] =>
  x < y ? [x, y] : [y, x];

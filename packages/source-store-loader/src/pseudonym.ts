import { createHash, createHmac } from "node:crypto";

/**
 * Domains separate the HMAC namespaces. `ticket-barcode` and
 * `ticket-external-id` are deliberately shared by the TicketPAY and GET
 * loaders: the same barcode yields the same HMAC in both stores, which is what
 * the OpenBeatz ticket bridge (`ob_source_bridge`) matches on.
 */
export type PseudonymDomain =
  | `source:${string}`
  | "ticket-barcode"
  | "ticket-external-id"
  | "ticket-type-id"
  | "tag-session"
  | "receipt-number"
  | "product-external-id"
  | "product-ean"
  /** Redeemed promotion/voucher code, trimmed and upper-cased (TicketPAY `used_code`). */
  | "promo-code"
  /** TicketPAY invoice number (`bill_number`). */
  | "bill-number"
  /** GET ticket type name, for tickets whose clear name is not stored. */
  | "ticket-type-name";

export interface Pseudonymizer {
  hmac(domain: PseudonymDomain, value: string | number): string;
  /** HMAC of a present value; `null` for a missing or blank one. */
  optional(domain: PseudonymDomain, value: unknown): string | null;
}

export const createPseudonymizer = (tenantKey: string, secret: string): Pseudonymizer => {
  if (secret.length < 32)
    throw new TypeError("The store HMAC secret must have at least 32 characters");
  const hmac = (domain: PseudonymDomain, value: string | number): string =>
    createHmac("sha256", secret)
      .update(`${tenantKey}\u0000${domain}\u0000${String(value)}`)
      .digest("hex");
  return {
    hmac,
    optional: (domain, value) => {
      if (typeof value === "number" && Number.isFinite(value)) return hmac(domain, value);
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : hmac(domain, trimmed);
    }
  };
};

/** Stable hash of a projected row; a changed hash creates a new source revision. */
export const projectionHash = (columns: Readonly<Record<string, unknown>>): string =>
  createHash("sha256")
    .update(
      JSON.stringify(
        Object.keys(columns)
          .sort()
          .map((key) => {
            const value = columns[key];
            return [key, value instanceof Date ? value.toISOString() : value];
          })
      )
    )
    .digest("hex");

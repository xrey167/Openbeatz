import { createHash } from "node:crypto";

/**
 * Normalizer N1 of the article plan (§5.3): NFC, trimmed, single spaces,
 * "Sa+Su" → "Sa+So", "2 Days" → "Two Days", " / -abend" → "/-abend".
 */
export const normalizeN1 = (value: string): string =>
  value
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\bSa\+Su\b/g, "Sa+So")
    .replace(/\b2 Days\b/g, "Two Days")
    .replace(/ \/ -abend/g, "/-abend");

/** Normalizer N2 (group names): trimmed only; groups are compared by id. */
export const normalizeN2 = (value: string): string => value.trim();

/** SHA-256 of the N1 form, stored as `observed_name_hash` (a change raises `name_changed`). */
export const nameHash = (value: string): string =>
  createHash("sha256").update(normalizeN1(value)).digest("hex");

const EMAIL = /[^\s@]+@[^\s@]+/g;
/** Chip ids and other long hex strings (14 or more hex digits). */
const LONG_HEX = /[0-9A-Fa-f]{14,}/g;
/** Long digit runs (barcodes, receipt and phone numbers). */
const LONG_DIGITS = /\d{9,}/g;

/**
 * Masks a source label for the review list and name snapshots: no e-mail
 * address, no chip id, no barcode-like number; at most 500 characters. The
 * store checks the same (review label constraint).
 */
export const maskLabel = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const masked = normalizeN1(value)
    .replace(EMAIL, "[E-Mail]")
    .replace(LONG_HEX, "[Kennung]")
    .replace(LONG_DIGITS, "[Nummer]")
    .slice(0, 500)
    .trim();
  return masked === "" ? null : masked;
};

/** A key for the review list: masked like labels, 1 to 200 characters. */
export const maskKey = (value: string): string => {
  const masked = (maskLabel(value) ?? "[leer]").slice(0, 200).trim();
  return masked === "" ? "[leer]" : masked;
};

/** A variant code (`^[A-Z0-9][A-Z0-9-]{0,19}$`) or null. */
export const variantCode = (value: string): string | null => {
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code) ? code : null;
};

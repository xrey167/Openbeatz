/** Small, strict converters from provider values to store column values. */

export const text = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
};

export const sourceId = (value: unknown): string | null => text(value);

export const requireSourceId = (value: unknown, label: string): string => {
  const id = sourceId(value);
  if (id === null) throw new TypeError(`${label} has no source id`);
  return id;
};

/** Numeric column value as an exact decimal string. */
export const decimal = (value: unknown): string | null => {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return value.trim();
  return null;
};

export const integer = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null;

/** Converts a decimal euro amount to cents without floating-point drift. */
export const cents = (value: unknown): number | null => {
  const exact = decimal(value);
  if (exact === null) return null;
  const negative = exact.startsWith("-");
  const [whole = "0", fraction = ""] = exact.replace("-", "").split(".");
  const result = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return negative ? -result : result;
};

export const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

export const timestamp = (value: unknown): string | null => {
  const raw = text(value);
  if (raw === null) return null;
  return Number.isNaN(Date.parse(raw)) ? null : raw;
};

/** Accepts provider JSON that arrives either as an object or as JSON text. */
export const jsonObject = (value: unknown): Record<string, unknown> | null => {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
};

/** Keeps only scheme, host and path of a public URL; query strings may carry tracking ids. */
export const displayUrl = (value: unknown): string | null => {
  const raw = text(value);
  if (raw === null) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return null;
  }
};

/**
 * A provider value that already is a cent amount (TicketPAY campaign revenue
 * and average cart, audit H16), rounded to whole cents. Never multiplied.
 */
export const wholeCents = (value: unknown): number | null => {
  const exact = decimal(value);
  if (exact === null) return null;
  const rounded = Math.round(Number(exact));
  return Number.isSafeInteger(rounded) ? rounded : null;
};

/** Exact euro decimal string of a cent amount, e.g. 31150 → "311.50". */
export const euroFromCents = (value: number | null): string | null => {
  if (value === null) return null;
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  return `${sign}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
};

/**
 * Shape of a TicketPAY payment method code (`STDCC`, `KLPL`, `TPCCVC`, …):
 * two to eight upper-case letters exactly as delivered. The same rule is the
 * CHECK on `payment_method_code` in the TicketPAY store.
 */
export const PROVIDER_CODE_PATTERN = /^[A-Z]{2,8}$/;

/**
 * A provider code such as a payment method (`STDCC`, `KLPL`). The raw value is
 * checked as delivered, without changing its case, so that only code-shaped
 * values pass; anything else (a free text, a payment reference such as
 * `pi_3AbC…`) is dropped instead of being stored.
 */
export const providerCode = (value: unknown): string | null => {
  const raw = text(value);
  return raw !== null && PROVIDER_CODE_PATTERN.test(raw) ? raw : null;
};

/**
 * Free provider text with an upper length bound (campaign codes). A longer
 * value would violate the store's CHECK and cost the whole row, so it is
 * dropped instead.
 */
export const boundedText = (value: unknown, maxLength: number): string | null => {
  const raw = text(value);
  return raw === null || raw.length > maxLength ? null : raw;
};

/** ISO 639-1 language code (`de`, `en`); `de-DE` and `DE` are reduced to `de`. */
export const languageCode = (value: unknown): string | null => {
  const raw = text(value)?.toLowerCase();
  if (raw === undefined) return null;
  const match = /^([a-z]{2})(?:[-_][a-z0-9]+)?$/.exec(raw);
  return match?.[1] ?? null;
};

/** Lower-case enum-like provider value (`shop`, `auto_closed`); anything else is dropped. */
export const enumValue = (value: unknown): string | null => {
  const raw = text(value)?.toLowerCase();
  if (raw === undefined) return null;
  return /^[a-z][a-z0-9_]{0,49}$/.test(raw) ? raw : null;
};

/** Chip (tag) numbers, e.g. in the names of chip swaps and money transfers. */
export const TAG_NUMBER_PATTERN = /\b[0-9A-Fa-f]{12,20}\b/g;

/**
 * GET position types whose name carries chip numbers ("Tagswap, <tag> ->
 * <tag>", money transfers between chips). Only these are scrubbed, so EAN or
 * article numbers in the names of other positions stay intact. The same list
 * is used by the get-store CHECK `get_transaction_item_name_without_tag_number`.
 */
export const TAG_NUMBER_ITEM_TYPES: ReadonlySet<string> = new Set([
  "MoneyTransfer",
  "TagRestoreToNewTagDest",
  "TagRestoreToNewTagSrc"
]);

/** Replaces chip numbers in the name of a chip position by `[tag]`; other names are kept. */
export const withoutTagNumbers = (value: unknown, itemType: unknown): string | null => {
  const name = text(value);
  if (name === null) return null;
  return typeof itemType === "string" && TAG_NUMBER_ITEM_TYPES.has(itemType)
    ? name.replace(TAG_NUMBER_PATTERN, "[tag]")
    : name;
};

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

import { createHash } from "node:crypto";

const canonical = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry)])
    );
  return value ?? null;
};

/** Stable SHA-256 (hex) over the canonical JSON of a value: sorted keys, dates as ISO strings. */
export const sha256 = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");

/** Row hash of a fact row: the first 32 hex characters (`row_hash ~ '^[0-9a-f]{32}$'`). */
export const rowHash = (columns: Record<string, unknown>): string => sha256(columns).slice(0, 32);

/** Content hash of a partition: SHA-256 over the sorted row hashes. */
export const contentHash = (rowHashes: readonly string[]): string => sha256([...rowHashes].sort());

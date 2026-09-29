import type { MirrorRow } from "./mirror.js";

/**
 * Plain-text guard. Every projected row is compared with the personal and
 * secret values of the provider record it came from (e-mail, names, street,
 * barcodes, receipt and chip numbers, …). A column that still contains one of
 * them is emptied and reported, so a mapping mistake can never write such a
 * value to a store. Only column names are reported, never values.
 */
const SENSITIVE_KEYS = new Set([
  "mail",
  "email",
  "firstname",
  "lastname",
  "first_name",
  "last_name",
  "givenName",
  "familyName",
  "street",
  "barcode",
  "barcode_value",
  "qrcode_value",
  "ticketnumber",
  "masterBarcode",
  "receiptNr",
  "tagSession",
  "tagSessions",
  "tagNr",
  "iban",
  "pin",
  "customer_ip",
  "invoiceUrl",
  "invoicePdfUrl",
  "ticket_link",
  // Audit H1: company and contact names, staff names, invoice numbers and
  // redeemed codes (stored only as flag or HMAC).
  "company_name",
  "companyName",
  "contactName",
  "contactEmail",
  "workerGivenName",
  "workerFamilyName",
  "operatorGivenName",
  "operatorFamilyName",
  "bill_number",
  "used_code"
]);

/** Short or letter-free values (house numbers, postcodes, amounts) are too ambiguous to compare. */
const comparable = (value: string): boolean => value.length >= 5 && /[A-Za-z@]/.test(value);

const collect = (value: unknown, found: Set<string>, depth: number): void => {
  if (depth > 3 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, found, depth + 1);
    return;
  }
  const record = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(record)) {
    const sensitive =
      SENSITIVE_KEYS.has(key) ||
      // The EAN of a ticket validation is the scanned ticket's barcode.
      (key === "productEan" && record.type === "TicketValidation");
    if (sensitive && typeof entry === "string" && comparable(entry.trim())) found.add(entry.trim());
    else if (sensitive && Array.isArray(entry))
      for (const item of entry)
        if (typeof item === "string" && comparable(item.trim())) found.add(item.trim());
    if (typeof entry === "object") collect(entry, found, depth + 1);
  }
};

/** Personal and secret values of one provider record (including nested positions). */
export const sensitiveValues = (record: unknown): readonly string[] => {
  const found = new Set<string>();
  collect(record, found, 0);
  return [...found];
};

export interface GuardedRow {
  readonly row: MirrorRow;
  /** Columns that were emptied because they contained a plain-text value. */
  readonly redactedColumns: readonly string[];
}

/** Empties every column of `row` that contains one of `secrets`. */
export const guardPlaintext = (row: MirrorRow, secrets: readonly string[]): GuardedRow => {
  if (secrets.length === 0) return { row, redactedColumns: [] };
  const redactedColumns: string[] = [];
  const columns: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row.columns)) {
    // HMAC columns are hex digests of exactly these values; a hit there is chance.
    if (column.endsWith("_hmac")) {
      columns[column] = value;
      continue;
    }
    const serialized =
      typeof value === "string"
        ? value
        : value !== null && typeof value === "object"
          ? JSON.stringify(value)
          : null;
    if (serialized !== null && secrets.some((secret) => serialized.includes(secret))) {
      redactedColumns.push(column);
      columns[column] = null;
    } else columns[column] = value;
  }
  return redactedColumns.length === 0
    ? { row, redactedColumns }
    : { row: { ...row, columns }, redactedColumns };
};

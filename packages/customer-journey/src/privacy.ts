/**
 * Display masking for personal and security-relevant identifiers. The report
 * is meant for operators; masking is on by default so it can be shared or
 * pasted into a ticket without exposing barcodes, e-mail addresses or chip ids.
 */
export interface Masker {
  readonly enabled: boolean;
  barcode(value: string | null): string | null;
  email(value: string): string;
  identifier(value: string): string;
  tagSession(value: string): string;
}

const tail = (value: string, visible: number): string =>
  value.length <= visible ? "•".repeat(value.length) : `••••${value.slice(-visible)}`;

export const createMasker = (enabled: boolean): Masker => ({
  enabled,
  barcode: (value) => (value === null || !enabled ? value : tail(value, 4)),
  email: (value) => {
    if (!enabled) return value;
    const at = value.indexOf("@");
    if (at < 1) return tail(value, 2);
    return `${value[0]}***${value.slice(at)}`;
  },
  identifier: (value) => (!enabled || value.length <= 6 ? value : `${value.slice(0, 4)}…`),
  tagSession: (value) => (!enabled ? value : tail(value, 4))
});

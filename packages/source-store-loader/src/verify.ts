import type { Pool } from "pg";

import type { ResourceLoadResult, SourceFacts } from "./load.js";

export interface VerificationCheck {
  readonly name: string;
  readonly expected: string;
  readonly actual: string;
  readonly ok: boolean;
}

export interface VerificationReport {
  readonly checks: readonly VerificationCheck[];
  readonly tableCounts: Readonly<Record<string, number>>;
  readonly linkage: Readonly<Record<string, string>>;
}

const scalar = async (
  pool: Pool,
  tenantKey: string,
  sql: string,
  extra: readonly unknown[] = []
): Promise<string> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
    const result = await client.query<{ value: string | null }>(sql, [tenantKey, ...extra]);
    await client.query("COMMIT");
    return result.rows[0]?.value ?? "0";
  } finally {
    client.release();
  }
};

const percent = (part: number, whole: number): string =>
  whole === 0 ? "–" : `${((part / whole) * 100).toFixed(1)} % (${part}/${whole})`;

/**
 * Compares what the provider APIs delivered with what arrived in the stores:
 * row counts per mirror table, provider sums, foreign-key resolution and the
 * TicketPAY-to-GET bridge coverage.
 */
export const verifyStores = async (input: {
  readonly tenantKey: string;
  readonly ticketpayPool?: Pool | undefined;
  readonly getPool?: Pool | undefined;
  readonly results: readonly ResourceLoadResult[];
  readonly facts: SourceFacts;
  /** False when nothing was read from the APIs (e.g. `--derive-get`), so provider sums are not compared. */
  readonly factsFromProviders?: boolean;
  /** Events and projects of this run; provider sums are compared only within them. */
  readonly ticketpayEventIds?: readonly (string | number)[];
  readonly getProjectIds?: readonly string[];
}): Promise<VerificationReport> => {
  const events = input.ticketpayEventIds?.map(String) ?? null;
  const projects = input.getProjectIds ?? null;
  const compareFacts = input.factsFromProviders ?? true;
  const t = input.tenantKey;
  const checks: VerificationCheck[] = [];
  const tableCounts: Record<string, number> = {};
  const linkage: Record<string, string> = {};

  const expectedByTable = new Map<string, { pool: Pool; expected: number }>();
  for (const result of input.results) {
    const pool = result.store === "ticketpay" ? input.ticketpayPool : input.getPool;
    if (pool === undefined) continue;
    for (const [table, written] of Object.entries(result.writtenByTable)) {
      const entry = expectedByTable.get(table) ?? { pool, expected: 0 };
      entry.expected += written;
      expectedByTable.set(table, entry);
    }
    checks.push({
      name: `${result.store}:${result.resource} ohne Ablehnung`,
      expected: `${result.read} gelesen`,
      actual: `${result.written} geschrieben, ${result.rejected} abgelehnt${
        result.rejected > 0 ? ` ${JSON.stringify(result.rejectionReasons)}` : ""
      }`,
      ok: result.rejected === 0
    });
  }
  for (const [table, { pool, expected }] of expectedByTable) {
    const count = Number(
      await scalar(pool, t, `SELECT count(*)::text AS value FROM ${table} WHERE tenant_key = $1`)
    );
    tableCounts[table] = count;
    checks.push({
      name: `Zeilen in ${table}`,
      expected: String(expected),
      actual: String(count),
      ok: count >= expected
    });
  }

  if (compareFacts && input.ticketpayPool !== undefined) {
    const pool = input.ticketpayPool;
    const orderCents = Number(
      await scalar(
        pool,
        t,
        "SELECT COALESCE(sum(amount_cents), 0)::text AS value FROM ticketpay.tp_shop_order WHERE tenant_key = $1 AND ($2::text[] IS NULL OR event_source_id = ANY($2::text[]))",
        [events]
      )
    );
    checks.push({
      name: "Summe TicketPAY-Aufträge (Cent)",
      expected: String(input.facts.ticketpayOrderAmountCents),
      actual: String(orderCents),
      ok: orderCents === input.facts.ticketpayOrderAmountCents
    });
    for (const [label, table, rowColumn, sourceColumn] of [
      ["Tickets → Auftrag", "ticketpay.tp_ticket", "order_row_id", "order_source_id"],
      ["Tickets → Produkt", "ticketpay.tp_ticket", "product_row_id", "product_source_id"],
      ["Tickets → Event", "ticketpay.tp_ticket", "event_row_id", "event_source_id"],
      ["Zahlungen → Auftrag", "ticketpay.tp_transaction", "order_row_id", "order_source_id"],
      ["Gebühren → Auftrag", "ticketpay.tp_fee", "order_row_id", "order_source_id"],
      ["Aufträge → Event", "ticketpay.tp_shop_order", "event_row_id", "event_source_id"]
    ] as const) {
      const [resolved, total] = (
        await scalar(
          pool,
          t,
          `SELECT count(${rowColumn})::text || '/' || count(${sourceColumn})::text AS value FROM ${table} WHERE tenant_key = $1`
        )
      )
        .split("/")
        .map(Number);
      linkage[label] = percent(resolved ?? 0, total ?? 0);
    }
  }

  if (input.getPool !== undefined) {
    const pool = input.getPool;
    const realCredits = Number(
      await scalar(
        pool,
        t,
        "SELECT COALESCE(sum(real_credits_gross), 0)::text AS value FROM get.get_transaction WHERE tenant_key = $1 AND ($2::text[] IS NULL OR project_source_id = ANY($2::text[]))",
        [projects]
      )
    );
    if (compareFacts)
      checks.push({
        name: "Summe GET real Credits",
        expected: input.facts.getRealCredits.toFixed(2),
        actual: realCredits.toFixed(2),
        ok: Math.abs(realCredits - input.facts.getRealCredits) < 0.005
      });
    const items = Number(
      await scalar(
        pool,
        t,
        `SELECT count(*)::text AS value FROM get.get_transaction_item i
          JOIN get.get_transaction tx ON tx.tenant_key = i.tenant_key AND tx.row_id = i.transaction_row_id
         WHERE i.tenant_key = $1 AND ($2::text[] IS NULL OR tx.project_source_id = ANY($2::text[]))`,
        [projects]
      )
    );
    if (compareFacts)
      checks.push({
        name: "GET-Transaktionspositionen",
        expected: String(input.facts.getTransactionItems),
        actual: String(items),
        ok: items === input.facts.getTransactionItems
      });
    for (const [label, sql] of [
      [
        "Tag-Zuordnung → GET-Ticket",
        "SELECT count(ticket_row_id)::text || '/' || count(ticket_source_id)::text AS value FROM get.get_tag_assignment WHERE tenant_key = $1"
      ],
      [
        "Transaktion mit Chip-Session",
        "SELECT count(tag_session_hmac)::text || '/' || count(*)::text AS value FROM get.get_transaction WHERE tenant_key = $1"
      ],
      [
        "Position → Buchungskategorie",
        "SELECT count(accounting_category_row_id)::text || '/' || count(accounting_category_source_id)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1"
      ],
      [
        "Position → GET-Variante",
        "SELECT count(product_variant_row_id)::text || '/' || count(product_variant_source_id)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1"
      ],
      [
        "Transaktion → Standort (Site)",
        "SELECT count(site_row_id)::text || '/' || count(site_source_id)::text AS value FROM get.get_transaction WHERE tenant_key = $1"
      ],
      [
        "Transaktion → Einheit (Unit)",
        "SELECT count(unit_row_id)::text || '/' || count(unit_source_id)::text AS value FROM get.get_transaction WHERE tenant_key = $1"
      ],
      [
        "Position → GET-Produkt",
        "SELECT count(product_row_id)::text || '/' || count(product_source_id)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1"
      ],
      [
        "Chip der Tag-Zuordnung hat Transaktionen",
        `SELECT count(DISTINCT a.tag_session_hmac) FILTER (WHERE EXISTS (
            SELECT 1 FROM get.get_transaction tx WHERE tx.tenant_key = a.tenant_key AND tx.tag_session_hmac = a.tag_session_hmac))::text
          || '/' || count(DISTINCT a.tag_session_hmac)::text AS value
         FROM get.get_tag_assignment a WHERE a.tenant_key = $1`
      ]
    ] as const) {
      const [part, whole] = (await scalar(pool, t, sql)).split("/").map(Number);
      linkage[label] = percent(part ?? 0, whole ?? 0);
    }

    // Bridge coverage: the same barcode HMAC exists on both sides.
    if (!compareFacts) return { checks, tableCounts, linkage };
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_key', $1, true)", [t]);
      const rows = await client.query<{ barcode_hmac: string; from_ticketpay: boolean }>(
        `SELECT barcode_hmac, (source_name ILIKE '%ticketpay%') AS from_ticketpay
           FROM get.get_ticket WHERE tenant_key = $1 AND barcode_hmac IS NOT NULL`,
        [t]
      );
      await client.query("COMMIT");
      const getFromTicketpay = rows.rows.filter((row) => row.from_ticketpay);
      const matched = getFromTicketpay.filter((row) =>
        input.facts.ticketpayTicketBarcodeHmacs.has(row.barcode_hmac)
      ).length;
      const anyMatched = rows.rows.filter((row) =>
        input.facts.ticketpayTicketBarcodeHmacs.has(row.barcode_hmac)
      ).length;
      linkage["GET-Tickets aus TicketPAY mit TicketPAY-Ticket (Barcode-HMAC)"] = percent(
        matched,
        getFromTicketpay.length
      );
      linkage["TicketPAY-Tickets mit GET-Ticket (Barcode-HMAC)"] = percent(
        anyMatched,
        input.facts.ticketpayTicketBarcodeHmacs.size
      );
    } finally {
      client.release();
    }
  }
  return { checks, tableCounts, linkage };
};

/** Human-readable report; contains counts and ratios only, never record data. */
export const formatVerification = (
  report: VerificationReport,
  results: readonly ResourceLoadResult[]
): string => {
  const lines = [
    "Ladung",
    ...results.map(
      (r) =>
        `  ${r.store}:${r.resource.padEnd(22)} gelesen ${String(r.read).padStart(7)}  geschrieben ${String(r.written).padStart(7)}  abgelehnt ${String(r.rejected).padStart(5)}  ${r.seconds} s`
    )
  ];
  lines.push("", "Prüfungen");
  for (const check of report.checks) {
    lines.push(
      `  [${check.ok ? "OK" : "!!"}] ${check.name}: erwartet ${check.expected}, im Store ${check.actual}`
    );
  }
  lines.push("", "Verknüpfungen");
  for (const [label, value] of Object.entries(report.linkage)) lines.push(`  ${label}: ${value}`);
  return `${lines.join("\n")}\n`;
};

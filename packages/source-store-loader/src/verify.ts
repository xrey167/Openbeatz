import type { Pool } from "pg";

import { PRODUCT_EAN_ITEM_TYPES } from "./get-mapping.js";
import type { ResourceLoadResult, SourceFacts } from "./load.js";
import { TAG_NUMBER_ITEM_TYPES } from "./values.js";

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

const query = async <T extends object>(
  pool: Pool,
  tenantKey: string,
  sql: string,
  extra: readonly unknown[] = []
): Promise<T[]> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
    const result = await client.query<T>(sql, [tenantKey, ...extra]);
    await client.query("COMMIT");
    return result.rows;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

const scalar = async (
  pool: Pool,
  tenantKey: string,
  sql: string,
  extra: readonly unknown[] = []
): Promise<string> =>
  (await query<{ value: string | null }>(pool, tenantKey, sql, extra))[0]?.value ?? "0";

const percent = (part: number, whole: number): string =>
  whole === 0 ? "–" : `${((part / whole) * 100).toFixed(1)} % (${part}/${whole})`;

const ratio = async (
  pool: Pool,
  tenantKey: string,
  sql: string,
  extra: readonly unknown[] = []
) => {
  const [part, whole] = (await scalar(pool, tenantKey, sql, extra)).split("/").map(Number);
  return percent(part ?? 0, whole ?? 0);
};

/** An e-mail address anywhere in a text value. */
const EMAIL_PATTERN = "[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}";
/** A chip (tag) number: 12–20 hex digits as a word. */
const TAG_NUMBER_PATTERN = "\\m[0-9A-Fa-f]{12,20}\\M";
/** A chip-like number outside chip positions: 12–20 hex digits with at least one letter and one digit. */
const CHIP_LIKE_PATTERN = "\\m(?=[0-9A-Fa-f]*[A-Fa-f])(?=[0-9A-Fa-f]*[0-9])[0-9A-Fa-f]{12,20}\\M";
const sqlList = (values: Iterable<string>): string =>
  [...values].map((value) => `'${value.replace(/'/g, "''")}'`).join(", ");
const CHIP_ITEM_TYPES = sqlList(TAG_NUMBER_ITEM_TYPES);
const EAN_ITEM_TYPES = sqlList(PRODUCT_EAN_ITEM_TYPES);
const INTEGRATION_SOURCE_NAME = "^[A-Za-z]+Api_[0-9]+$";

export interface PlaintextFinding {
  readonly name: string;
  readonly count: number;
}

/**
 * Plain-text guard over a whole store: counts values that must never be
 * stored (e-mail addresses in any text column, ticket barcodes of GET
 * validations, staff names as ticket source, type names of hand-made tickets,
 * chip numbers in position names). Returns counts only, never values.
 */
export const plaintextFindings = async (
  pool: Pool,
  tenantKey: string,
  store: "ticketpay" | "get"
): Promise<PlaintextFinding[]> => {
  const findings: PlaintextFinding[] = [];
  const columns = await query<{ table_name: string; column_name: string }>(
    pool,
    tenantKey,
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE $1::text IS NOT NULL AND table_schema = $2 AND data_type = 'text'
        AND column_name NOT LIKE '%\\_hmac' AND column_name NOT LIKE '%source\\_id'
        AND column_name NOT IN ('tenant_key', 'source_id')
        AND table_name IN (SELECT table_name FROM information_schema.tables
                            WHERE table_schema = $2 AND table_type = 'BASE TABLE')
      ORDER BY table_name, ordinal_position`,
    [store]
  );
  const byTable = new Map<string, string[]>();
  for (const { table_name: table, column_name: column } of columns) {
    if (!/^[a-z_][a-z0-9_]*$/.test(table) || !/^[a-z_][a-z0-9_]*$/.test(column)) continue;
    byTable.set(table, [...(byTable.get(table) ?? []), column]);
  }
  for (const [table, names] of byTable) {
    const condition = names.map((column) => `${column} ~ $2`).join(" OR ");
    const count = Number(
      await scalar(
        pool,
        tenantKey,
        `SELECT count(*)::text AS value FROM ${store}.${table} WHERE tenant_key = $1 AND (${condition})`,
        [EMAIL_PATTERN]
      )
    );
    if (count > 0) findings.push({ name: `E-Mail-Adresse in ${store}.${table}`, count });
  }
  if (store === "get") {
    for (const [name, sql] of [
      [
        "Ticket-Barcode im Klartext (TicketValidation.product_ean)",
        "SELECT count(*)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1 AND item_type = 'TicketValidation' AND product_ean IS NOT NULL"
      ],
      [
        "Klartext-EAN bei Positionstyp ohne Produktbezug",
        `SELECT count(*)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1 AND product_ean IS NOT NULL AND item_type NOT IN (${EAN_ITEM_TYPES})`
      ],
      [
        "Chipnummer in Positionsnamen",
        `SELECT count(*)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1 AND item_type IN (${CHIP_ITEM_TYPES}) AND name ~ '${TAG_NUMBER_PATTERN}'`
      ],
      [
        "Mögliche Chipnummer in anderen Positionsnamen",
        `SELECT count(*)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1 AND item_type NOT IN (${CHIP_ITEM_TYPES}) AND name ~ '${CHIP_LIKE_PATTERN}'`
      ],
      [
        "Freitext statt Integrationsname in get_ticket.source_name",
        `SELECT count(*)::text AS value FROM get.get_ticket WHERE tenant_key = $1 AND source_name IS NOT NULL AND source_name <> 'manual' AND source_name !~ '${INTEGRATION_SOURCE_NAME}'`
      ],
      [
        "Tickettypname ohne Integrationsherkunft",
        `SELECT count(*)::text AS value FROM get.get_ticket WHERE tenant_key = $1 AND (ticket_type_name IS NOT NULL OR ticket_type_alias IS NOT NULL) AND (source_name IS NULL OR source_name !~ '${INTEGRATION_SOURCE_NAME}')`
      ]
    ] as const) {
      const count = Number(await scalar(pool, tenantKey, sql));
      if (count > 0) findings.push({ name, count });
    }
  }
  return findings;
};

/** Optional TicketPAY parent links that must be resolved once source id and parent are loaded. */
const TICKETPAY_PARENT_CHECKS = [
  ["Tickets → Auftrag", "ticketpay.tp_ticket", "order_row_id", "order_source_id"],
  ["Tickets → Produkt", "ticketpay.tp_ticket", "product_row_id", "product_source_id"],
  ["Tickets → Event", "ticketpay.tp_ticket", "event_row_id", "event_source_id"],
  [
    "Tickets → Vorgängerticket",
    "ticketpay.tp_ticket",
    "parent_ticket_row_id",
    "parent_ticket_source_id"
  ],
  ["Zahlungen → Auftrag", "ticketpay.tp_transaction", "order_row_id", "order_source_id"],
  ["Gebühren → Auftrag", "ticketpay.tp_fee", "order_row_id", "order_source_id"],
  ["Aufträge → Event", "ticketpay.tp_shop_order", "event_row_id", "event_source_id"],
  [
    "Aufträge → Elternauftrag",
    "ticketpay.tp_shop_order",
    "parent_order_row_id",
    "parent_order_source_id"
  ],
  ["Stornos → storniertes Objekt", "ticketpay.tp_cancellation", "related_record_row_id", null]
] as const;

/** Main mirror table and the column naming its event or project. */
const SCOPED_TABLES: Readonly<Record<string, string>> = {
  "ticketpay.tp_product": "event_source_id",
  "ticketpay.tp_campaign": "event_source_id",
  "ticketpay.tp_shop_order": "event_source_id",
  "ticketpay.tp_ticket": "event_source_id",
  "ticketpay.tp_transaction": "event_source_id",
  "ticketpay.tp_fee": "event_source_id",
  "ticketpay.tp_cancellation": "event_source_id",
  "ticketpay.tp_voucher": "event_source_id",
  "ticketpay.tp_visitor_snapshot": "event_source_id",
  "get.get_ticket": "project_source_id",
  "get.get_tag_assignment": "project_source_id",
  "get.get_transaction": "project_source_id"
};

/**
 * Compares what the provider APIs delivered with what arrived in the stores:
 * row counts per mirror table and per event/project, provider sums,
 * foreign-key resolution per event, campaign plausibility (audit H16), the
 * plain-text guard and the TicketPAY-to-GET bridge coverage.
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
  const expectedByScope = new Map<
    string,
    { pool: Pool; table: string; scope: string; expected: number }
  >();
  for (const result of input.results) {
    const pool = result.store === "ticketpay" ? input.ticketpayPool : input.getPool;
    if (pool === undefined) continue;
    for (const [table, written] of Object.entries(result.writtenByTable)) {
      const entry = expectedByTable.get(table) ?? { pool, expected: 0 };
      entry.expected += written;
      expectedByTable.set(table, entry);
      if (result.scope !== undefined && SCOPED_TABLES[table] !== undefined) {
        const key = `${table}\u0000${result.scope}`;
        const scoped = expectedByScope.get(key) ?? {
          pool,
          table,
          scope: result.scope,
          expected: 0
        };
        scoped.expected += written;
        expectedByScope.set(key, scoped);
      }
    }
    checks.push({
      name: `${result.store}:${result.resource}${result.scope === undefined ? "" : ` [${result.scope}]`} ohne Ablehnung`,
      expected: `${result.read} gelesen`,
      actual: `${result.written} geschrieben, ${result.rejected} abgelehnt${
        result.rejected > 0 ? ` ${JSON.stringify(result.rejectionReasons)}` : ""
      }`,
      ok: result.rejected === 0
    });
    if (result.redacted > 0)
      checks.push({
        name: `${result.store}:${result.resource} Klartextwächter beim Laden`,
        expected: "0 geleerte Spalten",
        actual: JSON.stringify(result.redactedColumns),
        ok: false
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
  // Completeness per event/project: every record written for it is in the store.
  for (const { pool, table, scope, expected } of expectedByScope.values()) {
    const column = SCOPED_TABLES[table] as string;
    const count = Number(
      await scalar(
        pool,
        t,
        `SELECT count(*)::text AS value FROM ${table} WHERE tenant_key = $1 AND ${column} = $2`,
        [scope]
      )
    );
    checks.push({
      name: `Vollständigkeit ${table} [${scope}]`,
      expected: String(expected),
      actual: String(count),
      ok: count >= expected
    });
  }

  if (input.ticketpayPool !== undefined) {
    const pool = input.ticketpayPool;
    if (compareFacts) {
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
    }
    for (const [label, table, rowColumn, sourceColumn] of TICKETPAY_PARENT_CHECKS) {
      const source =
        sourceColumn ??
        "(CASE WHEN related_resource IN ('tickets', 'shop_orders') THEN related_source_id END)";
      linkage[label] = await ratio(
        pool,
        t,
        `SELECT count(${rowColumn})::text || '/' || count(${source})::text AS value FROM ${table} WHERE tenant_key = $1`
      );
      // A loaded parent that is still unlinked is a loader error (audit B5).
      const parentTable = sourceColumn === null ? null : parentTableOf(table, rowColumn);
      for (const event of events ?? []) {
        const open = Number(
          await scalar(
            pool,
            t,
            sourceColumn === null
              ? `SELECT count(*)::text AS value FROM ticketpay.tp_cancellation c
                  WHERE c.tenant_key = $1 AND c.event_source_id = $2 AND c.related_record_row_id IS NULL
                    AND ((c.related_resource = 'tickets' AND EXISTS (SELECT 1 FROM ticketpay.tp_ticket p WHERE p.tenant_key = $1 AND p.source_id = c.related_source_id))
                      OR (c.related_resource = 'shop_orders' AND EXISTS (SELECT 1 FROM ticketpay.tp_shop_order p WHERE p.tenant_key = $1 AND p.source_id = c.related_source_id)))`
              : `SELECT count(*)::text AS value FROM ${table} c
                  WHERE c.tenant_key = $1 AND c.event_source_id = $2
                    AND c.${sourceColumn} IS NOT NULL AND c.${rowColumn} IS NULL
                    AND EXISTS (SELECT 1 FROM ${parentTable as string} p WHERE p.tenant_key = $1 AND p.source_id = c.${sourceColumn})`,
            [event]
          )
        );
        checks.push({
          name: `${label} verknüpft [${event}]`,
          expected: "0 offen bei geladenem Elternsatz",
          actual: `${open} offen`,
          ok: open === 0
        });
      }
    }
    for (const event of events ?? []) {
      // H16: campaign revenue is in cents and cannot exceed the paid order volume.
      const row = (
        await query<{ campaign: string; orders: string }>(
          pool,
          t,
          `SELECT COALESCE((SELECT sum(revenue_cents) FROM ticketpay.tp_campaign
                             WHERE tenant_key = $1 AND event_source_id = $2), 0)::text AS campaign,
                  COALESCE((SELECT sum(amount_cents) FROM ticketpay.tp_shop_order
                             WHERE tenant_key = $1 AND event_source_id = $2 AND paid), 0)::text AS orders`,
          [event]
        )
      )[0];
      const campaign = Number(row?.campaign ?? 0);
      const orders = Number(row?.orders ?? 0);
      checks.push({
        name: `Kampagnenumsatz ≤ bezahltes Auftragsvolumen (Cent) [${event}]`,
        expected: `≤ ${orders}`,
        actual: String(campaign),
        ok: campaign <= orders
      });
      linkage[`Bezahlte Aufträge mit Zahlartcode [${event}]`] = await ratio(
        pool,
        t,
        `SELECT count(payment_method_code) FILTER (WHERE paid)::text || '/' || count(*) FILTER (WHERE paid)::text AS value
           FROM ticketpay.tp_shop_order WHERE tenant_key = $1 AND event_source_id = $2`,
        [event]
      );
      // B6: basic term of the order amount = Σ (ticket price + ticket fee) of its tickets
      // (both in cents; the full rule with premium, shipping, gift wrap and code is in audit 6.1).
      linkage[`Shop-Aufträge = Σ(Preis + Ticketgebühr) [${event}]`] = await ratio(
        pool,
        t,
        `SELECT count(*) FILTER (WHERE o.amount_cents = s.total)::text || '/' || count(*)::text AS value
           FROM ticketpay.tp_shop_order o
           JOIN (SELECT order_row_id, sum(COALESCE(price_cents, 0) + COALESCE(ticket_fee_cents, 0)) AS total
                   FROM ticketpay.tp_ticket WHERE tenant_key = $1 GROUP BY order_row_id) s
             ON s.order_row_id = o.row_id
          WHERE o.tenant_key = $1 AND o.event_source_id = $2 AND o.paid AND o.channel = 'shop'`,
        [event]
      );
    }
    for (const finding of await plaintextFindings(pool, t, "ticketpay"))
      checks.push({
        name: `Klartextwächter: ${finding.name}`,
        expected: "0",
        actual: String(finding.count),
        ok: false
      });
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
    if (compareFacts) {
      checks.push({
        name: "GET-Transaktionspositionen",
        expected: String(input.facts.getTransactionItems),
        actual: String(items),
        ok: items === input.facts.getTransactionItems
      });
      for (const [project, expected] of Object.entries(input.facts.getTransactionItemsByProject)) {
        const count = Number(
          await scalar(
            pool,
            t,
            `SELECT count(*)::text AS value FROM get.get_transaction_item i
              JOIN get.get_transaction tx ON tx.tenant_key = i.tenant_key AND tx.row_id = i.transaction_row_id
             WHERE i.tenant_key = $1 AND tx.project_source_id = $2`,
            [project]
          )
        );
        checks.push({
          name: `Vollständigkeit get.get_transaction_item [${project}]`,
          expected: String(expected),
          actual: String(count),
          ok: count >= expected
        });
      }
    }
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
        "Transaktion mit Zahlart",
        "SELECT count(COALESCE(payment_name, payment_provider, payment_brand))::text || '/' || count(*)::text AS value FROM get.get_transaction WHERE tenant_key = $1"
      ],
      [
        "Ticketeinlass mit Barcode-HMAC",
        "SELECT count(ticket_barcode_hmac)::text || '/' || count(*)::text AS value FROM get.get_transaction_item WHERE tenant_key = $1 AND item_type = 'TicketValidation'"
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
      linkage[label] = await ratio(pool, t, sql);
    }
    for (const finding of await plaintextFindings(pool, t, "get"))
      checks.push({
        name: `Klartextwächter: ${finding.name}`,
        expected: "0",
        actual: String(finding.count),
        ok: false
      });

    Object.assign(linkage, await bridgeCoverage(input, pool, compareFacts));
  }
  return { checks, tableCounts, linkage };
};

const parentTableOf = (table: string, rowColumn: string): string => {
  switch (rowColumn) {
    case "order_row_id":
    case "parent_order_row_id":
      return "ticketpay.tp_shop_order";
    case "product_row_id":
      return "ticketpay.tp_product";
    case "event_row_id":
      return "ticketpay.tp_event";
    case "parent_ticket_row_id":
      return "ticketpay.tp_ticket";
    default:
      throw new TypeError(`no parent table for ${table}.${rowColumn}`);
  }
};

/**
 * Bridge coverage (audit M3): the same barcode or external-id HMAC on both
 * sides. It is measured from the stores, independent of what this run read;
 * without the TicketPAY store it falls back to this run's TicketPAY tickets,
 * and without either it reports "nicht gemessen".
 */
const bridgeCoverage = async (
  input: {
    readonly tenantKey: string;
    readonly ticketpayPool?: Pool | undefined;
    readonly facts: SourceFacts;
  },
  getPool: Pool,
  compareFacts: boolean
): Promise<Record<string, string>> => {
  const t = input.tenantKey;
  let ticketpayBarcodes: Set<string>;
  let ticketpayExternalIds: Set<string> | null = null;
  if (input.ticketpayPool !== undefined) {
    const rows = await query<{
      barcode_hmac: string | null;
      external_ticket_id_hmac: string | null;
    }>(
      input.ticketpayPool,
      t,
      "SELECT barcode_hmac, external_ticket_id_hmac FROM ticketpay.tp_ticket WHERE tenant_key = $1"
    );
    ticketpayBarcodes = new Set(
      rows.flatMap((row) => (row.barcode_hmac === null ? [] : [row.barcode_hmac]))
    );
    ticketpayExternalIds = new Set(
      rows.flatMap((row) =>
        row.external_ticket_id_hmac === null ? [] : [row.external_ticket_id_hmac]
      )
    );
  } else if (compareFacts && input.facts.ticketpayTicketBarcodeHmacs.size > 0) {
    ticketpayBarcodes = input.facts.ticketpayTicketBarcodeHmacs;
  } else {
    return {
      "GET-Tickets aus TicketPAY mit TicketPAY-Ticket (Barcode-HMAC)": "nicht gemessen",
      "TicketPAY-Tickets mit GET-Ticket (Barcode-HMAC)": "nicht gemessen"
    };
  }
  const rows = await query<{
    barcode_hmac: string | null;
    external_id_hmac: string | null;
    from_ticketpay: boolean;
  }>(
    getPool,
    t,
    `SELECT barcode_hmac, external_id_hmac, (source_name ILIKE 'ticketpay%') AS from_ticketpay
       FROM get.get_ticket WHERE tenant_key = $1`
  );
  const getBarcodes = new Set(
    rows.flatMap((row) => (row.barcode_hmac === null ? [] : [row.barcode_hmac]))
  );
  const fromTicketpay = rows.filter((row) => row.from_ticketpay && row.barcode_hmac !== null);
  const linkage: Record<string, string> = {
    "GET-Tickets aus TicketPAY mit TicketPAY-Ticket (Barcode-HMAC)": percent(
      fromTicketpay.filter((row) => ticketpayBarcodes.has(row.barcode_hmac as string)).length,
      fromTicketpay.length
    ),
    "TicketPAY-Tickets mit GET-Ticket (Barcode-HMAC)": percent(
      [...ticketpayBarcodes].filter((hmac) => getBarcodes.has(hmac)).length,
      ticketpayBarcodes.size
    )
  };
  if (ticketpayExternalIds !== null) {
    const withExternalId = rows.filter(
      (row) => row.from_ticketpay && row.external_id_hmac !== null
    );
    linkage["GET-Tickets aus TicketPAY mit TicketPAY-Ticket (External-ID-HMAC)"] = percent(
      withExternalId.filter((row) => ticketpayExternalIds.has(row.external_id_hmac as string))
        .length,
      withExternalId.length
    );
  }
  return linkage;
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
        `  ${r.store}:${r.resource.padEnd(22)}${r.scope === undefined ? "" : ` [${r.scope}]`} gelesen ${String(r.read).padStart(7)}  geschrieben ${String(r.written).padStart(7)}  abgelehnt ${String(r.rejected).padStart(5)}  ${r.seconds} s`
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

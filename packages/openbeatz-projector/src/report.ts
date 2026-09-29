import type { Queryable } from "./db.js";

/**
 * Aggregates of the OpenBeatz Store after a projector run: row counts per
 * table and link rates. Counts only — no key, name or source id.
 */
export interface ProjectorReport {
  readonly tables: Readonly<Record<string, number>>;
  readonly sourceRecordsByResource: Readonly<Record<string, number>>;
  readonly relationsByKind: Readonly<Record<string, number>>;
  readonly rates: readonly LinkRate[];
  readonly chipSessionsByKind: Readonly<Record<string, number>>;
  readonly reviewByReason: Readonly<Record<string, number>>;
  readonly itemReferencesByMethod: Readonly<Record<string, number>>;
}

export interface LinkRate {
  readonly name: string;
  readonly linked: number;
  readonly total: number;
}

const TABLES = [
  "openbeatz_sync.ob_import_run",
  "openbeatz_link.ob_source_record",
  "openbeatz_link.ob_source_observation",
  "openbeatz_link.ob_source_relation",
  "openbeatz_link.ob_source_bridge",
  "openbeatz.ob_chip_session",
  "openbeatz.ob_festival",
  "openbeatz.ob_venue",
  "openbeatz.ob_event",
  "openbeatz.ob_event_day",
  "openbeatz_link.ob_event_reference",
  "openbeatz_link.ob_event_source_link",
  "openbeatz.ob_item_category",
  "openbeatz.ob_item_attribute",
  "openbeatz.ob_item_attribute_value",
  "openbeatz.ob_item",
  "openbeatz.ob_item_variant",
  "openbeatz.ob_item_variant_attribute",
  "openbeatz.ob_item_package_component",
  "openbeatz.ob_price_phase",
  "openbeatz.ob_item_sales_price",
  "openbeatz_link.ob_item_reference",
  "openbeatz_link.ob_item_source_link",
  "openbeatz_link.ob_item_mapping_rule",
  "openbeatz_link.ob_item_mapping_review",
  "openbeatz_link.ob_source_category_map"
] as const;

const grouped = async (client: Queryable, sql: string, tenantKey: string) => {
  const result = await client.query<{ key: string; count: string }>(sql, [tenantKey]);
  return Object.fromEntries(result.rows.map((row) => [row.key, Number(row.count)]));
};

/** A link rate: records of a resource (optionally of one edition) with an active path. */
const RATE_QUERIES: readonly (readonly [string, string])[] = [
  [
    "TicketPAY-Tickets mit Event (über ticketpay:events)",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_source_relation AS relation
        JOIN openbeatz_link.ob_event_source_link AS link
          ON link.tenant_key = relation.tenant_key AND link.source_record_row_id = relation.to_source_record_row_id
         AND link.link_status = 'active'
        WHERE relation.tenant_key = record.tenant_key AND relation.from_source_record_row_id = record.row_id
          AND relation.relation_kind = 'event' AND relation.relation_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'ticketpay:tickets'`
  ],
  [
    "TicketPAY-Tickets mit Artikel (über ticketpay:products)",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_source_relation AS relation
        JOIN openbeatz_link.ob_item_source_link AS link
          ON link.tenant_key = relation.tenant_key AND link.source_record_row_id = relation.to_source_record_row_id
         AND link.link_status = 'active'
        WHERE relation.tenant_key = record.tenant_key AND relation.from_source_record_row_id = record.row_id
          AND relation.relation_kind = 'item' AND relation.relation_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'ticketpay:tickets'`
  ],
  [
    "TicketPAY-Tickets gebrückt (Barcode)",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_source_bridge AS bridge
        WHERE bridge.tenant_key = record.tenant_key AND bridge.from_source_record_row_id = record.row_id
          AND bridge.bridge_key_type = 'barcode_hmac' AND bridge.relation_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'ticketpay:tickets'`
  ],
  [
    "GET-Tickets gebrückt",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_source_bridge AS bridge
        WHERE bridge.tenant_key = record.tenant_key AND bridge.to_source_record_row_id = record.row_id
          AND bridge.relation_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'get:tickets'`
  ],
  [
    "GET-Transaktionen mit Event (über get:projects)",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_source_relation AS relation
        JOIN openbeatz_link.ob_event_source_link AS link
          ON link.tenant_key = relation.tenant_key AND link.source_record_row_id = relation.to_source_record_row_id
         AND link.link_status = 'active'
        WHERE relation.tenant_key = record.tenant_key AND relation.from_source_record_row_id = record.row_id
          AND relation.relation_kind = 'event' AND relation.relation_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'get:transactions'`
  ],
  [
    "GET-Transaktionen mit Chip-Session (tag_session)",
    `SELECT (SELECT COUNT(DISTINCT relation.from_source_record_row_id) FROM openbeatz_link.ob_source_relation AS relation
              WHERE relation.tenant_key = $1 AND relation.relation_kind = 'tag_session'
                AND relation.relation_status = 'active')::text AS linked,
            (SELECT COUNT(*) FROM openbeatz_link.ob_source_record
              WHERE tenant_key = $1 AND source_resource = 'get:transactions')::text AS total`
  ],
  [
    "GET-Transaktionen bis zum TicketPAY-Auftrag (4 Hops)",
    `SELECT COUNT(DISTINCT session.from_source_record_row_id)::text AS linked,
            (SELECT COUNT(*) FROM openbeatz_link.ob_source_record
              WHERE tenant_key = $1 AND source_resource = 'get:transactions')::text AS total
     FROM openbeatz_link.ob_source_relation AS session
     JOIN openbeatz_link.ob_source_relation AS ticket
       ON ticket.tenant_key = session.tenant_key AND ticket.from_source_record_row_id = session.to_source_record_row_id
      AND ticket.relation_kind = 'ticket' AND ticket.relation_status = 'active'
     JOIN openbeatz_link.ob_source_bridge AS bridge
       ON bridge.tenant_key = session.tenant_key AND bridge.to_source_record_row_id = ticket.to_source_record_row_id
      AND bridge.relation_status = 'active' AND bridge.bridge_key_type = 'barcode_hmac'
     JOIN openbeatz_link.ob_source_relation AS orders
       ON orders.tenant_key = session.tenant_key AND orders.from_source_record_row_id = bridge.from_source_record_row_id
      AND orders.relation_kind = 'order' AND orders.relation_status = 'active'
     WHERE session.tenant_key = $1 AND session.relation_kind = 'tag_session' AND session.relation_status = 'active'`
  ],
  [
    "GET-Positionen mit Produkt oder Positionsschlüssel (item)",
    `SELECT (SELECT COUNT(DISTINCT relation.from_source_record_row_id) FROM openbeatz_link.ob_source_relation AS relation
              JOIN openbeatz_link.ob_source_record AS record
                ON record.tenant_key = relation.tenant_key AND record.row_id = relation.from_source_record_row_id
              WHERE relation.tenant_key = $1 AND relation.relation_kind = 'item'
                AND relation.relation_status = 'active' AND record.source_resource = 'get:transaction_items')::text AS linked,
            (SELECT COUNT(*) FROM openbeatz_link.ob_source_record
              WHERE tenant_key = $1 AND source_resource = 'get:transaction_items')::text AS total`
  ],
  [
    "TicketPAY-Produkte mit Artikel",
    `SELECT COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM openbeatz_link.ob_item_source_link AS link
        WHERE link.tenant_key = record.tenant_key AND link.source_record_row_id = record.row_id
          AND link.link_status = 'active'))::text AS linked,
       COUNT(*)::text AS total
     FROM openbeatz_link.ob_source_record AS record
     WHERE record.tenant_key = $1 AND record.source_resource = 'ticketpay:products'`
  ]
];

export const buildReport = async (
  client: Queryable,
  tenantKey: string
): Promise<ProjectorReport> => {
  const tables: Record<string, number> = {};
  for (const table of TABLES) {
    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${table} WHERE tenant_key = $1`,
      [tenantKey]
    );
    tables[table] = Number(result.rows[0]?.count ?? 0);
  }
  const rates: LinkRate[] = [];
  for (const [name, sql] of RATE_QUERIES) {
    const result = await client.query<{ linked: string; total: string }>(sql, [tenantKey]);
    rates.push({
      name,
      linked: Number(result.rows[0]?.linked ?? 0),
      total: Number(result.rows[0]?.total ?? 0)
    });
  }
  return {
    tables,
    sourceRecordsByResource: await grouped(
      client,
      `SELECT source_resource AS key, COUNT(*)::text AS count FROM openbeatz_link.ob_source_record
        WHERE tenant_key = $1 GROUP BY 1 ORDER BY 1`,
      tenantKey
    ),
    relationsByKind: await grouped(
      client,
      `SELECT relation_kind || ':' || relation_status AS key, COUNT(*)::text AS count
         FROM openbeatz_link.ob_source_relation WHERE tenant_key = $1 GROUP BY 1 ORDER BY 1`,
      tenantKey
    ),
    rates,
    chipSessionsByKind: await grouped(
      client,
      `SELECT session_kind || CASE WHEN bridged_ticket_record_row_id IS NULL THEN '' ELSE ':gebrückt' END AS key,
         COUNT(*)::text AS count FROM openbeatz.ob_chip_session WHERE tenant_key = $1 GROUP BY 1 ORDER BY 1`,
      tenantKey
    ),
    reviewByReason: await grouped(
      client,
      `SELECT reason_code || ':' || status AS key, COUNT(*)::text AS count
         FROM openbeatz_link.ob_item_mapping_review WHERE tenant_key = $1 GROUP BY 1 ORDER BY 1`,
      tenantKey
    ),
    itemReferencesByMethod: await grouped(
      client,
      `SELECT reference_type || ':' || link_method || ':' || status AS key, COUNT(*)::text AS count
         FROM openbeatz_link.ob_item_reference WHERE tenant_key = $1 GROUP BY 1 ORDER BY 1`,
      tenantKey
    )
  };
};

const percent = (rate: LinkRate): string =>
  rate.total === 0 ? "–" : `${((rate.linked / rate.total) * 100).toFixed(1)} %`;

export const formatReport = (report: ProjectorReport): string => {
  const lines: string[] = ["Zeilen je Tabelle:"];
  for (const [table, count] of Object.entries(report.tables)) lines.push(`  ${table}: ${count}`);
  lines.push("Quellsätze je Ressource:");
  for (const [resource, count] of Object.entries(report.sourceRecordsByResource))
    lines.push(`  ${resource}: ${count}`);
  lines.push("Relationen je Art:");
  for (const [kind, count] of Object.entries(report.relationsByKind))
    lines.push(`  ${kind}: ${count}`);
  lines.push("Verknüpfungsquoten:");
  for (const rate of report.rates)
    lines.push(`  ${rate.name}: ${rate.linked}/${rate.total} (${percent(rate)})`);
  lines.push("Chip-Sessions:");
  for (const [kind, count] of Object.entries(report.chipSessionsByKind))
    lines.push(`  ${kind}: ${count}`);
  lines.push("Artikelreferenzen (Art:Methode:Status):");
  for (const [key, count] of Object.entries(report.itemReferencesByMethod))
    lines.push(`  ${key}: ${count}`);
  lines.push("Prüfliste (Grund:Status):");
  for (const [key, count] of Object.entries(report.reviewByReason))
    lines.push(`  ${key}: ${count}`);
  return `${lines.join("\n")}\n`;
};

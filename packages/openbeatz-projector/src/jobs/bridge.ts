import { type JobContext, readSource, writeOpenbeatz } from "../context.js";
import { chunks, tableColumns } from "../db.js";
import { PROJECTOR_MAPPING_VERSION } from "../fence.js";
import { sourceDomain } from "../source-specs.js";

/** TicketPAY ticket as the bridge job reads it (HMACs only). */
export interface BridgeTicketpayTicket {
  readonly sourceId: string;
  readonly eventSourceId: string | null;
  readonly barcodeHmac: string | null;
  readonly externalIdHmac: string | null;
}

/** GET ticket as the bridge job reads it (HMACs and the loader source class only). */
export interface BridgeGetTicket {
  readonly sourceId: string;
  /** `<Name>Api_<TicketPAY event id>` for TicketPAY copies, anything else for hand-made tickets. */
  readonly sourceName: string | null;
  readonly barcodeHmac: string | null;
  readonly externalIdHmac: string | null;
}

export type BridgeKeyType = "barcode_hmac" | "external_ticket_id_hmac";

export interface BridgePair {
  readonly ticketpaySourceId: string;
  readonly getSourceId: string;
  readonly keyType: BridgeKeyType;
  readonly keyHmac: string;
}

export interface BridgeMatch {
  readonly pairs: readonly BridgePair[];
  readonly ticketpayTickets: number;
  readonly getTickets: number;
  readonly getTicketpayCopies: number;
  /** Keys present on both sides but on more than one ticket of a side. */
  readonly ambiguousKeys: number;
  /** Pairs whose GET source-name suffix names another TicketPAY event (audit M1). */
  readonly eventMismatches: number;
  /** TicketPAY tickets whose barcode and external-id partners differ (audit M2); none is bridged. */
  readonly contradictions: number;
  readonly byKeyType: Readonly<Record<BridgeKeyType, number>>;
  /** TicketPAY copies in GET (by source name) with a bridge. */
  readonly bridgedCopies: number;
}

const SOURCE_NAME = /^[A-Za-z]+Api_(\d+)$/;

/** The TicketPAY event a GET ticket was copied from, or null for hand-made tickets. */
export const ticketpayEventOfSourceName = (sourceName: string | null): string | null =>
  sourceName === null ? null : (SOURCE_NAME.exec(sourceName.trim())?.[1] ?? null);

const uniqueIndex = <T>(items: readonly T[], key: (item: T) => string | null) => {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const value = key(item);
    if (value === null) continue;
    const bucket = index.get(value);
    if (bucket === undefined) index.set(value, [item]);
    else bucket.push(item);
  }
  return index;
};

/**
 * Pairs TicketPAY and GET tickets over both bridge keys (T-31):
 * a key must identify exactly one ticket on each side, the GET ticket must be
 * a TicketPAY copy whose source-name suffix is the TicketPAY ticket's event
 * (M1), and barcode and external id must not point at different partners
 * (M2) — then neither pair is bridged.
 */
export const matchBridges = (
  ticketpay: readonly BridgeTicketpayTicket[],
  get: readonly BridgeGetTicket[]
): BridgeMatch => {
  let ambiguousKeys = 0;
  let eventMismatches = 0;
  const candidates = new Map<string, Map<BridgeKeyType, BridgePair>>();
  const keyTypes: readonly [
    BridgeKeyType,
    (ticket: BridgeTicketpayTicket) => string | null,
    (ticket: BridgeGetTicket) => string | null
  ][] = [
    ["barcode_hmac", (ticket) => ticket.barcodeHmac, (ticket) => ticket.barcodeHmac],
    [
      "external_ticket_id_hmac",
      (ticket) => ticket.externalIdHmac,
      (ticket) => ticket.externalIdHmac
    ]
  ];
  for (const [keyType, tpKey, getKey] of keyTypes) {
    const tpIndex = uniqueIndex(ticketpay, tpKey);
    const getIndex = uniqueIndex(get, getKey);
    for (const [key, tpTickets] of tpIndex) {
      const getTickets = getIndex.get(key);
      if (getTickets === undefined) continue;
      if (tpTickets.length !== 1 || getTickets.length !== 1) {
        ambiguousKeys += 1;
        continue;
      }
      const tpTicket = tpTickets[0] as BridgeTicketpayTicket;
      const getTicket = getTickets[0] as BridgeGetTicket;
      const copiedFrom = ticketpayEventOfSourceName(getTicket.sourceName);
      if (copiedFrom === null || copiedFrom !== tpTicket.eventSourceId) {
        eventMismatches += 1;
        continue;
      }
      const byType = candidates.get(tpTicket.sourceId) ?? new Map<BridgeKeyType, BridgePair>();
      byType.set(keyType, {
        ticketpaySourceId: tpTicket.sourceId,
        getSourceId: getTicket.sourceId,
        keyType,
        keyHmac: key
      });
      candidates.set(tpTicket.sourceId, byType);
    }
  }
  // A GET ticket may appear with two different TicketPAY partners over the two keys as well.
  const partnersOfGet = new Map<string, Set<string>>();
  for (const byType of candidates.values())
    for (const pair of byType.values()) {
      const partners = partnersOfGet.get(pair.getSourceId) ?? new Set<string>();
      partners.add(pair.ticketpaySourceId);
      partnersOfGet.set(pair.getSourceId, partners);
    }
  let contradictions = 0;
  const pairs: BridgePair[] = [];
  const byKeyType: Record<BridgeKeyType, number> = { barcode_hmac: 0, external_ticket_id_hmac: 0 };
  const bridgedGet = new Set<string>();
  for (const byType of candidates.values()) {
    const partners = new Set([...byType.values()].map((pair) => pair.getSourceId));
    const conflicting =
      partners.size > 1 ||
      [...partners].some((partner) => (partnersOfGet.get(partner)?.size ?? 0) > 1);
    if (conflicting) {
      contradictions += 1;
      continue;
    }
    for (const pair of byType.values()) {
      pairs.push(pair);
      byKeyType[pair.keyType] += 1;
      bridgedGet.add(pair.getSourceId);
    }
  }
  const copies = get.filter((ticket) => ticketpayEventOfSourceName(ticket.sourceName) !== null);
  return {
    pairs,
    ticketpayTickets: ticketpay.length,
    getTickets: get.length,
    getTicketpayCopies: copies.length,
    ambiguousKeys,
    eventMismatches,
    contradictions,
    byKeyType,
    bridgedCopies: copies.filter((ticket) => bridgedGet.has(ticket.sourceId)).length
  };
};

export interface BridgeResult extends Omit<BridgeMatch, "pairs"> {
  readonly candidatePairs: number;
  readonly inserted: number;
  readonly superseded: number;
  /** Pairs whose ticket records are not in the OpenBeatz Store (source projection missing). */
  readonly missingRecords: number;
  readonly externalIdAvailable: boolean;
  readonly chipSessionsBridged: number;
}

/**
 * Job 2 `bridge` (T-31): reads the tickets of both stores through their own
 * connections (no dblink) and writes `ob_source_bridge` for both key types.
 * A bridge that the sources no longer confirm is superseded.
 */
export const runBridge = async (context: JobContext): Promise<BridgeResult> => {
  const tenantKey = context.config.tenantKey;
  const { tickets: ticketpay, externalIdAvailable } = await readSource(
    context,
    "ticketpay",
    async (client) => {
      const columns = await tableColumns(client, "ticketpay.tp_ticket");
      // ticketpay-store 0007 adds the second key; older stores bridge over the barcode only.
      const external = columns.has("external_ticket_id_hmac");
      const rows = await client.query<{
        source_id: string;
        event_source_id: string | null;
        barcode_hmac: string | null;
        external_id_hmac: string | null;
      }>(
        `SELECT source_id, event_source_id, barcode_hmac,
           ${external ? "external_ticket_id_hmac" : "NULL::text"} AS external_id_hmac
         FROM ticketpay.tp_ticket WHERE tenant_key = $1`,
        [tenantKey]
      );
      return {
        externalIdAvailable: external,
        tickets: rows.rows.map((row): BridgeTicketpayTicket => ({
          sourceId: row.source_id,
          eventSourceId: row.event_source_id,
          barcodeHmac: row.barcode_hmac,
          externalIdHmac: row.external_id_hmac
        }))
      };
    }
  );
  const get = await readSource(context, "get", async (client) => {
    const rows = await client.query<{
      source_id: string;
      source_name: string | null;
      barcode_hmac: string | null;
      external_id_hmac: string | null;
    }>(
      `SELECT source_id, source_name, barcode_hmac, external_id_hmac
       FROM get.get_ticket WHERE tenant_key = $1`,
      [tenantKey]
    );
    return rows.rows.map((row): BridgeGetTicket => ({
      sourceId: row.source_id,
      sourceName: row.source_name,
      barcodeHmac: row.barcode_hmac,
      externalIdHmac: row.external_id_hmac
    }));
  });
  const match = matchBridges(ticketpay, get);
  const tpDomain = sourceDomain("ticketpay", "tickets");
  const getDomain = sourceDomain("get", "tickets");

  let inserted = 0;
  let superseded = 0;
  let missingRecords = 0;
  for (const batch of chunks(match.pairs, context.config.batchSize)) {
    const counts = await writeOpenbeatz(context, async (client) => {
      const parameters = [
        tenantKey,
        batch.map((pair) => context.pseudonyms.hmac(tpDomain, pair.ticketpaySourceId)),
        batch.map((pair) => context.pseudonyms.hmac(getDomain, pair.getSourceId)),
        batch.map((pair) => pair.keyType),
        batch.map((pair) => pair.keyHmac)
      ];
      const inputSql = `
        SELECT input.key_type, input.key_hmac, tp.row_id AS from_row_id, gt.row_id AS to_row_id
        FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS input(tp_hmac, get_hmac, key_type, key_hmac)
        LEFT JOIN openbeatz_link.ob_source_record AS tp
          ON tp.tenant_key = $1 AND tp.source_system = 'ticketpay'
         AND tp.source_resource = 'ticketpay:tickets' AND tp.source_record_hmac = input.tp_hmac
        LEFT JOIN openbeatz_link.ob_source_record AS gt
          ON gt.tenant_key = $1 AND gt.source_system = 'get'
         AND gt.source_resource = 'get:tickets' AND gt.source_record_hmac = input.get_hmac`;
      // Active bridges that now point elsewhere give way first. Two equality
      // joins over the materialized input (an OR join would compare every
      // bridge with every input row).
      const stale = await client.query(
        `WITH input AS MATERIALIZED (${inputSql}),
         candidates AS (
           SELECT bridge.row_id
           FROM input
           JOIN openbeatz_link.ob_source_bridge AS bridge
             ON bridge.tenant_key = $1 AND bridge.from_source_record_row_id = input.from_row_id
            AND bridge.to_source_record_row_id <> input.to_row_id
           WHERE input.to_row_id IS NOT NULL
           UNION
           SELECT bridge.row_id
           FROM input
           JOIN openbeatz_link.ob_source_bridge AS bridge
             ON bridge.tenant_key = $1 AND bridge.to_source_record_row_id = input.to_row_id
            AND bridge.from_source_record_row_id <> input.from_row_id
           WHERE input.from_row_id IS NOT NULL
         )
         UPDATE openbeatz_link.ob_source_bridge AS bridge
            SET relation_status = 'superseded', superseded_at = clock_timestamp()
           FROM candidates
          WHERE bridge.tenant_key = $1 AND bridge.row_id = candidates.row_id
            AND bridge.relation_status = 'active' AND bridge.relation_method = 'source_verified'`,
        parameters
      );
      const written = await client.query<{ inserted: boolean }>(
        `WITH input AS MATERIALIZED (${inputSql})
         INSERT INTO openbeatz_link.ob_source_bridge
           (tenant_key, from_source_record_row_id, to_source_record_row_id, bridge_key_type, bridge_key_hmac,
            relation_method, relation_status, evidence_reference, verified_at, mapping_version)
         SELECT $1, input.from_row_id, input.to_row_id, input.key_type, input.key_hmac, 'source_verified',
           'active', 'rule:ticket-bridge-source-name-suffix', clock_timestamp(), $6
         FROM input
         WHERE input.from_row_id IS NOT NULL AND input.to_row_id IS NOT NULL
         ON CONFLICT (tenant_key, from_source_record_row_id, to_source_record_row_id, bridge_key_type) DO UPDATE
           SET relation_status = 'active', superseded_at = NULL, bridge_key_hmac = EXCLUDED.bridge_key_hmac
           WHERE ob_source_bridge.relation_status = 'superseded'
             AND ob_source_bridge.relation_method = 'source_verified'
         RETURNING (xmax = 0) AS inserted`,
        [...parameters, PROJECTOR_MAPPING_VERSION]
      );
      const missing = await client.query<{ count: string }>(
        `WITH input AS (${inputSql})
         SELECT COUNT(*)::text AS count FROM input WHERE from_row_id IS NULL OR to_row_id IS NULL`,
        parameters
      );
      return {
        inserted: written.rows.filter((row) => row.inserted).length,
        superseded: stale.rowCount ?? 0,
        missing: Number(missing.rows[0]?.count ?? 0)
      };
    });
    inserted += counts.inserted;
    superseded += counts.superseded;
    missingRecords += counts.missing;
  }

  // Chip sessions name the TicketPAY ticket bridged to their primary GET ticket.
  const chipSessionsBridged = await writeOpenbeatz(context, async (client) => {
    const updated = await client.query(
      `UPDATE openbeatz.ob_chip_session AS session
          SET bridged_ticket_record_row_id = bridge.from_source_record_row_id, observed_at = clock_timestamp()
         FROM openbeatz_link.ob_source_bridge AS bridge
        WHERE session.tenant_key = $1 AND bridge.tenant_key = $1
          AND bridge.relation_status = 'active' AND bridge.bridge_key_type = 'barcode_hmac'
          AND bridge.to_source_record_row_id = session.primary_ticket_record_row_id
          AND session.bridged_ticket_record_row_id IS DISTINCT FROM bridge.from_source_record_row_id`,
      [tenantKey]
    );
    return updated.rowCount ?? 0;
  });

  const { pairs, ...counts } = match;
  context.progress(`Brücken: ${pairs.length} Paare, neu ${inserted}`);
  return {
    ...counts,
    candidatePairs: pairs.length,
    inserted,
    superseded,
    missingRecords,
    externalIdAvailable,
    chipSessionsBridged
  };
};

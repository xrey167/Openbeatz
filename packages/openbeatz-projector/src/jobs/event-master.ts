import type { PoolClient } from "pg";

import {
  deriveEventDays,
  EDITION_SEEDS,
  EVENT_SEED_EVIDENCE,
  EVENT_TIMEZONE,
  eventStatusOf,
  FESTIVAL_CODE,
  FESTIVAL_DESCRIPTION,
  SECONDARY_EVENT_EVIDENCE,
  TEST_EVENT_SEEDS,
  type ValidityCount,
  VENUE_CODE
} from "../catalog/event-seed.js";
import { type JobContext, readSource, writeOpenbeatz } from "../context.js";
import { PROJECTOR_MAPPING_VERSION } from "../fence.js";
import { sourceDomain } from "../source-specs.js";
import { ticketpayEventOfSourceName } from "./bridge.js";

const LINKED_BY = "openbeatz-projector";

interface TicketpayEvent {
  readonly source_id: string;
  readonly name_de: string | null;
  readonly status: string | null;
  readonly starts_at: Date | null;
  readonly ends_at: Date | null;
  readonly location_name: string | null;
  readonly first_order_at: Date | null;
}

interface GetProject {
  readonly source_id: string;
  readonly name: string | null;
  readonly begins_at: Date | null;
  readonly ends_at: Date | null;
}

export interface EventMasterResult {
  events: { inserted: number; updated: number };
  eventDays: { inserted: number; updated: number };
  references: { inserted: number; existing: number; conflicts: number };
  sourceLinks: { inserted: number; existing: number; conflicts: number };
  /** Seeded TicketPAY events that are not in the TicketPAY store. */
  missingTicketpayEvents: string[];
  /** TicketPAY events in the store that the seed does not name. */
  unmappedTicketpayEvents: number;
  /** GET projects: mapped over the source-name suffix, and without a proof. */
  getProjects: { mapped: number; unmapped: number };
  chipSessionsWithEvent: number;
}

interface ReferenceInput {
  readonly eventRowId: string;
  readonly system: "ticketpay_event" | "get_project";
  readonly referenceNo: string;
  readonly label: string | null;
  readonly role: "primary_ticketing" | "secondary_ticketing" | "cashless_access" | "test";
  readonly isPrimary: boolean;
  readonly recordHmac: string;
  readonly recordResource: "ticketpay:events" | "get:projects";
  readonly method: "manual_verified" | "source_verified";
  readonly evidence: string;
}

/** Writes an event reference and the event link of its source record, never overriding another claim. */
const writeReference = async (
  client: PoolClient,
  tenantKey: string,
  input: ReferenceInput,
  result: EventMasterResult
): Promise<void> => {
  const record = await client.query<{ row_id: string }>(
    `SELECT row_id FROM openbeatz_link.ob_source_record
      WHERE tenant_key = $1 AND source_system = split_part($2, ':', 1) AND source_resource = $2
        AND source_record_hmac = $3`,
    [tenantKey, input.recordResource, input.recordHmac]
  );
  const recordRowId = record.rows[0]?.row_id ?? null;
  const existing = await client.query<{ event_row_id: string }>(
    `SELECT event_row_id FROM openbeatz_link.ob_event_reference
      WHERE tenant_key = $1 AND reference_system = $2 AND reference_no = $3 AND link_status = 'active'`,
    [tenantKey, input.system, input.referenceNo]
  );
  if (existing.rows.length === 0) {
    await client.query(
      `INSERT INTO openbeatz_link.ob_event_reference
         (tenant_key, event_row_id, reference_system, reference_no, reference_label, role, is_primary,
          source_record_row_id, link_method, evidence_reference, link_status, linked_by, linked_at,
          mapping_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', $11, clock_timestamp(), $12)`,
      [
        tenantKey,
        input.eventRowId,
        input.system,
        input.referenceNo,
        input.label,
        input.role,
        input.isPrimary,
        recordRowId,
        input.method,
        input.evidence,
        LINKED_BY,
        PROJECTOR_MAPPING_VERSION
      ]
    );
    result.references.inserted += 1;
  } else if (existing.rows.some((row) => row.event_row_id !== input.eventRowId)) {
    result.references.conflicts += 1;
  } else {
    result.references.existing += 1;
  }
  if (recordRowId === null) return;
  const link = await client.query<{ event_row_id: string }>(
    `SELECT event_row_id FROM openbeatz_link.ob_event_source_link
      WHERE tenant_key = $1 AND source_record_row_id = $2 AND link_status = 'active'`,
    [tenantKey, recordRowId]
  );
  if (link.rows.length === 0) {
    const written = await client.query(
      `INSERT INTO openbeatz_link.ob_event_source_link
         (tenant_key, event_row_id, source_record_row_id, link_method, link_status, evidence_reference,
          linked_by, linked_at, mapping_version)
       VALUES ($1, $2, $3, $4, 'active', $5, $6, clock_timestamp(), $7)
       -- A rejected or superseded claim for the same pair is a decision; it stays.
       ON CONFLICT (tenant_key, event_row_id, source_record_row_id) DO NOTHING`,
      [
        tenantKey,
        input.eventRowId,
        recordRowId,
        input.method,
        input.evidence,
        LINKED_BY,
        PROJECTOR_MAPPING_VERSION
      ]
    );
    if ((written.rowCount ?? 0) > 0) result.sourceLinks.inserted += 1;
    else result.sourceLinks.conflicts += 1;
  } else if (link.rows.some((row) => row.event_row_id !== input.eventRowId)) {
    result.sourceLinks.conflicts += 1;
  } else {
    result.sourceLinks.existing += 1;
  }
};

interface EventInput {
  readonly editionCode: string;
  readonly kind: "festival_edition" | "test";
  readonly year: number;
  readonly displayName: string;
  readonly status: string;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  readonly presaleStartsAt: Date | null;
}

/** Inserts or refreshes one edition (key: edition code); returns its row id. */
const upsertEvent = async (
  client: PoolClient,
  tenantKey: string,
  input: EventInput,
  result: EventMasterResult
): Promise<string> => {
  const found = await client.query<{ row_id: string }>(
    `SELECT row_id FROM openbeatz.ob_event WHERE tenant_key = $1 AND edition_code = $2`,
    [tenantKey, input.editionCode]
  );
  const festival = input.kind === "festival_edition" ? FESTIVAL_CODE : null;
  const existing = found.rows[0];
  if (existing === undefined) {
    const inserted = await client.query<{ row_id: string }>(
      `INSERT INTO openbeatz.ob_event
         (tenant_key, display_name, status, starts_at, ends_at, source_of_truth, event_kind, festival_code,
          edition_year, edition_code, venue_code, timezone, presale_starts_at, mapping_version)
       VALUES ($1, $2, $3, $4, $5, 'ticketpay', $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING row_id`,
      [
        tenantKey,
        input.displayName,
        input.status,
        input.startsAt,
        input.endsAt,
        input.kind,
        festival,
        input.year,
        input.editionCode,
        VENUE_CODE,
        EVENT_TIMEZONE,
        input.presaleStartsAt,
        PROJECTOR_MAPPING_VERSION
      ]
    );
    result.events.inserted += 1;
    return inserted.rows[0]?.row_id as string;
  }
  const updated = await client.query(
    `UPDATE openbeatz.ob_event
        SET display_name = $3, status = $4, starts_at = $5, ends_at = $6, presale_starts_at = $7,
            observed_at = clock_timestamp()
      WHERE tenant_key = $1 AND row_id = $2
        AND (display_name, status, starts_at, ends_at, presale_starts_at)
          IS DISTINCT FROM ($3, $4, $5::timestamptz, $6::timestamptz, $7::timestamptz)`,
    [
      tenantKey,
      existing.row_id,
      input.displayName,
      input.status,
      input.startsAt,
      input.endsAt,
      input.presaleStartsAt
    ]
  );
  result.events.updated += updated.rowCount ?? 0;
  return existing.row_id;
};

/**
 * Job 3 `event_master` (T-32): festival OPENBEATZ, editions OB22–OB27 and
 * the test event from the seed, event days, event references with evidence
 * and the event links of the TicketPAY events and GET projects.
 */
export const runEventMaster = async (
  context: JobContext,
  now: Date = new Date()
): Promise<EventMasterResult> => {
  const tenantKey = context.config.tenantKey;
  const { events, validity } = await readSource(context, "ticketpay", async (client) => {
    const rows = await client.query<TicketpayEvent>(
      `SELECT event.source_id, event.name_de, event.status, event.starts_at, event.ends_at,
         event.location_name,
         (SELECT MIN(o.source_created_at) FROM ticketpay.tp_shop_order AS o
           WHERE o.tenant_key = event.tenant_key AND o.event_source_id = event.source_id) AS first_order_at
       FROM ticketpay.tp_event AS event
       WHERE event.tenant_key = $1`,
      [tenantKey]
    );
    const counts = await client.query<{
      event_source_id: string;
      date: string;
      valid_from: string;
      valid_until: string;
    }>(
      `WITH dates AS (
         SELECT event_source_id, to_char(valid_from AT TIME ZONE $2, 'YYYY-MM-DD') AS date, 1 AS f, 0 AS u
         FROM ticketpay.tp_ticket WHERE tenant_key = $1 AND valid_from IS NOT NULL
         UNION ALL
         SELECT event_source_id, to_char(valid_until AT TIME ZONE $2, 'YYYY-MM-DD'), 0, 1
         FROM ticketpay.tp_ticket WHERE tenant_key = $1 AND valid_until IS NOT NULL
       )
       SELECT event_source_id, date, SUM(f)::text AS valid_from, SUM(u)::text AS valid_until
       FROM dates GROUP BY event_source_id, date`,
      [tenantKey, EVENT_TIMEZONE]
    );
    const byEvent = new Map<string, ValidityCount[]>();
    for (const row of counts.rows) {
      const list = byEvent.get(row.event_source_id) ?? [];
      list.push({
        date: row.date,
        validFrom: Number(row.valid_from),
        validUntil: Number(row.valid_until)
      });
      byEvent.set(row.event_source_id, list);
    }
    return { events: rows.rows, validity: byEvent };
  });
  const { projects, suffixes } = await readSource(context, "get", async (client) => {
    const rows = await client.query<GetProject>(
      `SELECT source_id, name, begins_at, ends_at FROM get.get_project WHERE tenant_key = $1`,
      [tenantKey]
    );
    const names = await client.query<{
      project_source_id: string;
      source_name: string;
      count: string;
    }>(
      `SELECT project_source_id, source_name, COUNT(*)::text AS count
       FROM get.get_ticket
       WHERE tenant_key = $1 AND source_name ~ '^[A-Za-z]+Api_[0-9]+$'
       GROUP BY project_source_id, source_name`,
      [tenantKey]
    );
    return { projects: rows.rows, suffixes: names.rows };
  });

  const result: EventMasterResult = {
    events: { inserted: 0, updated: 0 },
    eventDays: { inserted: 0, updated: 0 },
    references: { inserted: 0, existing: 0, conflicts: 0 },
    sourceLinks: { inserted: 0, existing: 0, conflicts: 0 },
    missingTicketpayEvents: [],
    unmappedTicketpayEvents: 0,
    getProjects: { mapped: 0, unmapped: 0 },
    chipSessionsWithEvent: 0
  };
  const byId = new Map(events.map((event) => [event.source_id, event]));
  const seeded = new Set([
    ...EDITION_SEEDS.flatMap((seed) => [seed.ticketpayEventId, ...seed.secondaryTicketpayEventIds]),
    ...TEST_EVENT_SEEDS.map((seed) => seed.ticketpayEventId)
  ]);
  result.unmappedTicketpayEvents = events.filter((event) => !seeded.has(event.source_id)).length;
  const tpEventHmac = (id: string) =>
    context.pseudonyms.hmac(sourceDomain("ticketpay", "events"), id);
  const locationName =
    events
      .map((event) => event.location_name?.trim())
      .find((name) => name !== undefined && name !== "") ?? FESTIVAL_DESCRIPTION;

  await writeOpenbeatz(context, async (client) => {
    await client.query(
      `INSERT INTO openbeatz.ob_venue (tenant_key, venue_code, description, source_reference, mapping_version)
       VALUES ($1, $2, $3, 'ticketpay:events.location_name', $4)
       ON CONFLICT (tenant_key, venue_code) DO NOTHING`,
      [tenantKey, VENUE_CODE, locationName.slice(0, 200), PROJECTOR_MAPPING_VERSION]
    );
    await client.query(
      `INSERT INTO openbeatz.ob_festival (tenant_key, festival_code, description, default_venue_code, mapping_version)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_key, festival_code) DO NOTHING`,
      [tenantKey, FESTIVAL_CODE, FESTIVAL_DESCRIPTION, VENUE_CODE, PROJECTOR_MAPPING_VERSION]
    );

    const editionByTicketpayEvent = new Map<string, string>();
    for (const seed of EDITION_SEEDS) {
      const primary = byId.get(seed.ticketpayEventId);
      if (primary === undefined) {
        result.missingTicketpayEvents.push(seed.ticketpayEventId);
        continue;
      }
      const eventRowId = await upsertEvent(
        client,
        tenantKey,
        {
          editionCode: seed.editionCode,
          kind: "festival_edition",
          year: seed.year,
          displayName: `${FESTIVAL_DESCRIPTION} ${seed.year}`,
          status: eventStatusOf(primary.status, primary.ends_at, now),
          startsAt: primary.starts_at,
          endsAt: primary.ends_at,
          presaleStartsAt: primary.first_order_at
        },
        result
      );
      editionByTicketpayEvent.set(seed.ticketpayEventId, eventRowId);
      await writeReference(
        client,
        tenantKey,
        {
          eventRowId,
          system: "ticketpay_event",
          referenceNo: seed.ticketpayEventId,
          label: primary.name_de,
          role: "primary_ticketing",
          isPrimary: true,
          recordHmac: tpEventHmac(seed.ticketpayEventId),
          recordResource: "ticketpay:events",
          method: "manual_verified",
          evidence: EVENT_SEED_EVIDENCE
        },
        result
      );
      for (const secondaryId of seed.secondaryTicketpayEventIds) {
        const secondary = byId.get(secondaryId);
        if (secondary === undefined) {
          result.missingTicketpayEvents.push(secondaryId);
          continue;
        }
        editionByTicketpayEvent.set(secondaryId, eventRowId);
        await writeReference(
          client,
          tenantKey,
          {
            eventRowId,
            system: "ticketpay_event",
            referenceNo: secondaryId,
            label: secondary.name_de,
            role: "secondary_ticketing",
            isPrimary: false,
            recordHmac: tpEventHmac(secondaryId),
            recordResource: "ticketpay:events",
            method: "manual_verified",
            evidence: SECONDARY_EVENT_EVIDENCE
          },
          result
        );
      }
      if (primary.starts_at !== null && primary.ends_at !== null) {
        const days = deriveEventDays({
          startsAt: primary.starts_at,
          endsAt: primary.ends_at,
          timeZone: EVENT_TIMEZONE,
          validity: validity.get(seed.ticketpayEventId) ?? []
        });
        for (const day of days) {
          const written = await client.query<{ inserted: boolean }>(
            `INSERT INTO openbeatz.ob_event_day
               (tenant_key, event_row_id, day_date, day_code, day_no, weekday, is_festival_day, mapping_version)
             VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
             ON CONFLICT (tenant_key, event_row_id, day_date) DO UPDATE
               SET day_code = EXCLUDED.day_code, day_no = EXCLUDED.day_no, weekday = EXCLUDED.weekday,
                   is_festival_day = EXCLUDED.is_festival_day
               WHERE (ob_event_day.day_code, ob_event_day.day_no, ob_event_day.is_festival_day)
                 IS DISTINCT FROM (EXCLUDED.day_code, EXCLUDED.day_no, EXCLUDED.is_festival_day)
             RETURNING (xmax = 0) AS inserted`,
            [
              tenantKey,
              eventRowId,
              day.date,
              day.code,
              day.dayNo,
              day.weekday,
              day.isFestivalDay,
              PROJECTOR_MAPPING_VERSION
            ]
          );
          for (const row of written.rows) {
            if (row.inserted) result.eventDays.inserted += 1;
            else result.eventDays.updated += 1;
          }
        }
      }
    }

    for (const seed of TEST_EVENT_SEEDS) {
      const source = byId.get(seed.ticketpayEventId);
      if (source === undefined) {
        result.missingTicketpayEvents.push(seed.ticketpayEventId);
        continue;
      }
      const eventRowId = await upsertEvent(
        client,
        tenantKey,
        {
          editionCode: seed.editionCode,
          kind: "test",
          year: seed.year,
          displayName: seed.displayName,
          status: eventStatusOf(source.status, source.ends_at, now),
          startsAt: source.starts_at,
          endsAt: source.ends_at,
          presaleStartsAt: null
        },
        result
      );
      await writeReference(
        client,
        tenantKey,
        {
          eventRowId,
          system: "ticketpay_event",
          referenceNo: seed.ticketpayEventId,
          label: source.name_de,
          role: "test",
          isPrimary: true,
          recordHmac: tpEventHmac(seed.ticketpayEventId),
          recordResource: "ticketpay:events",
          method: "manual_verified",
          evidence: EVENT_SEED_EVIDENCE
        },
        result
      );
    }

    // GET projects: the edition whose TicketPAY event its TicketPAY ticket copies name.
    for (const project of projects) {
      const counts = new Map<string, number>();
      for (const row of suffixes.filter((entry) => entry.project_source_id === project.source_id)) {
        const eventId = ticketpayEventOfSourceName(row.source_name);
        if (eventId !== null) counts.set(eventId, (counts.get(eventId) ?? 0) + Number(row.count));
      }
      const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
      const [bestEvent, bestCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [
        null,
        0
      ];
      const eventRowId = bestEvent === null ? undefined : editionByTicketpayEvent.get(bestEvent);
      // The proof must be unambiguous: most TicketPAY copies of the project name
      // the event (copies of other events are bridge mismatches, audit M1).
      if (eventRowId === undefined || bestCount * 2 <= total) {
        result.getProjects.unmapped += 1;
        continue;
      }
      result.getProjects.mapped += 1;
      await writeReference(
        client,
        tenantKey,
        {
          eventRowId,
          system: "get_project",
          referenceNo: project.source_id,
          label: project.name,
          role: "cashless_access",
          isPrimary: true,
          recordHmac: context.pseudonyms.hmac(sourceDomain("get", "projects"), project.source_id),
          recordResource: "get:projects",
          method: "source_verified",
          evidence: `get.ticket.sourceName suffix _${bestEvent} (${bestCount}/${total})`
        },
        result
      );
    }

    const sessions = await client.query(
      `UPDATE openbeatz.ob_chip_session AS session
          SET event_row_id = link.event_row_id, observed_at = clock_timestamp()
         FROM openbeatz_link.ob_event_source_link AS link
        WHERE session.tenant_key = $1 AND link.tenant_key = $1 AND link.link_status = 'active'
          AND link.source_record_row_id = session.project_source_record_row_id
          AND session.event_row_id IS DISTINCT FROM link.event_row_id`,
      [tenantKey]
    );
    result.chipSessionsWithEvent = sessions.rowCount ?? 0;
  });
  context.progress(
    `Events: neu ${result.events.inserted}, Referenzen neu ${result.references.inserted}`
  );
  return result;
};

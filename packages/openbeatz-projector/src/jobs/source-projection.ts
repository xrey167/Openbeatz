import { ValidationError } from "@openbeatz/integration-core";

import { type JobContext, readSource, writeOpenbeatz } from "../context.js";
import { chunks, identifier, tableColumns } from "../db.js";
import { PROJECTOR_MAPPING_VERSION } from "../fence.js";
import {
  derivedRevisionHash,
  type RecordInput,
  type RelationInput,
  writeRecords,
  writeRelations
} from "../ob-writer.js";
import {
  GET_SPECS,
  obResource,
  POSITION_KEY_RESOURCE,
  positionKeySourceId,
  type ResourceSpec,
  sourceDomain,
  sourceRecordTable,
  sourceRevisionTable,
  type SourceSystem,
  TICKETPAY_SPECS
} from "../source-specs.js";

export interface ResourceProjection {
  rows: number;
  recordsInserted: number;
  observationsInserted: number;
  relationsInserted: number;
  relationsReactivated: number;
  relationsSuperseded: number;
  /** Relations whose parent is not in the store (parent not loaded). */
  relationsUnresolved: number;
}

export interface ChipSessionProjection {
  sessions: number;
  inserted: number;
  updated: number;
  byKind: Record<string, number>;
}

export interface SourceProjectionResult {
  readonly resources: Record<string, ResourceProjection>;
  readonly chipSessions: ChipSessionProjection;
}

const emptyProjection = (): ResourceProjection => ({
  rows: 0,
  recordsInserted: 0,
  observationsInserted: 0,
  relationsInserted: 0,
  relationsReactivated: 0,
  relationsSuperseded: 0,
  relationsUnresolved: 0
});

interface SourceRow {
  readonly row_id: string;
  readonly source_id: string;
  readonly resource: string;
  readonly source_hmac: string;
  readonly revision_hash: string;
  readonly source_updated_at: Date | null;
  readonly [column: string]: unknown;
}

const text = (value: unknown): string | null => {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

const addRelationCounts = (
  target: ResourceProjection,
  counts: Awaited<ReturnType<typeof writeRelations>>
) => {
  target.relationsInserted += counts.inserted;
  target.relationsReactivated += counts.reactivated;
  target.relationsSuperseded += counts.superseded;
  target.relationsUnresolved += counts.unresolved;
};

/**
 * Checks that the store HMAC is the loader's construction for this secret.
 * Values are never part of the error.
 */
const verifyHmac = (context: JobContext, spec: ResourceSpec, row: SourceRow) => {
  if (row.resource !== spec.storeResource)
    throw new ValidationError(
      `Source record of ${spec.table} belongs to resource ${row.resource}, expected ${spec.storeResource}`
    );
  const expected = context.pseudonyms.hmac(
    sourceDomain(spec.system, spec.storeResource),
    row.source_id
  );
  if (expected !== row.source_hmac)
    throw new ValidationError(
      `Source-record HMAC of ${obResource(spec.system, spec.storeResource)} does not match: OPENBEATZ_STORE_HMAC_SECRET differs from the loader's`
    );
};

/** Projects one mirror table: records, observations and parent relations. */
const projectResource = async (
  context: JobContext,
  spec: ResourceSpec,
  result: ResourceProjection
): Promise<void> => {
  const run = context.runs.get(spec.system);
  if (run === undefined) throw new Error(`No import run for ${spec.system}`);
  const exists = await readSource(context, spec.system, async (client) => {
    const found = await client.query<{ present: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS present",
      [spec.table]
    );
    return found.rows[0]?.present === true ? tableColumns(client, spec.table) : null;
  });
  if (exists === null) return;
  const relations = spec.relations.filter((relation) => exists.has(relation.column));
  const missingRequired = spec.relations.filter(
    (relation) => !exists.has(relation.column) && relation.optional !== true
  );
  if (missingRequired.length > 0)
    throw new ValidationError(
      `${spec.table} lacks ${missingRequired.map((relation) => relation.column).join(", ")}`
    );
  const dynamic = (spec.dynamicRelations ?? []).filter(
    (relation) => exists.has(relation.column) && exists.has(relation.resourceColumn)
  );
  const extraColumns = [
    ...new Set([
      ...relations.map((relation) => relation.column),
      ...dynamic.flatMap((relation) => [relation.column, relation.resourceColumn])
    ])
  ].map((column) => `m.${identifier(column)}`);
  const resource = obResource(spec.system, spec.storeResource);
  const deferred: RelationInput[] = [];
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const rows = await readSource(context, spec.system, async (client) => {
      const found = await client.query<SourceRow>(
        `SELECT m.row_id, record.source_id, record.resource, record.source_hmac,
           revision.projection_hash AS revision_hash,
           COALESCE(m.source_updated_at, record.last_source_updated_at) AS source_updated_at
           ${extraColumns.length === 0 ? "" : `, ${extraColumns.join(", ")}`}
         FROM ${identifier(spec.table)} AS m
         JOIN ${sourceRecordTable(spec.system)} AS record
           ON record.tenant_key = m.tenant_key AND record.row_id = m.source_record_row_id
         JOIN ${sourceRevisionTable(spec.system)} AS revision
           ON revision.tenant_key = m.tenant_key AND revision.row_id = m.last_revision_row_id
         WHERE m.tenant_key = $1 AND m.row_id > $2::uuid
         ORDER BY m.row_id
         LIMIT $3`,
        [context.config.tenantKey, after, context.config.batchSize]
      );
      return found.rows;
    });
    if (rows.length === 0) break;
    after = rows[rows.length - 1]?.row_id ?? after;
    const records: RecordInput[] = [];
    const relationInputs: RelationInput[] = [];
    for (const row of rows) {
      verifyHmac(context, spec, row);
      records.push({
        resource,
        hmac: row.source_hmac,
        revisionHash: row.revision_hash,
        sourceUpdatedAt: row.source_updated_at
      });
      for (const relation of relations) {
        const parent = text(row[relation.column]);
        if (parent === null && relation.keepWhenEmpty === true) continue;
        const input: RelationInput = {
          fromResource: resource,
          fromHmac: row.source_hmac,
          kind: relation.kind,
          toResource: parent === null ? null : obResource(spec.system, relation.target),
          toHmac:
            parent === null
              ? null
              : context.pseudonyms.hmac(sourceDomain(spec.system, relation.target), parent)
        };
        // A parent of the same resource may come in a later batch.
        if (parent !== null && relation.target === spec.storeResource) deferred.push(input);
        else relationInputs.push(input);
      }
      for (const relation of dynamic) {
        const parent = text(row[relation.column]);
        const target = relation.targets[text(row[relation.resourceColumn]) ?? ""];
        if (parent === null || target === undefined) continue;
        const input: RelationInput = {
          fromResource: resource,
          fromHmac: row.source_hmac,
          kind: target.kind,
          toResource: obResource(spec.system, target.target),
          toHmac: context.pseudonyms.hmac(sourceDomain(spec.system, target.target), parent)
        };
        if (target.target === spec.storeResource) deferred.push(input);
        else relationInputs.push(input);
      }
    }
    await writeOpenbeatz(context, async (client) => {
      const written = await writeRecords(client, context.config.tenantKey, run.rowId, records);
      result.rows += rows.length;
      result.recordsInserted += written.records.inserted;
      result.observationsInserted += written.observations.inserted;
      addRelationCounts(
        result,
        await writeRelations(client, context.config.tenantKey, relationInputs)
      );
    });
  }
  for (const batch of chunks(deferred, context.config.batchSize))
    await writeOpenbeatz(context, async (client) =>
      addRelationCounts(result, await writeRelations(client, context.config.tenantKey, batch))
    );
  context.progress(
    `${resource}: ${result.rows} Sätze, neu ${result.recordsInserted}, Relationen neu ${result.relationsInserted}`
  );
};

interface PositionKeyRow {
  readonly project_source_id: string;
  readonly product_key: string;
  readonly product_variant_key: string | null;
}

/**
 * Derived GET position keys (audit H12): one record per project, product key
 * and variant key of positions without product id, related to the project;
 * the positions relate to it as their item (`get:position_keys` is an
 * allowed source-verified item relation target, migration 0008).
 */
const projectPositionKeys = async (
  context: JobContext,
  keys: ResourceProjection,
  positions: ResourceProjection
): Promise<void> => {
  const run = context.runs.get("get");
  if (run === undefined) throw new Error("No import run for get");
  const resource = obResource("get", POSITION_KEY_RESOURCE);
  const domain = sourceDomain("get", POSITION_KEY_RESOURCE);
  const rows = await readSource(context, "get", async (client) => {
    const found = await client.query<PositionKeyRow>(
      `SELECT DISTINCT tx.project_source_id, item.product_key, NULLIF(item.product_variant_key, '') AS product_variant_key
       FROM get.get_transaction_item AS item
       JOIN get.get_transaction AS tx
         ON tx.tenant_key = item.tenant_key AND tx.source_id = item.transaction_source_id
       WHERE item.tenant_key = $1 AND item.product_source_id IS NULL
         AND NULLIF(item.product_key, '') IS NOT NULL`,
      [context.config.tenantKey]
    );
    return found.rows;
  });
  for (const batch of chunks(rows, context.config.batchSize)) {
    const records: RecordInput[] = [];
    const relations: RelationInput[] = [];
    for (const row of batch) {
      const id = positionKeySourceId(
        row.project_source_id,
        row.product_key,
        row.product_variant_key
      );
      const hmac = context.pseudonyms.hmac(domain, id);
      records.push({
        resource,
        hmac,
        revisionHash: derivedRevisionHash(resource, id),
        sourceUpdatedAt: null
      });
      relations.push({
        fromResource: resource,
        fromHmac: hmac,
        kind: "event",
        toResource: "get:projects",
        toHmac: context.pseudonyms.hmac(sourceDomain("get", "projects"), row.project_source_id)
      });
    }
    await writeOpenbeatz(context, async (client) => {
      const written = await writeRecords(client, context.config.tenantKey, run.rowId, records);
      keys.rows += batch.length;
      keys.recordsInserted += written.records.inserted;
      keys.observationsInserted += written.observations.inserted;
      addRelationCounts(keys, await writeRelations(client, context.config.tenantKey, relations));
    });
  }

  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const batch = await readSource(context, "get", async (client) => {
      const found = await client.query<PositionKeyRow & { row_id: string; source_id: string }>(
        `SELECT item.row_id, item.source_id, tx.project_source_id, item.product_key,
           NULLIF(item.product_variant_key, '') AS product_variant_key
         FROM get.get_transaction_item AS item
         JOIN get.get_transaction AS tx
           ON tx.tenant_key = item.tenant_key AND tx.source_id = item.transaction_source_id
         WHERE item.tenant_key = $1 AND item.row_id > $2::uuid AND item.product_source_id IS NULL
           AND NULLIF(item.product_key, '') IS NOT NULL
         ORDER BY item.row_id
         LIMIT $3`,
        [context.config.tenantKey, after, context.config.batchSize]
      );
      return found.rows;
    });
    if (batch.length === 0) break;
    after = batch[batch.length - 1]?.row_id ?? after;
    const relations = batch.map((row): RelationInput => ({
      fromResource: "get:transaction_items",
      fromHmac: context.pseudonyms.hmac(sourceDomain("get", "transaction_items"), row.source_id),
      kind: "item",
      toResource: resource,
      toHmac: context.pseudonyms.hmac(
        domain,
        positionKeySourceId(row.project_source_id, row.product_key, row.product_variant_key)
      )
    }));
    await writeOpenbeatz(context, async (client) =>
      addRelationCounts(
        positions,
        await writeRelations(client, context.config.tenantKey, relations)
      )
    );
  }
  context.progress(`${resource}: ${keys.rows} Schlüssel`);
};

interface SessionRow {
  readonly project_source_id: string;
  readonly tag_session_hmac: string;
  readonly assignment_count: number;
  readonly ticket_count: number;
  readonly transaction_count: number;
  readonly first_transaction_at: Date | null;
  readonly last_transaction_at: Date | null;
  readonly primary_assignment_source_id: string | null;
  readonly primary_ticket_source_id: string | null;
}

/**
 * The primary assignment of a chip session: the primary identity, otherwise
 * an assignment with an admission ticket, then the oldest (audit 2.5: the
 * primary is the admission ticket).
 */
const PRIMARY_ASSIGNMENT_SQL = `
  SELECT DISTINCT ON (assignment.project_source_id, assignment.tag_session_hmac)
    assignment.project_source_id, assignment.tag_session_hmac,
    assignment.source_id AS primary_assignment_source_id,
    NULLIF(assignment.ticket_source_id, '') AS primary_ticket_source_id
  FROM get.get_tag_assignment AS assignment
  WHERE assignment.tenant_key = $1 AND assignment.tag_session_hmac IS NOT NULL
  ORDER BY assignment.project_source_id, assignment.tag_session_hmac,
    assignment.is_primary_identity IS TRUE DESC,
    (NULLIF(assignment.ticket_source_id, '') IS NOT NULL) DESC,
    assignment.status = 'Ok' DESC,
    assignment.source_created_at NULLS LAST,
    assignment.source_id`;

/**
 * Transaction → primary assignment of its chip session (`tag_session`,
 * migration 0009) and the chip sessions (50111) with their counts.
 */
const projectChipSessions = async (
  context: JobContext,
  transactions: ResourceProjection
): Promise<ChipSessionProjection> => {
  const tenantKey = context.config.tenantKey;
  const sessions = await readSource(context, "get", async (client) => {
    const found = await client.query<SessionRow>(
      `WITH assignments AS (
         SELECT project_source_id, tag_session_hmac, COUNT(*)::int AS assignment_count,
           COUNT(DISTINCT NULLIF(ticket_source_id, ''))::int AS ticket_count
         FROM get.get_tag_assignment
         WHERE tenant_key = $1 AND tag_session_hmac IS NOT NULL
         GROUP BY project_source_id, tag_session_hmac
       ), transactions AS (
         SELECT project_source_id, tag_session_hmac, COUNT(*)::int AS transaction_count,
           MIN(transaction_at) AS first_transaction_at, MAX(transaction_at) AS last_transaction_at
         FROM get.get_transaction
         WHERE tenant_key = $1 AND tag_session_hmac IS NOT NULL
         GROUP BY project_source_id, tag_session_hmac
       ), primaries AS (${PRIMARY_ASSIGNMENT_SQL})
       SELECT COALESCE(a.project_source_id, t.project_source_id) AS project_source_id,
         COALESCE(a.tag_session_hmac, t.tag_session_hmac) AS tag_session_hmac,
         COALESCE(a.assignment_count, 0) AS assignment_count, COALESCE(a.ticket_count, 0) AS ticket_count,
         COALESCE(t.transaction_count, 0) AS transaction_count,
         t.first_transaction_at, t.last_transaction_at,
         p.primary_assignment_source_id, p.primary_ticket_source_id
       FROM assignments AS a
       FULL JOIN transactions AS t
         ON t.project_source_id = a.project_source_id AND t.tag_session_hmac = a.tag_session_hmac
       LEFT JOIN primaries AS p
         ON p.project_source_id = COALESCE(a.project_source_id, t.project_source_id)
        AND p.tag_session_hmac = COALESCE(a.tag_session_hmac, t.tag_session_hmac)`,
      [tenantKey]
    );
    return found.rows;
  });

  // Transaction → primary assignment, streamed over the transactions.
  const primaryBySession = new Map<string, string>();
  for (const session of sessions)
    if (session.primary_assignment_source_id !== null)
      primaryBySession.set(
        `${session.project_source_id}|${session.tag_session_hmac}`,
        session.primary_assignment_source_id
      );
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const batch = await readSource(context, "get", async (client) => {
      const found = await client.query<{
        row_id: string;
        source_id: string;
        project_source_id: string;
        tag_session_hmac: string | null;
      }>(
        `SELECT row_id, source_id, project_source_id, tag_session_hmac
         FROM get.get_transaction
         WHERE tenant_key = $1 AND row_id > $2::uuid
         ORDER BY row_id
         LIMIT $3`,
        [tenantKey, after, context.config.batchSize]
      );
      return found.rows;
    });
    if (batch.length === 0) break;
    after = batch[batch.length - 1]?.row_id ?? after;
    const relations = batch.map((row): RelationInput => {
      const primary =
        row.tag_session_hmac === null
          ? undefined
          : primaryBySession.get(`${row.project_source_id}|${row.tag_session_hmac}`);
      return {
        fromResource: "get:transactions",
        fromHmac: context.pseudonyms.hmac(sourceDomain("get", "transactions"), row.source_id),
        kind: "tag_session",
        toResource: primary === undefined ? null : "get:tag_assignments",
        toHmac:
          primary === undefined
            ? null
            : context.pseudonyms.hmac(sourceDomain("get", "tag_assignments"), primary)
      };
    });
    await writeOpenbeatz(context, async (client) =>
      addRelationCounts(transactions, await writeRelations(client, tenantKey, relations))
    );
  }

  const projection: ChipSessionProjection = { sessions: 0, inserted: 0, updated: 0, byKind: {} };
  for (const batch of chunks(sessions, context.config.batchSize)) {
    const hmac = (resource: string, id: string | null) =>
      id === null ? null : context.pseudonyms.hmac(sourceDomain("get", resource), id);
    const written = await writeOpenbeatz(context, async (client) => {
      const result = await client.query<{ inserted: boolean; session_kind: string }>(
        `WITH input AS (
           SELECT input.*, project.row_id AS project_row_id, assignment.row_id AS assignment_row_id,
             ticket.row_id AS ticket_row_id
           FROM unnest($2::text[], $3::text[], $4::int[], $5::int[], $6::int[], $7::timestamptz[],
             $8::timestamptz[], $9::text[], $10::text[])
             AS input(project_hmac, session_hmac, assignment_count, ticket_count, transaction_count,
               first_at, last_at, assignment_hmac, ticket_hmac)
           JOIN openbeatz_link.ob_source_record AS project
             ON project.tenant_key = $1 AND project.source_system = 'get'
            AND project.source_resource = 'get:projects' AND project.source_record_hmac = input.project_hmac
           LEFT JOIN openbeatz_link.ob_source_record AS assignment
             ON assignment.tenant_key = $1 AND assignment.source_system = 'get'
            AND assignment.source_resource = 'get:tag_assignments'
            AND assignment.source_record_hmac = input.assignment_hmac
           LEFT JOIN openbeatz_link.ob_source_record AS ticket
             ON ticket.tenant_key = $1 AND ticket.source_system = 'get'
            AND ticket.source_resource = 'get:tickets' AND ticket.source_record_hmac = input.ticket_hmac
         )
         INSERT INTO openbeatz.ob_chip_session AS session
           (tenant_key, tag_session_hmac, project_source_record_row_id, session_kind,
            primary_assignment_record_row_id, primary_ticket_record_row_id, assignment_count, ticket_count,
            transaction_count, first_transaction_at, last_transaction_at, mapping_version)
         SELECT $1, input.session_hmac, input.project_row_id,
           CASE WHEN input.assignment_row_id IS NULL THEN 'unassigned'
                WHEN input.ticket_row_id IS NULL THEN 'no_ticket' ELSE 'ticket' END,
           input.assignment_row_id,
           CASE WHEN input.assignment_row_id IS NULL THEN NULL ELSE input.ticket_row_id END,
           input.assignment_count, LEAST(input.ticket_count, input.assignment_count),
           input.transaction_count, input.first_at, input.last_at, $11
         FROM input
         ON CONFLICT (tenant_key, project_source_record_row_id, tag_session_hmac) DO UPDATE
           SET session_kind = EXCLUDED.session_kind,
               primary_assignment_record_row_id = EXCLUDED.primary_assignment_record_row_id,
               primary_ticket_record_row_id = EXCLUDED.primary_ticket_record_row_id,
               bridged_ticket_record_row_id = CASE
                 WHEN EXCLUDED.primary_ticket_record_row_id IS NOT DISTINCT FROM session.primary_ticket_record_row_id
                 THEN session.bridged_ticket_record_row_id END,
               assignment_count = EXCLUDED.assignment_count, ticket_count = EXCLUDED.ticket_count,
               transaction_count = EXCLUDED.transaction_count,
               first_transaction_at = EXCLUDED.first_transaction_at,
               last_transaction_at = EXCLUDED.last_transaction_at,
               observed_at = clock_timestamp()
           WHERE (session.session_kind, session.primary_assignment_record_row_id,
                  session.primary_ticket_record_row_id, session.assignment_count, session.ticket_count,
                  session.transaction_count, session.first_transaction_at, session.last_transaction_at)
             IS DISTINCT FROM (EXCLUDED.session_kind, EXCLUDED.primary_assignment_record_row_id,
                  EXCLUDED.primary_ticket_record_row_id, EXCLUDED.assignment_count, EXCLUDED.ticket_count,
                  EXCLUDED.transaction_count, EXCLUDED.first_transaction_at, EXCLUDED.last_transaction_at)
         RETURNING (xmax = 0) AS inserted, session_kind`,
        [
          tenantKey,
          batch.map((row) => hmac("projects", row.project_source_id)),
          batch.map((row) => row.tag_session_hmac),
          batch.map((row) => row.assignment_count),
          batch.map((row) => row.ticket_count),
          batch.map((row) => row.transaction_count),
          batch.map((row) => row.first_transaction_at),
          batch.map((row) => row.last_transaction_at),
          batch.map((row) => hmac("tag_assignments", row.primary_assignment_source_id)),
          batch.map((row) => hmac("tickets", row.primary_ticket_source_id)),
          PROJECTOR_MAPPING_VERSION
        ]
      );
      return result.rows;
    });
    projection.sessions += batch.length;
    projection.inserted += written.filter((row) => row.inserted).length;
    projection.updated += written.filter((row) => !row.inserted).length;
  }
  const kinds = await writeOpenbeatz(context, (client) =>
    client.query<{ session_kind: string; count: string }>(
      `SELECT session_kind, COUNT(*)::text AS count FROM openbeatz.ob_chip_session
        WHERE tenant_key = $1 GROUP BY session_kind`,
      [tenantKey]
    )
  );
  for (const row of kinds.rows) projection.byKind[row.session_kind] = Number(row.count);
  context.progress(`Chip-Sessions: ${projection.sessions}`);
  return projection;
};

/**
 * Job 1 `source_projection` (T-30): every source record of both stores as
 * `ob_source_record` with one observation per source revision, and the
 * relations order, item, event, ticket, transaction and tag_session.
 */
export const runSourceProjection = async (context: JobContext): Promise<SourceProjectionResult> => {
  const resources: Record<string, ResourceProjection> = {};
  const specs = (system: SourceSystem) => (system === "ticketpay" ? TICKETPAY_SPECS : GET_SPECS);
  for (const system of ["ticketpay", "get"] as const)
    for (const spec of specs(system)) {
      const projection = emptyProjection();
      resources[obResource(system, spec.storeResource)] = projection;
      await projectResource(context, spec, projection);
    }
  const keys = emptyProjection();
  resources[obResource("get", POSITION_KEY_RESOURCE)] = keys;
  const positions = resources["get:transaction_items"] ?? emptyProjection();
  const transactions = resources["get:transactions"] ?? emptyProjection();
  await projectPositionKeys(context, keys, positions);
  const chipSessions = await projectChipSessions(context, transactions);
  return { resources, chipSessions };
};

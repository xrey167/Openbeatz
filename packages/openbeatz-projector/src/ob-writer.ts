import { createHash } from "node:crypto";

import type { Queryable } from "./db.js";
import { PROJECTOR_MAPPING_VERSION } from "./fence.js";

/** One source record to project: resource and loader HMAC plus its revision. */
export interface RecordInput {
  readonly resource: string;
  readonly hmac: string;
  /** Projection hash of the source store revision (64 hex); a change is a new observation. */
  readonly revisionHash: string;
  readonly sourceUpdatedAt: Date | null;
}

/** A relation between two source records of one system, addressed by HMAC. */
export interface RelationInput {
  readonly fromResource: string;
  readonly fromHmac: string;
  readonly kind: string;
  /** Null when the source row currently names no parent (clears an earlier relation). */
  readonly toResource: string | null;
  readonly toHmac: string | null;
}

export interface WriteCounts {
  inserted: number;
  existing: number;
}

const systemOf = (resource: string): string => resource.slice(0, resource.indexOf(":"));

/** Projection hash of a canonical observation: mapping version and source revision. */
export const observationProjectionHash = (revisionHash: string): string =>
  createHash("sha256")
    .update(`openbeatz-projector|${PROJECTOR_MAPPING_VERSION}|${revisionHash}`)
    .digest("hex");

/** Revision hash of a derived record without a source revision (position keys). */
export const derivedRevisionHash = (resource: string, sourceId: string): string =>
  createHash("sha256")
    .update(`derived|${PROJECTOR_MAPPING_VERSION}|${resource}|${sourceId}`)
    .digest("hex");

/**
 * Inserts missing source records and one observation per new source
 * revision. Existing records and known revisions stay untouched, so a rerun
 * writes nothing; a record with a new revision gets its `last_observed_at`
 * moved forward.
 */
export const writeRecords = async (
  client: Queryable,
  tenantKey: string,
  importRunRowId: string,
  records: readonly RecordInput[]
): Promise<{ records: WriteCounts; observations: WriteCounts }> => {
  if (records.length === 0)
    return { records: { inserted: 0, existing: 0 }, observations: { inserted: 0, existing: 0 } };
  const resources = records.map((record) => record.resource);
  const systems = resources.map(systemOf);
  const hmacs = records.map((record) => record.hmac);
  const inserted = await client.query(
    `INSERT INTO openbeatz_link.ob_source_record
       (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at,
        mapping_version)
     SELECT $1, input.system, input.resource, input.hmac, clock_timestamp(), clock_timestamp(), $5
     FROM unnest($2::text[], $3::text[], $4::text[]) AS input(system, resource, hmac)
     ON CONFLICT (tenant_key, source_system, source_resource, source_record_hmac) DO NOTHING`,
    [tenantKey, systems, resources, hmacs, PROJECTOR_MAPPING_VERSION]
  );
  const observed = await client.query<{ source_record_row_id: string }>(
    `INSERT INTO openbeatz_link.ob_source_observation
       (tenant_key, source_record_row_id, import_run_row_id, source_system, source_resource,
        source_revision_hash, projection_hash, source_updated_at, observed_at, mapping_version)
     SELECT $1, record.row_id, $2, record.source_system, record.source_resource,
       input.revision, input.projection, input.updated_at, clock_timestamp(), $9
     FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::timestamptz[])
       AS input(system, resource, hmac, revision, projection, updated_at)
     JOIN openbeatz_link.ob_source_record AS record
       ON record.tenant_key = $1 AND record.source_system = input.system
      AND record.source_resource = input.resource AND record.source_record_hmac = input.hmac
     ON CONFLICT (tenant_key, source_record_row_id, source_revision_hash) DO NOTHING
     RETURNING source_record_row_id`,
    [
      tenantKey,
      importRunRowId,
      systems,
      resources,
      hmacs,
      records.map((record) => record.revisionHash),
      records.map((record) => observationProjectionHash(record.revisionHash)),
      records.map((record) => record.sourceUpdatedAt),
      PROJECTOR_MAPPING_VERSION
    ]
  );
  const newRevisions = observed.rows.map((row) => row.source_record_row_id);
  if (newRevisions.length > 0)
    await client.query(
      `UPDATE openbeatz_link.ob_source_record SET last_observed_at = clock_timestamp()
        WHERE tenant_key = $1 AND row_id = ANY ($2::uuid[])`,
      [tenantKey, newRevisions]
    );
  const recordCount = inserted.rowCount ?? 0;
  const observationCount = observed.rowCount ?? 0;
  return {
    records: { inserted: recordCount, existing: records.length - recordCount },
    observations: { inserted: observationCount, existing: records.length - observationCount }
  };
};

/**
 * Writes source-verified relations. A relation whose parent record is not in
 * the store (not loaded) is skipped and counted as unresolved. The source is
 * the truth for single-valued parents: an active relation of the same kind
 * to another record is superseded, a superseded one to the current parent is
 * re-activated. Relations written by hand (`manual_verified`) are kept.
 */
export const writeRelations = async (
  client: Queryable,
  tenantKey: string,
  relations: readonly RelationInput[]
): Promise<{ inserted: number; reactivated: number; superseded: number; unresolved: number }> => {
  if (relations.length === 0) return { inserted: 0, reactivated: 0, superseded: 0, unresolved: 0 };
  const parameters = [
    tenantKey,
    relations.map((relation) => systemOf(relation.fromResource)),
    relations.map((relation) => relation.fromResource),
    relations.map((relation) => relation.fromHmac),
    relations.map((relation) => relation.kind),
    relations.map((relation) => relation.toResource),
    relations.map((relation) => relation.toHmac)
  ];
  const inputSql = `
    SELECT input.kind, source.row_id AS from_row_id, target.row_id AS to_row_id, input.to_hmac
    FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
      AS input(system, from_resource, from_hmac, kind, to_resource, to_hmac)
    JOIN openbeatz_link.ob_source_record AS source
      ON source.tenant_key = $1 AND source.source_system = input.system
     AND source.source_resource = input.from_resource AND source.source_record_hmac = input.from_hmac
    LEFT JOIN openbeatz_link.ob_source_record AS target
      ON target.tenant_key = $1 AND target.source_system = input.system
     AND target.source_resource = input.to_resource AND target.source_record_hmac = input.to_hmac`;
  // One statement: the input join runs once; the supersede step only touches
  // active rows, the insert only (re)activates the current parent.
  const result = await client.query<{
    inserted: string;
    reactivated: string;
    superseded: string;
    unresolved: string;
  }>(
    `WITH input AS (${inputSql}),
     superseded AS (
       UPDATE openbeatz_link.ob_source_relation AS relation
          SET relation_status = 'superseded', superseded_at = clock_timestamp()
         FROM input
        WHERE relation.tenant_key = $1
          AND relation.from_source_record_row_id = input.from_row_id
          AND relation.relation_kind = input.kind
          AND relation.relation_status = 'active'
          AND relation.relation_method = 'source_verified'
          AND relation.to_source_record_row_id IS DISTINCT FROM input.to_row_id
       RETURNING 1
     ),
     written AS (
       INSERT INTO openbeatz_link.ob_source_relation
         (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind, relation_method,
          relation_status, related_at, mapping_version)
       SELECT DISTINCT $1, input.from_row_id, input.to_row_id, input.kind, 'source_verified', 'active',
         clock_timestamp(), $8::integer
       FROM input
       WHERE input.to_row_id IS NOT NULL AND input.from_row_id <> input.to_row_id
       ON CONFLICT (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind) DO UPDATE
         SET relation_status = 'active', superseded_at = NULL
         WHERE ob_source_relation.relation_status = 'superseded'
           AND ob_source_relation.relation_method = 'source_verified'
       RETURNING (xmax = 0) AS inserted
     )
     SELECT
       (SELECT COUNT(*) FROM written WHERE inserted)::text AS inserted,
       (SELECT COUNT(*) FROM written WHERE NOT inserted)::text AS reactivated,
       (SELECT COUNT(*) FROM superseded)::text AS superseded,
       (SELECT COUNT(*) FROM input WHERE input.to_hmac IS NOT NULL AND input.to_row_id IS NULL)::text AS unresolved`,
    [...parameters, PROJECTOR_MAPPING_VERSION]
  );
  const row = result.rows[0];
  return {
    inserted: Number(row?.inserted ?? 0),
    reactivated: Number(row?.reactivated ?? 0),
    superseded: Number(row?.superseded ?? 0),
    unresolved: Number(row?.unresolved ?? 0)
  };
};

import type { PoolClient } from "pg";

import { projectionHash } from "./pseudonym.js";

/** Physical layout shared by the TicketPAY and GET stores. */
export interface StoreLayout {
  readonly name: "ticketpay" | "get";
  readonly sourceRecordTable: string;
  readonly sourceRevisionTable: string;
  readonly syncRunTable: string;
  readonly syncScopeTable: string;
  readonly capabilityTable: string;
  /** Written to `mapping_version` of every row this loader touches. */
  readonly mappingVersion: number;
}

/**
 * Version of the provider-to-store mapping. Version 2 adds the commercial
 * ticket and order fields, stores codes and invoice numbers as HMACs, fixes
 * the campaign cents (audit H16) and keeps ticket barcodes of GET validations
 * only as HMAC. A re-import rewrites every row with the new version.
 */
export const SOURCE_MAPPING_VERSION = 2;

export const ticketpayStoreLayout: StoreLayout = {
  name: "ticketpay",
  sourceRecordTable: "ticketpay_history.tp_source_record",
  sourceRevisionTable: "ticketpay_history.tp_source_revision",
  syncRunTable: "ticketpay_sync.tp_sync_run",
  syncScopeTable: "ticketpay_sync.tp_sync_scope",
  capabilityTable: "ticketpay_sync.tp_resource_capability",
  mappingVersion: SOURCE_MAPPING_VERSION
};

export const getStoreLayout: StoreLayout = {
  name: "get",
  sourceRecordTable: "get_history.get_source_record",
  sourceRevisionTable: "get_history.get_source_revision",
  syncRunTable: "get_sync.get_sync_run",
  syncScopeTable: "get_sync.get_sync_scope",
  capabilityTable: "get_sync.get_resource_capability",
  mappingVersion: SOURCE_MAPPING_VERSION
};

/** A parent row id that must be resolved while inserting (NOT NULL foreign key). */
export interface RequiredParent {
  readonly column: string;
  readonly table: string;
  readonly sourceId: string;
}

/** One provider record projected onto a mirror table. */
export interface MirrorRow {
  readonly sourceId: string;
  readonly sourceHmac: string;
  readonly sourceCreatedAt: string | null;
  readonly sourceUpdatedAt: string | null;
  /** Allowlisted columns only; values must be JSON-serialisable scalars or objects for jsonb. */
  readonly columns: Readonly<Record<string, unknown>>;
  readonly requiredParents?: readonly RequiredParent[];
  /** Overrides the resource's own table, e.g. for GET transaction positions. */
  readonly target?: MirrorTarget;
}

export interface MirrorTarget {
  readonly resource: string;
  readonly table: string;
}

const identifier = (value: string): string => {
  if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/.test(value)) {
    throw new TypeError(`Unsafe SQL identifier ${value}`);
  }
  return value;
};

/**
 * Upserts one record in a single statement: provider identity, an immutable
 * revision keyed by its projection hash, and the current mirror row. A
 * re-import of unchanged data creates no new revision.
 */
export const upsertMirrorRow = async (
  client: PoolClient,
  layout: StoreLayout,
  target: MirrorTarget,
  tenantKey: string,
  syncRunRowId: string,
  row: MirrorRow
): Promise<void> => {
  const columnNames = Object.keys(row.columns).map(identifier);
  const parents = row.requiredParents ?? [];
  const parameters: unknown[] = [
    tenantKey,
    target.resource,
    row.sourceId,
    row.sourceHmac,
    syncRunRowId,
    row.sourceCreatedAt,
    row.sourceUpdatedAt,
    projectionHash({
      ...row.columns,
      ...Object.fromEntries(parents.map((p) => [p.column, p.sourceId]))
    }),
    layout.mappingVersion
  ];
  const valueSql = columnNames.map((_, index) => `$${index + 10}`);
  parameters.push(
    ...Object.values(row.columns).map((value) =>
      value !== null && typeof value === "object" && !(value instanceof Date)
        ? JSON.stringify(value)
        : value
    )
  );
  const parentSql = parents.map((parent) => {
    parameters.push(parent.sourceId);
    return `(SELECT p.row_id FROM ${identifier(parent.table)} AS p WHERE p.tenant_key = $1 AND p.source_id = $${parameters.length})`;
  });
  const insertColumns = [...columnNames, ...parents.map((parent) => identifier(parent.column))];
  const updateSet = [
    "last_revision_row_id = EXCLUDED.last_revision_row_id",
    "source_created_at = EXCLUDED.source_created_at",
    "source_updated_at = EXCLUDED.source_updated_at",
    "observed_at = clock_timestamp()",
    "mapping_version = EXCLUDED.mapping_version",
    ...insertColumns.map((column) => `${column} = EXCLUDED.${column}`)
  ].join(", ");

  await client.query(
    `WITH record AS (
       INSERT INTO ${layout.sourceRecordTable}
         (tenant_key, resource, source_id, source_hmac, first_observed_at, last_observed_at,
          last_source_updated_at, last_sync_run_row_id, mapping_version)
       VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp(), $7::timestamptz, $5, $9::int)
       ON CONFLICT (tenant_key, resource, source_id) DO UPDATE
         SET last_observed_at = EXCLUDED.last_observed_at,
             mapping_version = EXCLUDED.mapping_version,
             last_source_updated_at = EXCLUDED.last_source_updated_at,
             last_sync_run_row_id = EXCLUDED.last_sync_run_row_id,
             is_source_missing = false,
             missing_observed_at = NULL
       RETURNING row_id
     ),
     revision AS (
       INSERT INTO ${layout.sourceRevisionTable}
         (tenant_key, source_record_row_id, sync_run_row_id, source_updated_at, observed_at, projection_hash,
          mapping_version)
       SELECT $1, record.row_id, $5, $7::timestamptz, clock_timestamp(), $8, $9::int FROM record
       ON CONFLICT (tenant_key, source_record_row_id, projection_hash) DO UPDATE
         SET observed_at = EXCLUDED.observed_at
       RETURNING row_id, source_record_row_id
     )
     INSERT INTO ${identifier(target.table)}
       (tenant_key, source_record_row_id, source_id, last_revision_row_id, source_created_at, source_updated_at,
        mapping_version${insertColumns.length === 0 ? "" : `, ${insertColumns.join(", ")}`})
     SELECT $1, revision.source_record_row_id, $3, revision.row_id, $6::timestamptz, $7::timestamptz, $9::int
       ${[...valueSql, ...parentSql].length === 0 ? "" : `, ${[...valueSql, ...parentSql].join(", ")}`}
     FROM revision
     ON CONFLICT (tenant_key, source_id) DO UPDATE SET ${updateSet}`,
    parameters
  );
};

/** Limits a parent resolution to the child rows of one event or project. */
export interface ResolveScope {
  readonly column: string;
  readonly value: string;
}

/**
 * Resolves an optional parent foreign key once parent and child are both in
 * the store. Idempotent: rows that already point to the right parent are not
 * touched. With a scope only the child rows of that event/project are read.
 */
export const resolveParent = async (
  client: PoolClient,
  tenantKey: string,
  child: string,
  rowColumn: string,
  sourceColumn: string,
  parent: string,
  scope?: ResolveScope
): Promise<number> => {
  const scoped = scope === undefined ? "" : `AND c.${identifier(scope.column)} = $2`;
  const parameters = scope === undefined ? [tenantKey] : [tenantKey, scope.value];
  const result = await client.query(
    `UPDATE ${identifier(child)} AS c
        SET ${identifier(rowColumn)} = p.row_id
       FROM ${identifier(parent)} AS p
      WHERE c.tenant_key = $1 AND p.tenant_key = $1
        AND p.source_id = c.${identifier(sourceColumn)}
        AND c.${identifier(rowColumn)} IS DISTINCT FROM p.row_id
        ${scoped}`,
    parameters
  );
  // A re-import can remove or change the source id; a stale link is cleared.
  const cleared = await client.query(
    `UPDATE ${identifier(child)} AS c
        SET ${identifier(rowColumn)} = NULL
      WHERE c.tenant_key = $1 AND c.${identifier(rowColumn)} IS NOT NULL
        ${scoped}
        AND NOT EXISTS (
          SELECT 1 FROM ${identifier(parent)} AS p
           WHERE p.tenant_key = $1 AND p.row_id = c.${identifier(rowColumn)}
             AND p.source_id = c.${identifier(sourceColumn)})`,
    parameters
  );
  return (result.rowCount ?? 0) + (cleared.rowCount ?? 0);
};

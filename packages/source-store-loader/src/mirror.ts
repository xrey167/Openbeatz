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
}

export const ticketpayStoreLayout: StoreLayout = {
  name: "ticketpay",
  sourceRecordTable: "ticketpay_history.tp_source_record",
  sourceRevisionTable: "ticketpay_history.tp_source_revision",
  syncRunTable: "ticketpay_sync.tp_sync_run",
  syncScopeTable: "ticketpay_sync.tp_sync_scope",
  capabilityTable: "ticketpay_sync.tp_resource_capability"
};

export const getStoreLayout: StoreLayout = {
  name: "get",
  sourceRecordTable: "get_history.get_source_record",
  sourceRevisionTable: "get_history.get_source_revision",
  syncRunTable: "get_sync.get_sync_run",
  syncScopeTable: "get_sync.get_sync_scope",
  capabilityTable: "get_sync.get_resource_capability"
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
    })
  ];
  const valueSql = columnNames.map((_, index) => `$${index + 9}`);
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
    ...insertColumns.map((column) => `${column} = EXCLUDED.${column}`)
  ].join(", ");

  await client.query(
    `WITH record AS (
       INSERT INTO ${layout.sourceRecordTable}
         (tenant_key, resource, source_id, source_hmac, first_observed_at, last_observed_at,
          last_source_updated_at, last_sync_run_row_id)
       VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp(), $7::timestamptz, $5)
       ON CONFLICT (tenant_key, resource, source_id) DO UPDATE
         SET last_observed_at = EXCLUDED.last_observed_at,
             last_source_updated_at = EXCLUDED.last_source_updated_at,
             last_sync_run_row_id = EXCLUDED.last_sync_run_row_id,
             is_source_missing = false,
             missing_observed_at = NULL
       RETURNING row_id
     ),
     revision AS (
       INSERT INTO ${layout.sourceRevisionTable}
         (tenant_key, source_record_row_id, sync_run_row_id, source_updated_at, observed_at, projection_hash)
       SELECT $1, record.row_id, $5, $7::timestamptz, clock_timestamp(), $8 FROM record
       ON CONFLICT (tenant_key, source_record_row_id, projection_hash) DO UPDATE
         SET observed_at = EXCLUDED.observed_at
       RETURNING row_id, source_record_row_id
     )
     INSERT INTO ${identifier(target.table)}
       (tenant_key, source_record_row_id, source_id, last_revision_row_id, source_created_at, source_updated_at
        ${insertColumns.length === 0 ? "" : `, ${insertColumns.join(", ")}`})
     SELECT $1, revision.source_record_row_id, $3, revision.row_id, $6::timestamptz, $7::timestamptz
       ${[...valueSql, ...parentSql].length === 0 ? "" : `, ${[...valueSql, ...parentSql].join(", ")}`}
     FROM revision
     ON CONFLICT (tenant_key, source_id) DO UPDATE SET ${updateSet}`,
    parameters
  );
};

/** Resolves an optional parent foreign key after all parents are loaded. */
export const resolveParent = async (
  client: PoolClient,
  tenantKey: string,
  child: string,
  rowColumn: string,
  sourceColumn: string,
  parent: string
): Promise<number> => {
  const result = await client.query(
    `UPDATE ${identifier(child)} AS c
        SET ${identifier(rowColumn)} = p.row_id
       FROM ${identifier(parent)} AS p
      WHERE c.tenant_key = $1 AND p.tenant_key = $1
        AND p.source_id = c.${identifier(sourceColumn)}
        AND c.${identifier(rowColumn)} IS DISTINCT FROM p.row_id`,
    [tenantKey]
  );
  return result.rowCount ?? 0;
};

import { createHash } from "node:crypto";

import { ValidationError } from "@openbeatz/integration-core";

import type { Queryable } from "./db.js";
import { syncRunTable, type SourceSystem } from "./source-specs.js";

/** Version of the projector's source-to-canonical mapping (`mapping_version`). */
export const PROJECTOR_MAPPING_VERSION = 1;

export interface SourceFence {
  readonly system: SourceSystem;
  /** `fence` of the newest finished sync run (loader `finishRun`, parents resolved). */
  readonly fence: string;
  readonly finishedRuns: number;
  readonly runningRuns: number;
}

/**
 * Reads the fence of a source store: the projector only starts after the
 * loader's `finishRun`/`resolveParent` (audit B1). A running sync run blocks
 * the projection unless `ignoreRunning` is set; without any finished run
 * there is nothing to project.
 */
export const readSourceFence = async (
  client: Queryable,
  system: SourceSystem,
  tenantKey: string,
  ignoreRunning: boolean
): Promise<SourceFence> => {
  const result = await client.query<{ fence: string | null; finished: string; running: string }>(
    `SELECT MAX(fence) FILTER (WHERE status <> 'running')::text AS fence,
            COUNT(*) FILTER (WHERE status <> 'running')::text AS finished,
            COUNT(*) FILTER (WHERE status = 'running')::text AS running
       FROM ${syncRunTable(system)}
      WHERE tenant_key = $1`,
    [tenantKey]
  );
  const row = result.rows[0];
  const running = Number(row?.running ?? 0);
  if (running > 0 && !ignoreRunning)
    throw new ValidationError(
      `The ${system} store has ${running} running sync run(s); the projector waits for finishRun (or use --ignore-running-sync)`
    );
  if (row?.fence === null || row?.fence === undefined)
    throw new ValidationError(`The ${system} store has no finished sync run to project`);
  return { system, fence: row.fence, finishedRuns: Number(row.finished), runningRuns: running };
};

/** Scope hash of a projector run per source system (64 hex, `ob_import_run.source_scope_hash`). */
export const projectorScopeHash = (system: SourceSystem, resources: readonly string[]): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        projector: "openbeatz-projector",
        mappingVersion: PROJECTOR_MAPPING_VERSION,
        system,
        resources: [...resources].sort()
      })
    )
    .digest("hex");

export interface ImportRun {
  readonly rowId: string;
  readonly system: SourceSystem;
  readonly fence: string;
  /** False when the same fence was already projected and published (rerun). */
  readonly fresh: boolean;
}

/**
 * Opens (or re-opens) the `ob_import_run` of one source system and fence.
 * The key (tenant, system, scope, fence) makes a rerun on unchanged source
 * data reuse its published run instead of adding one.
 */
export const openImportRun = async (
  client: Queryable,
  tenantKey: string,
  fence: SourceFence,
  scopeHash: string
): Promise<ImportRun> => {
  const reopened = await client.query<{ row_id: string }>(
    `INSERT INTO openbeatz_sync.ob_import_run
       (tenant_key, source_system, source_scope_hash, fence, status, started_at, mapping_version)
     VALUES ($1, $2, $3, $4::bigint, 'running', clock_timestamp(), $5)
     ON CONFLICT (tenant_key, source_system, source_scope_hash, fence) DO UPDATE
       SET status = 'running', started_at = clock_timestamp(), finished_at = NULL,
           published_at = NULL, error_code = NULL
       WHERE ob_import_run.status <> 'published'
     RETURNING row_id`,
    [tenantKey, fence.system, scopeHash, fence.fence, PROJECTOR_MAPPING_VERSION]
  );
  const opened = reopened.rows[0];
  if (opened !== undefined)
    return { rowId: opened.row_id, system: fence.system, fence: fence.fence, fresh: true };
  const existing = await client.query<{ row_id: string }>(
    `SELECT row_id FROM openbeatz_sync.ob_import_run
      WHERE tenant_key = $1 AND source_system = $2 AND source_scope_hash = $3 AND fence = $4::bigint`,
    [tenantKey, fence.system, scopeHash, fence.fence]
  );
  const row = existing.rows[0];
  if (row === undefined) throw new Error("Import run disappeared while opening it");
  return { rowId: row.row_id, system: fence.system, fence: fence.fence, fresh: false };
};

export const finishImportRun = async (
  client: Queryable,
  tenantKey: string,
  run: ImportRun,
  status: "published" | "partial" | "failed",
  errorCode?: string
): Promise<void> => {
  if (!run.fresh) return;
  await client.query(
    `UPDATE openbeatz_sync.ob_import_run
        SET status = $3, finished_at = clock_timestamp(),
            published_at = CASE WHEN $3 = 'published' THEN clock_timestamp() ELSE NULL END,
            error_code = $4
      WHERE tenant_key = $1 AND row_id = $2`,
    [tenantKey, run.rowId, status, errorCode ?? null]
  );
};

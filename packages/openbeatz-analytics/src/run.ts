import { ValidationError } from "@openbeatz/integration-core";
import pg from "pg";
import type { PoolClient } from "pg";

import { compute, type Computation, statColumns, statHash } from "./compute.js";
import type { AnalyticsConfig } from "./config.js";
import { chunks, withTenant } from "./db.js";
import { assembleSourceData, readKpiVersion, readOpenbeatz, readTicketpay } from "./extract.js";
import { evaluateGates, type GateResult } from "./gates.js";
import { contentHash, sha256 } from "./hash.js";
import type { SourceData } from "./model.js";

/** Object numbers of the calc partitions written by this job. */
export const OBJECT_KPI_SNAPSHOT = 50015;
export const OBJECT_EVENT_STAT = 50016;
export const OBJECT_SALES_ORDER = 50076;
export const OBJECT_TICKET_LINE = 50077;

export const JOB_VERSION = "0.1.0";

export interface AnalyticsPools {
  readonly ticketpay: pg.Pool;
  readonly openbeatz: pg.Pool;
}

export const createAnalyticsPools = (config: AnalyticsConfig): AnalyticsPools => ({
  ticketpay: new pg.Pool({ connectionString: config.ticketpayDatabaseUrl, max: 2 }),
  openbeatz: new pg.Pool({ connectionString: config.openbeatzDatabaseUrl, max: 2 })
});

export const closeAnalyticsPools = async (pools: AnalyticsPools): Promise<void> => {
  await Promise.all([pools.ticketpay.end(), pools.openbeatz.end()]);
};

export interface PartitionPlan {
  readonly objectNo: number;
  readonly editionEventRowId: string;
  readonly rowCount: number;
  readonly sourceRowCount: number | null;
  readonly contentHash: string;
}

export type RunStatus = "published" | "unchanged" | "gates_failed" | "dry_run";

export interface AnalyticsResult {
  readonly status: RunStatus;
  readonly calcVersionCode: string;
  readonly calcRunRowId: string | null;
  readonly fence: number | null;
  readonly counts: {
    readonly salesOrders: number;
    readonly ticketLines: number;
    readonly customers: number;
    readonly customerEditionStats: number;
    readonly cohortCells: number;
    readonly segmentsEvaluated: number;
    readonly timelineEntries: number;
    readonly partitions: number;
  };
  /** Number of results per outcome over all gate checks. */
  readonly gates: Readonly<Record<string, number>>;
  /** Failed checks, by check code (blocking or not). */
  readonly failedChecks: readonly string[];
  readonly summaries: Computation["summaries"];
}

const uniqueEditions = (computation: Computation): string[] => {
  const ids = new Set<string>();
  for (const line of computation.facts.ticketLines) ids.add(line.mapping.edition.eventRowId);
  for (const row of computation.facts.salesOrders) ids.add(row.edition_event_row_id);
  return [...ids].sort();
};

/**
 * Partitions with their content hashes. The customer snapshot hash covers the columns that depend on
 * the as-of date (recency in days, lifecycle change date, retention) but not the as-of instant itself,
 * so a repeated run on the same day is `unchanged` and a run on another day publishes fresh values.
 */
export const planPartitions = (
  computation: Computation,
  data: SourceData,
  retentionUntil: string
): PartitionPlan[] => {
  const plans: PartitionPlan[] = [];
  for (const eventRowId of uniqueEditions(computation)) {
    const orders = computation.facts.salesOrders.filter(
      (row) => row.edition_event_row_id === eventRowId
    );
    const lines = computation.facts.ticketLines.filter(
      (line) => line.mapping.edition.eventRowId === eventRowId
    );
    const source = computation.facts.sourceRowCounts.get(eventRowId);
    plans.push(
      {
        objectNo: OBJECT_SALES_ORDER,
        editionEventRowId: eventRowId,
        rowCount: orders.length,
        sourceRowCount: source?.orders ?? null,
        contentHash: contentHash(orders.map((row) => row.row_hash))
      },
      {
        objectNo: OBJECT_TICKET_LINE,
        editionEventRowId: eventRowId,
        rowCount: lines.length,
        sourceRowCount: source?.tickets ?? null,
        contentHash: contentHash(lines.map((line) => line.row.row_hash))
      }
    );
  }
  for (const context of computation.contexts) {
    const stats = computation.stats.filter(
      (stat) => stat.editionEventRowId === context.edition.eventRowId
    );
    plans.push({
      objectNo: OBJECT_EVENT_STAT,
      editionEventRowId: context.edition.eventRowId,
      rowCount: stats.length,
      sourceRowCount: null,
      contentHash: contentHash(
        stats.map((stat) => statHash(statColumns(stat, retentionUntil, data.identity.irRunRowId)))
      )
    });
  }
  if (computation.customerEdition !== null)
    plans.push({
      objectNo: OBJECT_KPI_SNAPSHOT,
      editionEventRowId: computation.customerEdition.eventRowId,
      rowCount: computation.snapshots.length,
      sourceRowCount: null,
      // The columns that follow the as-of date belong to the hash: a run on another day changes them.
      contentHash: contentHash(
        computation.snapshots.map((snapshot) =>
          sha256({
            stable: snapshot.stable,
            lifecycleChangedAt: snapshot.columns["lifecycle_changed_at"],
            recencyDays: snapshot.columns["recency_days"],
            retentionUntil: snapshot.columns["retention_until"]
          })
        )
      )
    });
  return plans.sort(
    (left, right) =>
      left.objectNo - right.objectNo || (left.editionEventRowId < right.editionEventRowId ? -1 : 1)
  );
};

const partitionKey = (plan: { objectNo: number; editionEventRowId: string }): string =>
  `${plan.objectNo}:${plan.editionEventRowId}`;

const insertRows = async (
  client: PoolClient,
  table: string,
  rows: readonly Record<string, unknown>[]
): Promise<void> => {
  const first = rows[0];
  if (first === undefined) return;
  const columns = Object.keys(first);
  if (!/^[a-z_]+\.[a-z_]+$/.test(table) || columns.some((column) => !/^[a-z_0-9]+$/.test(column)))
    throw new TypeError("Unsafe identifier");
  for (const part of chunks(rows, Math.max(1, Math.floor(30_000 / columns.length)))) {
    const values: unknown[] = [];
    const tuples = part.map((row) => {
      const placeholders = columns.map((column) => {
        values.push(row[column] ?? null);
        return `$${values.length}`;
      });
      return `(${placeholders.join(", ")})`;
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`,
      values
    );
  }
};

const blockingChecks = async (
  client: PoolClient,
  tenantKey: string
): Promise<{ all: string[]; blocking: Set<string> }> => {
  const { rows } = await client.query<{ check_code: string; severity: string }>(
    `SELECT check_code, severity FROM openbeatz_analytics.ob_quality_check
      WHERE tenant_key = $1 ORDER BY check_code`,
    [tenantKey]
  );
  return {
    all: rows.map((row) => row.check_code),
    blocking: new Set(
      rows.filter((row) => row.severity === "blocking").map((row) => row.check_code)
    )
  };
};

const tally = (values: readonly string[]): Record<string, number> => {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
};

/**
 * Computes all analytics objects from the stores, checks the quality gates and
 * publishes gated: facts, customer event statistics and KPI snapshots become
 * current only when `publish_calc_run` accepts the run, i.e. all partitions
 * passed and no blocking gate failed. An identical result of the same
 * calculation version is recorded as an `unchanged` run without new rows.
 */
export const runAnalytics = async (
  config: AnalyticsConfig,
  pools: AnalyticsPools,
  progress: (message: string) => void = () => undefined
): Promise<AnalyticsResult> => {
  const tenant = config.tenantKey;
  const factRole = config.factRole;
  const inFacts = <T>(work: (client: PoolClient) => Promise<T>): Promise<T> =>
    withTenant(pools.openbeatz, tenant, work, factRole);

  const catalogue = await inFacts(async (client) => {
    const version = await readKpiVersion(client, tenant, config.calcVersionCode);
    if (version === null)
      throw new ValidationError(`The calculation version ${config.calcVersionCode} does not exist`);
    if (!version.approved)
      throw new ValidationError(
        `The calculation version ${config.calcVersionCode} is not approved (status ${version.status})`
      );
    const checks = await blockingChecks(client, tenant);
    const { rows } = await client.query<{
      object_no: number;
      edition_event_row_id: string;
      content_hash: string;
    }>(
      `SELECT c.object_no, c.edition_event_row_id, p.content_hash
         FROM openbeatz_analytics.ob_calc_partition_current c
         JOIN openbeatz_sync.ob_calc_run_partition p
           ON p.calc_run_row_id = c.calc_run_row_id AND p.object_no = c.object_no
          AND p.edition_event_row_id = c.edition_event_row_id
        WHERE c.tenant_key = $1 AND c.calc_version_code = $2`,
      [tenant, config.calcVersionCode]
    );
    return { version: version, checks, current: rows };
  });
  const { version, checks } = catalogue;

  progress("reading the TicketPAY store");
  const ticketpay = await withTenant(pools.ticketpay, tenant, readTicketpay, config.ticketpayRole);
  progress("reading the OpenBeatz store");
  const openbeatz = await withTenant(pools.openbeatz, tenant, readOpenbeatz, config.readRole);
  const data = assembleSourceData(ticketpay, openbeatz);

  progress("computing");
  const computation = compute(data, version, {
    asOf: config.asOf,
    retentionYears: config.retentionYears
  });
  const snapshotRetention = computation.snapshots[0]?.columns["retention_until"];
  const retentionUntil =
    typeof snapshotRetention === "string"
      ? snapshotRetention
      : config.asOf.toISOString().slice(0, 10);
  const plans = planPartitions(computation, data, retentionUntil);
  const repeated = planPartitions(
    compute(data, version, { asOf: config.asOf, retentionYears: config.retentionYears }),
    data,
    retentionUntil
  );
  const idempotence = {
    partitions: plans.length,
    differing:
      plans.filter(
        (plan, index) =>
          repeated[index] === undefined ||
          partitionKey(repeated[index]) !== partitionKey(plan) ||
          repeated[index].contentHash !== plan.contentHash
      ).length + Math.abs(repeated.length - plans.length)
  };
  const gates = evaluateGates(data, version, computation, checks.all, idempotence);
  const failedBlocking = gates.filter(
    (gate) => gate.result === "fail" && checks.blocking.has(gate.checkCode)
  );

  const timelineEntries = [...computation.timelines.values()].reduce(
    (sum, entries) => sum + entries.length,
    0
  );
  const summary = (
    status: RunStatus,
    calcRunRowId: string | null,
    fence: number | null
  ): AnalyticsResult => ({
    status,
    calcVersionCode: version.code,
    calcRunRowId,
    fence,
    counts: {
      salesOrders: computation.facts.salesOrders.length,
      ticketLines: computation.facts.ticketLines.length,
      customers: computation.snapshots.length,
      customerEditionStats: computation.stats.length,
      cohortCells: computation.cohorts.length,
      segmentsEvaluated: computation.segments.filter((segment) => segment.evaluated).length,
      timelineEntries,
      partitions: plans.length
    },
    gates: tally(gates.map((gate) => gate.result)),
    failedChecks: [
      ...new Set(gates.filter((gate) => gate.result === "fail").map((gate) => gate.checkCode))
    ].sort(),
    summaries: computation.summaries
  });
  if (config.dryRun) return summary("dry_run", null, null);

  const fingerprint = sha256({
    version: version.code,
    generation: data.identity.generation,
    partitions: plans.map((plan) => [plan.objectNo, plan.editionEventRowId, plan.contentHash])
  });
  const currentHashes = new Map(
    catalogue.current.map((row) => [
      partitionKey({ objectNo: row.object_no, editionEventRowId: row.edition_event_row_id }),
      row.content_hash
    ])
  );
  const unchanged =
    failedBlocking.length === 0 &&
    plans.length > 0 &&
    plans.length === currentHashes.size &&
    plans.every((plan) => currentHashes.get(partitionKey(plan)) === plan.contentHash);

  const runColumns = {
    tenant_key: tenant,
    job_code: "publish",
    fence_scope: `openbeatz_analytics:${version.code}`,
    input_import_run_row_ids: data.importRunRowId === null ? [] : [data.importRunRowId],
    identity_generation: data.identity.generation,
    ir_run_row_id: data.identity.irRunRowId,
    as_of: config.asOf,
    started_at: new Date(),
    calc_version_code: version.code,
    input_fingerprint: fingerprint,
    job_version: JOB_VERSION
  };
  const createRun = (client: PoolClient): Promise<{ id: string; fence: number }> => {
    const columns = Object.keys(runColumns);
    return client
      .query<{ row_id: string; fence: string }>(
        `INSERT INTO openbeatz_sync.ob_calc_run (${columns.join(", ")}, status)
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")}, 'running')
         RETURNING row_id, fence`,
        Object.values(runColumns)
      )
      .then(({ rows }) => ({ id: String(rows[0]?.row_id), fence: Number(rows[0]?.fence) }));
  };
  const partitionRows = (
    runId: string,
    gateStatus: (plan: PartitionPlan) => string,
    outcome: string
  ) =>
    plans.map((plan) => ({
      tenant_key: tenant,
      calc_run_row_id: runId,
      object_no: plan.objectNo,
      edition_event_row_id: plan.editionEventRowId,
      source_watermark: null,
      source_row_count: plan.sourceRowCount,
      row_count: plan.rowCount,
      content_hash: plan.contentHash,
      gate_status: gateStatus(plan),
      outcome
    }));

  if (unchanged) {
    progress("nothing changed");
    const run = await inFacts(async (client) => {
      const created = await createRun(client);
      await insertRows(
        client,
        "openbeatz_sync.ob_calc_run_partition",
        partitionRows(created.id, () => "passed", "unchanged")
      );
      await client.query(
        "UPDATE openbeatz_sync.ob_calc_run SET status = 'unchanged', finished_at = now() WHERE row_id = $1",
        [created.id]
      );
      return created;
    });
    return summary("unchanged", run.id, run.fence);
  }

  // The fence is only visible after the insert, so the run is committed before its rows are written.
  const run = await inFacts(createRun);
  progress(`run ${run.id} started`);
  const common = { tenant_key: tenant, calc_run_row_id: run.id };
  try {
    await inFacts(async (client) => {
      await insertRows(
        client,
        "openbeatz_analytics.ob_fact_sales_order",
        computation.facts.salesOrders.map((row) => ({
          ...row,
          ...common,
          calc_version_code: version.code
        }))
      );
      await insertRows(
        client,
        "openbeatz_analytics.ob_fact_ticket_line",
        computation.facts.ticketLines.map((line) => ({
          ...line.row,
          ...common,
          calc_version_code: version.code
        }))
      );
    });
    await withTenant(
      pools.openbeatz,
      tenant,
      async (client) => {
        await insertRows(
          client,
          "openbeatz_analytics.ob_customer_event_stat",
          computation.stats.map((stat) => ({
            ...statColumns(stat, retentionUntil, data.identity.irRunRowId),
            ...common
          }))
        );
        // Snapshots need their partition (the profiled edition); without a festival edition there is none.
        await insertRows(
          client,
          "openbeatz_analytics.ob_customer_kpi_snapshot",
          (computation.customerEdition === null ? [] : computation.snapshots).map((snapshot) => ({
            ...snapshot.columns,
            ...common,
            customer_row_id: snapshot.customerRowId,
            ir_run_row_id: data.identity.irRunRowId
          }))
        );
      },
      config.customerRole
    );

    const failedEditions = new Set(failedBlocking.map((gate) => gate.editionEventRowId));
    const anyGlobal = failedEditions.has(null);
    const anyFailure = failedBlocking.length > 0;
    const status = await inFacts(async (client) => {
      const gateStatus = (plan: PartitionPlan): string =>
        anyGlobal ||
        failedEditions.has(plan.editionEventRowId) ||
        (anyFailure &&
          (plan.objectNo === OBJECT_KPI_SNAPSHOT || plan.objectNo === OBJECT_EVENT_STAT))
          ? "failed"
          : "passed";
      await insertRows(
        client,
        "openbeatz_sync.ob_calc_run_partition",
        partitionRows(run.id, gateStatus, "built")
      );
      await insertRows(
        client,
        "openbeatz_analytics.ob_quality_check_result",
        gates.map((gate) => qualityRow(gate, tenant, run.id))
      );
      if (anyFailure) {
        await client.query(
          "UPDATE openbeatz_sync.ob_calc_run SET status = 'gates_failed', finished_at = now() WHERE row_id = $1",
          [run.id]
        );
        return "gates_failed" as const;
      }
      await client.query("SELECT openbeatz_analytics.publish_calc_run($1, $2)", [
        run.id,
        run.fence
      ]);
      return "published" as const;
    });
    return summary(status, run.id, run.fence);
  } catch (error) {
    await inFacts((client) =>
      client.query(
        "UPDATE openbeatz_sync.ob_calc_run SET status = 'failed', finished_at = now(), error_code = $2 WHERE row_id = $1 AND status = 'running'",
        [run.id, "ANALYTICS_RUN_FAILED"]
      )
    ).catch(() => undefined);
    throw error;
  }
};

const qualityRow = (gate: GateResult, tenant: string, runId: string): Record<string, unknown> => ({
  tenant_key: tenant,
  calc_run_row_id: runId,
  check_code: gate.checkCode,
  edition_event_row_id: gate.editionEventRowId,
  dimension_key: gate.dimensionKey,
  left_value: gate.left,
  right_value: gate.right,
  difference: gate.left === null || gate.right === null ? null : gate.left - gate.right,
  unit: gate.unit,
  result: gate.result,
  reason_code: gate.reasonCode,
  checked_row_count: gate.checked,
  failed_row_count: gate.failed,
  checked_at: new Date()
});

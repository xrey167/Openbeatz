import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * SQL cases for migration 0010 (analytics foundation: calc versions, runs with
 * fencing, gated publication, immutable facts, quality results, helper
 * functions) against PostgreSQL 16. Set OPENBEATZ_STORE_TEST_DATABASE_URL to a
 * connection that may create databases; the suite creates its own scratch
 * database (all journal migrations and bootstrap-roles.sql) and drops it again.
 * Only synthetic data. The suite connects as the table owner, so negative
 * cases run under SET LOCAL ROLE openbeatz_analytics_job.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suffix = randomUUID().slice(0, 8);
const TENANT = `analytics-${suffix}`;
const OTHER_TENANT = `analytics-other-${suffix}`;
const GATE_TENANT = `analytics-gate-${suffix}`;
const scratchName = `ob_analytics_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const SALES_ORDER_OBJECT_NO = 50076;

type Client = pg.PoolClient;
type Role = "openbeatz_store_writer" | "openbeatz_analytics_job";

const hex32 = () => randomBytes(16).toString("hex");

describe.skipIf(databaseUrl === undefined)(
  "OpenBeatz Store analytics foundation (PostgreSQL)",
  () => {
    let admin: pg.Client;
    let pool: pg.Pool;

    const as = async <T>(
      role: Role,
      tenant: string,
      work: (client: Client) => Promise<T>
    ): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SET LOCAL ROLE ${role}`);
        await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenant]);
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    };

    const writer = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
      as("openbeatz_store_writer", tenant, work);
    const job = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
      as("openbeatz_analytics_job", tenant, work);

    /** Runs a statement in a savepoint so a rejected statement does not abort the transaction. */
    const rejection = async (client: Client, text: string, values: unknown[] = []) => {
      await client.query("SAVEPOINT attempt");
      try {
        await client.query(text, values);
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT attempt");
        return error as Error & { code?: string };
      }
      await client.query("RELEASE SAVEPOINT attempt");
      return undefined;
    };

    const one = async <T extends Record<string, unknown>>(
      client: Client,
      text: string,
      values: readonly unknown[] = []
    ): Promise<T> => {
      const row = (await client.query<T>(text, values as unknown[])).rows[0];
      if (row === undefined) throw new Error(`No row: ${text}`);
      return row;
    };

    const createEvent = (client: Client) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz.ob_event (tenant_key, display_name, event_kind)
       VALUES (current_setting('app.tenant_key'), 'Synthetic edition', 'other') RETURNING row_id`
      ).then((row) => row.row_id);

    const createRecord = (client: Client) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_link.ob_source_record
         (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
       VALUES (current_setting('app.tenant_key'), 'ticketpay', 'ticketpay:shop_orders', $1, now(), now())
       RETURNING row_id`,
        [randomBytes(32).toString("hex")]
      ).then((row) => row.row_id);

    const seed = (tenant = TENANT) =>
      writer(async (client) => {
        await client.query("SELECT openbeatz_analytics.seed_analytics_foundation($1)", [tenant]);
      }, tenant);

    const createRun = (client: Client, scope: string, version = "KPI-2026.1") =>
      one<{ row_id: string; fence: string }>(
        client,
        `INSERT INTO openbeatz_sync.ob_calc_run
         (tenant_key, job_code, fence_scope, as_of, job_version, calc_version_code, started_at)
       VALUES (current_setting('app.tenant_key'), 'fact_ticketpay', $1, now(), 'test-1', $2, now())
       RETURNING row_id, fence`,
        [scope, version]
      );

    const createPartition = (
      client: Client,
      runRowId: string,
      eventRowId: string,
      gateStatus: "pending" | "passed" | "failed" = "passed"
    ) =>
      client.query(
        `INSERT INTO openbeatz_sync.ob_calc_run_partition
         (tenant_key, calc_run_row_id, object_no, edition_event_row_id, row_count, content_hash, gate_status)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, 1, $4, $5)`,
        [runRowId, SALES_ORDER_OBJECT_NO, eventRowId, hex32(), gateStatus]
      );

    const insertSalesOrder = (
      client: Client,
      runRowId: string,
      eventRowId: string,
      recordRowId: string,
      version = "KPI-2026.1"
    ) =>
      client.query(
        `INSERT INTO openbeatz_analytics.ob_fact_sales_order
         (tenant_key, calc_run_row_id, calc_version_code, edition_event_row_id, source_record_row_id,
          order_record_row_id, attributed_order_record_row_id, order_class, row_hash)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, $4, $4, 'main', $5)`,
        [runRowId, version, eventRowId, recordRowId, hex32()]
      );

    const approveDefault = (client: Client, code = "KPI-2026.1") =>
      client.query(
        `UPDATE openbeatz_analytics.ob_kpi_calc_version
         SET status = 'approved', is_default = true, approved_by = 'synthetic-approver',
             approved_at = now(), approval_evidence = 'test:synthetic'
       WHERE tenant_key = current_setting('app.tenant_key') AND calc_version_code = $1`,
        [code]
      );

    const visibleCount = (client: Client, view: string) =>
      one<{ total: string }>(
        client,
        `SELECT count(*) AS total FROM openbeatz_analytics.${view}`
      ).then((row) => Number(row.total));

    /** A run with one gated partition and one sales order fact, ready to publish. */
    const preparedRun = async (
      scope: string,
      gateStatus: "pending" | "passed" | "failed" = "passed"
    ) => {
      const eventRowId = await writer((client) => createEvent(client));
      const recordRowId = await writer((client) => createRecord(client));
      const run = await job(async (client) => {
        const created = await createRun(client, scope);
        await createPartition(client, created.row_id, eventRowId, gateStatus);
        await insertSalesOrder(client, created.row_id, eventRowId, recordRowId);
        return created;
      });
      return { eventRowId, recordRowId, runRowId: run.row_id, fence: run.fence };
    };

    const publish = (runRowId: string, fence: string) =>
      job((client) =>
        client.query("SELECT openbeatz_analytics.publish_calc_run($1, $2)", [runRowId, fence])
      );

    beforeAll(async () => {
      admin = new pg.Client({ connectionString: databaseUrl });
      await admin.connect();
      await admin.query(`CREATE DATABASE ${scratchName}`);
      const url = new URL(databaseUrl as string);
      url.pathname = `/${scratchName}`;
      pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
      const journal = JSON.parse(
        await readFile(resolve(packageRoot, "migrations/meta/_journal.json"), "utf8")
      ) as { entries: { tag: string }[] };
      for (const entry of journal.entries)
        await pool.query(
          await readFile(resolve(packageRoot, "migrations", `${entry.tag}.sql`), "utf8")
        );
      await pool.query(await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8"));
      await seed(TENANT);
      await seed(OTHER_TENANT);
      await writer((client) => approveDefault(client));
    });

    afterAll(async () => {
      await pool?.end();
      await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
      await admin?.end();
    });

    it("seeds idempotently and keeps checks and definitions planned", async () => {
      await seed(TENANT);
      await writer(async (client) => {
        const versions = await one<{ total: string }>(
          client,
          "SELECT count(*) AS total FROM openbeatz_analytics.ob_kpi_calc_version"
        );
        expect(Number(versions.total)).toBe(1);
        const definitions = await one<{ total: string; planned: string }>(
          client,
          `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'planned') AS planned
         FROM openbeatz_analytics.ob_kpi_definition`
        );
        expect(Number(definitions.total)).toBe(24);
        expect(definitions.planned).toBe(definitions.total);
        const checks = await one<{ total: string; planned: string }>(
          client,
          `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'planned') AS planned
         FROM openbeatz_analytics.ob_quality_check`
        );
        expect(checks.planned).toBe(checks.total);
      });
    });

    it("freezes approved versions and their children", async () => {
      await writer(async (client) => {
        const changed = await rejection(
          client,
          `UPDATE openbeatz_analytics.ob_kpi_calc_version SET min_cell_size = 9
         WHERE tenant_key = current_setting('app.tenant_key') AND calc_version_code = 'KPI-2026.1'`
        );
        expect(changed).toBeDefined();
        const child = await rejection(
          client,
          `DELETE FROM openbeatz_analytics.ob_kpi_calc_version_rfm_map
         WHERE tenant_key = current_setting('app.tenant_key')`
        );
        expect(child).toBeDefined();
      });
    });

    it("assigns a monotonic fence per scope", async () => {
      const fences = await job(async (client) => {
        const first = await createRun(client, "fence-a");
        const second = await createRun(client, "fence-a");
        const other = await createRun(client, "fence-b");
        return [Number(first.fence), Number(second.fence), Number(other.fence)];
      });
      expect(fences).toEqual([1, 2, 1]);
    });

    it("rejects a stale or wrong fence and does not publish incomplete runs", async () => {
      const stale = await preparedRun("fence-stale");
      await job((client) => createRun(client, "fence-stale"));
      await expect(publish(stale.runRowId, stale.fence)).rejects.toMatchObject({ code: "40001" });

      const wrong = await preparedRun("fence-wrong");
      await expect(publish(wrong.runRowId, "999")).rejects.toMatchObject({ code: "40001" });
    });

    it("gates publication on partitions and blocking quality results", async () => {
      const pending = await preparedRun("gate-pending", "pending");
      await expect(publish(pending.runRowId, pending.fence)).rejects.toMatchObject({
        code: "23514"
      });

      const blocked = await preparedRun("gate-blocked");
      await job((client) =>
        client.query(
          `INSERT INTO openbeatz_analytics.ob_quality_check_result
           (tenant_key, calc_run_row_id, check_code, result, reason_code)
         VALUES (current_setting('app.tenant_key'), $1, 'Q-01', 'fail', 'synthetic')`,
          [blocked.runRowId]
        )
      );
      await expect(publish(blocked.runRowId, blocked.fence)).rejects.toMatchObject({
        code: "23514"
      });
      await job(async (client) => {
        const status = await one<{ status: string }>(
          client,
          "SELECT status FROM openbeatz_sync.ob_calc_run WHERE row_id = $1",
          [blocked.runRowId]
        );
        expect(status.status).toBe("running");
        await client.query(
          "UPDATE openbeatz_sync.ob_calc_run SET status = 'gates_failed', finished_at = now() WHERE row_id = $1",
          [blocked.runRowId]
        );
      });
    });

    it("publishes atomically, exposes facts through the default view and supersedes the previous run", async () => {
      const first = await preparedRun("publish-flow");
      expect(await writer((client) => visibleCount(client, "v_fact_sales_order"))).toBe(0);
      await publish(first.runRowId, first.fence);
      const visible = await writer(async (client) => ({
        current: await visibleCount(client, "v_fact_sales_order"),
        byVersion: await visibleCount(client, "v_fact_sales_order_by_version"),
        pointer: await one<{ calc_run_row_id: string }>(
          client,
          `SELECT calc_run_row_id FROM openbeatz_analytics.ob_calc_partition_current
         WHERE edition_event_row_id = $1`,
          [first.eventRowId]
        )
      }));
      expect(visible.current).toBeGreaterThanOrEqual(1);
      expect(visible.byVersion).toBeGreaterThanOrEqual(1);
      expect(visible.pointer.calc_run_row_id).toBe(first.runRowId);

      // A second run for the same scope and edition replaces the pointer.
      const second = await job(async (client) => {
        const created = await createRun(client, "publish-flow");
        await createPartition(client, created.row_id, first.eventRowId);
        await insertSalesOrder(client, created.row_id, first.eventRowId, first.recordRowId);
        return created;
      });
      await publish(second.row_id, second.fence);
      await writer(async (client) => {
        const statuses = await client.query<{ row_id: string; status: string }>(
          "SELECT row_id, status FROM openbeatz_sync.ob_calc_run WHERE row_id = ANY($1)",
          [[first.runRowId, second.row_id]]
        );
        const byId = new Map(statuses.rows.map((row) => [row.row_id, row.status]));
        expect(byId.get(first.runRowId)).toBe("superseded");
        expect(byId.get(second.row_id)).toBe("published");
        const pointer = await one<{ calc_run_row_id: string }>(
          client,
          `SELECT calc_run_row_id FROM openbeatz_analytics.ob_calc_partition_current
         WHERE edition_event_row_id = $1`,
          [first.eventRowId]
        );
        expect(pointer.calc_run_row_id).toBe(second.row_id);
      });

      // The superseded run's facts are still there for by_version audits, but not in the default view.
      await writer(async (client) => {
        const old = await one<{ total: string }>(
          client,
          "SELECT count(*) AS total FROM openbeatz_analytics.v_fact_sales_order WHERE calc_run_row_id = $1",
          [first.runRowId]
        );
        expect(Number(old.total)).toBe(0);
      });

      // Purging removes the superseded run's facts and nothing else.
      const removed = await job((client) =>
        one<{ purged: string }>(client, "SELECT openbeatz_analytics.purge_calc_run($1) AS purged", [
          first.runRowId
        ])
      );
      expect(Number(removed.purged)).toBe(1);
      // Facts that a pointer still names are never purged, not even from a published run.
      const kept = await job((client) =>
        one<{ purged: string }>(client, "SELECT openbeatz_analytics.purge_calc_run($1) AS purged", [
          second.row_id
        ])
      );
      expect(Number(kept.purged)).toBe(0);
      await writer(async (client) => {
        const remaining = await one<{ total: string }>(
          client,
          "SELECT count(*) AS total FROM openbeatz_analytics.v_fact_sales_order WHERE calc_run_row_id = $1",
          [second.row_id]
        );
        expect(Number(remaining.total)).toBe(1);
      });
    });

    it("purges the orphaned facts of replaced partitions from a run that is still published", async () => {
      const editionA = await writer((client) => createEvent(client));
      const editionB = await writer((client) => createEvent(client));
      const recordRowId = await writer((client) => createRecord(client));
      const secondRecordRowId = await writer((client) => createRecord(client));
      const first = await job(async (client) => {
        const created = await createRun(client, "orphan-purge");
        for (const [edition, source] of [
          [editionA, recordRowId],
          [editionB, secondRecordRowId]
        ] as const) {
          await client.query(
            `INSERT INTO openbeatz_sync.ob_calc_run_partition
               (tenant_key, calc_run_row_id, object_no, edition_event_row_id, row_count, content_hash, gate_status)
             VALUES (current_setting('app.tenant_key'), $1, $2, $3, 1, $4, 'passed')`,
            [created.row_id, SALES_ORDER_OBJECT_NO, edition, hex32()]
          );
          await insertSalesOrder(client, created.row_id, edition, source);
        }
        return created;
      });
      await publish(first.row_id, first.fence);
      const second = await job(async (client) => {
        const created = await createRun(client, "orphan-purge");
        await createPartition(client, created.row_id, editionA);
        await insertSalesOrder(client, created.row_id, editionA, recordRowId);
        return created;
      });
      await publish(second.row_id, second.fence);

      // The first run still owns the pointer of edition B, so it stays published with one orphaned edition.
      const purged = await job((client) =>
        one<{ purged: string }>(client, "SELECT openbeatz_analytics.purge_calc_run($1) AS purged", [
          first.row_id
        ])
      );
      expect(Number(purged.purged)).toBe(1);
      await writer(async (client) => {
        const remaining = await client.query<{ edition_event_row_id: string }>(
          `SELECT edition_event_row_id FROM openbeatz_analytics.ob_fact_sales_order
            WHERE calc_run_row_id = $1`,
          [first.row_id]
        );
        expect(remaining.rows.map((row) => row.edition_event_row_id)).toEqual([editionB]);
      });
    });

    it("keeps the calc version of a run immutable once it is set", async () => {
      const created = await job((client) => createRun(client, "version-immutable"));
      await job(async (client) => {
        const changed = await rejection(
          client,
          "UPDATE openbeatz_sync.ob_calc_run SET calc_version_code = 'KPI-2026.2' WHERE row_id = $1",
          [created.row_id]
        );
        expect(changed?.code).toBe("23514");
      });
    });

    it("rejects a partition whose recorded row count does not match the facts", async () => {
      const wrongCount = await preparedRun("verify-count");
      await job((client) =>
        client.query(
          "UPDATE openbeatz_sync.ob_calc_run_partition SET row_count = 5 WHERE calc_run_row_id = $1",
          [wrongCount.runRowId]
        )
      );
      await expect(publish(wrongCount.runRowId, wrongCount.fence)).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("records 5 rows") as string
      });
    });

    it("blocks publication when an active blocking gate has no passing result", async () => {
      await seed(GATE_TENANT);
      await writer(async (client) => {
        await approveDefault(client);
        await client.query(
          `UPDATE openbeatz_analytics.ob_quality_check SET status = 'active'
            WHERE tenant_key = current_setting('app.tenant_key') AND check_code IN ('Q-01', 'Q-09')`
        );
      }, GATE_TENANT);
      const prepare = async (scope: string) => {
        const eventRowId = await writer((client) => createEvent(client), GATE_TENANT);
        const recordRowId = await writer((client) => createRecord(client), GATE_TENANT);
        return job(async (client) => {
          const created = await createRun(client, scope);
          await createPartition(client, created.row_id, eventRowId);
          await insertSalesOrder(client, created.row_id, eventRowId, recordRowId);
          return { ...created, eventRowId };
        }, GATE_TENANT);
      };
      const record = (
        client: Client,
        runRowId: string,
        code: string,
        result: string,
        eventRowId: string | null
      ) =>
        client.query(
          `INSERT INTO openbeatz_analytics.ob_quality_check_result
             (tenant_key, calc_run_row_id, check_code, edition_event_row_id, result, reason_code)
           VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, 'synthetic')`,
          [runRowId, code, eventRowId, result]
        );
      const tryPublish = (run: { row_id: string; fence: string }) =>
        job(
          (client) =>
            client.query("SELECT openbeatz_analytics.publish_calc_run($1, $2)", [
              run.row_id,
              run.fence
            ]),
          GATE_TENANT
        );

      const missing = await prepare("gate-missing");
      await expect(tryPublish(missing)).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("Q-01, Q-09") as string
      });

      const unmeasured = await prepare("gate-unmeasured");
      await job(async (client) => {
        await record(client, unmeasured.row_id, "Q-01", "pass", unmeasured.eventRowId);
        await record(client, unmeasured.row_id, "Q-09", "not_measurable", null);
      }, GATE_TENANT);
      await expect(tryPublish(unmeasured)).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("Q-09") as string
      });

      const otherEdition = await prepare("gate-other-edition");
      const strayEdition = await writer((client) => createEvent(client), GATE_TENANT);
      await job(async (client) => {
        await record(client, otherEdition.row_id, "Q-01", "pass", strayEdition);
        await record(client, otherEdition.row_id, "Q-09", "pass", null);
      }, GATE_TENANT);
      await expect(tryPublish(otherEdition)).rejects.toMatchObject({ code: "23514" });

      const complete = await prepare("gate-complete");
      await job(async (client) => {
        await record(client, complete.row_id, "Q-01", "warn", complete.eventRowId);
        await record(client, complete.row_id, "Q-09", "pass", null);
      }, GATE_TENANT);
      await expect(tryPublish(complete)).resolves.toBeDefined();
    });

    it("keeps facts immutable and rejects writers with a stale fence", async () => {
      const prepared = await preparedRun("immutable");
      await job(async (client) => {
        expect(
          await rejection(
            client,
            "UPDATE openbeatz_analytics.ob_fact_sales_order SET is_main_order = false WHERE calc_run_row_id = $1",
            [prepared.runRowId]
          )
        ).toBeDefined();
        expect(
          await rejection(
            client,
            "DELETE FROM openbeatz_analytics.ob_fact_sales_order WHERE calc_run_row_id = $1",
            [prepared.runRowId]
          )
        ).toBeDefined();
        expect(
          await rejection(client, "TRUNCATE openbeatz_analytics.ob_fact_sales_order")
        ).toBeDefined();
      });
      // Facts for a run that is no longer running are rejected.
      await job((client) =>
        client.query(
          "UPDATE openbeatz_sync.ob_calc_run SET status = 'failed', error_code = 'test', finished_at = now() WHERE row_id = $1",
          [prepared.runRowId]
        )
      );
      await job(async (client) => {
        expect(
          await rejection(
            client,
            `INSERT INTO openbeatz_analytics.ob_fact_sales_order
             (tenant_key, calc_run_row_id, calc_version_code, edition_event_row_id, source_record_row_id,
              order_record_row_id, attributed_order_record_row_id, order_class, row_hash)
           VALUES (current_setting('app.tenant_key'), $1, 'KPI-2026.1', $2, $3, $3, $3, 'main', $4)`,
            [prepared.runRowId, prepared.eventRowId, prepared.recordRowId, hex32()]
          )
        ).toBeDefined();
      });
    });

    it("retires the customer snapshot pointer of an earlier edition when the edition changes", async () => {
      const customerSnapshotObjectNo = 50015;
      const earlierEventRowId = await writer((client) => createEvent(client));
      const laterEventRowId = await writer((client) => createEvent(client));
      const snapshotRun = (eventRowId: string) =>
        job(async (client) => {
          const created = await createRun(client, "snapshot-edition-change");
          await client.query(
            `INSERT INTO openbeatz_sync.ob_calc_run_partition
             (tenant_key, calc_run_row_id, object_no, edition_event_row_id, row_count, content_hash, gate_status)
           VALUES (current_setting('app.tenant_key'), $1, $2, $3, 0, $4, 'passed')`,
            [created.row_id, customerSnapshotObjectNo, eventRowId, hex32()]
          );
          return created;
        });
      const first = await snapshotRun(earlierEventRowId);
      await publish(first.row_id, first.fence);
      const second = await snapshotRun(laterEventRowId);
      await publish(second.row_id, second.fence);
      await writer(async (client) => {
        const pointers = await client.query<{ edition_event_row_id: string }>(
          `SELECT edition_event_row_id FROM openbeatz_analytics.ob_calc_partition_current
            WHERE object_no = $1 AND edition_event_row_id = ANY($2)`,
          [customerSnapshotObjectNo, [earlierEventRowId, laterEventRowId]]
        );
        expect(pointers.rows.map((row) => row.edition_event_row_id)).toEqual([laterEventRowId]);
        const statuses = await client.query<{ row_id: string; status: string }>(
          "SELECT row_id, status FROM openbeatz_sync.ob_calc_run WHERE row_id = ANY($1)",
          [[first.row_id, second.row_id]]
        );
        const byId = new Map(statuses.rows.map((row) => [row.row_id, row.status]));
        expect(byId.get(first.row_id)).toBe("superseded");
        expect(byId.get(second.row_id)).toBe("published");
      });
      // Nobody else may delete pointers, not even with a forged publication setting.
      await job(async (client) => {
        await client.query("SELECT set_config('openbeatz.publish_calc_run', $1, true)", [
          second.row_id
        ]);
        expect(
          await rejection(
            client,
            "DELETE FROM openbeatz_analytics.ob_calc_partition_current WHERE calc_run_row_id = $1",
            [second.row_id]
          )
        ).toMatchObject({ code: "42501" });
      });
    });

    it("does not let the job role forge publication or pointers", async () => {
      const prepared = await preparedRun("forgery");
      await job(async (client) => {
        await client.query("SELECT set_config('openbeatz.publish_calc_run', $1, true)", [
          prepared.runRowId
        ]);
        expect(
          await rejection(
            client,
            "UPDATE openbeatz_sync.ob_calc_run SET status = 'published', published_at = now(), finished_at = now() WHERE row_id = $1",
            [prepared.runRowId]
          )
        ).toMatchObject({ code: "42501" });
        expect(
          await rejection(
            client,
            `INSERT INTO openbeatz_analytics.ob_calc_partition_current
             (tenant_key, object_no, calc_version_code, edition_event_row_id, calc_run_row_id, published_at)
           VALUES (current_setting('app.tenant_key'), $1, 'KPI-2026.1', $2, $3, now())`,
            [SALES_ORDER_OBJECT_NO, prepared.eventRowId, prepared.runRowId]
          )
        ).toMatchObject({ code: "42501" });
      });
    });

    it("keeps quality results append-only", async () => {
      const prepared = await preparedRun("append-only");
      await job(async (client) => {
        await client.query(
          `INSERT INTO openbeatz_analytics.ob_quality_check_result
           (tenant_key, calc_run_row_id, check_code, result)
         VALUES (current_setting('app.tenant_key'), $1, 'Q-02', 'pass')`,
          [prepared.runRowId]
        );
        expect(
          await rejection(
            client,
            "UPDATE openbeatz_analytics.ob_quality_check_result SET result = 'fail' WHERE calc_run_row_id = $1",
            [prepared.runRowId]
          )
        ).toBeDefined();
        expect(
          await rejection(
            client,
            "DELETE FROM openbeatz_analytics.ob_quality_check_result WHERE calc_run_row_id = $1",
            [prepared.runRowId]
          )
        ).toBeDefined();
      });
    });

    it("isolates tenants through forced row level security", async () => {
      await writer(async (client) => {
        const visible = await one<{ total: string }>(
          client,
          `SELECT count(*) AS total FROM openbeatz_analytics.ob_kpi_calc_version
         WHERE tenant_key <> current_setting('app.tenant_key')`
        );
        expect(Number(visible.total)).toBe(0);
      });
      await writer(async (client) => {
        const foreign = await rejection(
          client,
          `INSERT INTO openbeatz_analytics.ob_kpi_definition
           (tenant_key, kpi_code, description) VALUES ($1, 'X-01', 'foreign')`,
          [TENANT]
        );
        expect(foreign).toBeDefined();
      }, OTHER_TENANT);
    });

    it("computes business dates, scores and count masks", async () => {
      await writer(async (client) => {
        const dates = await one<{ before: string; at: string; day: string }>(
          client,
          `SELECT openbeatz_analytics.ob_business_date('2026-06-06T04:59:59+02', 'Europe/Berlin')::text AS before,
                openbeatz_analytics.ob_business_date('2026-06-06T05:00:00+02', 'Europe/Berlin')::text AS at,
                openbeatz_analytics.ob_business_date('2026-06-06T23:00:00+02', 'Europe/Berlin')::text AS day`
        );
        expect(dates).toEqual({ before: "2026-06-05", at: "2026-06-06", day: "2026-06-06" });
        const scores = await one<{ descending: number[]; ascending: number[] }>(
          client,
          `SELECT array(SELECT openbeatz_analytics.ob_score_desc(value, ARRAY[40,30,20,10]::numeric[])
                      FROM unnest(ARRAY[5,10,25,30,40,99]) AS value) AS descending,
                array(SELECT openbeatz_analytics.ob_score_asc(value, ARRAY[10,20,30,40]::numeric[])
                      FROM unnest(ARRAY[5,10,25,30,40,99]) AS value) AS ascending`
        );
        expect(scores.descending).toEqual([1, 2, 3, 4, 5, 5]);
        expect(scores.ascending).toEqual([5, 5, 3, 3, 2, 1]);
        const masks = await one<{
          small: string | null;
          large: string | null;
          zero: string | null;
        }>(
          client,
          `SELECT openbeatz_analytics.ob_mask_count(3, 5) AS small,
                openbeatz_analytics.ob_mask_count(7, 5) AS large,
                openbeatz_analytics.ob_mask_count(0, 5) AS zero`
        );
        expect(masks).toEqual({ small: null, large: "7", zero: "0" });
        const holidays = await one<{ christmas: boolean; assumption: boolean }>(
          client,
          `SELECT openbeatz_analytics.ob_is_public_holiday_by('2026-12-25') AS christmas,
                openbeatz_analytics.ob_is_public_holiday_by('2026-08-15') AS assumption`
        );
        expect(holidays).toEqual({ christmas: true, assumption: false });
      });
    });
  }
);

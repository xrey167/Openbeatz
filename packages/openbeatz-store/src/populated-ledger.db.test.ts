import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migration 0008 on a store whose append-only ledger already holds posting
 * lines, applied by a table owner that neither is a superuser nor bypasses row
 * level security (the forced policies then hide every row unless a tenant is
 * set, which migrations never do). Set OPENBEATZ_STORE_TEST_DATABASE_URL to a
 * connection that may create roles and databases; the suite creates its own
 * scratch role and database and drops them again. Only synthetic data.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const scratchName = `ob_ledger_${suffix}`;
const ownerRole = `ob_owner_${suffix}`;
const TENANT = "ledger-a";

const migrationFile = (tag: string) =>
  readFile(resolve(packageRoot, "migrations", `${tag}.sql`), "utf8");

const hex64 = () => randomUUID().replaceAll("-", "").padEnd(64, "0");

describe.skipIf(databaseUrl === undefined)(
  "OpenBeatz Store migration 0008 with existing posting lines (PostgreSQL)",
  () => {
    let admin: pg.Client;
    let scratch: pg.Client;
    let tags: string[];

    beforeAll(async () => {
      admin = new pg.Client({ connectionString: databaseUrl });
      await admin.connect();
      await admin.query(
        `CREATE ROLE ${ownerRole} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`
      );
      await admin.query(`CREATE DATABASE ${scratchName} OWNER ${ownerRole}`);
      const url = new URL(databaseUrl as string);
      url.pathname = `/${scratchName}`;
      scratch = new pg.Client({ connectionString: url.toString() });
      await scratch.connect();
      // Everything below runs as the plain owner: FORCE ROW LEVEL SECURITY applies to it.
      await scratch.query(`SET ROLE ${ownerRole}`);
      const journal = JSON.parse(
        await readFile(resolve(packageRoot, "migrations/meta/_journal.json"), "utf8")
      ) as { entries: { tag: string }[] };
      tags = journal.entries.map((entry) => entry.tag);
      for (const tag of tags.slice(0, tags.indexOf("0008_item_catalog")))
        await scratch.query(await migrationFile(tag));
    });

    afterAll(async () => {
      await scratch?.end();
      await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
      await admin?.query(`DROP ROLE IF EXISTS ${ownerRole}`);
      await admin?.end();
    });

    const one = async <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) =>
      (await scratch.query<T>(sql, values)).rows[0] as T;

    it("backfills item_resolution and restores every guard as a non-bypass owner", async () => {
      const [{ rolbypassrls, rolsuper }] = (
        await admin.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
          "SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = $1",
          [ownerRole]
        )
      ).rows as [{ rolbypassrls: boolean; rolsuper: boolean }];
      expect([rolbypassrls, rolsuper]).toEqual([false, false]);

      await scratch.query("BEGIN");
      await scratch.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
      const item = await one<{ row_id: string }>(
        `INSERT INTO openbeatz.ob_item (tenant_key, display_name, item_kind, status, base_unit)
         VALUES ($1, 'Synthetic item', 'product', 'active', 'Stk') RETURNING row_id`,
        [TENANT]
      );
      const run = await one<{ row_id: string }>(
        `INSERT INTO openbeatz_sync.ob_import_run (tenant_key, source_system, source_scope_hash, fence, status, started_at)
         VALUES ($1, 'ticketpay', $2, 1, 'running', now()) RETURNING row_id`,
        [TENANT, hex64()]
      );
      const record = await one<{ row_id: string }>(
        `INSERT INTO openbeatz_link.ob_source_record
         (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
         VALUES ($1, 'ticketpay', 'ticketpay:fees', $2, now(), now()) RETURNING row_id`,
        [TENANT, hex64()]
      );
      const observation = await one<{ row_id: string }>(
        `INSERT INTO openbeatz_link.ob_source_observation
         (tenant_key, source_record_row_id, import_run_row_id, source_system, source_resource,
          source_revision_hash, projection_hash, observed_at)
         VALUES ($1, $2, $3, 'ticketpay', 'ticketpay:fees', $4, $5, now()) RETURNING row_id`,
        [TENANT, record.row_id, run.row_id, hex64(), hex64()]
      );
      const group = await one<{ row_id: string }>(
        `INSERT INTO openbeatz_ledger.ob_posting_group
         (tenant_key, source_observation_row_id, source_system, source_resource, operation_kind, effective_at)
         VALUES ($1, $2, 'ticketpay', 'ticketpay:fees', 'fee_observed', now()) RETURNING row_id`,
        [TENANT, observation.row_id]
      );
      // Seeding an item-resolved line needs the canonical-link guard out of the way.
      await scratch.query(
        "ALTER TABLE openbeatz_ledger.ob_posting_line DISABLE TRIGGER ob_posting_line_canonical_link_valid"
      );
      for (const [leg, itemRowId, resolution] of [
        [1, item.row_id, "manual_verified"],
        [2, null, "unresolved"]
      ] as const)
        await scratch.query(
          `INSERT INTO openbeatz_ledger.ob_posting_line
           (tenant_key, posting_group_row_id, source_observation_row_id, source_system, source_resource,
            posting_kind, posting_leg, item_row_id, relation_resolution, effective_at)
           VALUES ($1, $2, $3, 'ticketpay', 'ticketpay:fees', 'fee_observed', $4, $5, $6, now())`,
          [TENANT, group.row_id, observation.row_id, leg, itemRowId, resolution]
        );
      await scratch.query(
        "ALTER TABLE openbeatz_ledger.ob_posting_line ENABLE TRIGGER ob_posting_line_canonical_link_valid"
      );
      await scratch.query("COMMIT");

      // No tenant is set while the migration runs, exactly like a real deployment.
      await scratch.query(await migrationFile("0008_item_catalog"));

      await scratch.query("BEGIN");
      await scratch.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
      const lines = await scratch.query<{
        posting_leg: number;
        item_resolution: string;
        relation_resolution: string;
      }>(
        `SELECT posting_leg, item_resolution, relation_resolution
         FROM openbeatz_ledger.ob_posting_line ORDER BY posting_leg`
      );
      await scratch.query("COMMIT");
      expect(lines.rows).toEqual([
        { posting_leg: 1, item_resolution: "manual_verified", relation_resolution: "unresolved" },
        { posting_leg: 2, item_resolution: "unresolved", relation_resolution: "unresolved" }
      ]);

      const guards = await scratch.query<{ relname: string; forced: boolean }>(
        `SELECT relname, relforcerowsecurity AS forced FROM pg_class
         WHERE oid IN ('openbeatz_ledger.ob_posting_line'::regclass, 'openbeatz_ledger.ob_posting_group'::regclass,
                       'openbeatz_link.ob_source_observation'::regclass)
         ORDER BY relname`
      );
      expect(guards.rows.every((row) => row.forced)).toBe(true);
      const triggers = await scratch.query<{ tgname: string; tgenabled: string }>(
        `SELECT tgname, tgenabled FROM pg_trigger
         WHERE tgrelid = 'openbeatz_ledger.ob_posting_line'::regclass AND NOT tgisinternal
         ORDER BY tgname`
      );
      expect(triggers.rows.length).toBeGreaterThanOrEqual(3);
      for (const trigger of triggers.rows) expect(trigger.tgenabled).toBe("O");
      const constraints = await scratch.query<{ conname: string }>(
        `SELECT conname FROM pg_constraint
         WHERE conrelid = 'openbeatz_ledger.ob_posting_line'::regclass
           AND conname IN ('ob_posting_line_resolution_valid', 'ob_posting_line_item_resolution_valid')`
      );
      expect(constraints.rows).toHaveLength(2);
    });
  }
);

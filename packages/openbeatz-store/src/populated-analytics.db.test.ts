import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Migrations 0010 (analytics foundation) and 0011 (customer card) on a store that already holds events,
 * import runs and customers, applied by a table owner that neither is a superuser nor bypasses row level
 * security. The forced policies hide every row from such an owner unless a tenant is set, which migrations
 * never do, so the seed for existing tenants and the customer backfill must lift the policy themselves.
 * Set OPENBEATZ_STORE_TEST_DATABASE_URL to a connection that may create roles and databases; the suite
 * creates its own scratch role and database and drops them again. Only synthetic data.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const scratchName = `ob_populated_${suffix}`;
const ownerRole = `ob_owner_${suffix}`;
const TENANT_WITH_EVENT = "populated-a";
const TENANT_WITH_CUSTOMER_ONLY = "populated-b";

const migrationFile = (tag: string) =>
  readFile(resolve(packageRoot, "migrations", `${tag}.sql`), "utf8");

describe.skipIf(databaseUrl === undefined)(
  "OpenBeatz Store migrations 0010 and 0011 with existing rows (PostgreSQL)",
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
      await scratch.query(`SET ROLE ${ownerRole}`);
      const journal = JSON.parse(
        await readFile(resolve(packageRoot, "migrations/meta/_journal.json"), "utf8")
      ) as { entries: { tag: string }[] };
      tags = journal.entries.map((entry) => entry.tag);
      for (const tag of tags.slice(0, tags.indexOf("0010_analytics_foundation")))
        await scratch.query(await migrationFile(tag));
    });

    afterAll(async () => {
      await scratch?.end();
      await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
      await admin?.query(`DROP ROLE IF EXISTS ${ownerRole}`);
      await admin?.end();
    });

    const inTenant = async <T extends pg.QueryResultRow>(
      tenantKey: string,
      sql: string,
      values: unknown[] = []
    ) => {
      await scratch.query("BEGIN");
      try {
        await scratch.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
        return (await scratch.query<T>(sql, values)).rows;
      } finally {
        await scratch.query("COMMIT");
      }
    };

    it("seeds the analytics foundation for tenants that only hold events, customers or import runs", async () => {
      await inTenant(
        TENANT_WITH_EVENT,
        `INSERT INTO openbeatz.ob_event (tenant_key, display_name, status) VALUES ($1, 'Synthetic festival', 'active')`,
        [TENANT_WITH_EVENT]
      );
      await inTenant(
        TENANT_WITH_CUSTOMER_ONLY,
        `INSERT INTO openbeatz.ob_customer (tenant_key, display_name, customer_kind)
         VALUES ($1, 'synthetic.person@example.invalid', 'person'),
                ($1, 'Synthetic Organisation GmbH', 'organization')`,
        [TENANT_WITH_CUSTOMER_ONLY]
      );

      await scratch.query(await migrationFile("0010_analytics_foundation"));

      for (const tenantKey of [TENANT_WITH_EVENT, TENANT_WITH_CUSTOMER_ONLY]) {
        const [counts] = await inTenant<{ checks: string; dates: string }>(
          tenantKey,
          `SELECT (SELECT count(*) FROM openbeatz_analytics.ob_quality_check) AS checks,
                  (SELECT count(*) FROM openbeatz_analytics.ob_dim_date) AS dates`
        );
        expect(Number(counts?.checks)).toBeGreaterThan(0);
        expect(Number(counts?.dates)).toBeGreaterThan(0);
      }
      const forced = await scratch.query<{ relname: string; forced: boolean }>(
        `SELECT relname, relforcerowsecurity AS forced FROM pg_class
         WHERE oid IN ('openbeatz.ob_event'::regclass, 'openbeatz.ob_customer'::regclass,
                       'openbeatz_sync.ob_import_run'::regclass)`
      );
      expect(forced.rows).toHaveLength(3);
      expect(forced.rows.every((row) => row.forced)).toBe(true);
    });

    it("backfills neutral customer display names under forced row level security", async () => {
      await scratch.query(await migrationFile("0011_customer_card"));
      const rows = await inTenant<{ customer_kind: string; display_name: string }>(
        TENANT_WITH_CUSTOMER_ONLY,
        `SELECT customer_kind, display_name FROM openbeatz.ob_customer ORDER BY customer_kind`
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]?.display_name).toBe("Synthetic Organisation GmbH");
      expect(rows[1]?.display_name).toMatch(/^Kunde [0-9]+$/);
      const forced = await scratch.query<{ forced: boolean }>(
        `SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid = 'openbeatz.ob_customer'::regclass`
      );
      expect(forced.rows[0]?.forced).toBe(true);
    });
  }
);

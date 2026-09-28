import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedReferenceCatalog } from "./reference-data.js";

/**
 * Migration 0008 on a store that already holds items (written under 0000–0007).
 * Set OPENBEATZ_STORE_TEST_DATABASE_URL to a connection that may create
 * databases; the suite creates its own scratch database and drops it again.
 * Only synthetic data.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratchName = `ob_legacy_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

const migrationFile = (tag: string) =>
  readFile(resolve(packageRoot, "migrations", `${tag}.sql`), "utf8");

describe.skipIf(databaseUrl === undefined)(
  "OpenBeatz Store migration 0008 with existing items (PostgreSQL)",
  () => {
    let admin: pg.Client;
    let scratch: pg.Client;
    let tags: string[];

    beforeAll(async () => {
      admin = new pg.Client({ connectionString: databaseUrl });
      await admin.connect();
      await admin.query(`CREATE DATABASE ${scratchName}`);
      const url = new URL(databaseUrl as string);
      url.pathname = `/${scratchName}`;
      scratch = new pg.Client({ connectionString: url.toString() });
      await scratch.connect();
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
      await admin?.end();
    });

    it("parks existing items in TEC-UNK with mapped units and a STANDARD variant", async () => {
      await scratch.query(
        `INSERT INTO openbeatz.ob_item (tenant_key, display_name, item_kind, status, base_unit)
         VALUES ('legacy-a', 'Synthetic piece item', 'service', 'active', 'Stk'),
                ('legacy-a', 'Synthetic litre item', 'product', 'inactive', ' l '),
                ('legacy-a', 'Synthetic item without unit', 'unknown', 'active', NULL),
                ('legacy-b', 'Synthetic admission item', 'admission', 'active', 'PERSON')`
      );
      await scratch.query(await migrationFile("0008_item_catalog"));

      const items = await scratch.query<{
        tenant_key: string;
        display_name: string;
        item_code: string;
        category_code: string;
        product_posting_group_code: string;
        vat_product_posting_group_code: string;
        base_unit_code: string;
        status: string;
        variants: string;
      }>(
        `SELECT item.tenant_key, item.display_name, item.item_code, category.category_code,
           item.product_posting_group_code, item.vat_product_posting_group_code, item.base_unit_code,
           item.status, string_agg(variant.variant_code, ',') AS variants
         FROM openbeatz.ob_item AS item
         JOIN openbeatz.ob_item_category AS category
           ON category.tenant_key = item.tenant_key AND category.row_id = item.item_category_row_id
         LEFT JOIN openbeatz.ob_item_variant AS variant
           ON variant.tenant_key = item.tenant_key AND variant.item_row_id = item.row_id
         GROUP BY item.row_id, category.category_code
         ORDER BY item.tenant_key, item.item_no`
      );
      expect(
        items.rows.map((item) => [
          item.tenant_key,
          item.base_unit_code,
          item.status,
          item.category_code,
          item.product_posting_group_code,
          item.vat_product_posting_group_code,
          item.variants
        ])
      ).toEqual([
        ["legacy-a", "STUECK", "review", "TEC-UNK", "TECHNISCH", "UST-OFFEN", "STANDARD"],
        ["legacy-a", "LITER", "inactive", "TEC-UNK", "TECHNISCH", "UST-OFFEN", "STANDARD"],
        ["legacy-a", "STUECK", "review", "TEC-UNK", "TECHNISCH", "UST-OFFEN", "STANDARD"],
        ["legacy-b", "PERSON", "review", "TEC-UNK", "TECHNISCH", "UST-OFFEN", "STANDARD"]
      ]);
      for (const item of items.rows) expect(item.item_code).toMatch(/^AR-G\d{6,}$/);

      const columns = await scratch.query<{ column_name: string; is_nullable: string }>(
        `SELECT column_name, is_nullable FROM information_schema.columns
         WHERE table_schema = 'openbeatz' AND table_name = 'ob_item'
           AND column_name IN ('base_unit', 'item_category_row_id', 'product_posting_group_code',
             'vat_product_posting_group_code', 'base_unit_code')
         ORDER BY column_name`
      );
      expect(columns.rows).toEqual([
        { column_name: "base_unit_code", is_nullable: "NO" },
        { column_name: "item_category_row_id", is_nullable: "NO" },
        { column_name: "product_posting_group_code", is_nullable: "NO" },
        { column_name: "vat_product_posting_group_code", is_nullable: "NO" }
      ]);

      // The parked posting groups are never released and the VAT group is blocked.
      const groups = await scratch.query<{ released: boolean }>(
        `SELECT openbeatz_ledger.item_posting_released(tenant_key, 'TECHNISCH', 'UST-OFFEN') AS released
         FROM (VALUES ('legacy-a'), ('legacy-b')) AS tenants(tenant_key)`
      );
      expect(groups.rows).toEqual([{ released: false }, { released: false }]);
    });

    it("lets the reference catalog seed run over the parked rows", async () => {
      // Later migrations first: the role bootstrap grants on their objects too.
      for (const tag of tags.slice(tags.indexOf("0008_item_catalog") + 1))
        await scratch.query(await migrationFile(tag));
      await scratch.query(await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8"));
      await scratch.query("BEGIN");
      try {
        await scratch.query("SET LOCAL ROLE openbeatz_store_writer");
        await scratch.query("SELECT set_config('app.tenant_key', 'legacy-a', true)");
        const summary = await seedReferenceCatalog(scratch, "legacy-a");
        expect(summary.itemCategory.updated).toBe(0);
        const parked = await scratch.query<{ count: string }>(
          `SELECT COUNT(*) AS count FROM openbeatz.ob_item AS item
           JOIN openbeatz.ob_item_category AS category
             ON category.tenant_key = item.tenant_key AND category.row_id = item.item_category_row_id
           WHERE category.category_code = 'TEC-UNK'`
        );
        expect(Number(parked.rows[0]?.count)).toBe(3);
        await scratch.query("COMMIT");
      } catch (error) {
        await scratch.query("ROLLBACK");
        throw error;
      }
    });
  }
);

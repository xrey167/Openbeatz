import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { itemCategorySeeds, seedReferenceCatalog } from "./reference-data.js";

/**
 * SQL cases for the event master (0007) and item catalog (0008) against
 * PostgreSQL 16. Set OPENBEATZ_STORE_TEST_DATABASE_URL to a connection that may
 * create databases; the suite creates its own scratch database, applies every
 * journal migration and bootstrap-roles.sql, and drops it again. Only synthetic data.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TENANT = `catalog-${randomUUID().slice(0, 8)}`;
const OTHER_TENANT = `${TENANT}-other`;
const scratchName = `ob_catalog_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

type Client = pg.PoolClient;
type Role = "openbeatz_store_writer" | "openbeatz_store_reader";

const hex64 = () => randomBytes(32).toString("hex");
const variantOf = (item: { readonly variants: Record<string, string> }, code: string): string => {
  const variant = item.variants[code];
  if (variant === undefined) throw new Error(`Variant ${code} was not created`);
  return variant;
};

describe.skipIf(databaseUrl === undefined)(
  "OpenBeatz Store event master and item catalog (PostgreSQL)",
  () => {
    let admin: pg.Client;
    let pool: pg.Pool;

    const asRole = async <T>(role: Role, tenant: string, work: (client: Client) => Promise<T>) => {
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
    const writer = <T>(work: (client: Client) => Promise<T>) =>
      asRole("openbeatz_store_writer", TENANT, work);
    const rejects = (work: (client: Client) => Promise<unknown>, pattern: RegExp) =>
      expect(writer(work)).rejects.toThrow(pattern);

    const one = async <T extends Record<string, unknown>>(
      client: Client,
      text: string,
      values: readonly unknown[] = []
    ): Promise<T> => {
      const result = await client.query<T>(text, values as unknown[]);
      const row = result.rows[0];
      if (row === undefined) throw new Error(`No row: ${text}`);
      return row;
    };

    const categoryId = (client: Client, code: string) =>
      one<{ row_id: string }>(
        client,
        "SELECT row_id FROM openbeatz.ob_item_category WHERE category_code = $1",
        [code]
      ).then((row) => row.row_id);

    /** Inserts an item with its variants (and attributes) in the current transaction. */
    const insertItem = async (
      client: Client,
      input: {
        readonly category: string;
        readonly kind?: string;
        readonly code?: string | null;
        readonly group?: string;
        readonly vat?: string;
        readonly variants?: readonly { code: string; attributes?: Record<string, string> }[];
        readonly saleAllowed?: boolean;
        readonly status?: string;
      }
    ) => {
      const item = await one<{ row_id: string; item_code: string }>(
        client,
        `INSERT INTO openbeatz.ob_item
         (tenant_key, item_code, display_name, item_kind, item_category_row_id, product_posting_group_code,
          vat_product_posting_group_code, base_unit_code, sale_allowed, status)
       VALUES (current_setting('app.tenant_key'), $1, 'Synthetic item', $2, $3, $4, $5, 'STUECK', $6, $7)
       RETURNING row_id, item_code`,
        [
          input.code ?? null,
          input.kind ?? "service",
          await categoryId(client, input.category),
          input.group ?? "ZUSATZ",
          input.vat ?? "UST19",
          input.saleAllowed ?? false,
          input.status ?? "review"
        ]
      );
      const variants: Record<string, string> = {};
      for (const variant of input.variants ?? [{ code: "STANDARD" }]) {
        const row = await one<{ row_id: string }>(
          client,
          `INSERT INTO openbeatz.ob_item_variant (tenant_key, item_row_id, variant_code)
         VALUES (current_setting('app.tenant_key'), $1, $2) RETURNING row_id`,
          [item.row_id, variant.code]
        );
        variants[variant.code] = row.row_id;
        for (const [attribute, value] of Object.entries(variant.attributes ?? {}))
          await client.query(
            `INSERT INTO openbeatz.ob_item_variant_attribute
             (tenant_key, item_row_id, item_variant_row_id, attribute_code, value_code)
           VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4)`,
            [item.row_id, row.row_id, attribute, value]
          );
      }
      return { ...item, variants };
    };

    const insertEvent = (
      client: Client,
      input: { readonly kind?: string; readonly edition?: string | null; readonly year?: number }
    ) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz.ob_event
         (tenant_key, display_name, event_kind, festival_code, edition_year, edition_code)
       VALUES (current_setting('app.tenant_key'), 'Synthetic edition', $1, $2, $3, $4)
       RETURNING row_id`,
        [
          input.kind ?? "festival_edition",
          (input.kind ?? "festival_edition") === "festival_edition" ? "SYNFEST" : null,
          input.year ?? null,
          input.edition ?? null
        ]
      ).then((row) => row.row_id);

    const importRun = (client: Client, system: "ticketpay" | "get") =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_sync.ob_import_run (tenant_key, source_system, source_scope_hash, fence, status, started_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, 1, 'running', now()) RETURNING row_id`,
        [system, hex64()]
      ).then((row) => row.row_id);

    const sourceRecord = (client: Client, system: "ticketpay" | "get", resource: string) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_link.ob_source_record
         (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, now(), now()) RETURNING row_id`,
        [system, resource, hex64()]
      ).then((row) => row.row_id);

    const observe = async (
      client: Client,
      record: string,
      system: "ticketpay" | "get",
      resource: string
    ) => {
      const run = await importRun(client, system);
      return one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_link.ob_source_observation
         (tenant_key, source_record_row_id, import_run_row_id, source_system, source_resource,
          source_revision_hash, projection_hash, observed_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, $5, $6, now()) RETURNING row_id`,
        [record, run, system, resource, hex64(), hex64()]
      ).then((row) => row.row_id);
    };

    const postingGroup = (client: Client, observation: string, system: string, resource: string) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_ledger.ob_posting_group
         (tenant_key, source_observation_row_id, source_system, source_resource, operation_kind, effective_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, 'fee_observed', now()) RETURNING row_id`,
        [observation, system, resource]
      ).then((row) => row.row_id);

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
      for (const tenant of [TENANT, OTHER_TENANT])
        await asRole("openbeatz_store_writer", tenant, async (client) => {
          await seedReferenceCatalog(client, tenant);
          await client.query(
            `INSERT INTO openbeatz.ob_festival (tenant_key, festival_code, description)
           VALUES ($1, 'SYNFEST', 'Synthetic festival')`,
            [tenant]
          );
        });
    });

    afterAll(async () => {
      await pool?.end();
      await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
      await admin?.end();
    });

    describe("reference catalog seed", () => {
      it("is idempotent and complete", async () => {
        const summary = await writer((client) => seedReferenceCatalog(client, TENANT));
        for (const table of Object.values(summary))
          expect(table).toEqual({ inserted: 0, updated: 0 });
        const counts = await writer((client) =>
          one<{ categories: string; leaves: string }>(
            client,
            `SELECT COUNT(*) AS categories,
             COUNT(*) FILTER (WHERE is_leaf) AS leaves
           FROM openbeatz_analytics.v_openbeatz_item_category_tree`
          )
        );
        expect(Number(counts.categories)).toBe(itemCategorySeeds.length);
        expect(Number(counts.leaves)).toBeGreaterThan(60);
      });

      it("refuses to run outside a tenant transaction", async () => {
        await expect(
          asRole("openbeatz_store_writer", OTHER_TENANT, (client) =>
            seedReferenceCatalog(client, TENANT)
          )
        ).rejects.toThrow(/app.tenant_key/);
      });
    });

    describe("event master (0007)", () => {
      it("requires festival, year and edition code for festival editions only", async () => {
        await rejects(
          (client) => insertEvent(client, { edition: "SY26" }),
          /ob_event_festival_edition_valid/
        );
        await rejects(
          (client) =>
            client.query(
              `INSERT INTO openbeatz.ob_event (tenant_key, display_name, event_kind, festival_code)
             VALUES (current_setting('app.tenant_key'), 'Side', 'side_event', 'SYNFEST')`
            ),
          /ob_event_festival_edition_valid/
        );
        await writer((client) => insertEvent(client, { year: 2026, edition: "SY26" }));
        await rejects(
          (client) => insertEvent(client, { year: 2026, edition: "SY26B" }),
          /ob_event_festival_edition_year_unique/
        );
        await rejects(
          (client) => insertEvent(client, { kind: "test", edition: "SY26" }),
          /ob_event_edition_code_unique/
        );
      });

      it("keeps event days on their weekday and one anchor date", async () => {
        await writer(async (client) => {
          const event = await insertEvent(client, { year: 2030, edition: "SY30" });
          const day = (date: string, code: string, dayNo: number) =>
            client.query(
              `INSERT INTO openbeatz.ob_event_day (tenant_key, event_row_id, day_date, day_code, day_no, weekday, is_festival_day)
             VALUES (current_setting('app.tenant_key'), $1, $2::date, $3, $4, EXTRACT(ISODOW FROM $2::date), $3 IN ('DO', 'FR', 'SA', 'SO'))`,
              [event, date, code, dayNo]
            );
          // 2030-07-26 is a Friday.
          await day("2030-07-25", "ANREISE", -1);
          await day("2030-07-26", "FR", 0);
          await day("2030-07-27", "SA", 1);
          await day("2030-07-29", "ABREISE", 3);
          await client.query("SAVEPOINT s");
          await expect(day("2030-07-28", "SA", 2)).rejects.toThrow(
            /ob_event_day_code_weekday_valid/
          );
          await client.query("ROLLBACK TO SAVEPOINT s");
          await expect(day("2030-07-28", "SO", 5)).rejects.toThrow(/same first festival day/);
          await client.query("ROLLBACK TO SAVEPOINT s");
          const overview = await one<{ festival_starts_on: string; festival_day_count: number }>(
            client,
            `SELECT festival_starts_on::text, festival_day_count
           FROM openbeatz_analytics.v_openbeatz_event_overview WHERE event_row_id = $1`,
            [event]
          );
          expect(overview).toEqual({ festival_starts_on: "2030-07-26", festival_day_count: 2 });
        });
      });

      it("lets an external event id point to one event per window, with rule evidence", async () => {
        const reference = (
          client: Client,
          event: string,
          input: {
            no?: string;
            method?: string;
            evidence?: string | null;
            role?: string;
            system?: string;
            record?: string | null;
          }
        ) =>
          client.query(
            `INSERT INTO openbeatz_link.ob_event_reference
             (tenant_key, event_row_id, reference_system, reference_no, role, is_primary, link_method,
              evidence_reference, source_record_row_id, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, true, $5, $6, $7, now())`,
            [
              event,
              input.system ?? "ticketpay_event",
              input.no ?? "900001",
              input.role ?? "primary_ticketing",
              input.method ?? "manual_verified",
              input.evidence === undefined ? "review/synthetic" : input.evidence,
              input.record ?? null
            ]
          );
        const [first, second, test] = await writer(async (client) => [
          await insertEvent(client, { year: 2031, edition: "SY31" }),
          await insertEvent(client, { year: 2032, edition: "SY32" }),
          await insertEvent(client, { kind: "test", edition: "SYTEST" })
        ]);
        await writer((client) => reference(client, first, {}));
        await rejects(
          (client) => reference(client, second, { role: "secondary_ticketing" }),
          /ob_event_reference_active_window_excl/
        );
        await rejects(
          (client) =>
            reference(client, second, {
              no: "900002",
              method: "rule_verified",
              evidence: "sourceName"
            }),
          /ob_event_reference_rule_evidence_valid/
        );
        await rejects(
          (client) => reference(client, second, { no: "900003", role: "test" }),
          /Test references belong to test events/
        );
        await rejects(
          (client) => reference(client, test, { no: "900004" }),
          /Test references belong to test events/
        );
        await rejects(
          (client) => reference(client, second, { system: "get_project", no: "not-a-uuid" }),
          /ob_event_reference_no_valid/
        );
        await rejects(
          async (client) =>
            reference(client, second, {
              no: "900005",
              method: "source_verified",
              record: await sourceRecord(client, "ticketpay", "ticketpay:tickets")
            }),
          /must name a source record of its own resource/
        );
        await writer(async (client) => {
          await reference(client, second, {
            no: "900006",
            method: "rule_verified",
            evidence: "rule:GET-SOURCE-NAME@1",
            record: await sourceRecord(client, "ticketpay", "ticketpay:events")
          });
          await reference(client, test, { no: "900007", role: "test" });
          await client.query(
            `UPDATE openbeatz_link.ob_event_reference SET link_status = 'superseded', superseded_at = now()
           WHERE event_row_id = $1`,
            [first]
          );
          await reference(client, second, { role: "secondary_ticketing" });
        });
      });

      it("allows rule-verified event links only for event sources", async () => {
        const link = async (client: Client, resource: string) =>
          client.query(
            `INSERT INTO openbeatz_link.ob_event_source_link
             (tenant_key, event_row_id, source_record_row_id, link_method, evidence_reference, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'rule_verified', 'rule:GET-SOURCE-NAME@1', now())`,
            [
              await insertEvent(client, { kind: "other" }),
              await sourceRecord(client, resource.startsWith("get") ? "get" : "ticketpay", resource)
            ]
          );
        await writer((client) => link(client, "get:projects"));
        await rejects((client) => link(client, "ticketpay:tickets"), /rule-verified link/);
      });
    });

    describe("item catalog (0008)", () => {
      it("builds a tree with levels and no cycles", async () => {
        await rejects(
          async (client) =>
            client.query(
              `INSERT INTO openbeatz.ob_item_category (tenant_key, category_code, parent_category_row_id, level, description)
             VALUES (current_setting('app.tenant_key'), 'ERL-EIN-X', $1, 2, 'Wrong level')`,
              [await categoryId(client, "ERL-EIN")]
            ),
          /must be on level 3/
        );
        await rejects(
          async (client) =>
            client.query(
              `UPDATE openbeatz.ob_item_category SET parent_category_row_id = $1, level = 4 WHERE category_code = 'ERL-EIN'`,
              [await categoryId(client, "ERL-EIN-WE")]
            ),
          /sub-categories|cycle/
        );
      });

      it("assigns item codes, keeps items on leaves and admission under ERL-EIN", async () => {
        const item = await writer((client) =>
          insertItem(client, {
            category: "ERL-EIN-WE",
            kind: "admission",
            group: "EINTRITT",
            vat: "UST07"
          })
        );
        expect(item.item_code).toMatch(/^AR-G\d{6,}$/);
        await rejects(
          (client) => insertItem(client, { category: "ERL-EIN-WE", code: "WE-TICKET" }),
          /ob_item_code_valid/
        );
        await rejects((client) => insertItem(client, { category: "ERL-EIN" }), /leaf category/);
        for (const category of ["ERL-EIN-AKK", "ERL-EIN-BER", "ERL-CMP-STP"])
          await rejects(
            (client) => insertItem(client, { category, kind: "admission" }),
            /Admission item/
          );
      });

      it("requires at least one variant, STANDARD only without attributes, unique combinations", async () => {
        await rejects(
          (client) => insertItem(client, { category: "ERL-ZUS-ERL", variants: [] }),
          /at least one variant/
        );
        await rejects(
          (client) =>
            insertItem(client, { category: "ERL-ZUS-ERL", variants: [{ code: "FLATRATE" }] }),
          /exactly the variant STANDARD/
        );
        await rejects(
          (client) =>
            insertItem(client, {
              category: "ERL-ZUS-ERL",
              variants: [{ code: "STANDARD" }, { code: "VIP", attributes: { BEREICH: "VIP" } }]
            }),
          /STANDARD must be the only variant/
        );
        await rejects(
          (client) =>
            insertItem(client, {
              category: "ERL-EIN-1T",
              kind: "admission",
              group: "EINTRITT",
              vat: "UST07",
              variants: [
                { code: "STD-FR", attributes: { BEREICH: "STD", GUELTIGKEIT: "FR" } },
                { code: "STD-FR2", attributes: { BEREICH: "STD", GUELTIGKEIT: "FR" } }
              ]
            }),
          /attribute combinations/
        );
        await rejects(
          (client) =>
            insertItem(client, {
              category: "ERL-ZUS-ERL",
              variants: [{ code: "X", attributes: { BEREICH: "GOLD" } }]
            }),
          /ob_item_variant_attribute_value_tenant_fk/
        );
        const item = await writer((client) =>
          insertItem(client, {
            category: "ERL-EIN-WE",
            kind: "admission",
            group: "EINTRITT",
            vat: "UST07",
            variants: [
              { code: "STD", attributes: { BEREICH: "STD" } },
              { code: "VIP", attributes: { BEREICH: "VIP" } }
            ]
          })
        );
        const variants = await writer((client) =>
          client.query<{ odoo_default_code: string; attribute_combination: string }>(
            `SELECT odoo_default_code, attribute_combination FROM openbeatz_analytics.v_openbeatz_item_variant
           WHERE item_row_id = $1 ORDER BY variant_code`,
            [item.row_id]
          )
        );
        expect(variants.rows).toEqual([
          { odoo_default_code: `${item.item_code}/STD`, attribute_combination: "BEREICH=STD" },
          { odoo_default_code: `${item.item_code}/VIP`, attribute_combination: "BEREICH=VIP" }
        ]);
      });

      it("sells and activates items only with a released posting matrix", async () => {
        await rejects(
          (client) => insertItem(client, { category: "ERL-ZUS-SCH", saleAllowed: true }),
          /released posting matrix/
        );
        await rejects(
          (client) => insertItem(client, { category: "ERL-ZUS-SCH", status: "active" }),
          /released posting matrix/
        );
        await writer(async (client) => {
          await client.query(
            `UPDATE openbeatz_ledger.ob_product_posting_group
           SET release_status = 'freigegeben', approved_by = 'role:buchhaltung', approved_at = now()
           WHERE product_posting_group_code = 'ZUSATZ'`
          );
          await client.query(
            `UPDATE openbeatz_ledger.ob_vat_product_posting_group
           SET release_status = 'freigegeben', approved_by = 'role:buchhaltung', approved_at = now()
           WHERE vat_product_posting_group_code = 'UST19'`
          );
          await client.query(
            `UPDATE openbeatz_ledger.ob_vat_posting_setup
           SET release_status = 'freigegeben', approved_by = 'role:buchhaltung', approved_at = now()
           WHERE vat_business_posting_group_code = 'INLAND' AND vat_product_posting_group_code = 'UST19'`
          );
          await client.query(
            `INSERT INTO openbeatz_ledger.ob_general_posting_setup
             (tenant_key, business_posting_group_code, product_posting_group_code, revenue_position_code,
              release_status, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), 'ONLINE-SHOP', 'ZUSATZ', 'SY-ZUS', 'freigegeben', 'role:buchhaltung', now())`
          );
        });
        const item = await writer((client) =>
          insertItem(client, { category: "ERL-ZUS-SCH", saleAllowed: true, status: "active" })
        );
        expect(item.item_code).toMatch(/^AR-G/);
        await rejects(
          (client) =>
            client.query(
              `UPDATE openbeatz_ledger.ob_general_posting_setup SET release_status = 'freigegeben', approved_by = NULL
             WHERE product_posting_group_code = 'ZUSATZ'`
            ),
          /ob_general_posting_setup_approval_valid/
        );
      });

      it("resolves the released posting matrix per edition before the default", async () => {
        const result = await writer(async (client) => {
          const event = await insertEvent(client, { year: 2033, edition: "SY33" });
          const draftEvent = await insertEvent(client, { year: 2043, edition: "SY43" });
          await client.query(
            `INSERT INTO openbeatz_ledger.ob_general_posting_setup
             (tenant_key, business_posting_group_code, product_posting_group_code, event_row_id, revenue_position_code,
              release_status, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), 'FREIKONTINGENT', 'EINTRITT', NULL, 'SY-DEFAULT',
                   'freigegeben', 'role:buchhaltung', now()),
                  (current_setting('app.tenant_key'), 'FREIKONTINGENT', 'EINTRITT', $1, 'SY33-26-15-024',
                   'freigegeben', 'role:buchhaltung', now()),
                  (current_setting('app.tenant_key'), 'FREIKONTINGENT', 'EINTRITT', $2, 'SY43-DRAFT',
                   'pruefung', NULL, NULL)`,
            [event, draftEvent]
          );
          const resolve = (edition: string) =>
            one<{ revenue_position_code: string }>(
              client,
              `SELECT revenue_position_code FROM openbeatz_ledger.resolve_general_posting_setup(
               current_setting('app.tenant_key'), 'FREIKONTINGENT', 'EINTRITT', $1)`,
              [edition]
            ).then((row) => row.revenue_position_code);
          return [await resolve(event), await resolve(randomUUID()), await resolve(draftEvent)];
        });
        // A draft edition row never replaces the released default.
        expect(result).toEqual(["SY33-26-15-024", "SY-DEFAULT", "SY-DEFAULT"]);
      });

      it("derives price phase position and class", async () => {
        const phases = await writer(async (client) => {
          const event = await insertEvent(client, { year: 2034, edition: "SY34" });
          const rows: { phase_no: number; relative_position: string; phase_class: string }[] = [];
          for (const [phaseNo, boxOffice] of [
            [1, false],
            [4, false],
            [5, false],
            [8, false],
            [10, false],
            [11, true]
          ] as const)
            rows.push(
              await one(
                client,
                `INSERT INTO openbeatz.ob_price_phase (tenant_key, event_row_id, schema_code, phase_no, phase_count, is_box_office)
               VALUES (current_setting('app.tenant_key'), $1, 'P10', $2, 10, $3)
               RETURNING phase_no, relative_position::text, phase_class`,
                [event, phaseNo, boxOffice]
              )
            );
          return rows;
        });
        expect(
          phases.map((phase) => [phase.phase_no, phase.relative_position, phase.phase_class])
        ).toEqual([
          [1, "0.000", "FRUEHBUCHER"],
          [4, "0.333", "FRUEH"],
          [5, "0.444", "MITTE"],
          [8, "0.778", "SPAET"],
          [10, "1.000", "LETZTE"],
          [11, "1.010", "TAGESKASSE"]
        ]);
      });

      it("re-derives the days before the festival when event days or the time zone change", async () => {
        const days = await writer(async (client) => {
          const event = await insertEvent(client, { year: 2044, edition: "SY44" });
          const phase = await one<{ row_id: string; days: number | null }>(
            client,
            `INSERT INTO openbeatz.ob_price_phase
             (tenant_key, event_row_id, schema_code, phase_no, phase_count, is_box_office, first_sales_start)
           VALUES (current_setting('app.tenant_key'), $1, 'P10', 1, 10, FALSE, '2044-06-30T22:30:00Z')
           RETURNING row_id, days_before_festival_start AS days`,
            [event]
          );
          const current = () =>
            one<{ days: number | null }>(
              client,
              "SELECT days_before_festival_start AS days FROM openbeatz.ob_price_phase WHERE row_id = $1",
              [phase.row_id]
            ).then((row) => row.days);
          // 2044-07-29 is a Friday.
          const festivalDay = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz.ob_event_day (tenant_key, event_row_id, day_date, day_code, day_no, weekday, is_festival_day)
           VALUES (current_setting('app.tenant_key'), $1, '2044-07-29', 'FR', 0, 5, TRUE) RETURNING row_id`,
            [event]
          );
          const afterDay = await current();
          await client.query("UPDATE openbeatz.ob_event SET timezone = 'UTC' WHERE row_id = $1", [
            event
          ]);
          const afterTimezone = await current();
          await client.query(
            "UPDATE openbeatz.ob_event_day SET is_festival_day = FALSE, day_code = 'ANREISE', day_no = -1 WHERE row_id = $1",
            [festivalDay.row_id]
          );
          return [phase.days, afterDay, afterTimezone, await current()];
        });
        // 22:30 UTC on June 30 is already July 1 in Berlin, but not in UTC.
        expect(days).toEqual([null, 28, 29, null]);
      });

      it("lets only deterministic rules auto-link, under the four-eyes principle", async () => {
        const rule = (
          client: Client,
          input: { field?: string; mode?: string; approvedBy?: string | null; code?: string }
        ) =>
          one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_mapping_rule
             (tenant_key, rule_code, priority, source_system_code, reference_type, match_field, match_operator,
              match_pattern, result_mode, status, created_by, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), $1, 10, 'ticketpay', 'tp_fee_type', $2, 'equals', 'ticket_fee', $3,
             CASE WHEN $4::text IS NULL THEN 'draft' ELSE 'approved' END, 'role:ticketing', $4, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END)
           RETURNING row_id`,
            [
              input.code ?? "TPF-01",
              input.field ?? "fee_type_sign",
              input.mode ?? "auto_link",
              input.approvedBy ?? null
            ]
          );
        await rejects(
          (client) => rule(client, { field: "name_de" }),
          /ob_item_mapping_rule_auto_link_valid/
        );
        await rejects(
          (client) => rule(client, { approvedBy: "role:ticketing" }),
          /ob_item_mapping_rule_four_eyes_valid/
        );
        const approved = await writer((client) =>
          rule(client, { code: "TPF-02", approvedBy: "role:buchhaltung" })
        );
        await rejects(
          (client) =>
            client.query(
              "UPDATE openbeatz_link.ob_item_mapping_rule SET match_pattern = 'booking_fee' WHERE row_id = $1",
              [approved.row_id]
            ),
          /frozen/
        );
      });

      it("keeps references to source keys, one live reference per key, with rule evidence", async () => {
        const setup = await writer(async (client) => {
          const event = await insertEvent(client, { year: 2035, edition: "SY35" });
          const fee = await insertItem(client, {
            category: "GEB-ANB-TIC",
            kind: "fee_provider",
            group: "ANBGEB"
          });
          const product = await insertItem(client, {
            category: "ERL-ZUS-ERL",
            variants: [{ code: "FLATRATE", attributes: { FAHRTART: "FLATRATE" } }]
          });
          const rule = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_mapping_rule
             (tenant_key, rule_code, priority, source_system_code, reference_type, match_field, match_operator,
              match_pattern, result_mode, status, created_by, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), 'TPF-03', 10, 'ticketpay', 'tp_fee_type', 'fee_type_sign',
             'equals', 'ticket_fee', 'auto_link', 'approved', 'role:ticketing', 'role:buchhaltung', now())
           RETURNING row_id`
          );
          return { event, fee, product, rule: rule.row_id };
        });
        const reference = (
          client: Client,
          input: {
            type?: string;
            no?: string;
            method?: string;
            evidence?: string | null;
            item?: string;
            variant?: string | null;
            status?: string;
            rule?: string | null;
            event?: string | null;
            qualifier?: string | null;
          }
        ) =>
          one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_reference
             (tenant_key, item_row_id, item_variant_row_id, source_system_code, reference_type, reference_no,
              reference_qualifier, event_row_id, link_method, mapping_rule_row_id, status, evidence_reference, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, CASE WHEN $3 LIKE 'tp%' THEN 'ticketpay' ELSE 'get' END,
             $3, $4, $5, $6, $7, $8, $9, $10, now())
           RETURNING row_id`,
            [
              input.item ?? setup.fee.row_id,
              input.variant === undefined ? setup.fee.variants.STANDARD : input.variant,
              input.type ?? "tp_fee_type",
              input.no ?? "ticket_fee",
              input.qualifier === undefined ? "provider" : input.qualifier,
              input.event ?? null,
              input.method ?? "rule_verified",
              input.rule === undefined ? setup.rule : input.rule,
              input.status ?? "active",
              input.evidence === undefined ? "rule:TPF-03@1" : input.evidence
            ]
          );
        await rejects(
          (client) => reference(client, { evidence: "rule:TPF-99@1" }),
          /rule:TPF-03@1/
        );
        await rejects((client) => reference(client, { evidence: "approved" }), /rule:TPF-03@1/);
        await rejects(
          (client) =>
            reference(client, {
              type: "get_product",
              no: "4012345678901",
              method: "manual_verified",
              evidence: "review/synthetic",
              rule: null,
              event: setup.event
            }),
          /ob_item_reference_no_valid/
        );
        await rejects(
          (client) =>
            reference(client, {
              type: "tp_product",
              no: "900100",
              item: setup.product.row_id,
              variant: null,
              method: "manual_verified",
              evidence: "review/synthetic",
              rule: null,
              event: setup.event
            }),
          /ob_item_reference_variant_valid/
        );
        await rejects(
          (client) =>
            reference(client, {
              type: "tp_product",
              no: "900101",
              item: setup.product.row_id,
              variant: variantOf(setup.product, "FLATRATE"),
              event: setup.event,
              qualifier: null,
              rule: null
            }),
          // Name-based source keys never become rule verified.
          /ob_item_reference_rule_(type|evidence)_valid/
        );
        await writer((client) => reference(client, {}));
        await rejects((client) => reference(client, {}), /ob_item_reference_live_key_unique/);
      });

      it("proves a fee posting through its reference and keeps item and event resolution apart", async () => {
        const context = await writer(async (client) => {
          const event = await insertEvent(client, { year: 2036, edition: "SY36" });
          const eventRecord = await sourceRecord(client, "ticketpay", "ticketpay:events");
          await client.query(
            `INSERT INTO openbeatz_link.ob_event_source_link (tenant_key, event_row_id, source_record_row_id, link_method, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'source_verified', now())`,
            [event, eventRecord]
          );
          const feeRecord = await sourceRecord(client, "ticketpay", "ticketpay:fees");
          await client.query(
            `INSERT INTO openbeatz_link.ob_source_relation (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind, related_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'event', now())`,
            [feeRecord, eventRecord]
          );
          const observation = await observe(client, feeRecord, "ticketpay", "ticketpay:fees");
          const group = await postingGroup(client, observation, "ticketpay", "ticketpay:fees");
          const fee = await insertItem(client, {
            category: "GEB-ANB-BUC",
            kind: "fee_provider",
            group: "ANBGEB"
          });
          const rule = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_mapping_rule
             (tenant_key, rule_code, priority, source_system_code, reference_type, match_field, match_operator,
              match_pattern, result_mode, status, created_by, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), 'TPF-04', 10, 'ticketpay', 'tp_fee_type', 'fee_type_sign',
             'equals', 'booking_fee', 'auto_link', 'approved', 'role:ticketing', 'role:buchhaltung', now())
           RETURNING row_id`
          );
          const reference = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_reference
             (tenant_key, item_row_id, item_variant_row_id, source_system_code, reference_type, reference_no,
              reference_qualifier, link_method, mapping_rule_row_id, status, evidence_reference, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'ticketpay', 'tp_fee_type', 'booking_fee', 'provider',
             'rule_verified', $3, 'active', 'rule:TPF-04@1', now())
           RETURNING row_id`,
            [fee.row_id, fee.variants.STANDARD, rule.row_id]
          );
          return { event, observation, group, fee, reference: reference.row_id };
        });
        const line = (
          client: Client,
          input: {
            leg: number;
            item?: string | null;
            variant?: string | null;
            reference?: string | null;
            itemResolution?: string;
            event?: string | null;
            relation?: string;
            key?: readonly [string, string | null] | null;
          }
        ) =>
          client.query(
            `INSERT INTO openbeatz_ledger.ob_posting_line
             (tenant_key, posting_group_row_id, source_observation_row_id, source_system, source_resource, posting_kind,
              posting_leg, event_row_id, relation_resolution, item_row_id, item_variant_row_id, item_reference_row_id,
              item_resolution, item_reference_key_no, item_reference_key_qualifier, effective_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'ticketpay', 'ticketpay:fees', 'fee_observed', $3, $4, $5, $6, $7, $8, $9,
             $10, $11, now())`,
            [
              context.group,
              context.observation,
              input.leg,
              input.event === undefined ? context.event : input.event,
              input.relation ?? "source_verified",
              input.item ?? null,
              input.variant ?? null,
              input.reference ?? null,
              input.itemResolution ?? "unresolved",
              ...(input.key === undefined
                ? input.reference
                  ? ["booking_fee", "provider"]
                  : [null, null]
                : (input.key ?? [null, null]))
            ]
          );
        // A known event with an unknown item is a valid line now.
        await writer((client) => line(client, { leg: 1 }));
        await writer((client) =>
          line(client, {
            leg: 2,
            item: context.fee.row_id,
            variant: variantOf(context.fee, "STANDARD"),
            reference: context.reference,
            itemResolution: "rule_verified"
          })
        );
        await rejects(
          (client) =>
            line(client, {
              leg: 3,
              item: context.fee.row_id,
              reference: context.reference,
              itemResolution: "source_verified"
            }),
          /does not prove/
        );
        // The reference proves only the source key it names: another fee
        // type or another qualifier (customer instead of provider) fails.
        for (const [leg, key] of [
          [7, ["ticket_fee", "provider"]],
          [8, ["booking_fee", "customer"]],
          [9, ["booking_fee", null]]
        ] as const)
          await rejects(
            (client) =>
              line(client, {
                leg,
                item: context.fee.row_id,
                reference: context.reference,
                itemResolution: "rule_verified",
                key
              }),
            /does not prove/
          );
        // A source key only comes with the reference it is checked against.
        await rejects(
          (client) => line(client, { leg: 10, key: ["booking_fee", "provider"] }),
          /ob_posting_line_item_reference_key_valid/
        );
        await rejects(
          (client) =>
            line(client, { leg: 4, item: context.fee.row_id, itemResolution: "rule_verified" }),
          /lacks an active verified source link/
        );
        await rejects(
          (client) => line(client, { leg: 5, item: context.fee.row_id }),
          /ob_posting_line_item_resolution_valid/
        );
        await rejects(
          (client) => line(client, { leg: 6, event: null }),
          /ob_posting_line_resolution_valid/
        );
      });

      it("requires the item reference for rule-verified item links", async () => {
        await rejects(async (client) => {
          const fee = await insertItem(client, {
            category: "GEB-ANB-RUE",
            kind: "fee_provider",
            group: "ANBGEB"
          });
          await client.query(
            `INSERT INTO openbeatz_link.ob_item_source_link (tenant_key, item_row_id, source_record_row_id, link_method, evidence_reference, linked_at)
             VALUES (current_setting('app.tenant_key'), $1, $2, 'rule_verified', 'rule:TPF-05@1', now())`,
            [fee.row_id, await sourceRecord(client, "ticketpay", "ticketpay:fees")]
          );
        }, /ob_item_source_link_rule_evidence_valid/);
      });

      it("links a source record only through a reference of its own resource", async () => {
        const setup = await writer(async (client) => {
          const fee = await insertItem(client, {
            category: "GEB-ANB-GSC",
            kind: "fee_provider",
            group: "ANBGEB"
          });
          const rule = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_mapping_rule
             (tenant_key, rule_code, priority, source_system_code, reference_type, match_field, match_operator,
              match_pattern, result_mode, status, created_by, approved_by, approved_at)
           VALUES (current_setting('app.tenant_key'), 'TPF-06', 10, 'ticketpay', 'tp_fee_type', 'fee_type_sign',
             'equals', 'voucher_fee', 'auto_link', 'approved', 'role:ticketing', 'role:buchhaltung', now())
           RETURNING row_id`
          );
          const feeReference = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_reference
             (tenant_key, item_row_id, item_variant_row_id, source_system_code, reference_type, reference_no,
              reference_qualifier, link_method, mapping_rule_row_id, status, evidence_reference, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'ticketpay', 'tp_fee_type', 'voucher_fee', 'provider',
             'rule_verified', $3, 'active', 'rule:TPF-06@1', now())
           RETURNING row_id`,
            [fee.row_id, fee.variants.STANDARD, rule.row_id]
          );
          const odooReference = await one<{ row_id: string }>(
            client,
            `INSERT INTO openbeatz_link.ob_item_reference
             (tenant_key, item_row_id, item_variant_row_id, source_system_code, reference_type, reference_no,
              link_method, status, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'odoo', 'odoo_product', '4711', 'source_verified', 'active', now())
           RETURNING row_id`,
            [fee.row_id, fee.variants.STANDARD]
          );
          return { fee, feeReference: feeReference.row_id, odooReference: odooReference.row_id };
        });
        const link = async (client: Client, resource: string, method: string, reference: string) =>
          client.query(
            `INSERT INTO openbeatz_link.ob_item_source_link
             (tenant_key, item_row_id, item_variant_row_id, source_record_row_id, link_method, evidence_reference,
              item_reference_row_id, linked_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, $5, $6, now())`,
            [
              setup.fee.row_id,
              setup.fee.variants.STANDARD,
              await sourceRecord(client, "ticketpay", resource),
              method,
              method === "rule_verified" ? "rule:TPF-06@1" : null,
              reference
            ]
          );
        // An Odoo reference proves no TicketPAY fee, and fees are never source verified.
        await rejects(
          (client) => link(client, "ticketpay:fees", "source_verified", setup.odooReference),
          /Unsupported source resource|cannot link/
        );
        await rejects(
          (client) => link(client, "ticketpay:products", "source_verified", setup.odooReference),
          /cannot link/
        );
        // A fee-type reference does not link a voucher.
        await rejects(
          (client) => link(client, "ticketpay:vouchers", "rule_verified", setup.feeReference),
          /cannot link/
        );
        await writer((client) =>
          link(client, "ticketpay:fees", "rule_verified", setup.feeReference)
        );
      });

      it("keeps GET ticket-type keys masked", async () => {
        const event = await writer((client) =>
          insertEvent(client, { year: 2045, edition: "SY45" })
        );
        const reference = (client: Client, key: string) =>
          insertItem(client, { category: "ERL-ZUS-DIE" }).then((item) =>
            client.query(
              `INSERT INTO openbeatz_link.ob_item_reference
               (tenant_key, item_row_id, source_system_code, reference_type, reference_no, event_row_id,
                link_method, status, evidence_reference, linked_at)
             VALUES (current_setting('app.tenant_key'), $1, 'get', 'get_ticket_type', $2, $3,
               'manual_verified', 'active', 'review/synthetic', now())`,
              [item.row_id, key, event]
            )
          );
        await rejects(
          (client) => reference(client, "Manager 04A1B2C3D4E5F6"),
          /ob_item_reference_no_valid/
        );
        await rejects(
          (client) => reference(client, "someone@example.org"),
          /ob_item_reference_no_valid/
        );
        await writer((client) => reference(client, "[konto] Manager"));
        await rejects(
          (client) =>
            client.query(
              `INSERT INTO openbeatz_link.ob_item_mapping_review (tenant_key, source_system_code, reference_type, reference_no, reason_code)
             VALUES (current_setting('app.tenant_key'), 'get', 'get_ticket_type', 'Transfer 04A1B2C3D4E5F6', 'no_rule')`
            ),
          /ob_item_mapping_review_no_valid/
        );
      });

      it("needs an edition code for sales prices and packages for components", async () => {
        await rejects(async (client) => {
          const item = await insertItem(client, { category: "ERL-ZUS-DIE" });
          const event = await insertEvent(client, { kind: "other" });
          await client.query(
            `INSERT INTO openbeatz.ob_item_sales_price (tenant_key, item_row_id, item_variant_row_id, event_row_id, sales_channel, issue_type_code)
             VALUES (current_setting('app.tenant_key'), $1, $2, $3, 'presale_online', 'VERKAUF')`,
            [item.row_id, item.variants.STANDARD, event]
          );
        }, /edition code/);
        await rejects(async (client) => {
          const first = await insertItem(client, { category: "ERL-ZUS-DIE" });
          const second = await insertItem(client, { category: "ERL-ZUS-DIE" });
          await client.query(
            `INSERT INTO openbeatz.ob_item_package_component (tenant_key, package_item_row_id, component_item_row_id, allocation_basis)
             VALUES (current_setting('app.tenant_key'), $1, $2, 'standalone_price')`,
            [first.row_id, second.row_id]
          );
        }, /neither a package/);
      });

      it("masks name snapshots, review qualifiers and review metrics", async () => {
        const snapshot = (client: Client, name: string) =>
          insertItem(client, { category: "ERL-ZUS-DIE" }).then((item) =>
            client.query(
              `INSERT INTO openbeatz_link.ob_item_reference
               (tenant_key, item_row_id, source_system_code, reference_type, reference_no,
                source_name_snapshot, link_method, status, evidence_reference, linked_at)
               VALUES (current_setting('app.tenant_key'), $1, 'get', 'get_system_key', $2, $3,
                 'manual_verified', 'active', 'review/synthetic', now())`,
              [item.row_id, `snapshot-${randomUUID().slice(0, 8)}`, name]
            )
          );
        for (const name of ["Max Mustermann max@example.com", "Chip 04A3B2C1D0E9F8A7B2"])
          await rejects((client) => snapshot(client, name), /ob_item_reference_name_valid/);
        await writer((client) => snapshot(client, "Synthetic ticket type"));

        const review = (client: Client, qualifier: string | null, metrics: unknown) =>
          client.query(
            `INSERT INTO openbeatz_link.ob_item_mapping_review
             (tenant_key, source_system_code, reference_type, reference_no, reference_qualifier,
              observed_metrics, reason_code)
             VALUES (current_setting('app.tenant_key'), 'get', 'get_ticket_type', $1, $2, $3::jsonb, 'no_rule')`,
            [`metrics-${randomUUID().slice(0, 8)}`, qualifier, JSON.stringify(metrics)]
          );
        for (const qualifier of ["a@b.de", "04A3B2C1D0E9F8A7"])
          await rejects(
            (client) => review(client, qualifier, {}),
            /ob_item_mapping_review_qualifier_valid/
          );
        for (const metrics of [
          { holder: "Max Mustermann" },
          { line_count: "04A3B2C1D0E9F8A7" },
          { line_count: 1, email: "a@b.de" },
          [1, 2]
        ])
          await rejects(
            (client) => review(client, null, metrics),
            /ob_item_mapping_review_metrics_valid/
          );
        await writer((client) =>
          review(client, "provider", { line_count: 3, amount_cents: 1990, quantity: 2.5 })
        );
      });

      it("serializes concurrent share allocations of one package", async () => {
        const { pkg, first, second } = await writer(async (client) => ({
          pkg: await insertItem(client, { category: "ERL-ZUS-DIE", kind: "package" }),
          first: await insertItem(client, { category: "ERL-ZUS-DIE" }),
          second: await insertItem(client, { category: "ERL-ZUS-DIE" })
        }));
        const share = (client: Client, component: string) =>
          client.query(
            `INSERT INTO openbeatz.ob_item_package_component
             (tenant_key, package_item_row_id, component_item_row_id, allocation_basis, allocation_value)
             VALUES (current_setting('app.tenant_key'), $1, $2, 'share_basis_points', 6000)`,
            [pkg.row_id, component]
          );
        const begin = async () => {
          const client = await pool.connect();
          await client.query("BEGIN");
          await client.query("SET LOCAL ROLE openbeatz_store_writer");
          await client.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
          return client;
        };
        const a = await begin();
        const b = await begin();
        try {
          await share(a, first.row_id);
          // Blocks on the package lock until the first transaction ends.
          const blocked = share(b, second.row_id).then(
            () => "inserted",
            (error: Error) => error.message
          );
          await new Promise((done) => setTimeout(done, 300));
          await a.query("COMMIT");
          expect(await blocked).toMatch(/exceed 10000 basis points/);
        } finally {
          await a.query("ROLLBACK").catch(() => undefined);
          await b.query("ROLLBACK").catch(() => undefined);
          a.release();
          b.release();
        }
        const total = await writer((client) =>
          one<{ total: string }>(
            client,
            `SELECT SUM(allocation_value) AS total FROM openbeatz.ob_item_package_component
             WHERE package_item_row_id = $1`,
            [pkg.row_id]
          )
        );
        expect(Number(total.total)).toBe(6000);
      });

      it("keeps review entries masked and unique per source key and reason", async () => {
        const entry = (client: Client, label: string) =>
          client.query(
            `INSERT INTO openbeatz_link.ob_item_mapping_review (tenant_key, source_system_code, reference_type, reference_no, source_label, reason_code)
           VALUES (current_setting('app.tenant_key'), 'get', 'get_ticket_type', 'synthetic-type', $1, 'no_rule')`,
            [label]
          );
        await rejects(
          (client) => entry(client, "Transfer 04A1B2C3D4E5F6"),
          /ob_item_mapping_review_label_valid/
        );
        await rejects(
          (client) => entry(client, "someone@example.org"),
          /ob_item_mapping_review_label_valid/
        );
        await writer((client) => entry(client, "[konto] Manager"));
        await rejects(
          (client) => entry(client, "[konto] Manager"),
          /ob_item_mapping_review_open_unique/
        );
        const queue = await writer((client) =>
          one<{ review_no: string }>(
            client,
            "SELECT review_no FROM openbeatz_analytics.v_openbeatz_item_mapping_review WHERE reference_no = 'synthetic-type'"
          )
        );
        expect(queue.review_no).toMatch(/^AP\d{6,}$/);
      });

      it("isolates tenants and gives readers views only", async () => {
        const other = await asRole("openbeatz_store_writer", OTHER_TENANT, (client) =>
          one<{ items: string }>(client, "SELECT COUNT(*) AS items FROM openbeatz.ob_item")
        );
        expect(Number(other.items)).toBe(0);
        const catalog = await asRole("openbeatz_store_reader", TENANT, (client) =>
          one<{ items: string }>(
            client,
            "SELECT COUNT(*) AS items FROM openbeatz_analytics.v_openbeatz_item_catalog"
          )
        );
        expect(Number(catalog.items)).toBeGreaterThan(0);
        await expect(
          asRole("openbeatz_store_reader", TENANT, (client) =>
            client.query("SELECT * FROM openbeatz.ob_item")
          )
        ).rejects.toThrow(/permission denied/);
      });
    });
  }
);

import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createLoadContext,
  emptySourceFacts,
  getStoreLayout,
  loadGetStore,
  loadTicketpayStore,
  ticketpayBarcodeHmac,
  ticketpayStoreLayout,
  upsertMirrorRow,
  type GetLoadInput,
  type MirrorRow,
  type StoreLayout,
  type TicketpayLoadInput
} from "./index.js";
import { plaintextFindings, verifyStores } from "./verify.js";

/**
 * Round trip against PostgreSQL 16: the TicketPAY store migrations 0000–0006
 * and the GET store migrations 0000–0006 with rows as mapping version 1 wrote
 * them, then the new migrations (backfills), then a load with mapping
 * version 2 from synthetic provider records and the verification. Set
 * SOURCE_STORE_TEST_DATABASE_URL to an empty scratch database; the test drops
 * and recreates the TicketPAY and GET schemas in it.
 */
const databaseUrl = process.env.SOURCE_STORE_TEST_DATABASE_URL;
const TENANT = "openbeatz-test";
const SECRET = "s".repeat(40);
const packages = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCHEMAS = [
  "ticketpay",
  "ticketpay_history",
  "ticketpay_ledger",
  "ticketpay_analytics",
  "ticketpay_sync",
  "get",
  "get_history",
  "get_ledger",
  "get_analytics",
  "get_sync"
];
const PROJECT = "110b2730-762f-4858-9758-e7c267ae0189";

const migrationFiles = async (store: string): Promise<string[]> =>
  (await readdir(resolve(packages, store, "migrations")))
    .filter((name) => name.endsWith(".sql"))
    .sort();

/**
 * Migrations run as MIGRATION_OWNER: the owner of every table, but neither
 * superuser nor BYPASSRLS, like the admin user of a managed PostgreSQL. With
 * FORCE ROW LEVEL SECURITY a backfill that forgets to lift it sees 0 rows.
 */
const MIGRATION_OWNER = "source_store_test_owner";

const apply = async (pool: pg.Pool, store: string, file: string): Promise<void> => {
  const sql = await readFile(resolve(packages, store, "migrations", file), "utf8");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL ROLE ${MIGRATION_OWNER}`);
    await client.query(sql);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

/** An async iterable over fixed records; `failAfter` simulates a provider error. */
const records = <T>(values: readonly T[], failAfter?: number): AsyncIterable<T> => ({
  async *[Symbol.asyncIterator]() {
    let index = 0;
    for (const value of values) {
      if (failAfter !== undefined && index === failAfter) throw new Error("provider failed");
      index += 1;
      yield await Promise.resolve(value);
    }
  }
});

describe.skipIf(databaseUrl === undefined)("source stores (PostgreSQL)", () => {
  let pool: pg.Pool;
  const context = createLoadContext(TENANT, SECRET, { batchSize: 3 });

  const inTenant = async <T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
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

  const rows = async <T extends object>(sql: string, values: unknown[] = []): Promise<T[]> =>
    (await pool.query<T>(sql, values)).rows;

  /** Writes rows the way mapping version 1 did, before the new migrations exist. */
  const writeLegacy = async (
    layout: StoreLayout,
    rowsByTarget: readonly (readonly [string, string, MirrorRow])[]
  ): Promise<void> =>
    inTenant(async (client) => {
      const scope = await client.query<{ row_id: string }>(
        layout.name === "get"
          ? `INSERT INTO ${layout.syncScopeTable} (tenant_key, discovery_mode, scope_hash, allowed_project_source_ids,
               restricted_fetch_verified, active_resources, discovered_at)
             VALUES ($1, 'configured_project_allowlist', 'legacy-' || gen_random_uuid()::text, ARRAY['110b2730-762f-4858-9758-e7c267ae0189']::text[], true, ARRAY['tickets']::text[], now())
             RETURNING row_id`
          : `INSERT INTO ${layout.syncScopeTable} (tenant_key, scope_hash, active_resources, discovered_at)
             VALUES ($1, 'legacy-' || gen_random_uuid()::text, ARRAY['tickets']::text[], now()) RETURNING row_id`,
        [TENANT]
      );
      const run = await client.query<{ row_id: string }>(
        `INSERT INTO ${layout.syncRunTable} (tenant_key, scope_row_id, fence, status, started_at)
         VALUES ($1, $2, 1, 'running', now()) RETURNING row_id`,
        [TENANT, scope.rows[0]?.row_id]
      );
      for (const [resource, table, row] of rowsByTarget)
        await upsertMirrorRow(
          client,
          { ...layout, mappingVersion: 1 },
          { resource, table },
          TENANT,
          run.rows[0]?.row_id as string,
          row
        );
    });

  const legacyRow = (
    id: string,
    columns: Record<string, unknown>,
    parents?: MirrorRow["requiredParents"]
  ): MirrorRow => ({
    sourceId: id,
    sourceHmac: context.pseudonyms.hmac("source:legacy", id),
    sourceCreatedAt: null,
    sourceUpdatedAt: null,
    columns,
    ...(parents === undefined ? {} : { requiredParents: parents })
  });

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl, max: 3 });
    for (const schema of SCHEMAS) await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.query(
      `DO $$ BEGIN
         IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${MIGRATION_OWNER}') THEN
           CREATE ROLE ${MIGRATION_OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS;
         END IF;
       END $$`
    );
    await pool.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
    await pool.query(
      `DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO ${MIGRATION_OWNER}', current_database()); END $$`
    );
    for (const file of (await migrationFiles("ticketpay-store")).filter((f) => f < "0007"))
      await apply(pool, "ticketpay-store", file);
    for (const file of (await migrationFiles("get-store")).filter((f) => f < "0007"))
      await apply(pool, "get-store", file);

    await writeLegacy(ticketpayStoreLayout, [
      ["events", "ticketpay.tp_event", legacyRow("900001", { name_de: "Testfestival" })],
      [
        "shop_orders",
        "ticketpay.tp_shop_order",
        legacyRow("800001", {
          event_source_id: "900001",
          bill_number: "RE-2026-000123",
          amount_cents: 1000
        })
      ],
      [
        "tickets",
        "ticketpay.tp_ticket",
        legacyRow("700001", { event_source_id: "900001", order_source_id: "800001" })
      ],
      [
        "cancellations",
        "ticketpay.tp_cancellation",
        legacyRow("600001", {
          event_source_id: "900001",
          related_source_id: "700001",
          related_resource: "tickets"
        })
      ],
      [
        "campaigns",
        "ticketpay.tp_campaign",
        legacyRow("500001", {
          event_source_id: "900001",
          revenue: "17133281",
          revenue_cents: 1713328100,
          average_cart: "25812",
          average_cart_cents: 2581200
        })
      ],
      [
        "transactions",
        "ticketpay.tp_transaction",
        legacyRow("400001", { event_source_id: "900001", payment_handle_type: "Paypal" })
      ]
    ]);
    await writeLegacy(getStoreLayout, [
      ["projects", "get.get_project", legacyRow(PROJECT, { name: "Testprojekt" })],
      ...(
        [
          ["66666666-6666-4666-8666-666666666601", "19% MwSt", "19"],
          ["66666666-6666-4666-8666-666666666602", "7% MwSt", "7"]
        ] as const
      ).map(
        ([id, name, rate]) =>
          [
            "tax_rates",
            "get.get_tax_rate",
            legacyRow(id, { project_source_id: PROJECT, name, rate }, [
              { column: "project_row_id", table: "get.get_project", sourceId: PROJECT }
            ])
          ] as const
      ),
      [
        "tickets",
        "get.get_ticket",
        legacyRow(
          "22222222-2222-4222-8222-222222222299",
          {
            project_source_id: PROJECT,
            cancelled: false,
            source_name: "Added by Erika Musterfrau (TL)",
            ticket_type_name: "Crew Beispiel GmbH",
            holder_company_name: "Beispiel GmbH"
          },
          [{ column: "project_row_id", table: "get.get_project", sourceId: PROJECT }]
        )
      ],
      [
        "transactions",
        "get.get_transaction",
        legacyRow(
          "44444444-4444-4444-8444-444444444499",
          {
            project_source_id: PROJECT,
            total_credits_gross: "0",
            real_credits_gross: "0",
            gift_credits_gross: "0",
            currency_value_gross: "0",
            status: "Ok",
            server_received_at: "2026-07-24T12:00:00Z",
            transaction_type: "Pos"
          },
          [{ column: "project_row_id", table: "get.get_project", sourceId: PROJECT }]
        )
      ],
      ...(
        [
          [
            "55555555-5555-4555-8555-555555555598",
            "TicketValidation",
            "Festivalticket",
            "992LFU8HB"
          ],
          [
            "55555555-5555-4555-8555-555555555599",
            "TagRestoreToNewTagDest",
            "Tagswap, 04A1B2C3D4E5F6 -> 04F6E5D4C3B2A1",
            null
          ],
          [
            "55555555-5555-4555-8555-555555555596",
            "SellProduct",
            "Pfand 4006381333931",
            "4006381333931"
          ],
          ["55555555-5555-4555-8555-555555555597", "MoneyTransfer", "Umbuchung", "4006381333931"]
        ] as const
      ).map(
        ([id, type, name, ean], ordinal) =>
          [
            "transaction_items",
            "get.get_transaction_item",
            legacyRow(
              id,
              {
                transaction_source_id: "44444444-4444-4444-8444-444444444499",
                item_ordinal: ordinal,
                item_type: type,
                name,
                product_ean: ean
              },
              [
                {
                  column: "transaction_row_id",
                  table: "get.get_transaction",
                  sourceId: "44444444-4444-4444-8444-444444444499"
                }
              ]
            )
          ] as const
      )
    ]);

    for (const file of (await migrationFiles("ticketpay-store")).filter((f) => f >= "0007"))
      await apply(pool, "ticketpay-store", file);
    // 0009 repairs stores that ran the old 0007; it is applied explicitly below.
    for (const file of (await migrationFiles("get-store")).filter((f) => f >= "0007" && f < "0009"))
      await apply(pool, "get-store", file);
  });

  afterAll(async () => {
    if (pool !== undefined) {
      for (const schema of SCHEMAS) await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await pool.query(`DROP OWNED BY ${MIGRATION_OWNER}`);
      await pool.query(`DROP ROLE IF EXISTS ${MIGRATION_OWNER}`);
      await pool.end();
    }
  });

  it("runs the backfills as a table owner without BYPASSRLS and restores FORCE", async () => {
    const [owner] = await rows<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1",
      [MIGRATION_OWNER]
    );
    expect(owner).toEqual({ rolsuper: false, rolbypassrls: false });
    const tables = await rows<{ name: string; owner: string; forced: boolean }>(
      `SELECT n.nspname || '.' || c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
              c.relforcerowsecurity AS forced
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE (n.nspname, c.relname) IN (('ticketpay', 'tp_shop_order'), ('ticketpay', 'tp_ticket'), ('ticketpay', 'tp_cancellation'),
              ('ticketpay', 'tp_campaign'), ('get', 'get_ticket'), ('get', 'get_transaction_item'))
        ORDER BY 1`
    );
    expect(tables).toHaveLength(6);
    for (const table of tables)
      expect(table).toMatchObject({ owner: MIGRATION_OWNER, forced: true });
  });

  it("backfills the TicketPAY store: cents, cancelled records, no invoice numbers", async () => {
    const [campaign] = await rows<Record<string, string>>(
      "SELECT revenue::text, revenue_cents::text, average_cart::text, average_cart_cents::text, mapping_version::text FROM ticketpay.tp_campaign"
    );
    expect(campaign).toEqual({
      revenue: "171332.81",
      revenue_cents: "17133281",
      average_cart: "258.12",
      average_cart_cents: "25812",
      mapping_version: "2"
    });
    const [cancellation] = await rows<{ linked: boolean }>(
      `SELECT c.related_record_row_id = t.row_id AS linked FROM ticketpay.tp_cancellation c
         JOIN ticketpay.tp_ticket t ON t.source_id = '700001'`
    );
    expect(cancellation?.linked).toBe(true);
    const columns = await rows<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'ticketpay' AND column_name IN ('bill_number', 'payment_handle_type', 'payment_method_label')`
    );
    expect(columns).toEqual([
      { table_name: "tp_transaction", column_name: "payment_method_label" }
    ]);
    const [transaction] = await rows<{ payment_method_label: string }>(
      "SELECT payment_method_label FROM ticketpay.tp_transaction"
    );
    expect(transaction?.payment_method_label).toBe("Paypal");
  });

  it("backfills the GET store: no staff names, type names, company names, barcodes or chip numbers", async () => {
    const [ticket] = await rows<Record<string, unknown>>(
      "SELECT source_name, ticket_type_name, has_company_name FROM get.get_ticket"
    );
    expect(ticket).toEqual({
      source_name: "manual",
      ticket_type_name: null,
      has_company_name: true
    });
    const items = await rows<{ item_type: string; name: string; product_ean: string | null }>(
      "SELECT item_type, name, product_ean FROM get.get_transaction_item ORDER BY item_ordinal"
    );
    expect(items).toEqual([
      { item_type: "TicketValidation", name: "Festivalticket", product_ean: null },
      { item_type: "TagRestoreToNewTagDest", name: "Tagswap, [tag] -> [tag]", product_ean: null },
      // EAN numbers of products survive in names and as product EAN; other types lose the EAN.
      { item_type: "SellProduct", name: "Pfand 4006381333931", product_ean: "4006381333931" },
      { item_type: "MoneyTransfer", name: "Umbuchung", product_ean: null }
    ]);
    await expect(
      pool.query(
        "UPDATE get.get_transaction_item SET product_ean = '4006381333931' WHERE item_ordinal = 3"
      )
    ).rejects.toThrow(/get_transaction_item_product_ean_types/);
    await expect(
      pool.query(
        "UPDATE get.get_transaction_item SET name = 'Tagswap, 04A1B2C3D4E5F6' WHERE item_ordinal = 1"
      )
    ).rejects.toThrow(/get_transaction_item_name_without_tag_number/);
    await expect(
      pool.query("UPDATE get.get_ticket SET source_name = 'Added by Erika Musterfrau (TL)'")
    ).rejects.toThrow(/get_ticket_source_name_valid/);
    await expect(
      pool.query(
        "UPDATE get.get_transaction_item SET product_ean = '992LFU8HB' WHERE item_ordinal = 0"
      )
    ).rejects.toThrow(/get_transaction_item_(product_ean_types|validation_without_ean)/);
    expect(await plaintextFindings(pool, TENANT, "get")).toEqual([]);
  });

  const ticketpayInput = (failTicketsOfSecondEvent = false): TicketpayLoadInput => {
    const byEvent =
      <T extends { event_id: number }>(values: readonly T[], failAfter?: number) =>
      ({ eventId }: { eventId: string | number }) =>
        records(
          values.filter((value) => String(value.event_id) === String(eventId)),
          String(eventId) === "900002" ? failAfter : undefined
        );
    const orders = [
      {
        id: 800001,
        event_id: 900001,
        channel: "shop",
        paid: true,
        status: "approved",
        amount_cents: 13480,
        payment_method: "STDCC",
        campaign: "insta",
        language: "de"
      },
      {
        id: 800002,
        event_id: 900001,
        channel: "personalization_payment",
        parent_id: 800001,
        paid: true,
        status: "approved",
        amount_cents: 500,
        payment_method: "KLPN"
      },
      {
        id: 800003,
        event_id: 900002,
        channel: "shop",
        paid: true,
        status: "approved",
        amount_cents: 2000,
        payment_method: "STDCC"
      }
    ];
    const tickets = [
      {
        id: 700001,
        event_id: 900001,
        shop_order_id: 800001,
        source_item_id: 300001,
        price: 129.9,
        ticket_fee: 490,
        barcode_value: "992LFU8HA",
        channel: "shop",
        personalize: true,
        personalize_status: "closed"
      },
      {
        id: 700002,
        event_id: 900001,
        shop_order_id: 800001,
        source_item_id: 300001,
        parent_id: 700001,
        price: 0,
        barcode_value: "992LFU8HB",
        channel: "shop",
        personalize_status: "open"
      },
      {
        id: 700003,
        event_id: 900002,
        shop_order_id: 800003,
        price: 20,
        barcode_value: "992LFU8HC"
      },
      { id: 700004, event_id: 900002, shop_order_id: 800003, price: 0, barcode_value: "992LFU8HD" }
    ];
    const client = {
      shops: { iterate: () => records([{ id: 100001, name: "Testshop" }]) },
      events: {
        iterate: () =>
          records([
            { id: 900001, shop_id: 100001, name_de: "Testfestival" },
            { id: 900002, shop_id: 100001, name_de: "Testfestival 2" }
          ])
      },
      products: {
        iterateAll: byEvent([
          { id: 300001, event_id: 900001, name_de: "Festivalticket", amount: 129.9 }
        ])
      },
      campaigns: {
        iterateAll: byEvent([
          {
            id: 500001,
            event_id: 900001,
            name: "Insta",
            campaign_link: "https://shop.example.test/c/insta",
            sum_sales: 13480,
            count_sales: 1
          },
          {
            id: 500002,
            event_id: 900001,
            name: "Newsletter",
            campaign_link: "https://shop.example.test/c/news",
            revenue: 0
          }
        ])
      },
      orders: { iterateAll: byEvent(orders) },
      tickets: { iterateAll: byEvent(tickets, failTicketsOfSecondEvent ? 1 : undefined) },
      transactions: {
        iterateAll: byEvent([
          {
            id: 400001,
            event_id: 900001,
            shop_order_id: 800001,
            payment_handle: "STDCC",
            payment_handle_translated: "Kreditkarte",
            amount: 134.8
          }
        ])
      },
      fees: {
        iterateAll: byEvent([
          {
            id: 200001,
            event_id: 900001,
            shop_order_id: 800001,
            fee_type: "system",
            amount: 1,
            percentage: false
          }
        ])
      },
      cancellations: {
        iterateAll: byEvent([
          {
            id: 600001,
            event_id: 900001,
            related_to: 700001,
            cancellation_type: "Ticket",
            action: "deactivate"
          },
          {
            id: 600002,
            event_id: 900001,
            related_to: 800002,
            cancellation_type: "ShopOrder",
            action: "refund"
          }
        ])
      },
      vouchers: { iterateAll: byEvent([]) },
      shopVisitors: { iterate: () => records([]) }
    };
    return {
      pool,
      client: client as unknown as TicketpayLoadInput["client"],
      eventIds: [900001, 900002]
    };
  };

  it("loads mapping version 2 and links tickets, cancellations and campaigns per event", async () => {
    const facts = emptySourceFacts();
    const results = await loadTicketpayStore(ticketpayInput(), context, facts);
    expect(results.every((result) => result.rejected === 0 && result.redacted === 0)).toBe(true);

    const tickets = await rows<Record<string, unknown>>(
      `SELECT t.source_id, t.mapping_version, p.source_id AS parent, t.ticket_fee_cents::int AS fee,
              t.external_ticket_id_hmac IS NOT NULL AS has_external_id, t.personalize_status, o.source_id AS "order"
         FROM ticketpay.tp_ticket t
         LEFT JOIN ticketpay.tp_ticket p ON p.row_id = t.parent_ticket_row_id
         LEFT JOIN ticketpay.tp_shop_order o ON o.row_id = t.order_row_id
        ORDER BY t.source_id`
    );
    expect(tickets).toEqual([
      {
        source_id: "700001",
        mapping_version: 2,
        parent: null,
        fee: 490,
        has_external_id: true,
        personalize_status: "closed",
        order: "800001"
      },
      {
        source_id: "700002",
        mapping_version: 2,
        parent: "700001",
        fee: null,
        has_external_id: true,
        personalize_status: "open",
        order: "800001"
      },
      {
        source_id: "700003",
        mapping_version: 2,
        parent: null,
        fee: null,
        has_external_id: true,
        personalize_status: null,
        order: "800003"
      },
      {
        source_id: "700004",
        mapping_version: 2,
        parent: null,
        fee: null,
        has_external_id: true,
        personalize_status: null,
        order: "800003"
      }
    ]);
    const cancellations = await rows<{ source_id: string; related: string }>(
      `SELECT c.source_id, COALESCE(t.source_id, o.source_id) AS related FROM ticketpay.tp_cancellation c
         LEFT JOIN ticketpay.tp_ticket t ON t.row_id = c.related_record_row_id AND c.related_resource = 'tickets'
         LEFT JOIN ticketpay.tp_shop_order o ON o.row_id = c.related_record_row_id AND c.related_resource = 'shop_orders'
        ORDER BY c.source_id`
    );
    expect(cancellations).toEqual([
      { source_id: "600001", related: "700001" },
      { source_id: "600002", related: "800002" }
    ]);
    const orders = await rows<Record<string, unknown>>(
      `SELECT o.source_id, o.payment_method_code, o.language_code, c.source_id AS campaign, p.source_id AS parent
         FROM ticketpay.tp_shop_order o
         LEFT JOIN ticketpay.tp_campaign c ON c.row_id = o.campaign_row_id
         LEFT JOIN ticketpay.tp_shop_order p ON p.row_id = o.parent_order_row_id
        ORDER BY o.source_id`
    );
    expect(orders).toEqual([
      {
        source_id: "800001",
        payment_method_code: "STDCC",
        language_code: "de",
        campaign: "500001",
        parent: null
      },
      {
        source_id: "800002",
        payment_method_code: "KLPN",
        language_code: null,
        campaign: null,
        parent: "800001"
      },
      {
        source_id: "800003",
        payment_method_code: "STDCC",
        language_code: null,
        campaign: null,
        parent: null
      }
    ]);
    const [transaction] = await rows<Record<string, unknown>>(
      "SELECT payment_method_code, payment_method_label FROM ticketpay.tp_transaction WHERE source_id = '400001'"
    );
    expect(transaction).toEqual({
      payment_method_code: "STDCC",
      payment_method_label: "Kreditkarte"
    });

    const report = await verifyStores({
      tenantKey: TENANT,
      ticketpayPool: pool,
      results,
      facts,
      ticketpayEventIds: [900001, 900002]
    });
    expect(report.checks.filter((check) => !check.ok)).toEqual([]);
    expect(report.checks.map((check) => check.name)).toEqual(
      expect.arrayContaining([
        "Vollständigkeit ticketpay.tp_ticket [900001]",
        "Tickets → Vorgängerticket verknüpft [900001]",
        "Kampagnenumsatz ≤ bezahltes Auftragsvolumen (Cent) [900001]"
      ])
    );
    expect(report.linkage["Bezahlte Aufträge mit Zahlartcode [900001]"]).toBe("100.0 % (2/2)");
  });

  it("links what arrived when a run aborts in the middle of an event", async () => {
    // Unlink everything, then fail after the first ticket of the second event.
    await pool.query(
      "UPDATE ticketpay.tp_ticket SET order_row_id = NULL, parent_ticket_row_id = NULL"
    );
    await expect(
      loadTicketpayStore(ticketpayInput(true), context, emptySourceFacts())
    ).rejects.toThrow("provider failed");
    const [linked] = await rows<{ open: string }>(
      "SELECT count(*)::text AS open FROM ticketpay.tp_ticket WHERE order_source_id IS NOT NULL AND order_row_id IS NULL"
    );
    expect(linked?.open).toBe("0");
    const [run] = await rows<{ status: string }>(
      "SELECT status FROM ticketpay_sync.tp_sync_run ORDER BY started_at DESC LIMIT 1"
    );
    expect(run?.status).toBe("failed");
  });

  it("reports plain text that reached a store", async () => {
    await pool.query(
      "UPDATE ticketpay.tp_ticket SET ticket_name = 'Gast fan@example.test' WHERE source_id = '700003'"
    );
    expect(await plaintextFindings(pool, TENANT, "ticketpay")).toEqual([
      { name: "E-Mail-Adresse in ticketpay.tp_ticket", count: 1 }
    ]);
    await pool.query(
      "UPDATE ticketpay.tp_ticket SET ticket_name = NULL WHERE source_id = '700003'"
    );
  });

  it("loads GET validations, payments and hand-made tickets without plain text", async () => {
    const transaction = {
      id: "44444444-4444-4444-8444-444444444401",
      totalCreditsGross: "0",
      realCreditsGross: "0",
      giftCreditsGross: "0",
      currencyValueGross: "0",
      status: "Ok",
      type: "Pos",
      tagSession: "04A1B2C3D4E5F6-3",
      updateDate: "2026-07-24T12:00:00+00:00",
      serverReceiveDate: "2026-07-24T12:00:00+00:00",
      payment: { name: "Karte", provider: "SumUp", brand: "Visa" },
      finances: [
        {
          id: "55555555-5555-4555-8555-555555555501",
          type: "TicketValidation",
          name: "Festivalticket",
          productEan: "992LFU8HA"
        },
        {
          id: "55555555-5555-4555-8555-555555555502",
          type: "MoneyTransfer",
          name: "Transfer 04A1B2C3D4E5F6 -> 04F6E5D4C3B2A1"
        }
      ],
      ticketValidations: []
    };
    const client = {
      projects: {
        iterate: () =>
          records([{ id: PROJECT, name: "Testprojekt", updateDate: "2026-07-24T12:00:00+00:00" }]),
        accountingCategories: { list: () => Promise.resolve({ items: [] }) },
        taxRates: { list: () => Promise.resolve({ items: [] }) },
        tickets: {
          iterate: () =>
            records([
              {
                id: "22222222-2222-4222-8222-222222222201",
                barcode: "992LFU8HA",
                externalId: "700001",
                sourceName: "TicketpayNewApi_900001",
                ticketTypeName: "Festivalticket",
                cancelled: false,
                updateDate: "2026-07-24T12:00:00+00:00"
              },
              {
                id: "22222222-2222-4222-8222-222222222202",
                sourceName: "Added by Erika Musterfrau (TL)",
                ticketTypeName: "Crew Beispiel GmbH",
                companyName: "Beispiel GmbH",
                givenName: "Erika",
                familyName: "Musterfrau",
                cancelled: false,
                updateDate: "2026-07-24T12:00:00+00:00"
              }
            ])
        },
        tagAssignments: { iterate: () => records([]) },
        transactions: { iterate: () => records([transaction]) }
      }
    };
    // Positions of the legacy transaction would distort the exact position count of this run.
    await pool.query(
      "DELETE FROM get.get_transaction_item WHERE transaction_source_id = '44444444-4444-4444-8444-444444444499'"
    );
    const facts = emptySourceFacts();
    const results = await loadGetStore(
      { pool, client: client as unknown as GetLoadInput["client"], projectIds: [PROJECT] },
      context,
      facts
    );
    expect(results.every((result) => result.rejected === 0 && result.redacted === 0)).toBe(true);

    const [validation] = await rows<{ ticket_barcode_hmac: string; product_ean: null }>(
      "SELECT ticket_barcode_hmac, product_ean FROM get.get_transaction_item WHERE source_id = '55555555-5555-4555-8555-555555555501'"
    );
    expect(validation).toEqual({
      ticket_barcode_hmac: ticketpayBarcodeHmac(
        { id: 1, barcode_value: "992LFU8HA" },
        context.pseudonyms
      ),
      product_ean: null
    });
    // The same barcode HMAC exists on the TicketPAY side: admission → ticket.
    const [bridge] = await rows<{ source_id: string }>(
      "SELECT source_id FROM ticketpay.tp_ticket WHERE barcode_hmac = $1",
      [validation?.ticket_barcode_hmac]
    );
    expect(bridge?.source_id).toBe("700001");
    const [manual] = await rows<Record<string, unknown>>(
      `SELECT source_name, ticket_type_name, ticket_type_name_hmac IS NOT NULL AS has_type_hmac, has_company_name, mapping_version
         FROM get.get_ticket WHERE source_id = '22222222-2222-4222-8222-222222222202'`
    );
    expect(manual).toEqual({
      source_name: "manual",
      ticket_type_name: null,
      has_type_hmac: true,
      has_company_name: true,
      mapping_version: 2
    });
    const [payment] = await rows<Record<string, unknown>>(
      "SELECT payment_name, payment_provider, payment_brand, payment_variant FROM get.get_transaction WHERE source_id = $1",
      [transaction.id]
    );
    expect(payment).toEqual({
      payment_name: "Karte",
      payment_provider: "SumUp",
      payment_brand: "Visa",
      payment_variant: null
    });

    const report = await verifyStores({
      tenantKey: TENANT,
      ticketpayPool: pool,
      getPool: pool,
      results,
      facts,
      ticketpayEventIds: [],
      getProjectIds: [PROJECT]
    });
    expect(report.checks.filter((check) => !check.ok)).toEqual([]);
    expect(report.linkage["Ticketeinlass mit Barcode-HMAC"]).toBe("100.0 % (1/1)");
    expect(
      report.linkage["GET-Tickets aus TicketPAY mit TicketPAY-Ticket (External-ID-HMAC)"]
    ).toBe("100.0 % (1/1)");
    const dump = JSON.stringify([
      await rows("SELECT * FROM get.get_ticket"),
      await rows("SELECT * FROM get.get_transaction_item")
    ]);
    expect(dump).not.toMatch(/Musterfrau|Beispiel|04A1B2C3D4E5F6/);
  });

  const runAsOwner = async (sql: string): Promise<string[]> => {
    const notices: string[] = [];
    const client = await pool.connect();
    client.on("notice", (notice) => notices.push(notice.message ?? ""));
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${MIGRATION_OWNER}`);
      await client.query(sql);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.removeAllListeners("notice");
      client.release();
    }
    return notices;
  };

  const taxRateLinks = async (): Promise<{ rate: string; project: string }[]> =>
    inTenant((client) =>
      client
        .query<{ rate: string; project: string }>(
          `SELECT tax_rate_source_id AS rate, project_source_id AS project
             FROM get.get_tax_rate_project ORDER BY tax_rate_source_id`
        )
        .then((result) => result.rows)
    );

  const forcedFlags = async (tables: readonly string[]): Promise<boolean[]> =>
    (
      await rows<{ relname: string; forced: boolean }>(
        `SELECT c.relname, c.relforcerowsecurity AS forced
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'get' AND c.relname = ANY($1::text[]) ORDER BY c.relname`,
        [[...tables]]
      )
    ).map((table) => table.forced);

  const deleteTaxRateLinks = async (): Promise<void> => {
    await runAsOwner(
      `ALTER TABLE get.get_tax_rate_project NO FORCE ROW LEVEL SECURITY;
       DELETE FROM get.get_tax_rate_project;
       ALTER TABLE get.get_tax_rate_project FORCE ROW LEVEL SECURITY`
    );
  };

  it("keeps the project of every tax rate when 0007 runs for an owner without BYPASSRLS (audit M2)", async () => {
    // The rates were written before 0007 with a project column. Under forced
    // RLS the owner sees no rows, so a backfill that does not lift FORCE would
    // copy nothing and 0007 would then drop the column.
    expect(await taxRateLinks()).toEqual([
      { rate: "66666666-6666-4666-8666-666666666601", project: PROJECT },
      { rate: "66666666-6666-4666-8666-666666666602", project: PROJECT }
    ]);
    expect(
      await rows(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'get' AND table_name = 'get_tax_rate'
            AND column_name IN ('project_row_id', 'project_source_id')`
      )
    ).toEqual([]);
    expect(await forcedFlags(["get_project", "get_tax_rate", "get_tax_rate_project"])).toEqual([
      true,
      true,
      true
    ]);
  });

  it("repairs a store whose 0007 ran without lifting FORCE (forward-only 0009)", async () => {
    const repair = await readFile(
      resolve(packages, "get-store", "migrations", "0009_tax_rate_project_backfill_repair.sql"),
      "utf8"
    );

    // A healthy store: nothing changes and nothing is reported.
    expect(await runAsOwner(repair)).toEqual([]);
    expect(await taxRateLinks()).toHaveLength(2);

    // What 0007 left behind under forced RLS: rates without links. One
    // project in the tenant, so the links are restored exactly.
    await deleteTaxRateLinks();
    expect(await taxRateLinks()).toEqual([]);
    expect(await runAsOwner(repair)).toEqual([]);
    expect(await taxRateLinks()).toEqual([
      { rate: "66666666-6666-4666-8666-666666666601", project: PROJECT },
      { rate: "66666666-6666-4666-8666-666666666602", project: PROJECT }
    ]);

    // Several projects: the lost column cannot be recovered. Nothing is
    // guessed; the rates are reported and the next load links them.
    await deleteTaxRateLinks();
    await writeLegacy(getStoreLayout, [
      ["projects", "get.get_project", legacyRow("110b2730-762f-4858-9758-e7c267ae0190", {})]
    ]);
    const notices = await runAsOwner(repair);
    expect(await taxRateLinks()).toEqual([]);
    expect(notices).toEqual([
      "GET store: 2 tax rate(s) have no project link; the next load restores it"
    ]);
    expect(await forcedFlags(["get_project", "get_tax_rate", "get_tax_rate_project"])).toEqual([
      true,
      true,
      true
    ]);
  });
});

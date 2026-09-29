import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createPseudonymizer,
  getStoreLayout,
  type MirrorRow,
  type StoreLayout,
  ticketpayStoreLayout,
  upsertMirrorRow
} from "@openbeatz/source-store-loader";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseProjectorConfig, type ProjectorConfig } from "./config.js";
import { closeProjectorPools, createProjectorPools, runProjector } from "./run.js";

/**
 * End-to-end projection against PostgreSQL 16 with three fresh databases
 * (TicketPAY store, GET store, OpenBeatz Store) and synthetic source rows
 * only. Set OPENBEATZ_PROJECTOR_TEST_DATABASE_URL to a connection that may
 * create databases; the suite drops them again.
 */
const adminUrl = process.env.OPENBEATZ_PROJECTOR_TEST_DATABASE_URL;
const packages = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
const DATABASES = { tp: `proj_tp_${suffix}`, get: `proj_get_${suffix}`, ob: `proj_ob_${suffix}` };
const TENANT = "synthetic";
const SECRET = "synthetic-projector-secret-0123456789";
const pseudonyms = createPseudonymizer(TENANT, SECRET);

const PROJECT_26 = "0a1b2c3d-0000-4000-8000-000000000026";
const PRODUCT_BEER = "0a1b2c3d-0000-4000-8000-0000000000b1";
const PRODUCT_TOPUP = "0a1b2c3d-0000-4000-8000-0000000000b2";
const CATEGORY_BEER = "0a1b2c3d-0000-4000-8000-0000000000c1";
const SESSION_TICKET = "a".repeat(64);
const SESSION_CREW = "b".repeat(64);
const SESSION_LOOSE = "c".repeat(64);

const databaseUrl = (name: string): string => {
  const url = new URL(adminUrl as string);
  url.pathname = `/${name}`;
  return url.toString();
};

const applyMigrations = async (client: pg.Client, packageName: string): Promise<void> => {
  const root = resolve(packages, packageName);
  const journal = JSON.parse(
    await readFile(resolve(root, "migrations/meta/_journal.json"), "utf8")
  ) as {
    entries: { tag: string }[];
  };
  for (const entry of journal.entries)
    await client.query(await readFile(resolve(root, "migrations", `${entry.tag}.sql`), "utf8"));
  await client.query(await readFile(resolve(root, "bootstrap-roles.sql"), "utf8"));
};

const iso = (value: string) => new Date(value).toISOString();

interface Row {
  readonly resource: string;
  readonly table: string;
  readonly row: MirrorRow;
}

const tp = (
  resource: string,
  table: string,
  id: string,
  columns: Record<string, unknown>
): Row => ({
  resource,
  table: `ticketpay.${table}`,
  row: {
    sourceId: id,
    sourceHmac: pseudonyms.hmac(`source:ticketpay:${resource}`, id),
    sourceCreatedAt: iso("2025-08-01T10:00:00Z"),
    sourceUpdatedAt: iso("2025-08-02T10:00:00Z"),
    columns
  }
});

const get = (
  resource: string,
  table: string,
  id: string,
  columns: Record<string, unknown>,
  parents: MirrorRow["requiredParents"] = []
): Row => ({
  resource,
  table: `get.${table}`,
  row: {
    sourceId: id,
    sourceHmac: pseudonyms.hmac(`source:get:${resource}`, id),
    sourceCreatedAt: null,
    sourceUpdatedAt: iso("2026-07-25T10:00:00Z"),
    columns,
    requiredParents: parents
  }
});

const inProject = [{ column: "project_row_id", table: "get.get_project", sourceId: PROJECT_26 }];
const barcode = (value: string) => pseudonyms.hmac("ticket-barcode", value);
const externalId = (value: string) => pseudonyms.hmac("ticket-external-id", value);

const TICKETPAY_ROWS: readonly Row[] = [
  tp("shops", "tp_shop", "9001", { name: "Synthetic shop" }),
  ...[
    [
      "118605",
      "Open Beatz Festival 2026",
      "occurred",
      "2026-07-24T12:00:00Z",
      "2026-07-26T21:00:00Z"
    ],
    [
      "109459",
      "Open Beatz Festival 2025",
      "occurred",
      "2025-07-25T13:00:00Z",
      "2025-07-27T21:00:00Z"
    ],
    [
      "109885",
      "- Open Beatz Festival 2025 -",
      "occurred",
      "2025-07-25T13:00:00Z",
      "2025-07-27T21:00:00Z"
    ],
    ["108756", "Test Event", "archived", "2024-07-19T18:00:00Z", "2024-07-20T19:00:00Z"],
    ["424242", "Synthetic other event", "active", "2030-01-01T10:00:00Z", "2030-01-02T10:00:00Z"]
  ].map(([id, name, status, starts, ends]) =>
    tp("events", "tp_event", id as string, {
      shop_source_id: "9001",
      name_de: name,
      status,
      starts_at: iso(starts as string),
      ends_at: iso(ends as string),
      location_name: "Synthetic grounds"
    })
  ),
  ...[
    ["1624188", "118605", "Weekend Ticket (Preisstufe 1/10)", 15900, "313930"],
    ["1667410", "118605", "Weekend Ticket (Tageskasse)", 21900, "313930"],
    ["1646566", "118605", "Add on: Easy Chair", 1500, "320699"],
    ["61930", "118605", "Weekend mit Regular Camping und Lotus Belle 2P", 49900, "313939"],
    ["7000001", "109459", "VIP Dayticket Saturday (Preisstufe 2/8)", 8900, "313933"],
    ["7000002", "118605", "Synthetic mystery product", 100, "999999"],
    ["7000003", "108756", "Synthetic test product", 100, "999999"]
  ].map(([id, event, name, amount, group]) =>
    tp("products", "tp_product", id as string, {
      event_source_id: event,
      name_de: name,
      product_type: id === "61930" ? "EventPackage" : "EventTicket",
      amount_cents: amount,
      pos_amount_cents: id === "1624188" ? 16900 : amount,
      customer_fees_cents: 490,
      vat_percentage: 0.07,
      article_group: { id: Number(group), name: "Synthetic group" },
      sales_start: iso("2025-08-01T00:00:00Z"),
      sales_end: iso("2026-07-20T00:00:00Z")
    })
  ),
  tp("shop_orders", "tp_shop_order", "5001", {
    event_source_id: "118605",
    status: "approved",
    paid: true,
    channel: "shop",
    amount_cents: 17390,
    currency_code: "EUR"
  }),
  tp("shop_orders", "tp_shop_order", "5002", {
    event_source_id: "118605",
    parent_order_source_id: "5001",
    status: "approved",
    paid: true,
    channel: "addon",
    amount_cents: 1500,
    currency_code: "EUR"
  }),
  ...[
    ["8001", "5001", "1624188", "B1", "E1", null],
    ["8002", "5002", "1646566", "B2", "E2", null],
    ["8003", "5001", "1624188", "B3", null, "8001"],
    ["8004", "5001", "1624188", "B4", "E4", null],
    ["8007", "5001", "1624188", "B7", null, null]
  ].map(([id, order, product, code, external, parent]) =>
    tp("tickets", "tp_ticket", id as string, {
      event_source_id: "118605",
      order_source_id: order,
      product_source_id: product,
      status: "approved",
      price_cents: 15900,
      barcode_hmac: barcode(code as string),
      external_ticket_id_hmac: external === null ? null : externalId(external as string),
      parent_ticket_source_id: parent,
      valid_from: iso("2026-07-23T08:00:00Z"),
      valid_until: iso("2026-07-26T22:00:00Z")
    })
  ),
  ...[
    ["9101", "ticket_fee", "Ticketgebühr", 690],
    ["9102", "ticket_fee", "Ticketgebühr", -490],
    ["9103", "commission_fee", "Zahlungsabwicklungsgebühr Visa (TicketPAY)", 120],
    ["9104", "printing_fee_", "Druckgebühr", -250],
    ["9105", "chargeback_bank_fee", "Stornogebühr", 300]
  ].map(([id, type, name, amount]) =>
    tp("fees", "tp_fee", id as string, {
      event_source_id: "118605",
      order_source_id: "5001",
      fee_type: type,
      fee_name: name,
      amount_cents: amount
    })
  ),
  tp("vouchers", "tp_voucher", "9201", {
    event_source_id: "118605",
    status: "initialized",
    balance_cents: 5000
  }),
  tp("transactions", "tp_transaction", "9301", {
    event_source_id: "118605",
    order_source_id: "5001",
    transaction_type: "Payment",
    amount_cents: 17390
  }),
  tp("cancellations", "tp_cancellation", "9401", {
    event_source_id: "118605",
    related_source_id: "8003",
    related_resource: "tickets"
  })
];

const GET_ROWS: readonly Row[] = [
  get("projects", "get_project", PROJECT_26, {
    name: "Open Beatz Festival 2026",
    begins_at: iso("2026-07-24T10:00:00Z"),
    ends_at: iso("2026-07-26T21:00:00Z")
  }),
  get("accounting_categories", "get_accounting_category", CATEGORY_BEER, {
    category_key: "bev.alcoholic.beer",
    name: "Bier"
  }),
  ...[
    [PRODUCT_BEER, "Synthetic beer", "Debit", null],
    [PRODUCT_TOPUP, "Synthetic top-up", "Credit", "topup-20"]
  ].map(([id, name, type, key]) =>
    get(
      "products",
      "get_product",
      id as string,
      {
        project_source_id: PROJECT_26,
        name,
        product_type: type,
        product_key: key,
        derivation: "transaction_items"
      },
      inProject
    )
  ),
  ...[
    ["g-1", "B1", "E1", "TicketpayNewApi_118605"],
    ["g-2", "B2", "E2", "TicketpayNewApi_118605"],
    ["g-3", "B3", "E3", "TicketpayNewApi_118605"],
    ["g-4", "B4", "E9", "TicketpayNewApi_118605"],
    ["g-5", "B9", "E4", "TicketpayNewApi_118605"],
    ["g-7", "B7", "E7", "TicketpayNewApi_999"],
    ["g-8", "B8", "E8", "manual"]
  ].map(([id, code, external, source]) =>
    get(
      "tickets",
      "get_ticket",
      id as string,
      {
        project_source_id: PROJECT_26,
        barcode_hmac: barcode(code as string),
        external_id_hmac: externalId(external as string),
        source_name: source,
        cancelled: false
      },
      inProject
    )
  ),
  ...[
    ["a-1", "g-1", SESSION_TICKET, true],
    ["a-2", "g-2", SESSION_TICKET, false],
    ["a-3", null, SESSION_CREW, true]
  ].map(([id, ticket, session, primary]) =>
    get(
      "tag_assignments",
      "get_tag_assignment",
      id as string,
      {
        project_source_id: PROJECT_26,
        ticket_source_id: ticket,
        tag_session_hmac: session,
        assignment_type: "TicketScan",
        status: "Ok",
        is_identity_provider: true,
        is_primary_identity: primary
      },
      inProject
    )
  ),
  ...[
    ["x-1", SESSION_TICKET],
    ["x-2", SESSION_CREW],
    ["x-3", SESSION_LOOSE],
    ["x-4", null]
  ].map(([id, session]) =>
    get(
      "transactions",
      "get_transaction",
      id as string,
      {
        project_source_id: PROJECT_26,
        status: "Ok",
        transaction_type: "Pos",
        total_credits_gross: 0,
        real_credits_gross: 0,
        gift_credits_gross: 0,
        currency_value_gross: 0,
        transaction_at: iso("2026-07-25T12:00:00Z"),
        server_received_at: iso("2026-07-25T12:00:01Z"),
        tag_session_hmac: session
      },
      inProject
    )
  ),
  ...[
    ["x-1:1", "x-1", "SellProduct", PRODUCT_BEER, null, null, 5],
    ["x-1:2", "x-1", "SellProduct", null, "sys_m_se_pawn", "becherpfand_2_", 2],
    ["x-2:1", "x-2", "TopupProduct", PRODUCT_TOPUP, "topup-20", "standard", -20],
    ["x-3:1", "x-3", "TicketValidation", null, null, null, 0],
    [
      "x-4:1",
      "x-4",
      "SellProduct",
      null,
      "sys_m_api_0a1b2c3d-0000-4000-8000-0000000000f1",
      "unknown",
      3
    ],
    ["x-4:2", "x-4", "OnlinePayout", null, null, null, 10]
  ].map(([id, transaction, type, product, key, variant, credits]) =>
    get(
      "transaction_items",
      "get_transaction_item",
      id as string,
      {
        transaction_source_id: transaction,
        item_ordinal: Number((id as string).split(":")[1]),
        item_type: type,
        product_source_id: product,
        product_key: key,
        product_variant_key: variant,
        item_total_credits_gross: credits,
        accounting_category_source_id: product === PRODUCT_BEER ? CATEGORY_BEER : null,
        name: "Synthetic position"
      },
      [
        {
          column: "transaction_row_id",
          table: "get.get_transaction",
          sourceId: transaction as string
        }
      ]
    )
  )
];

const loadStore = async (
  url: string,
  layout: StoreLayout,
  rows: readonly Row[],
  scopeSql: string,
  scopeValues: readonly unknown[]
): Promise<void> => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
    const scope = await client.query<{ row_id: string }>(scopeSql, scopeValues as unknown[]);
    const run = await client.query<{ row_id: string }>(
      `INSERT INTO ${layout.syncRunTable}
         (tenant_key, scope_row_id, fence, status, started_at, finished_at, published_at, mapping_version)
       VALUES ($1, $2, 1790000000000, 'published', now(), now(), now(), 2) RETURNING row_id`,
      [TENANT, scope.rows[0]?.row_id]
    );
    for (const entry of rows)
      await upsertMirrorRow(
        client as unknown as pg.PoolClient,
        layout,
        { resource: entry.resource, table: entry.table },
        TENANT,
        run.rows[0]?.row_id as string,
        entry.row
      );
    await client.query("COMMIT");
  } finally {
    await client.end();
  }
};

describe.skipIf(adminUrl === undefined)("OpenBeatz projector (PostgreSQL, three stores)", () => {
  let admin: pg.Client;
  let ob: pg.Client;
  let mappingDirectory: string;
  let config: ProjectorConfig;

  const count = async (table: string, where = "true"): Promise<number> => {
    const result = await ob.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${table} WHERE tenant_key = $1 AND ${where}`,
      [TENANT]
    );
    return Number(result.rows[0]?.count ?? 0);
  };
  const recordOf = async (resource: string, sourceId: string): Promise<string> => {
    const result = await ob.query<{ row_id: string }>(
      `SELECT row_id FROM openbeatz_link.ob_source_record
        WHERE tenant_key = $1 AND source_resource = $2 AND source_record_hmac = $3`,
      [TENANT, resource, pseudonyms.hmac(`source:${resource}`, sourceId)]
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error(`No record ${resource}`);
    return row.row_id;
  };
  const snapshot = async (): Promise<Record<string, number>> => {
    const tables = [
      "openbeatz_sync.ob_import_run",
      "openbeatz_link.ob_source_record",
      "openbeatz_link.ob_source_observation",
      "openbeatz_link.ob_source_relation",
      "openbeatz_link.ob_source_bridge",
      "openbeatz.ob_chip_session",
      "openbeatz.ob_event",
      "openbeatz.ob_event_day",
      "openbeatz_link.ob_event_reference",
      "openbeatz_link.ob_event_source_link",
      "openbeatz.ob_item",
      "openbeatz.ob_item_variant",
      "openbeatz.ob_item_variant_attribute",
      "openbeatz_link.ob_item_reference",
      "openbeatz_link.ob_item_source_link",
      "openbeatz.ob_item_sales_price",
      "openbeatz.ob_price_phase",
      "openbeatz_link.ob_item_mapping_rule",
      "openbeatz_link.ob_item_mapping_review",
      "openbeatz_link.ob_source_category_map"
    ];
    const counts: Record<string, number> = {};
    for (const table of tables) counts[table] = await count(table);
    counts.superseded = await count(
      "openbeatz_link.ob_source_relation",
      "relation_status <> 'active'"
    );
    return counts;
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    for (const name of Object.values(DATABASES)) await admin.query(`CREATE DATABASE ${name}`);
    for (const [name, packageName] of [
      [DATABASES.tp, "ticketpay-store"],
      [DATABASES.get, "get-store"],
      [DATABASES.ob, "openbeatz-store"]
    ] as const) {
      const client = new pg.Client({ connectionString: databaseUrl(name) });
      await client.connect();
      try {
        await applyMigrations(client, packageName);
      } finally {
        await client.end();
      }
    }
    await loadStore(
      databaseUrl(DATABASES.tp),
      ticketpayStoreLayout,
      TICKETPAY_ROWS,
      `INSERT INTO ticketpay_sync.tp_sync_scope (tenant_key, scope_hash, active_resources, discovered_at, mapping_version)
       VALUES ($1, $2, $3, now(), 2) RETURNING row_id`,
      [TENANT, "1".repeat(64), ["events"]]
    );
    await loadStore(
      databaseUrl(DATABASES.get),
      getStoreLayout,
      GET_ROWS,
      `INSERT INTO get_sync.get_sync_scope
         (tenant_key, discovery_mode, scope_hash, allowed_project_source_ids, restricted_fetch_verified,
          active_resources, discovered_at, mapping_version)
       VALUES ($1, 'configured_project_allowlist', $2, $3, true, $4, now(), 2) RETURNING row_id`,
      [TENANT, "2".repeat(64), [PROJECT_26], ["projects"]]
    );
    // A subset of the checked OB26 mapping (same header as the real file).
    mappingDirectory = await mkdtemp(join(tmpdir(), "projector-"));
    await writeFile(
      join(mappingDirectory, "mapping.csv"),
      [
        "source_id,tp_name,article,article_name,category,variant,issue_type,stage_channel",
        "1624188,Weekend Ticket (Preisstufe 1/10),AR-EIN-WE,Wochenendticket,ERL-EIN-WE,STD,VERKAUF,PS01/10",
        "1667410,Weekend Ticket (Tageskasse),AR-EIN-WE,Wochenendticket,ERL-EIN-WE,STD,VERKAUF,TK",
        "1646566,Add on: Easy Chair,AR-CMP-AUS,Campingausrüstung Miete,ERL-CMP-MIE,CHAIR (Bezugsweg addon),VERKAUF,Vorverkauf",
        "61930,Weekend mit Regular Camping und Lotus Belle 2P,AR-PAK-0001,Paket,ERL-PAK-KOM,STANDARD,VERKAUF,Vorverkauf",
        "1646416,Lotus Belle 2P,AR-CMP-GLA,Glamping-Unterkunft,ERL-CMP-GLA,LOTUS-2P,VERKAUF,Vorverkauf",
        "1653124,Private Dixi Regular Camping,AR-CMP-STP,Campingpass,ERL-CMP-STP,REGULAR,VERKAUF,Vorverkauf"
      ].join("\n")
    );
    config = parseProjectorConfig(
      {
        TICKETPAY_STORE_DATABASE_URL: databaseUrl(DATABASES.tp),
        GET_STORE_DATABASE_URL: databaseUrl(DATABASES.get),
        OPENBEATZ_STORE_DATABASE_URL: databaseUrl(DATABASES.ob),
        OPENBEATZ_STORE_TENANT_KEY: TENANT,
        OPENBEATZ_STORE_HMAC_SECRET: SECRET,
        OPENBEATZ_STORE_WRITER_ROLE: "openbeatz_store_writer"
      },
      { batchSize: 3, articleMappingPath: join(mappingDirectory, "mapping.csv") }
    );
    ob = new pg.Client({ connectionString: databaseUrl(DATABASES.ob) });
    await ob.connect();
  }, 120_000);

  afterAll(async () => {
    await ob?.end();
    if (mappingDirectory !== undefined)
      await rm(mappingDirectory, { recursive: true, force: true });
    for (const name of Object.values(DATABASES))
      await admin?.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });

  it("projects records, relations, bridges, events and the catalog, and is idempotent", async () => {
    const pools = createProjectorPools(config);
    try {
      const first = await runProjector(config, pools);
      const projection = first.sourceProjection;
      expect(projection?.resources["ticketpay:tickets"]?.rows).toBe(5);
      expect(projection?.resources["get:transaction_items"]?.rows).toBe(6);
      // Every source record once, plus the derived position keys.
      expect(await count("openbeatz_link.ob_source_record")).toBe(
        TICKETPAY_ROWS.length + GET_ROWS.length + 2
      );
      expect(await count("openbeatz_link.ob_source_observation")).toBe(
        TICKETPAY_ROWS.length + GET_ROWS.length + 2
      );

      // Relations inside one system, including the successor ticket and tag_session.
      const relation = async (
        from: string,
        fromId: string,
        kind: string,
        to: string,
        toId: string
      ) =>
        (
          await ob.query(
            `SELECT 1 FROM openbeatz_link.ob_source_relation
              WHERE tenant_key = $1 AND from_source_record_row_id = $2 AND to_source_record_row_id = $3
                AND relation_kind = $4 AND relation_status = 'active'`,
            [TENANT, await recordOf(from, fromId), await recordOf(to, toId), kind]
          )
        ).rowCount;
      expect(
        await relation("ticketpay:tickets", "8001", "order", "ticketpay:shop_orders", "5001")
      ).toBe(1);
      expect(
        await relation("ticketpay:tickets", "8001", "item", "ticketpay:products", "1624188")
      ).toBe(1);
      expect(
        await relation("ticketpay:tickets", "8003", "ticket", "ticketpay:tickets", "8001")
      ).toBe(1);
      expect(
        await relation("ticketpay:shop_orders", "5002", "order", "ticketpay:shop_orders", "5001")
      ).toBe(1);
      expect(
        await relation("ticketpay:cancellations", "9401", "ticket", "ticketpay:tickets", "8003")
      ).toBe(1);
      expect(
        await relation("get:transactions", "x-1", "tag_session", "get:tag_assignments", "a-1")
      ).toBe(1);
      expect(
        await relation("get:transaction_items", "x-1:1", "transaction", "get:transactions", "x-1")
      ).toBe(1);
      expect(
        await relation("get:transaction_items", "x-1:1", "item", "get:products", PRODUCT_BEER)
      ).toBe(1);
      expect(
        await relation(
          "get:transaction_items",
          "x-1:2",
          "item",
          "get:position_keys",
          `${PROJECT_26}|sys_m_se_pawn|becherpfand_2_`
        )
      ).toBe(1);

      // Bridges: both keys where they agree; contradictions and foreign events stay unbridged.
      expect(first.bridge).toMatchObject({
        contradictions: 1,
        eventMismatches: 1,
        externalIdAvailable: true
      });
      expect(await count("openbeatz_link.ob_source_bridge")).toBe(5);
      expect(first.bridge?.byKeyType).toEqual({ barcode_hmac: 3, external_ticket_id_hmac: 2 });

      // Events: editions, the side reference of OB25, the test event and the GET project.
      const events = await ob.query<{ edition_code: string; event_kind: string; status: string }>(
        `SELECT edition_code, event_kind, status FROM openbeatz.ob_event WHERE tenant_key = $1 ORDER BY edition_code`,
        [TENANT]
      );
      expect(events.rows).toEqual([
        { edition_code: "OB25", event_kind: "festival_edition", status: "completed" },
        { edition_code: "OB26", event_kind: "festival_edition", status: "completed" },
        { edition_code: "TEST-2024", event_kind: "test", status: "completed" }
      ]);
      expect(first.eventMaster?.missingTicketpayEvents.sort()).toEqual([
        "125447",
        "33962",
        "79556",
        "94978"
      ]);
      expect(first.eventMaster?.unmappedTicketpayEvents).toBe(1);
      expect(first.eventMaster?.getProjects).toEqual({ mapped: 1, unmapped: 0 });
      const references = await ob.query<{
        reference_no: string;
        role: string;
        link_method: string;
      }>(
        `SELECT reference_no, role, link_method FROM openbeatz_link.ob_event_reference
          WHERE tenant_key = $1 ORDER BY reference_no`,
        [TENANT]
      );
      expect(references.rows).toEqual([
        { reference_no: PROJECT_26, role: "cashless_access", link_method: "source_verified" },
        { reference_no: "108756", role: "test", link_method: "manual_verified" },
        { reference_no: "109459", role: "primary_ticketing", link_method: "manual_verified" },
        { reference_no: "109885", role: "secondary_ticketing", link_method: "manual_verified" },
        { reference_no: "118605", role: "primary_ticketing", link_method: "manual_verified" }
      ]);
      const days = await ob.query<{ day_code: string; day_no: number }>(
        `SELECT day.day_code, day.day_no FROM openbeatz.ob_event_day AS day
           JOIN openbeatz.ob_event AS event ON event.row_id = day.event_row_id
          WHERE day.tenant_key = $1 AND event.edition_code = 'OB26' ORDER BY day.day_no`,
        [TENANT]
      );
      // Arrival and departure days come from the ticket validity (Europe/Berlin).
      expect(days.rows).toEqual([
        { day_code: "ANREISE", day_no: -1 },
        { day_code: "FR", day_no: 0 },
        { day_code: "SA", day_no: 1 },
        { day_code: "SO", day_no: 2 },
        { day_code: "ABREISE", day_no: 3 }
      ]);

      // Chip sessions: with admission ticket (bridged), crew without ticket, loose session.
      const sessions = await ob.query<{
        session_kind: string;
        bridged: boolean;
        has_event: boolean;
      }>(
        `SELECT session_kind, bridged_ticket_record_row_id IS NOT NULL AS bridged, event_row_id IS NOT NULL AS has_event
           FROM openbeatz.ob_chip_session WHERE tenant_key = $1 ORDER BY session_kind`,
        [TENANT]
      );
      expect(sessions.rows).toEqual([
        { session_kind: "no_ticket", bridged: false, has_event: true },
        { session_kind: "ticket", bridged: true, has_event: true },
        { session_kind: "unassigned", bridged: false, has_event: true }
      ]);

      // Catalog: checked OB26 references are manual_verified and link the products.
      const weekend = await ob.query<{ row_id: string }>(
        `SELECT row_id FROM openbeatz.ob_item WHERE tenant_key = $1 AND item_code = 'AR-EIN-WE'`,
        [TENANT]
      );
      const weekendRowId = weekend.rows[0]?.row_id as string;
      expect(
        await count(
          "openbeatz_link.ob_item_reference",
          "reference_type = 'tp_product' AND link_method = 'manual_verified' AND status = 'active'"
        )
      ).toBe(4);
      expect(
        await count("openbeatz_link.ob_item_source_link", "link_method = 'manual_verified'")
      ).toBe(4);
      expect(await count("openbeatz.ob_item_package_component")).toBe(3);
      expect(await count("openbeatz.ob_item_sales_price", "sales_channel = 'box_office'")).toBe(2);
      // The multi-hop check proves item and event of facts that carry no own link.
      const proves = async (record: string, resolution: string, kind: string, master: string) =>
        (
          await ob.query<{ found: boolean }>(
            "SELECT openbeatz_link.has_master_link($1, $2, $3, $4, $5) AS found",
            [TENANT, record, resolution, kind, master]
          )
        ).rows[0]?.found;
      expect(
        await proves(
          await recordOf("ticketpay:tickets", "8001"),
          "manual_verified",
          "item",
          weekendRowId
        )
      ).toBe(true);
      const ob26 = await ob.query<{ row_id: string }>(
        `SELECT row_id FROM openbeatz.ob_event WHERE tenant_key = $1 AND edition_code = 'OB26'`,
        [TENANT]
      );
      expect(
        await proves(
          await recordOf("get:transaction_items", "x-1:1"),
          "source_verified",
          "event",
          ob26.rows[0]?.row_id as string
        )
      ).toBe(true);

      // Deterministic keys are only proposed while their rules are drafts.
      expect(first.itemCatalog?.rules.approved).toBe(0);
      expect(await count("openbeatz_link.ob_item_reference", "link_method = 'rule_verified'")).toBe(
        0
      );
      expect(
        await count(
          "openbeatz_link.ob_item_reference",
          "link_method = 'rule_proposed' AND status = 'proposed'"
        )
      ).toBeGreaterThan(0);
      const reasons = await ob.query<{ reason_code: string; reference_type: string }>(
        `SELECT DISTINCT reason_code, reference_type FROM openbeatz_link.ob_item_mapping_review WHERE tenant_key = $1`,
        [TENANT]
      );
      const reviewKeys = reasons.rows.map((row) => `${row.reference_type}:${row.reason_code}`);
      expect(reviewKeys).toEqual(
        expect.arrayContaining([
          "tp_product:new_edition",
          "tp_product:no_rule",
          "tp_product:missing_master",
          "tp_product:vat_mismatch",
          "tp_fee_type:new_proposal",
          "tp_fee_type:new_source_key",
          "tp_voucher_pool:new_proposal",
          "get_system_key:new_proposal",
          "get_system_key:no_rule",
          "get_item_type:new_proposal",
          "get_product:new_proposal",
          "get_ticket_type:no_rule"
        ])
      );
      // No test product and no unmasked key reaches the review list.
      expect(
        await count(
          "openbeatz_link.ob_item_mapping_review",
          "reference_no = '7000003' OR reference_no ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' AND reference_type = 'get_system_key'"
        )
      ).toBe(0);

      // Rerun on unchanged sources: no new row and no churn.
      const before = await snapshot();
      const second = await runProjector(config, pools);
      expect(second.runs.every((run) => !run.fresh)).toBe(true);
      expect(await snapshot()).toEqual(before);

      // Once the accounting approves a rule (four-eyes), its proposals become rule_verified.
      await ob.query(
        `UPDATE openbeatz_link.ob_item_mapping_rule
            SET status = 'approved', approved_by = 'synthetic-approver', approved_at = now()
          WHERE tenant_key = $1 AND rule_code IN ('TPF-01', 'GET-SYS-PFW')`,
        [TENANT]
      );
      const third = await runProjector(config, pools, () => undefined);
      expect(third.itemCatalog?.deterministic.references.upgraded).toBe(2);
      expect(third.itemCatalog?.deterministic.positionKeyLinks).toBe(1);
      expect(third.itemCatalog?.review.accepted).toBe(2);
      expect(
        await count(
          "openbeatz_link.ob_item_reference",
          "link_method = 'rule_verified' AND status = 'active'"
        )
      ).toBe(2);
    } finally {
      await closeProjectorPools(pools);
    }
  }, 180_000);

  it("refuses a secret that does not match the loader's source HMACs", async () => {
    const wrong = { ...config, hmacSecret: "another-synthetic-secret-0123456789" };
    const pools = createProjectorPools(wrong);
    try {
      await expect(runProjector(wrong, pools)).rejects.toThrow(
        /OPENBEATZ_STORE_HMAC_SECRET differs/
      );
    } finally {
      await closeProjectorPools(pools);
    }
  }, 60_000);
});

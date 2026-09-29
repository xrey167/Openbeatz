import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ValidationError } from "@openbeatz/integration-core";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type AnalyticsConfig, parseAnalyticsConfig } from "./config.js";
import { closeAnalyticsPools, createAnalyticsPools, runAnalytics } from "./run.js";

/**
 * End-to-end run against PostgreSQL 16 with two fresh databases (TicketPAY
 * store, OpenBeatz Store) and synthetic rows only. Set
 * OPENBEATZ_ANALYTICS_TEST_DATABASE_URL to a connection that may create
 * databases; the suite drops them again.
 */
const adminUrl = process.env.OPENBEATZ_ANALYTICS_TEST_DATABASE_URL;
const packages = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
const DATABASES = { tp: `ana_tp_${suffix}`, ob: `ana_ob_${suffix}` };
const TENANT = "synthetic";
const OTHER_TENANT = "other";
const AS_OF = new Date("2026-03-01T12:00:00Z");

const databaseUrl = (name: string): string => {
  const url = new URL(adminUrl as string);
  url.pathname = `/${name}`;
  return url.toString();
};

const applyMigrations = async (client: pg.Client, packageName: string): Promise<void> => {
  const root = resolve(packages, packageName);
  const journal = JSON.parse(
    await readFile(resolve(root, "migrations/meta/_journal.json"), "utf8")
  ) as { entries: { tag: string }[] };
  for (const entry of journal.entries)
    await client.query(await readFile(resolve(root, "migrations", `${entry.tag}.sql`), "utf8"));
  await client.query(await readFile(resolve(root, "bootstrap-roles.sql"), "utf8"));
};

const hmac = (resource: string, id: string): string =>
  createHash("sha256").update(`synthetic:${resource}:${id}`).digest("hex");

const insert = async (
  client: pg.Client,
  table: string,
  columns: Record<string, unknown>
): Promise<string> => {
  const names = Object.keys(columns);
  const { rows } = await client.query<{ row_id: string }>(
    `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING row_id`,
    Object.values(columns)
  );
  return String(rows[0]?.row_id);
};

interface Seeded {
  readonly events: Map<number, string>;
  readonly orderRecords: Map<string, string>;
}

/** Order of a synthetic customer; `status` differs only for the gate scenario. */
interface Purchase {
  readonly customer: number;
  readonly edition: number;
  readonly channel?: string;
  readonly status?: string;
  readonly product?: "ticket" | "addon";
}

const PURCHASES: Purchase[] = [
  ...[1, 2, 3, 4, 5, 6].flatMap((customer) => [
    { customer, edition: 24 },
    { customer, edition: 25 }
  ]),
  { customer: 7, edition: 24 },
  { customer: 8, edition: 25 },
  { customer: 1, edition: 25, channel: "addon", product: "addon" as const },
  { customer: 1, edition: 26 }
];

const seedTicketpay = async (tp: pg.Client, ob: pg.Client, seeded: Seeded): Promise<void> => {
  const observed = "2025-01-01T00:00:00Z";
  const record = async (resource: string, id: string): Promise<string> => {
    const value = hmac(resource, id);
    const tpRow = await insert(tp, "ticketpay_history.tp_source_record", {
      tenant_key: TENANT,
      resource,
      source_id: id,
      source_hmac: value,
      first_observed_at: observed,
      last_observed_at: observed
    });
    const obRow = await insert(ob, "openbeatz_link.ob_source_record", {
      tenant_key: TENANT,
      source_system: "ticketpay",
      source_resource: `ticketpay:${resource}`,
      source_record_hmac: value,
      first_observed_at: observed,
      last_observed_at: observed
    });
    seeded.orderRecords.set(`${resource}:${id}`, obRow);
    return tpRow;
  };
  const base = async (resource: string, id: string): Promise<Record<string, unknown>> => ({
    tenant_key: TENANT,
    source_record_row_id: await record(resource, id),
    source_id: id,
    last_revision_row_id: randomUUID()
  });

  for (const product of [
    { id: "p-ticket", amount: 5000 },
    { id: "p-addon", amount: 1000 }
  ])
    await insert(tp, "ticketpay.tp_product", {
      ...(await base("products", product.id)),
      amount_cents: product.amount
    });

  let index = 0;
  for (const purchase of PURCHASES) {
    index += 1;
    const addon = purchase.product === "addon";
    const orderId = `o-${index}`;
    const eventId = String(1000 + purchase.edition);
    const created = `${2000 + purchase.edition}-03-15T10:00:00Z`.replace("2024", "2024");
    const createdAt = new Date(
      Date.UTC(2000 + purchase.edition, 2, 15 + (index % 10), 10, 0, 0)
    ).toISOString();
    void created;
    await insert(tp, "ticketpay.tp_shop_order", {
      ...(await base("shop_orders", orderId)),
      event_source_id: eventId,
      status: purchase.status ?? "approved",
      paid: true,
      channel: purchase.channel ?? "shop",
      amount_cents: addon ? 1000 : 5000,
      payment_method_code: "CARD",
      source_created_at: createdAt
    });
    await insert(tp, "ticketpay.tp_ticket", {
      ...(await base("tickets", `t-${index}`)),
      event_source_id: eventId,
      order_source_id: orderId,
      product_source_id: addon ? "p-addon" : "p-ticket",
      status: "approved",
      checked_in: purchase.edition < 26,
      price_cents: addon ? 1000 : 5000,
      channel: purchase.channel ?? "shop",
      source_created_at: createdAt
    });
    await insert(tp, "ticketpay.tp_transaction", {
      ...(await base("transactions", `x-${index}`)),
      order_source_id: orderId,
      transaction_type: "payment"
    });
  }
};

const seedOpenbeatz = async (ob: pg.Client, seeded: Seeded): Promise<void> => {
  for (const edition of [24, 25, 26]) {
    const id = await insert(ob, "openbeatz.ob_event", {
      tenant_key: TENANT,
      display_name: `OpenBeatz ${edition}`,
      event_kind: "festival_edition",
      festival_code: "OB",
      edition_year: 2000 + edition,
      edition_code: `OB${edition}`,
      starts_at: `${2000 + edition}-08-01T10:00:00Z`,
      ends_at: `${2000 + edition}-08-03T22:00:00Z`,
      presale_starts_at: `${2000 + edition - 1}-11-01T10:00:00Z`
    });
    seeded.events.set(edition, id);
    await insert(ob, "openbeatz_link.ob_event_reference", {
      tenant_key: TENANT,
      event_row_id: id,
      reference_system: "ticketpay_event",
      reference_no: String(1000 + edition),
      role: "primary_ticketing",
      link_method: "source_verified",
      linked_at: "2025-01-01T00:00:00Z"
    });
  }

  const category = await insert(ob, "openbeatz.ob_item_category", {
    tenant_key: TENANT,
    category_code: "TICKET",
    level: 1,
    description: "Admission tickets"
  });
  const addonCategory = await insert(ob, "openbeatz.ob_item_category", {
    tenant_key: TENANT,
    category_code: "MERCH",
    level: 1,
    description: "Additional articles"
  });
  const item = (code: string, categoryRow: string, admission: boolean) =>
    insert(ob, "openbeatz.ob_item", {
      tenant_key: TENANT,
      display_name: code,
      item_code: code,
      item_category_row_id: categoryRow,
      product_posting_group_code: "STD",
      vat_product_posting_group_code: "STD",
      base_unit_code: "PCS",
      admission_relevant: admission
    });
  const ticketItem = await item("AR-TICKET", category, true);
  const addonItem = await item("AR-MERCH", addonCategory, false);
  for (const [productId, itemRow] of [
    ["p-ticket", ticketItem],
    ["p-addon", addonItem]
  ] as const)
    await insert(ob, "openbeatz_link.ob_item_source_link", {
      tenant_key: TENANT,
      item_row_id: itemRow,
      source_record_row_id: seeded.orderRecords.get(`products:${productId}`),
      link_method: "source_verified",
      linked_at: "2025-01-01T00:00:00Z"
    });
};

/** Customers, import runs and the identity result (clusters with buyer and holder observations). */
const seedIdentity = async (ob: pg.Client, seeded: Seeded): Promise<void> => {
  const run = (system: string, fence: number) =>
    insert(ob, "openbeatz_sync.ob_import_run", {
      tenant_key: TENANT,
      source_system: system,
      source_scope_hash: "a".repeat(64),
      fence,
      status: "published",
      started_at: "2026-02-01T00:00:00Z",
      finished_at: "2026-02-01T01:00:00Z",
      published_at: "2026-02-01T01:00:00Z"
    });
  await run("ticketpay", 1);
  const irRun = await run("combined", 2);

  const customers = new Map<number, string>();
  for (let number = 1; number <= 8; number += 1)
    customers.set(
      number,
      await insert(ob, "openbeatz.ob_customer", {
        tenant_key: TENANT,
        display_name: `Kunde ${number}`
      })
    );

  const clusters = new Map<number, { cluster: string; anchor: string }>();
  const observation = async (customer: number, recordKey: string, role: string) => {
    const record = seeded.orderRecords.get(recordKey);
    const id = await insert(ob, "openbeatz_identity.ob_identity_observation", {
      tenant_key: TENANT,
      source_record_row_id: record,
      source_observation_row_id: randomUUID(),
      role,
      observed_at: "2025-06-01T00:00:00Z",
      normalizer_version: 1
    });
    let cluster = clusters.get(customer);
    if (cluster === undefined) {
      const clusterId = randomUUID();
      cluster = { cluster: clusterId, anchor: id };
      clusters.set(customer, cluster);
      await insert(ob, "openbeatz_identity.ob_identity_cluster", {
        row_id: clusterId,
        tenant_key: TENANT,
        generation: 1,
        customer_row_id: customers.get(customer),
        verification: "rule_verified",
        anchor_observation_row_id: id,
        member_count: 2,
        created_in_run_row_id: irRun
      });
    }
    await insert(ob, "openbeatz_identity.ob_identity_cluster_member", {
      tenant_key: TENANT,
      cluster_row_id: cluster.cluster,
      observation_row_id: id,
      generation: 1
    });
  };
  let index = 0;
  for (const purchase of PURCHASES) {
    index += 1;
    await observation(purchase.customer, `shop_orders:o-${index}`, "buyer");
    await observation(purchase.customer, `tickets:t-${index}`, "holder");
  }
};

const config = (
  overrides: Partial<Record<string, string>> = {},
  dryRun = false,
  asOf: Date = AS_OF
): AnalyticsConfig =>
  parseAnalyticsConfig(
    {
      TICKETPAY_STORE_DATABASE_URL: databaseUrl(DATABASES.tp),
      OPENBEATZ_STORE_DATABASE_URL: databaseUrl(DATABASES.ob),
      OPENBEATZ_STORE_TENANT_KEY: TENANT,
      OPENBEATZ_ANALYTICS_READ_ROLE: "openbeatz_store_writer",
      OPENBEATZ_ANALYTICS_TICKETPAY_ROLE: "ticketpay_store_writer",
      OPENBEATZ_ANALYTICS_FACT_ROLE: "openbeatz_analytics_job",
      OPENBEATZ_ANALYTICS_CUSTOMER_ROLE: "openbeatz_profile_writer",
      ...overrides
    },
    { asOf, dryRun }
  );

const suite = adminUrl === undefined ? describe.skip : describe;

suite("openbeatz analytics against PostgreSQL", () => {
  let admin: pg.Client;
  let tp: pg.Client;
  let ob: pg.Client;
  const seeded: Seeded = { events: new Map(), orderRecords: new Map() };

  const scalar = async (sql: string, tenant = TENANT): Promise<number> => {
    await ob.query("BEGIN");
    try {
      await ob.query("SET LOCAL ROLE openbeatz_analytics_job");
      await ob.query("SELECT set_config('app.tenant_key', $1, true)", [tenant]);
      const { rows } = await ob.query<{ n: string }>(sql);
      return Number(rows[0]?.n);
    } finally {
      await ob.query("ROLLBACK");
    }
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    for (const name of Object.values(DATABASES)) await admin.query(`CREATE DATABASE ${name}`);
    tp = new pg.Client({ connectionString: databaseUrl(DATABASES.tp) });
    ob = new pg.Client({ connectionString: databaseUrl(DATABASES.ob) });
    await Promise.all([tp.connect(), ob.connect()]);
    await applyMigrations(tp, "ticketpay-store");
    await applyMigrations(ob, "openbeatz-store");

    for (const tenant of [TENANT, OTHER_TENANT]) {
      await ob.query("BEGIN");
      await ob.query("SELECT set_config('app.tenant_key', $1, true)", [tenant]);
      await ob.query("SELECT openbeatz_analytics.seed_analytics_foundation($1)", [tenant]);
      await ob.query("COMMIT");
    }
    // Setup in replica mode: sub-references are not needed for the fixtures.
    await tp.query("SELECT set_config('app.tenant_key', $1, false)", [TENANT]);
    await ob.query("SELECT set_config('app.tenant_key', $1, false)", [TENANT]);
    await tp.query("SET session_replication_role = replica");
    await ob.query("SET session_replication_role = replica");
    await seedTicketpay(tp, ob, seeded);
    await seedOpenbeatz(ob, seeded);
    await seedIdentity(ob, seeded);
    await tp.query("SET session_replication_role = origin");
    await ob.query("SET session_replication_role = origin");
    await ob.query("RESET app.tenant_key");
  }, 120_000);

  afterAll(async () => {
    await Promise.all([tp?.end(), ob?.end()]);
    for (const name of Object.values(DATABASES))
      await admin?.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  }, 60_000);

  const setKpiStatus = async (status: "draft" | "approved"): Promise<void> => {
    await ob.query("BEGIN");
    await ob.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
    await ob.query(
      status === "approved"
        ? `UPDATE openbeatz_analytics.ob_kpi_calc_version SET status = 'approved', approved_by = 'test',
                  approved_at = now(), approval_evidence = 'synthetic test approval'
            WHERE calc_version_code = 'KPI-2026.1'`
        : `UPDATE openbeatz_analytics.ob_kpi_calc_version SET is_default = false, status = 'draft',
                  approved_by = NULL, approved_at = NULL, approval_evidence = NULL
            WHERE calc_version_code = 'KPI-2026.1'`
    );
    await ob.query("COMMIT");
  };

  const run = async (
    dryRun = false,
    overrides: Partial<Record<string, string>> = {},
    asOf: Date = AS_OF
  ) => {
    const pools = createAnalyticsPools(config(overrides, dryRun, asOf));
    try {
      return await runAnalytics(config(overrides, dryRun, asOf), pools);
    } finally {
      await closeAnalyticsPools(pools);
    }
  };

  const currentPartitions = (): Promise<number> =>
    scalar("SELECT count(*) AS n FROM openbeatz_analytics.ob_calc_partition_current");

  it("refuses a calculation version that is missing or not approved", async () => {
    await setKpiStatus("draft");
    await expect(run()).rejects.toBeInstanceOf(ValidationError);
    await expect(
      run(false, { OPENBEATZ_ANALYTICS_CALC_VERSION: "KPI-UNKNOWN" })
    ).rejects.toBeInstanceOf(ValidationError);
    await setKpiStatus("approved");
  });

  it("computes a dry run without writing", async () => {
    const result = await run(true);
    expect(result.status).toBe("dry_run");
    expect(result.calcRunRowId).toBeNull();
    expect(result.failedChecks).toEqual([]);
    expect(result.counts.ticketLines).toBe(PURCHASES.length);
    expect(result.counts.salesOrders).toBe(PURCHASES.length);
    expect(result.counts.customers).toBe(8);
    expect(await scalar("SELECT count(*) AS n FROM openbeatz_sync.ob_calc_run")).toBe(0);
  });

  let firstRun: string | null = null;

  it("publishes the first run gated and moves the current pointers", async () => {
    const result = await run();
    expect(result.failedChecks).toEqual([]);
    expect(result.status).toBe("published");
    expect(
      await scalar(
        `SELECT count(*) AS n FROM openbeatz_analytics.ob_quality_check_result
          WHERE check_code IN ('Q-13', 'Q-20') AND result = 'pass'`
      )
    ).toBe(2);
    firstRun = result.calcRunRowId;
    expect(await currentPartitions()).toBe(result.counts.partitions);
    expect(await scalar("SELECT count(*) AS n FROM openbeatz_analytics.ob_fact_ticket_line")).toBe(
      PURCHASES.length
    );
    expect(
      await scalar("SELECT count(*) AS n FROM openbeatz_analytics.ob_customer_kpi_snapshot")
    ).toBe(8);
    expect(
      await scalar("SELECT count(*) AS n FROM openbeatz_analytics.ob_quality_check_result")
    ).toBeGreaterThan(40);
    const sold = result.summaries.map((summary) => summary.ticketsSold);
    expect(sold.reduce((sum, count) => sum + count, 0)).toBe(PURCHASES.length - 1);
  });

  it("records an identical run as unchanged without new facts", async () => {
    const result = await run();
    expect(result.status).toBe("unchanged");
    expect(await scalar("SELECT count(*) AS n FROM openbeatz_analytics.ob_fact_ticket_line")).toBe(
      PURCHASES.length
    );
    expect(
      await scalar(
        "SELECT count(*) AS n FROM openbeatz_sync.ob_calc_run WHERE status = 'unchanged'"
      )
    ).toBe(1);
  });

  it("republishes on another day and leaves one published run", async () => {
    const result = await run(false, {}, new Date("2026-03-02T12:00:00Z"));
    expect(result.status).toBe("published");
    expect(result.calcRunRowId).not.toBe(firstRun);
    firstRun = result.calcRunRowId;
    expect(await currentPartitions()).toBe(result.counts.partitions);
    expect(
      await scalar(
        "SELECT count(*) AS n FROM openbeatz_sync.ob_calc_run WHERE status = 'published'"
      )
    ).toBe(1);
    expect(
      await scalar("SELECT count(*) AS n FROM openbeatz_analytics.v_customer_kpi_latest")
    ).toBe(8);
  });

  it("keeps the published result when a blocking gate fails", async () => {
    await tp.query("SELECT set_config('app.tenant_key', $1, false)", [TENANT]);
    await tp.query("SET session_replication_role = replica");
    const record = await insert(tp, "ticketpay_history.tp_source_record", {
      tenant_key: TENANT,
      resource: "shop_orders",
      source_id: "o-weird",
      source_hmac: hmac("shop_orders", "o-weird"),
      first_observed_at: "2025-01-01T00:00:00Z",
      last_observed_at: "2025-01-01T00:00:00Z"
    });
    await insert(tp, "ticketpay.tp_shop_order", {
      tenant_key: TENANT,
      source_record_row_id: record,
      source_id: "o-weird",
      last_revision_row_id: randomUUID(),
      event_source_id: "1025",
      status: "mystery",
      channel: "shop"
    });
    await tp.query("SET session_replication_role = origin");
    await ob.query("SELECT set_config('app.tenant_key', $1, false)", [TENANT]);
    await insert(ob, "openbeatz_link.ob_source_record", {
      tenant_key: TENANT,
      source_system: "ticketpay",
      source_resource: "ticketpay:shop_orders",
      source_record_hmac: hmac("shop_orders", "o-weird"),
      first_observed_at: "2025-01-01T00:00:00Z",
      last_observed_at: "2025-01-01T00:00:00Z"
    });
    await ob.query("RESET app.tenant_key");
    const before = await currentPartitions();
    const result = await run();
    expect(result.status).toBe("gates_failed");
    expect(result.failedChecks).toContain("Q-09");
    expect(await currentPartitions()).toBe(before);
    expect(
      await scalar(
        `SELECT count(*) AS n FROM openbeatz_analytics.ob_calc_partition_current WHERE calc_run_row_id = '${String(firstRun)}'`
      )
    ).toBe(before);
    expect(
      await scalar(
        "SELECT count(*) AS n FROM openbeatz_sync.ob_calc_run WHERE status = 'gates_failed'"
      )
    ).toBe(1);
  });

  it("isolates tenants on the TicketPAY side", async () => {
    await tp.query("BEGIN");
    try {
      await tp.query("SET LOCAL ROLE ticketpay_store_writer");
      await tp.query("SELECT set_config('app.tenant_key', $1, true)", [OTHER_TENANT]);
      const { rows } = await tp.query<{ n: string }>(
        "SELECT count(*) AS n FROM ticketpay.tp_shop_order"
      );
      expect(Number(rows[0]?.n)).toBe(0);
    } finally {
      await tp.query("ROLLBACK");
    }
  });

  it("isolates tenants", async () => {
    expect(
      await scalar(
        "SELECT count(*) AS n FROM openbeatz_analytics.ob_fact_ticket_line",
        OTHER_TENANT
      )
    ).toBe(0);
    expect(await scalar("SELECT count(*) AS n FROM openbeatz_sync.ob_calc_run", OTHER_TENANT)).toBe(
      0
    );
  });
});

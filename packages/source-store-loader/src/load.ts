import { createHash } from "node:crypto";

import {
  GET_MAX_PAGE_SIZE,
  type GetClient,
  type GetProject,
  type GetTransaction
} from "@openbeatz/get-client";
import type { Cursor } from "@openbeatz/integration-core";
import type { TicketpayApi } from "@openbeatz/ticketpay-client";
import type { Pool, PoolClient } from "pg";

import {
  getAccountingCategoryRow,
  getProjectRow,
  getTagAssignmentRow,
  getTaxRateRow,
  getTicketRow,
  getTransactionItemRow,
  getTransactionRow,
  getDerivedProductRow,
  getDerivedProductVariantRow,
  getDerivedSiteRow,
  getDerivedUnitRow
} from "./get-mapping.js";
import {
  getStoreLayout,
  resolveParent,
  ticketpayStoreLayout,
  upsertMirrorRow,
  type MirrorRow,
  type StoreLayout
} from "./mirror.js";
import { createPseudonymizer, type Pseudonymizer } from "./pseudonym.js";
import {
  ticketpayBarcodeHmac,
  ticketpayCampaignRow,
  ticketpayCancellationRow,
  ticketpayEventRow,
  ticketpayFeeRow,
  ticketpayOrderRow,
  ticketpayProductRow,
  ticketpayShopRow,
  ticketpayTicketRow,
  ticketpayTransactionRow,
  ticketpayVisitorSnapshotRow,
  ticketpayVoucherRow
} from "./ticketpay-mapping.js";
import { cents, decimal } from "./values.js";

export interface ResourceLoadResult {
  readonly store: "ticketpay" | "get";
  readonly resource: string;
  readonly table: string;
  /** Records read from the provider API. */
  readonly read: number;
  /** Rows written, in total and per mirror table (a GET transaction also writes its positions). */
  readonly written: number;
  readonly writtenByTable: Readonly<Record<string, number>>;
  /** Records the store rejected, with the database reason (no record data). */
  readonly rejected: number;
  readonly rejectionReasons: Readonly<Record<string, number>>;
  readonly seconds: number;
}

/** Provider-side facts collected while reading, compared with the store afterwards. */
export interface SourceFacts {
  ticketpayOrderAmountCents: number;
  ticketpayTicketBarcodeHmacs: Set<string>;
  getRealCredits: number;
  getTransactionItems: number;
}

export interface LoadContext {
  readonly tenantKey: string;
  readonly pseudonyms: Pseudonymizer;
  readonly batchSize: number;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((message: string) => void) | undefined;
}

interface StoreRun {
  readonly layout: StoreLayout;
  readonly pool: Pool;
  readonly runRowId: string;
}

const withTenant = async <T>(
  pool: Pool,
  tenantKey: string,
  work: (client: PoolClient) => Promise<T>
): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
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

const startRun = async (
  pool: Pool,
  layout: StoreLayout,
  tenantKey: string,
  resources: readonly string[],
  allowedProjects: readonly string[] = []
): Promise<StoreRun> =>
  withTenant(pool, tenantKey, async (client) => {
    const scopeHash = createHash("sha256")
      .update(JSON.stringify({ resources, allowedProjects }))
      .digest("hex");
    const scope =
      layout.name === "get"
        ? await client.query<{ row_id: string }>(
            `INSERT INTO ${layout.syncScopeTable}
               (tenant_key, discovery_mode, scope_hash, allowed_project_source_ids, restricted_fetch_verified,
                active_resources, discovered_at)
             VALUES ($1, 'configured_project_allowlist', $2, $3, true, $4, clock_timestamp())
             ON CONFLICT (tenant_key, scope_hash) DO UPDATE SET observed_at = clock_timestamp()
             RETURNING row_id`,
            [tenantKey, scopeHash, allowedProjects, resources]
          )
        : await client.query<{ row_id: string }>(
            `INSERT INTO ${layout.syncScopeTable} (tenant_key, scope_hash, active_resources, discovered_at)
             VALUES ($1, $2, $3, clock_timestamp())
             ON CONFLICT (tenant_key, scope_hash) DO UPDATE SET observed_at = clock_timestamp()
             RETURNING row_id`,
            [tenantKey, scopeHash, resources]
          );
    const run = await client.query<{ row_id: string }>(
      `INSERT INTO ${layout.syncRunTable} (tenant_key, scope_row_id, fence, status, started_at)
       VALUES ($1, $2, $3, 'running', clock_timestamp()) RETURNING row_id`,
      [tenantKey, scope.rows[0]?.row_id, Date.now()]
    );
    for (const resource of resources) {
      await client.query(
        `INSERT INTO ${layout.capabilityTable} (tenant_key, resource, import_enabled, contract_state, last_validated_at)
         VALUES ($1, $2, true, 'validated', clock_timestamp())
         ON CONFLICT (tenant_key, resource) DO UPDATE
           SET import_enabled = true, contract_state = 'validated', last_validated_at = clock_timestamp(),
               observed_at = clock_timestamp()`,
        [tenantKey, resource]
      );
    }
    return { layout, pool, runRowId: run.rows[0]?.row_id as string };
  });

const finishRun = async (
  run: StoreRun,
  tenantKey: string,
  status: "published" | "partial" | "failed",
  errorCode?: string
) =>
  withTenant(run.pool, tenantKey, (client) =>
    client.query(
      `UPDATE ${run.layout.syncRunTable}
          SET status = $3, finished_at = clock_timestamp(),
              published_at = CASE WHEN $3 = 'published' THEN clock_timestamp() ELSE NULL END,
              error_code = $4
        WHERE tenant_key = $1 AND row_id = $2`,
      [tenantKey, run.runRowId, status, errorCode ?? null]
    )
  );

/** Streams provider records into one mirror table in savepoint-protected batches. */
const loadResource = async <T>(
  run: StoreRun,
  context: LoadContext,
  resource: string,
  table: string,
  records: AsyncIterable<T>,
  project: (record: T) => MirrorRow | readonly MirrorRow[],
  observe?: (record: T) => void
): Promise<ResourceLoadResult> => {
  const started = Date.now();
  const reasons: Record<string, number> = {};
  let read = 0;
  let written = 0;
  let rejected = 0;
  const writtenByTable: Record<string, number> = {};
  let batch: MirrorRow[] = [];
  const flush = async (): Promise<void> => {
    if (batch.length === 0) return;
    const rows = batch;
    batch = [];
    await withTenant(run.pool, context.tenantKey, async (client) => {
      for (const row of rows) {
        await client.query("SAVEPOINT mirror_row");
        try {
          const target = row.target ?? { resource, table };
          await upsertMirrorRow(client, run.layout, target, context.tenantKey, run.runRowId, row);
          await client.query("RELEASE SAVEPOINT mirror_row");
          written += 1;
          writtenByTable[target.table] = (writtenByTable[target.table] ?? 0) + 1;
        } catch (error) {
          await client.query("ROLLBACK TO SAVEPOINT mirror_row");
          rejected += 1;
          // Only the constraint or error class is kept; never the record values.
          const reason =
            (error as { constraint?: string }).constraint ??
            (error as { code?: string }).code ??
            (error instanceof Error ? error.message.slice(0, 80) : "unknown");
          reasons[reason] = (reasons[reason] ?? 0) + 1;
        }
      }
    });
  };
  for await (const record of records) {
    if (context.signal?.aborted) throw new Error("Store load was aborted");
    read += 1;
    observe?.(record);
    let projected: MirrorRow | readonly MirrorRow[];
    try {
      projected = project(record);
    } catch (error) {
      rejected += 1;
      const reason = `projection: ${error instanceof Error ? error.message.slice(0, 60) : "unknown"}`;
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      continue;
    }
    const rows: readonly MirrorRow[] = isRowList(projected) ? projected : [projected];
    batch.push(...rows);
    if (batch.length >= context.batchSize) await flush();
  }
  await flush();
  const result: ResourceLoadResult = {
    store: run.layout.name,
    resource,
    table,
    read,
    written,
    writtenByTable,
    rejected,
    rejectionReasons: reasons,
    seconds: Math.round((Date.now() - started) / 1_000)
  };
  context.onProgress?.(
    `${run.layout.name}:${resource} gelesen ${read}, geschrieben ${written}, abgelehnt ${rejected} (${result.seconds} s)`
  );
  return result;
};

const isRowList = (value: MirrorRow | readonly MirrorRow[]): value is readonly MirrorRow[] =>
  Array.isArray(value);

const fromArray = <T>(values: readonly T[]): AsyncIterable<T> => ({
  [Symbol.asyncIterator]: () => {
    let index = 0;
    return {
      next: () =>
        Promise.resolve(
          index < values.length
            ? { value: values[index++] as T, done: false as const }
            : { value: undefined, done: true as const }
        )
    };
  }
});

export interface TicketpayLoadInput {
  readonly pool: Pool;
  readonly client: Pick<
    TicketpayApi,
    | "shops"
    | "events"
    | "products"
    | "campaigns"
    | "orders"
    | "tickets"
    | "transactions"
    | "fees"
    | "cancellations"
    | "vouchers"
    | "shopVisitors"
  >;
  readonly eventIds: readonly (string | number)[];
  /** Start of the windowed exports (default: two years before now). */
  readonly from?: Date | string;
}

const TICKETPAY_RESOURCES = [
  "shops",
  "events",
  "products",
  "campaigns",
  "shop_orders",
  "tickets",
  "transactions",
  "fees",
  "cancellations",
  "vouchers",
  "shop_visitors"
] as const;

export const loadTicketpayStore = async (
  input: TicketpayLoadInput,
  context: LoadContext,
  facts: SourceFacts
): Promise<ResourceLoadResult[]> => {
  const run = await startRun(
    input.pool,
    ticketpayStoreLayout,
    context.tenantKey,
    TICKETPAY_RESOURCES
  );
  const results: ResourceLoadResult[] = [];
  const p = context.pseudonyms;
  const request = context.signal === undefined ? {} : { signal: context.signal };
  const windows = {
    ...request,
    from: input.from ?? new Date(Date.now() - 2 * 365 * 24 * 3_600_000)
  };
  const observedOn = new Date().toISOString().slice(0, 10);
  try {
    results.push(
      await loadResource(
        run,
        context,
        "shops",
        "ticketpay.tp_shop",
        input.client.shops.iterate({ perPage: 100 }, request),
        (r) => ticketpayShopRow(r, p)
      ),
      await loadResource(
        run,
        context,
        "events",
        "ticketpay.tp_event",
        input.client.events.iterate({ perPage: 100 }, request),
        (r) => ticketpayEventRow(r, p)
      )
    );
    for (const eventId of input.eventIds) {
      const filter = { eventId };
      results.push(
        await loadResource(
          run,
          context,
          "products",
          "ticketpay.tp_product",
          input.client.products.iterateAll(filter, windows),
          (r) => ticketpayProductRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "campaigns",
          "ticketpay.tp_campaign",
          input.client.campaigns.iterateAll(filter, windows),
          (r) => ticketpayCampaignRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "shop_orders",
          "ticketpay.tp_shop_order",
          input.client.orders.iterateAll(filter, windows),
          (r) => ticketpayOrderRow(r, p),
          (r) => {
            facts.ticketpayOrderAmountCents += r.amount_cents ?? cents(r.amount) ?? 0;
          }
        ),
        await loadResource(
          run,
          context,
          "tickets",
          "ticketpay.tp_ticket",
          input.client.tickets.iterateAll(filter, windows),
          (r) => ticketpayTicketRow(r, p),
          (r) => {
            const barcode = ticketpayBarcodeHmac(r, p);
            if (barcode !== null) facts.ticketpayTicketBarcodeHmacs.add(barcode);
          }
        ),
        await loadResource(
          run,
          context,
          "transactions",
          "ticketpay.tp_transaction",
          input.client.transactions.iterateAll(filter, windows),
          (r) => ticketpayTransactionRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "fees",
          "ticketpay.tp_fee",
          input.client.fees.iterateAll(filter, windows),
          (r) => ticketpayFeeRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "cancellations",
          "ticketpay.tp_cancellation",
          input.client.cancellations.iterateAll(filter, windows),
          (r) => ticketpayCancellationRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "vouchers",
          "ticketpay.tp_voucher",
          input.client.vouchers.iterateAll(filter, windows),
          (r) => ticketpayVoucherRow(r, p)
        ),
        await loadResource(
          run,
          context,
          "shop_visitors",
          "ticketpay.tp_visitor_snapshot",
          input.client.shopVisitors.iterate({ eventId, perPage: 100 }, request),
          (r) => ticketpayVisitorSnapshotRow({ event_id: eventId, ...r }, p, observedOn)
        )
      );
    }
    await withTenant(input.pool, context.tenantKey, async (client) => {
      const t = context.tenantKey;
      const parents: readonly (readonly [string, string, string, string])[] = [
        ["ticketpay.tp_event", "shop_row_id", "shop_source_id", "ticketpay.tp_shop"],
        ...[
          "tp_product",
          "tp_shop_order",
          "tp_ticket",
          "tp_transaction",
          "tp_fee",
          "tp_voucher",
          "tp_visitor_snapshot"
        ].map(
          (table) =>
            [`ticketpay.${table}`, "shop_row_id", "shop_source_id", "ticketpay.tp_shop"] as const
        ),
        ...[
          "tp_product",
          "tp_campaign",
          "tp_shop_order",
          "tp_ticket",
          "tp_transaction",
          "tp_fee",
          "tp_cancellation",
          "tp_voucher",
          "tp_visitor_snapshot"
        ].map(
          (table) =>
            [`ticketpay.${table}`, "event_row_id", "event_source_id", "ticketpay.tp_event"] as const
        ),
        [
          "ticketpay.tp_shop_order",
          "parent_order_row_id",
          "parent_order_source_id",
          "ticketpay.tp_shop_order"
        ],
        ["ticketpay.tp_ticket", "order_row_id", "order_source_id", "ticketpay.tp_shop_order"],
        ["ticketpay.tp_ticket", "product_row_id", "product_source_id", "ticketpay.tp_product"],
        ["ticketpay.tp_transaction", "order_row_id", "order_source_id", "ticketpay.tp_shop_order"],
        ["ticketpay.tp_fee", "order_row_id", "order_source_id", "ticketpay.tp_shop_order"]
      ];
      for (const [child, rowColumn, sourceColumn, parent] of parents) {
        await resolveParent(client, t, child, rowColumn, sourceColumn, parent);
      }
    });
    await finishRun(
      run,
      context.tenantKey,
      results.some((r) => r.rejected > 0) ? "partial" : "published"
    );
    return results;
  } catch (error) {
    await finishRun(
      run,
      context.tenantKey,
      "failed",
      error instanceof Error ? error.name : "unknown"
    );
    throw error;
  }
};

export interface GetLoadInput {
  readonly pool: Pool;
  readonly client: Pick<GetClient, "projects">;
  readonly projectIds: readonly string[];
}

const GET_RESOURCES = [
  "projects",
  "accounting_categories",
  "tax_rates",
  "tickets",
  "tag_assignments",
  "transactions",
  "transaction_items",
  "units",
  "sites",
  "products",
  "product_variants"
] as const;

export const loadGetStore = async (
  input: GetLoadInput,
  context: LoadContext,
  facts: SourceFacts
): Promise<ResourceLoadResult[]> => {
  const run = await startRun(
    input.pool,
    getStoreLayout,
    context.tenantKey,
    GET_RESOURCES,
    input.projectIds
  );
  const results: ResourceLoadResult[] = [];
  const p = context.pseudonyms;
  // GET returns at most 5 000 records per page; the largest page also gets past bulk-imported blocks.
  const request = {
    limit: GET_MAX_PAGE_SIZE,
    ...(context.signal === undefined ? {} : { signal: context.signal })
  };
  try {
    const projects: GetProject[] = [];
    for await (const project of input.client.projects.iterate(request)) {
      if (input.projectIds.includes(project.id)) projects.push(project);
    }
    const missing = input.projectIds.filter((id) => !projects.some((project) => project.id === id));
    if (missing.length > 0)
      throw new Error(`GET projects not visible to the key: ${missing.join(", ")}`);
    results.push(
      await loadResource(run, context, "projects", "get.get_project", fromArray(projects), (r) =>
        getProjectRow(r, p)
      )
    );

    for (const projectId of input.projectIds) {
      const categories = await collectPages((cursor) =>
        input.client.projects.accountingCategories.list(projectId, {
          ...request,
          ...(cursor === undefined ? {} : { cursor })
        })
      );
      results.push(
        await loadResource(
          run,
          context,
          "accounting_categories",
          "get.get_accounting_category",
          fromArray(categories),
          (r) => getAccountingCategoryRow(r, p)
        )
      );
      const taxRates = await collectPages((cursor) =>
        input.client.projects.taxRates.list(projectId, {
          ...request,
          ...(cursor === undefined ? {} : { cursor })
        })
      );
      results.push(
        await loadResource(
          run,
          context,
          "tax_rates",
          "get.get_tax_rate",
          fromArray(taxRates),
          (r) => getTaxRateRow(r, p)
        )
      );
      await linkTaxRatesToProject(
        input.pool,
        context.tenantKey,
        projectId,
        taxRates.map((rate) => rate.id)
      );
      results.push(
        await loadResource(
          run,
          context,
          "tickets",
          "get.get_ticket",
          input.client.projects.tickets.iterate(projectId, request),
          (r) => getTicketRow(r, p, projectId)
        )
      );
      results.push(
        await loadResource(
          run,
          context,
          "tag_assignments",
          "get.get_tag_assignment",
          input.client.projects.tagAssignments.iterate(projectId, request),
          (r) => getTagAssignmentRow(r, p, projectId)
        )
      );

      // A transaction and its positions are written together so positions always find their parent.
      let items = 0;
      const transactions = await loadResource(
        run,
        context,
        "transactions",
        "get.get_transaction",
        input.client.projects.transactions.iterate(projectId, request),
        (r: GetTransaction) => [
          getTransactionRow(r, p, projectId),
          ...r.finances.map((item, ordinal) => ({
            ...getTransactionItemRow(item, ordinal, r, p),
            target: { resource: "transaction_items", table: "get.get_transaction_item" }
          }))
        ],
        (r) => {
          facts.getRealCredits += Number(decimal(r.realCreditsGross) ?? 0);
          items += r.finances.length;
        }
      );
      facts.getTransactionItems += items;
      results.push(transactions);
    }
    results.push(...(await deriveGetMasterData(run, context)));
    await resolveGetParents(input.pool, context.tenantKey);
    await finishRun(
      run,
      context.tenantKey,
      results.some((r) => r.rejected > 0) ? "partial" : "published"
    );
    return results;
  } catch (error) {
    await finishRun(
      run,
      context.tenantKey,
      "failed",
      error instanceof Error ? error.name : "unknown"
    );
    throw error;
  }
};

/** Records that a project's tax-rate endpoint returned these rates; one rate can serve many projects. */
const linkTaxRatesToProject = async (
  pool: Pool,
  tenantKey: string,
  projectId: string,
  taxRateIds: readonly string[]
): Promise<void> => {
  if (taxRateIds.length === 0) return;
  await withTenant(pool, tenantKey, (client) =>
    client.query(
      `INSERT INTO get.get_tax_rate_project
         (tenant_key, tax_rate_row_id, project_row_id, tax_rate_source_id, project_source_id)
       SELECT $1, r.row_id, p.row_id, r.source_id, p.source_id
         FROM get.get_tax_rate r JOIN get.get_project p ON p.tenant_key = $1 AND p.source_id = $2
        WHERE r.tenant_key = $1 AND r.source_id = ANY($3::text[])
       ON CONFLICT (tenant_key, tax_rate_row_id, project_row_id)
       DO UPDATE SET last_seen_at = clock_timestamp()`,
      [tenantKey, projectId, [...taxRateIds]]
    )
  );
};

/** Fills nullable parent row ids once parents and children are both in the GET store. */
const resolveGetParents = async (pool: Pool, tenantKey: string): Promise<void> =>
  withTenant(pool, tenantKey, async (client) => {
    const t = tenantKey;
    await resolveParent(
      client,
      t,
      "get.get_tag_assignment",
      "ticket_row_id",
      "ticket_source_id",
      "get.get_ticket"
    );
    await resolveParent(
      client,
      t,
      "get.get_transaction_item",
      "accounting_category_row_id",
      "accounting_category_source_id",
      "get.get_accounting_category"
    );
    await resolveParent(
      client,
      t,
      "get.get_transaction_item",
      "product_row_id",
      "product_source_id",
      "get.get_product"
    );
    await resolveParent(
      client,
      t,
      "get.get_transaction",
      "site_row_id",
      "site_source_id",
      "get.get_site"
    );
    await resolveParent(
      client,
      t,
      "get.get_transaction",
      "unit_row_id",
      "unit_source_id",
      "get.get_unit"
    );
    await resolveParent(
      client,
      t,
      "get.get_transaction_item",
      "product_variant_row_id",
      "product_variant_source_id",
      "get.get_product_variant"
    );
    await resolveParent(client, t, "get.get_site", "unit_row_id", "unit_source_id", "get.get_unit");
  });

interface DerivedQueryRow {
  readonly [column: string]: string | number | null;
}

const queryRows = async (
  run: StoreRun,
  tenantKey: string,
  sql: string
): Promise<DerivedQueryRow[]> =>
  withTenant(
    run.pool,
    tenantKey,
    async (client) => (await client.query<DerivedQueryRow>(sql, [tenantKey])).rows
  );

const str = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined ? null : String(value);

/** Skips ids the provider itself delivered; a derived row never overwrites a provider row. */
const notFromProvider = (table: string, idColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM ${table} m WHERE m.tenant_key = $1 AND m.source_id = ${idColumn} AND m.derivation = 'provider')`;

/**
 * Reconstructs GET units, sites, products and product variants from the
 * mirrored transactions and positions (latest observed name wins), because the
 * provider's master-data endpoints return nothing for this key.
 */
const deriveGetMasterData = async (
  run: StoreRun,
  context: LoadContext
): Promise<ResourceLoadResult[]> => {
  const t = context.tenantKey;
  const p = context.pseudonyms;
  const results: ResourceLoadResult[] = [];
  const units = await queryRows(
    run,
    t,
    `SELECT DISTINCT ON (tx.unit_source_id) tx.unit_source_id AS unit_id, tx.project_source_id AS project_id,
            tx.unit_name AS name
       FROM get.get_transaction tx
      WHERE tx.tenant_key = $1 AND tx.unit_source_id IS NOT NULL
        AND ${notFromProvider("get.get_unit", "tx.unit_source_id")}
      ORDER BY tx.unit_source_id, (tx.unit_name IS NULL), tx.transaction_at DESC NULLS LAST, tx.row_id DESC`
  );
  results.push(
    await loadResource(run, context, "units", "get.get_unit", fromArray(units), (r) =>
      getDerivedUnitRow(
        { unitId: String(r.unit_id), projectId: String(r.project_id), name: str(r.name) },
        p
      )
    )
  );
  const sites = await queryRows(
    run,
    t,
    `SELECT DISTINCT ON (tx.site_source_id) tx.site_source_id AS site_id, tx.project_source_id AS project_id,
            tx.unit_source_id AS unit_id, tx.site_name AS name
       FROM get.get_transaction tx
      WHERE tx.tenant_key = $1 AND tx.site_source_id IS NOT NULL
        AND ${notFromProvider("get.get_site", "tx.site_source_id")}
      ORDER BY tx.site_source_id, (tx.site_name IS NULL), tx.transaction_at DESC NULLS LAST, tx.row_id DESC`
  );
  results.push(
    await loadResource(run, context, "sites", "get.get_site", fromArray(sites), (r) =>
      getDerivedSiteRow(
        {
          siteId: String(r.site_id),
          projectId: String(r.project_id),
          unitId: str(r.unit_id),
          name: str(r.name)
        },
        p
      )
    )
  );
  const products = await queryRows(
    run,
    t,
    `SELECT DISTINCT ON (i.product_source_id) i.product_source_id AS product_id,
            tx.project_source_id AS project_id, i.name, i.product_key, i.product_ean AS ean, i.item_type
       FROM get.get_transaction_item i
       JOIN get.get_transaction tx ON tx.tenant_key = i.tenant_key AND tx.row_id = i.transaction_row_id
      WHERE i.tenant_key = $1 AND i.product_source_id IS NOT NULL
        AND ${notFromProvider("get.get_product", "i.product_source_id")}
      ORDER BY i.product_source_id, (i.name IS NULL), tx.transaction_at DESC NULLS LAST, i.row_id DESC`
  );
  results.push(
    await loadResource(run, context, "products", "get.get_product", fromArray(products), (r) =>
      getDerivedProductRow(
        {
          productId: String(r.product_id),
          projectId: String(r.project_id),
          name: str(r.name),
          productKey: str(r.product_key),
          ean: str(r.ean),
          itemType: String(r.item_type)
        },
        p
      )
    )
  );
  const variants = await queryRows(
    run,
    t,
    `SELECT v.*, (row_number() OVER (PARTITION BY v.product_id ORDER BY v.variant_id) - 1)::int AS ordinal
       FROM (SELECT DISTINCT ON (i.product_variant_source_id) i.product_variant_source_id AS variant_id,
                    i.product_source_id AS product_id, i.product_variant_key AS variant_key,
                    i.tax_rate::text AS tax_rate, i.accounting_category_name
               FROM get.get_transaction_item i
               JOIN get.get_transaction tx ON tx.tenant_key = i.tenant_key AND tx.row_id = i.transaction_row_id
              WHERE i.tenant_key = $1 AND i.product_variant_source_id IS NOT NULL
                AND i.product_source_id IS NOT NULL
                AND ${notFromProvider("get.get_product_variant", "i.product_variant_source_id")}
              ORDER BY i.product_variant_source_id, tx.transaction_at DESC NULLS LAST, i.row_id DESC) v`
  );
  results.push(
    await loadResource(
      run,
      context,
      "product_variants",
      "get.get_product_variant",
      fromArray(variants),
      (r) =>
        getDerivedProductVariantRow(
          {
            variantId: String(r.variant_id),
            productId: String(r.product_id),
            ordinal: Number(r.ordinal),
            variantKey: str(r.variant_key),
            taxRate: str(r.tax_rate),
            accountingCategoryName: str(r.accounting_category_name)
          },
          p
        )
    )
  );
  return results;
};

const GET_DERIVED_RESOURCES = ["units", "sites", "products", "product_variants"] as const;

/** Derives GET master data from what the store already holds, without reading the API. */
export const deriveGetStore = async (
  pool: Pool,
  context: LoadContext,
  projectIds: readonly string[]
): Promise<ResourceLoadResult[]> => {
  const run = await startRun(
    pool,
    getStoreLayout,
    context.tenantKey,
    GET_DERIVED_RESOURCES,
    projectIds
  );
  try {
    const results = await deriveGetMasterData(run, context);
    await resolveGetParents(pool, context.tenantKey);
    await finishRun(
      run,
      context.tenantKey,
      results.some((r) => r.rejected > 0) ? "partial" : "published"
    );
    return results;
  } catch (error) {
    await finishRun(
      run,
      context.tenantKey,
      "failed",
      error instanceof Error ? error.name : "unknown"
    );
    throw error;
  }
};

const collectPages = async <T>(
  read: (
    cursor: Cursor | undefined
  ) => Promise<{ readonly items: readonly T[]; readonly nextCursor?: Cursor | undefined }>
): Promise<T[]> => {
  const values: T[] = [];
  let cursor: Cursor | undefined;
  do {
    const page = await read(cursor);
    values.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return values;
};

export const createLoadContext = (
  tenantKey: string,
  hmacSecret: string,
  options: {
    readonly batchSize?: number;
    readonly signal?: AbortSignal;
    readonly onProgress?: (message: string) => void;
  } = {}
): LoadContext => ({
  tenantKey,
  pseudonyms: createPseudonymizer(tenantKey, hmacSecret),
  batchSize: options.batchSize ?? 500,
  signal: options.signal,
  onProgress: options.onProgress
});

export const emptySourceFacts = (): SourceFacts => ({
  ticketpayOrderAmountCents: 0,
  ticketpayTicketBarcodeHmacs: new Set(),
  getRealCredits: 0,
  getTransactionItems: 0
});

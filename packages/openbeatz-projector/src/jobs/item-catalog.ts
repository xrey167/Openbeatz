import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { seedReferenceCatalog } from "@openbeatz/openbeatz-store";
import type { PoolClient } from "pg";

import {
  ATTRIBUTE_EXTENSIONS,
  type AttributeValues,
  decomposeVariant,
  OB26_ARTICLES,
  OB26_PACKAGE_COMPONENTS,
  SYSTEM_ARTICLES
} from "../catalog/articles.js";
import { proposeGetTicketType, proposeTicketpayProduct } from "../catalog/names.js";
import { nameHash } from "../catalog/normalize.js";
import {
  OB26_EDITION,
  OB26_MAPPING_EVIDENCE,
  type Ob26ProductMapping,
  parseOb26Mapping,
  stageCountsByArticle
} from "../catalog/ob26-mapping.js";
import { OB26_REVIEW_CASES } from "../catalog/ob26-review.js";
import {
  ACCOUNTING_CATEGORY_CATEGORIES,
  ARTICLE_GROUP_CATEGORIES,
  DETERMINISTIC_RULES,
  FEE_TYPE_SIDES,
  feeCategory,
  ITEM_TYPE_CATEGORIES,
  matchFee,
  matchItemType,
  matchSystemKey,
  PLAN_EVIDENCE,
  reviewSystemKey,
  type RuleOutcome,
  VOUCHER_RULE
} from "../catalog/rules.js";
import {
  type ArticleCounts,
  type ArticleRows,
  ensureAttributeExtensions,
  ensureRules,
  LINKED_BY,
  loadCategories,
  type ReferenceOutcome,
  type ReviewInput,
  type ReviewMetrics,
  type RuleRow,
  upsertArticle,
  writeReference,
  writeReviews
} from "../catalog/writer.js";
import { type JobContext, readSource, writeOpenbeatz } from "../context.js";
import { chunks } from "../db.js";
import { PROJECTOR_MAPPING_VERSION } from "../fence.js";
import { positionKeySourceId, sourceDomain } from "../source-specs.js";

export interface ItemCatalogResult {
  referenceCatalog: { inserted: number; updated: number };
  attributeExtensions: number;
  articles: ArticleCounts;
  packageComponents: number;
  rules: { inserted: number; approved: number; draft: number };
  categoryPresets: number;
  ob26: {
    mappedProducts: number;
    references: Record<ReferenceOutcome["status"], number>;
    sourceLinks: number;
    salesPrices: number;
    pricePhases: number;
    missingProducts: number;
  };
  deterministic: {
    references: Record<ReferenceOutcome["status"], number>;
    active: number;
    proposed: number;
    positionKeyLinks: number;
  };
  review: { inserted: number; refreshed: number; accepted: number };
}

const emptyOutcomes = (): Record<ReferenceOutcome["status"], number> => ({
  inserted: 0,
  existing: 0,
  upgraded: 0,
  conflict: 0
});

interface TicketpayProduct {
  readonly source_id: string;
  readonly event_source_id: string | null;
  readonly name_de: string | null;
  readonly product_type: string | null;
  readonly article_group_id: string | null;
  readonly amount_cents: string | null;
  readonly pos_amount_cents: string | null;
  readonly customer_fees_cents: string | null;
  readonly sales_start: Date | null;
  readonly sales_end: Date | null;
  readonly valid_from: Date | null;
  readonly valid_until: Date | null;
  readonly tickets: string;
  readonly ticket_amount_cents: string | null;
}

const cents = (value: string | null): number | null => (value === null ? null : Number(value));

/** Resolves canonical events: TicketPAY event id and GET project id → `ob_event`. */
const loadEditionMaps = async (context: JobContext, client: PoolClient) => {
  const tenantKey = context.config.tenantKey;
  const tp = await client.query<{ reference_no: string; event_row_id: string }>(
    `SELECT reference_no, event_row_id FROM openbeatz_link.ob_event_reference
      WHERE tenant_key = $1 AND reference_system = 'ticketpay_event' AND link_status = 'active'`,
    [tenantKey]
  );
  const editions = await client.query<{ edition_code: string; row_id: string; event_kind: string }>(
    `SELECT edition_code, row_id, event_kind FROM openbeatz.ob_event
      WHERE tenant_key = $1 AND edition_code IS NOT NULL`,
    [tenantKey]
  );
  const projects = await client.query<{ source_record_hmac: string; event_row_id: string }>(
    `SELECT record.source_record_hmac, link.event_row_id
       FROM openbeatz_link.ob_event_source_link AS link
       JOIN openbeatz_link.ob_source_record AS record
         ON record.tenant_key = link.tenant_key AND record.row_id = link.source_record_row_id
      WHERE link.tenant_key = $1 AND link.link_status = 'active' AND record.source_resource = 'get:projects'`,
    [tenantKey]
  );
  const projectEvents = new Map(
    projects.rows.map((row) => [row.source_record_hmac, row.event_row_id])
  );
  const kinds = new Map(editions.rows.map((row) => [row.row_id, row.event_kind]));
  return {
    byTicketpayEvent: new Map(tp.rows.map((row) => [row.reference_no, row.event_row_id])),
    byEdition: new Map(editions.rows.map((row) => [row.edition_code, row.row_id])),
    kindOf: (eventRowId: string) => kinds.get(eventRowId),
    byProject: (projectSourceId: string) =>
      projectEvents.get(context.pseudonyms.hmac(sourceDomain("get", "projects"), projectSourceId))
  };
};

const recordRowIds = async (
  client: PoolClient,
  tenantKey: string,
  resource: string,
  hmacs: readonly string[]
): Promise<Map<string, string>> => {
  const rows = new Map<string, string>();
  for (const batch of chunks([...new Set(hmacs)], 10_000)) {
    const result = await client.query<{ source_record_hmac: string; row_id: string }>(
      `SELECT source_record_hmac, row_id FROM openbeatz_link.ob_source_record
        WHERE tenant_key = $1 AND source_system = split_part($2, ':', 1) AND source_resource = $2
          AND source_record_hmac = ANY ($3::text[])`,
      [tenantKey, resource, batch]
    );
    for (const row of result.rows) rows.set(row.source_record_hmac, row.row_id);
  }
  return rows;
};

/**
 * Job 4 `item_catalog` (T-33): reference catalogs, the checked OB26 articles
 * with references, source links, prices and price phases, the system
 * articles with their deterministic rules, category presets and the review
 * list for everything that is only proposed (other editions, GET).
 */
export const runItemCatalog = async (context: JobContext): Promise<ItemCatalogResult> => {
  const tenantKey = context.config.tenantKey;
  const mappings = parseOb26Mapping(
    await readFile(resolve(context.config.articleMappingPath), "utf8")
  );
  const result: ItemCatalogResult = {
    referenceCatalog: { inserted: 0, updated: 0 },
    attributeExtensions: 0,
    articles: { items: 0, variants: 0, variantAttributes: 0 },
    packageComponents: 0,
    rules: { inserted: 0, approved: 0, draft: 0 },
    categoryPresets: 0,
    ob26: {
      mappedProducts: mappings.length,
      references: emptyOutcomes(),
      sourceLinks: 0,
      salesPrices: 0,
      pricePhases: 0,
      missingProducts: 0
    },
    deterministic: { references: emptyOutcomes(), active: 0, proposed: 0, positionKeyLinks: 0 },
    review: { inserted: 0, refreshed: 0, accepted: 0 }
  };
  const reviews: ReviewInput[] = [];

  // ─── Source facts (read once, aggregated; no personal data) ───────────────
  const tp = await readSource(context, "ticketpay", async (client) => {
    const products = await client.query<TicketpayProduct>(
      `SELECT product.source_id, product.event_source_id, product.name_de, product.product_type,
         product.article_group ->> 'id' AS article_group_id,
         product.amount_cents::text, product.pos_amount_cents::text, product.customer_fees_cents::text,
         product.sales_start, product.sales_end, product.valid_from, product.valid_until,
         COALESCE(stats.tickets, 0)::text AS tickets, stats.amount::text AS ticket_amount_cents
       FROM ticketpay.tp_product AS product
       LEFT JOIN (
         SELECT product_source_id, COUNT(*) AS tickets, SUM(price_cents) AS amount
         FROM ticketpay.tp_ticket WHERE tenant_key = $1 GROUP BY product_source_id
       ) AS stats ON stats.product_source_id = product.source_id
       WHERE product.tenant_key = $1`,
      [tenantKey]
    );
    const fees = await client.query<{
      fee_type: string;
      side: "provider" | "customer";
      fee_name: string | null;
      count: string;
      amount: string;
    }>(
      `SELECT fee_type, CASE WHEN amount_cents > 0 THEN 'provider' ELSE 'customer' END AS side,
         fee_name, COUNT(*)::text AS count, COALESCE(SUM(ABS(amount_cents)), 0)::text AS amount
       FROM ticketpay.tp_fee
       WHERE tenant_key = $1 AND fee_type IS NOT NULL AND fee_type ~ '^[a-z][a-z0-9_]{0,63}$'
       GROUP BY 1, 2, 3`,
      [tenantKey]
    );
    const vouchers = await client.query<{
      event_source_id: string | null;
      status: string | null;
      count: string;
      balance: string;
    }>(
      `SELECT event_source_id, status, COUNT(*)::text AS count, COALESCE(SUM(balance_cents), 0)::text AS balance
       FROM ticketpay.tp_voucher WHERE tenant_key = $1 GROUP BY 1, 2`,
      [tenantKey]
    );
    return { products: products.rows, fees: fees.rows, vouchers: vouchers.rows };
  });
  const get = await readSource(context, "get", async (client) => {
    const keys = await client.query<{
      project_source_id: string;
      product_key: string;
      product_variant_key: string | null;
      count: string;
      credits: string;
    }>(
      `SELECT tx.project_source_id, item.product_key, NULLIF(item.product_variant_key, '') AS product_variant_key,
         COUNT(*)::text AS count, COALESCE(SUM(item.item_total_credits_gross), 0)::text AS credits
       FROM get.get_transaction_item AS item
       JOIN get.get_transaction AS tx ON tx.tenant_key = item.tenant_key AND tx.source_id = item.transaction_source_id
       WHERE item.tenant_key = $1 AND NULLIF(item.product_key, '') IS NOT NULL
         AND (item.product_source_id IS NULL OR item.item_type = 'TopupProduct')
       GROUP BY 1, 2, 3`,
      [tenantKey]
    );
    const itemTypes = await client.query<{ item_type: string; count: string; credits: string }>(
      `SELECT item_type, COUNT(*)::text AS count, COALESCE(SUM(item_total_credits_gross), 0)::text AS credits
       FROM get.get_transaction_item WHERE tenant_key = $1 AND item_type IS NOT NULL GROUP BY 1`,
      [tenantKey]
    );
    const products = await client.query<{
      product_source_id: string;
      project_source_id: string | null;
      name: string | null;
      has_master: boolean;
      category_key: string | null;
      count: string;
      credits: string;
    }>(
      `WITH stats AS (
         SELECT item.product_source_id, MIN(tx.project_source_id) AS project_source_id,
           mode() WITHIN GROUP (ORDER BY category.category_key) AS category_key,
           COUNT(*) AS count, COALESCE(SUM(item.item_total_credits_gross), 0) AS credits
         FROM get.get_transaction_item AS item
         JOIN get.get_transaction AS tx ON tx.tenant_key = item.tenant_key AND tx.source_id = item.transaction_source_id
         LEFT JOIN get.get_accounting_category AS category
           ON category.tenant_key = item.tenant_key AND category.source_id = item.accounting_category_source_id
         WHERE item.tenant_key = $1 AND item.product_source_id IS NOT NULL AND item.item_type = 'SellProduct'
         GROUP BY item.product_source_id
       )
       SELECT stats.product_source_id, COALESCE(product.project_source_id, stats.project_source_id) AS project_source_id,
         product.name, product.row_id IS NOT NULL AS has_master, stats.category_key,
         stats.count::text, stats.credits::text
       FROM stats
       LEFT JOIN get.get_product AS product ON product.tenant_key = $1 AND product.source_id = stats.product_source_id`,
      [tenantKey]
    );
    const ticketTypes = await client.query<{
      project_source_id: string;
      ticket_type_name: string | null;
      count: string;
    }>(
      `SELECT project_source_id, ticket_type_name, COUNT(*)::text AS count
       FROM get.get_ticket
       WHERE tenant_key = $1 AND NOT COALESCE(source_name ~ '^[A-Za-z]+Api_[0-9]+$', false)
       GROUP BY 1, 2`,
      [tenantKey]
    );
    return {
      keys: keys.rows,
      itemTypes: itemTypes.rows,
      products: products.rows,
      ticketTypes: ticketTypes.rows
    };
  });

  // ─── Catalog: reference data, articles, rules, category presets ───────────
  const catalog = await writeOpenbeatz(context, async (client) => {
    const seeded = await seedReferenceCatalog(client, tenantKey);
    for (const table of Object.values(seeded)) {
      result.referenceCatalog.inserted += table.inserted;
      result.referenceCatalog.updated += table.updated;
    }
    result.attributeExtensions = await ensureAttributeExtensions(
      client,
      tenantKey,
      ATTRIBUTE_EXTENSIONS
    );
    const categories = await loadCategories(client, tenantKey);
    const editions = await loadEditionMaps(context, client);
    const ob26 = editions.byEdition.get(OB26_EDITION) ?? null;

    const articles = new Map<string, ArticleRows>();
    const ob26Variants = new Map<string, Map<string, AttributeValues>>();
    for (const mapping of mappings) {
      const values = decomposeVariant(mapping.article, mapping.variant);
      if (values === null)
        throw new Error(
          `Variant ${mapping.article}/${mapping.variant} has no attribute decomposition`
        );
      const variants = ob26Variants.get(mapping.article) ?? new Map<string, AttributeValues>();
      variants.set(mapping.variant, values);
      ob26Variants.set(mapping.article, variants);
    }
    for (const article of OB26_ARTICLES) {
      if (article.editionCode !== undefined && ob26 === null) continue;
      articles.set(
        article.code,
        await upsertArticle(
          client,
          tenantKey,
          article,
          ob26Variants.get(article.code) ?? new Map(),
          categories,
          article.editionCode === undefined ? null : ob26,
          result.articles
        )
      );
    }
    for (const article of SYSTEM_ARTICLES)
      articles.set(
        article.code,
        await upsertArticle(
          client,
          tenantKey,
          article,
          new Map(Object.entries(article.variants ?? {})),
          categories,
          null,
          result.articles
        )
      );
    for (const component of OB26_PACKAGE_COMPONENTS) {
      const pack = articles.get(component.packageCode);
      const part = articles.get(component.componentCode);
      const variant = part?.variants.get(component.variantCode);
      if (pack === undefined || part === undefined || variant === undefined || ob26 === null)
        continue;
      const written = await client.query(
        `INSERT INTO openbeatz.ob_item_package_component
           (tenant_key, package_item_row_id, component_item_row_id, component_variant_row_id, quantity,
            allocation_basis, event_row_id, mapping_version)
         VALUES ($1, $2, $3, $4, 1, 'standalone_price', $5, $6)
         ON CONFLICT (tenant_key, package_item_row_id, component_item_row_id, component_variant_row_id, event_row_id)
         DO NOTHING`,
        [tenantKey, pack.itemRowId, part.itemRowId, variant, ob26, PROJECTOR_MAPPING_VERSION]
      );
      result.packageComponents += written.rowCount ?? 0;
    }

    const itemRowIds = new Map([...articles].map(([code, rows]) => [code, rows.itemRowId]));
    const ensured = await ensureRules(client, tenantKey, DETERMINISTIC_RULES, itemRowIds);
    result.rules.inserted = ensured.inserted;
    for (const rule of ensured.rules.values()) {
      if (rule.approved) result.rules.approved += 1;
      else result.rules.draft += 1;
    }

    // Category presets (50038): only defaults for new articles, never an item link.
    const presets: [string, string, string, string | null, string | null, string | null, string][] =
      [
        ...ARTICLE_GROUP_CATEGORIES.map(
          (group) =>
            [
              "ticketpay",
              "tp_article_group",
              group.groupId,
              null,
              group.category,
              group.issueType ?? null,
              `${PLAN_EVIDENCE}#4.3`
            ] as [string, string, string, string | null, string | null, string | null, string]
        ),
        ...FEE_TYPE_SIDES.map(
          ([feeType, side]) =>
            [
              "ticketpay",
              "tp_fee_type",
              feeType,
              side,
              feeCategory(feeType, side),
              null,
              `${PLAN_EVIDENCE}#4.4`
            ] as [string, string, string, string | null, string | null, string | null, string]
        ),
        ...Object.entries(ACCOUNTING_CATEGORY_CATEGORIES).map(
          ([key, category]) =>
            [
              "get",
              "get_accounting_category",
              key,
              null,
              category,
              null,
              `${PLAN_EVIDENCE}#4.6`
            ] as [string, string, string, string | null, string | null, string | null, string]
        ),
        ...Object.entries(ITEM_TYPE_CATEGORIES).map(
          ([itemType, category]) =>
            ["get", "get_item_type", itemType, null, category, null, `${PLAN_EVIDENCE}#4.6`] as [
              string,
              string,
              string,
              string | null,
              string | null,
              string | null,
              string
            ]
        )
      ];
    for (const [system, kind, key, qualifier, categoryCode, issueType, evidence] of presets) {
      const category = categoryCode === null ? undefined : categories.get(categoryCode);
      if (category === undefined && issueType === null) continue;
      const written = await client.query(
        `INSERT INTO openbeatz_link.ob_source_category_map
           (tenant_key, source_system_code, source_kind, source_key, source_qualifier, item_category_row_id,
            revenue_class, issue_type_code, link_method, evidence_reference, status, mapping_version)
         SELECT $1, $2, $3, $4, $5, $6,
           (SELECT revenue_class FROM openbeatz.ob_item_category WHERE tenant_key = $1 AND row_id = $6),
           $7, 'manual_verified', $8, 'active', $9
         WHERE NOT EXISTS (
           SELECT 1 FROM openbeatz_link.ob_source_category_map
           WHERE tenant_key = $1 AND source_system_code = $2 AND source_kind = $3 AND source_key = $4
             AND source_qualifier IS NOT DISTINCT FROM $5 AND status IN ('proposed', 'active')
         )`,
        [
          tenantKey,
          system,
          kind,
          key,
          qualifier,
          category?.rowId ?? null,
          issueType,
          evidence,
          PROJECTOR_MAPPING_VERSION
        ]
      );
      result.categoryPresets += written.rowCount ?? 0;
    }
    return { articles, rules: ensured.rules, editions, ob26 };
  });
  const { articles, rules, editions, ob26 } = catalog;
  const itemOf = (code: string) => articles.get(code);

  // ─── OB26: checked TicketPAY mapping (manual_verified, plan §4.2) ─────────
  const productsById = new Map(tp.products.map((product) => [product.source_id, product]));
  const mapped = new Set(mappings.map((mapping) => mapping.sourceId));
  if (ob26 !== null)
    await writeOpenbeatz(context, async (client) => {
      const productDomain = sourceDomain("ticketpay", "products");
      const records = await recordRowIds(
        client,
        tenantKey,
        "ticketpay:products",
        mappings.map((mapping) => context.pseudonyms.hmac(productDomain, mapping.sourceId))
      );
      const stageCounts = stageCountsByArticle(mappings);
      const phaseWindows = new Map<
        string,
        { first: Date | null; last: Date | null; boxOffice: boolean; no: number; count: number }
      >();
      const phaseKey = (mapping: Ob26ProductMapping): string | null => {
        if (mapping.priceStage === null) return null;
        if (mapping.priceStage === "TK") {
          const count = stageCounts.get(`${mapping.article}|${mapping.variant}`);
          return count === undefined
            ? null
            : `PS${String(count).padStart(2, "0")}|${count + 1}|${count}`;
        }
        return `PS${String(mapping.priceStage.count).padStart(2, "0")}|${mapping.priceStage.no}|${mapping.priceStage.count}`;
      };
      for (const mapping of mappings) {
        const key = phaseKey(mapping);
        const product = productsById.get(mapping.sourceId);
        if (key === null) continue;
        const [, no, count] = key.split("|");
        const window = phaseWindows.get(key) ?? {
          first: null,
          last: null,
          boxOffice: mapping.priceStage === "TK",
          no: Number(no),
          count: Number(count)
        };
        const start = product?.sales_start ?? null;
        const end = product?.sales_end ?? null;
        if (start !== null && (window.first === null || start < window.first)) window.first = start;
        if (end !== null && (window.last === null || end > window.last)) window.last = end;
        phaseWindows.set(key, window);
      }
      const phaseRows = new Map<string, string>();
      for (const [key, window] of phaseWindows) {
        const schema = key.split("|")[0] as string;
        const last =
          window.first !== null && window.last !== null && window.last < window.first
            ? window.first
            : window.last;
        const phase = await client.query<{ row_id: string; inserted: boolean }>(
          `INSERT INTO openbeatz.ob_price_phase
             (tenant_key, event_row_id, schema_code, phase_no, phase_count, is_box_office, relative_position,
              phase_class, first_sales_start, last_sales_end, mapping_version)
           VALUES ($1, $2, $3, $4, $5, $6, 0, 'MITTE', $7, $8, $9)
           ON CONFLICT (tenant_key, event_row_id, schema_code, phase_no) DO UPDATE
             SET first_sales_start = EXCLUDED.first_sales_start, last_sales_end = EXCLUDED.last_sales_end
             WHERE (ob_price_phase.first_sales_start, ob_price_phase.last_sales_end)
               IS DISTINCT FROM (EXCLUDED.first_sales_start, EXCLUDED.last_sales_end)
           RETURNING row_id, (xmax = 0) AS inserted`,
          [
            tenantKey,
            ob26,
            schema,
            window.no,
            window.count,
            window.boxOffice,
            window.first,
            last,
            PROJECTOR_MAPPING_VERSION
          ]
        );
        let rowId = phase.rows[0]?.row_id;
        if (phase.rows[0]?.inserted === true) result.ob26.pricePhases += 1;
        if (rowId === undefined) {
          const existing = await client.query<{ row_id: string }>(
            `SELECT row_id FROM openbeatz.ob_price_phase
              WHERE tenant_key = $1 AND event_row_id = $2 AND schema_code = $3 AND phase_no = $4`,
            [tenantKey, ob26, schema, window.no]
          );
          rowId = existing.rows[0]?.row_id;
        }
        if (rowId !== undefined) phaseRows.set(key, rowId);
      }

      for (const mapping of mappings) {
        const product = productsById.get(mapping.sourceId);
        const recordRowId = records.get(context.pseudonyms.hmac(productDomain, mapping.sourceId));
        const article = itemOf(mapping.article);
        const variantRowId = article?.variants.get(mapping.variant);
        if (
          product === undefined ||
          recordRowId === undefined ||
          article === undefined ||
          variantRowId === undefined
        ) {
          result.ob26.missingProducts += 1;
          reviews.push({
            system: "ticketpay",
            type: "tp_product",
            no: mapping.sourceId,
            qualifier: mapping.qualifier,
            eventRowId: ob26,
            label: mapping.ticketpayName,
            metrics: {},
            amountCents: null,
            credits: null,
            proposedItemRowId: article?.itemRowId ?? null,
            proposedVariant: mapping.variant,
            proposedIssueType: mapping.issueType,
            proposedCategory: mapping.category,
            ruleRowId: null,
            reason: "missing_master",
            role: "TICKETING"
          });
          continue;
        }
        const name = product.name_de ?? mapping.ticketpayName;
        const reference = await writeReference(client, tenantKey, {
          system: "ticketpay",
          type: "tp_product",
          no: mapping.sourceId,
          qualifier: mapping.qualifier,
          eventRowId: ob26,
          itemRowId: article.itemRowId,
          variantRowId,
          sourceRecordRowId: recordRowId,
          issueType: mapping.issueType,
          nameSnapshot: name,
          nameHash: nameHash(name),
          method: { kind: "manual", evidence: OB26_MAPPING_EVIDENCE },
          validFrom: product.sales_start
        });
        result.ob26.references[reference.status] += 1;
        if (reference.rowId === null || !reference.active || reference.status === "conflict")
          continue;
        const link = await client.query(
          `INSERT INTO openbeatz_link.ob_item_source_link
             (tenant_key, item_row_id, item_variant_row_id, item_reference_row_id, source_record_row_id,
              link_method, link_status, evidence_reference, linked_by, linked_at, mapping_version)
           SELECT $1, $2, $3, $4, $5, 'manual_verified', 'active', $6, $7, clock_timestamp(), $8
           WHERE NOT EXISTS (
             SELECT 1 FROM openbeatz_link.ob_item_source_link
             WHERE tenant_key = $1 AND source_record_row_id = $5 AND link_status = 'active'
           )
           ON CONFLICT (tenant_key, item_row_id, source_record_row_id) DO NOTHING`,
          [
            tenantKey,
            article.itemRowId,
            variantRowId,
            reference.rowId,
            recordRowId,
            OB26_MAPPING_EVIDENCE,
            LINKED_BY,
            PROJECTOR_MAPPING_VERSION
          ]
        );
        result.ob26.sourceLinks += link.rowCount ?? 0;

        const key = phaseKey(mapping);
        const stage = mapping.priceStage;
        const prices: { channel: string; unit: number | null; pos: number | null }[] = [
          {
            channel: mapping.channel,
            unit: cents(product.amount_cents),
            pos: cents(product.pos_amount_cents)
          }
        ];
        const pos = cents(product.pos_amount_cents);
        if (mapping.channel !== "box_office" && pos !== null && pos !== cents(product.amount_cents))
          prices.push({ channel: "box_office", unit: pos, pos });
        for (const price of prices) {
          const written = await client.query(
            `INSERT INTO openbeatz.ob_item_sales_price
               (tenant_key, item_row_id, item_variant_row_id, event_row_id, sales_channel, issue_type_code,
                price_phase_row_id, price_stage_no, price_stage_count, price_stage_label_source,
                unit_price_gross_cents, pos_price_gross_cents, customer_fee_gross_cents, currency_key,
                sales_start, sales_end, valid_from, valid_until, item_reference_row_id, mapping_version)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'EUR', $14, $15, $16, $17, $18, $19)
             ON CONFLICT (tenant_key, item_reference_row_id, sales_channel) DO UPDATE
               SET unit_price_gross_cents = EXCLUDED.unit_price_gross_cents,
                   pos_price_gross_cents = EXCLUDED.pos_price_gross_cents,
                   customer_fee_gross_cents = EXCLUDED.customer_fee_gross_cents,
                   sales_start = EXCLUDED.sales_start, sales_end = EXCLUDED.sales_end,
                   valid_from = EXCLUDED.valid_from, valid_until = EXCLUDED.valid_until
               WHERE (ob_item_sales_price.unit_price_gross_cents, ob_item_sales_price.pos_price_gross_cents,
                      ob_item_sales_price.customer_fee_gross_cents, ob_item_sales_price.sales_start,
                      ob_item_sales_price.sales_end, ob_item_sales_price.valid_from, ob_item_sales_price.valid_until)
                 IS DISTINCT FROM (EXCLUDED.unit_price_gross_cents, EXCLUDED.pos_price_gross_cents,
                      EXCLUDED.customer_fee_gross_cents, EXCLUDED.sales_start, EXCLUDED.sales_end,
                      EXCLUDED.valid_from, EXCLUDED.valid_until)
             RETURNING (xmax = 0) AS inserted`,
            [
              tenantKey,
              article.itemRowId,
              variantRowId,
              ob26,
              price.channel,
              mapping.issueType,
              key === null ? null : (phaseRows.get(key) ?? null),
              stage !== null && stage !== "TK" ? stage.no : null,
              stage !== null && stage !== "TK" ? stage.count : null,
              name.slice(0, 200),
              price.unit === null ? null : Math.max(0, price.unit),
              price.pos === null ? null : Math.max(0, price.pos),
              cents(product.customer_fees_cents) === null
                ? null
                : Math.max(0, Number(product.customer_fees_cents)),
              product.sales_start,
              product.sales_end !== null &&
              product.sales_start !== null &&
              product.sales_end < product.sales_start
                ? product.sales_start
                : product.sales_end,
              product.valid_from,
              product.valid_until !== null &&
              product.valid_from !== null &&
              product.valid_until < product.valid_from
                ? product.valid_from
                : product.valid_until,
              reference.rowId,
              PROJECTOR_MAPPING_VERSION
            ]
          );
          result.ob26.salesPrices += written.rowCount ?? 0;
        }
      }
      for (const entry of OB26_REVIEW_CASES) {
        const mapping = mappings.find((candidate) => candidate.sourceId === entry.sourceId);
        const product = productsById.get(entry.sourceId);
        if (mapping === undefined) continue;
        reviews.push({
          system: "ticketpay",
          type: "tp_product",
          no: entry.sourceId,
          qualifier: mapping.qualifier,
          eventRowId: ob26,
          label: product?.name_de ?? mapping.ticketpayName,
          metrics: { line_count: Number(product?.tickets ?? 0) },
          amountCents: cents(product?.ticket_amount_cents ?? null),
          credits: null,
          proposedItemRowId: itemOf(mapping.article)?.itemRowId ?? null,
          proposedVariant: mapping.variant,
          proposedIssueType: mapping.issueType,
          proposedCategory: mapping.category,
          ruleRowId: null,
          reason: entry.reason,
          role: entry.role
        });
      }
    });

  // ─── TicketPAY products outside the checked mapping: proposals only ───────
  const groupCategory = new Map(ARTICLE_GROUP_CATEGORIES.map((group) => [group.groupId, group]));
  for (const product of tp.products) {
    if (mapped.has(product.source_id)) continue;
    const eventRowId =
      product.event_source_id === null
        ? undefined
        : editions.byTicketpayEvent.get(product.event_source_id);
    const proposal = proposeTicketpayProduct(product.name_de ?? "", product.product_type);
    const article = proposal === null ? undefined : itemOf(proposal.item);
    const preset =
      product.article_group_id === null ? undefined : groupCategory.get(product.article_group_id);
    const category =
      proposal === null
        ? (preset?.category ?? null)
        : (OB26_ARTICLES.find((entry) => entry.code === proposal.item)?.category ?? null);
    const isTest = eventRowId !== undefined && editions.kindOf(eventRowId) === "test";
    if (isTest) continue; // test products never become articles
    reviews.push({
      system: "ticketpay",
      type: "tp_product",
      no: product.source_id,
      qualifier: proposal?.qualifier ?? null,
      eventRowId: eventRowId ?? null,
      label: product.name_de,
      metrics: { line_count: Number(product.tickets) },
      amountCents: cents(product.ticket_amount_cents),
      credits: null,
      proposedItemRowId: article?.itemRowId ?? null,
      proposedVariant: proposal?.variant ?? null,
      proposedIssueType: proposal?.issueType ?? preset?.issueType ?? null,
      proposedCategory: category,
      ruleRowId: null,
      reason:
        eventRowId === undefined
          ? "missing_event"
          : proposal === null
            ? "no_rule"
            : eventRowId === ob26
              ? "new_source_key"
              : "new_edition",
      role: "TICKETING"
    });
  }

  // ─── Deterministic keys: fees, vouchers, GET keys and position types ──────
  const recordOutcome = (outcome: ReferenceOutcome) => {
    result.deterministic.references[outcome.status] += 1;
    if (outcome.active) result.deterministic.active += 1;
    else result.deterministic.proposed += 1;
  };
  const applyRule = async (
    client: PoolClient,
    input: {
      readonly system: "ticketpay" | "get";
      readonly type: "tp_fee_type" | "tp_voucher_pool" | "get_system_key" | "get_item_type";
      readonly no: string;
      readonly eventRowId: string | null;
      readonly label: string | null;
      readonly metrics: ReviewMetrics;
      readonly amountCents: number | null;
      readonly credits: string | null;
      readonly role: ReviewInput["role"];
      readonly reviewNo?: string;
    },
    outcome: RuleOutcome
  ): Promise<ReferenceOutcome | null> => {
    const review = (
      reason: string,
      target: { item: string; variant: string } | undefined,
      rule: RuleRow | null
    ) =>
      reviews.push({
        system: input.system,
        type: input.type,
        no: input.reviewNo ?? input.no,
        qualifier: outcome.qualifier,
        eventRowId: input.eventRowId,
        label: input.label,
        metrics: input.metrics,
        amountCents: input.amountCents,
        credits: input.credits,
        proposedItemRowId: target === undefined ? null : (itemOf(target.item)?.itemRowId ?? null),
        proposedVariant: target?.variant ?? null,
        proposedIssueType: null,
        proposedCategory: null,
        ruleRowId: rule?.rowId ?? null,
        reason,
        role: input.role
      });
    if (outcome.kind === "review") {
      review(outcome.reason, outcome.proposal, null);
      return null;
    }
    const rule = rules.get(outcome.rule.code);
    const article = itemOf(outcome.target.item);
    const variantRowId = article?.variants.get(outcome.target.variant);
    if (rule === undefined || article === undefined || variantRowId === undefined) {
      review("unknown_attribute_value", outcome.target, rule ?? null);
      return null;
    }
    const written = await writeReference(client, tenantKey, {
      system: input.system,
      type: input.type,
      no: input.no,
      qualifier: outcome.qualifier,
      eventRowId: input.eventRowId,
      itemRowId: article.itemRowId,
      variantRowId,
      sourceRecordRowId: null,
      issueType: null,
      nameSnapshot: input.label,
      nameHash: null,
      method: { kind: "rule", rule },
      validFrom: null
    });
    recordOutcome(written);
    if (written.status === "conflict") review("rule_conflict", outcome.target, rule);
    else if (!written.active) review("new_proposal", outcome.target, rule);
    if (outcome.reviewReason !== undefined) review(outcome.reviewReason, outcome.target, rule);
    return written;
  };

  await writeOpenbeatz(context, async (client) => {
    // Fees: one key per (fee type, side, payment method); names are fixed provider labels.
    const feeKeys = new Map<
      string,
      {
        type: string;
        side: "provider" | "customer";
        name: string | null;
        count: number;
        amount: number;
        outcome: RuleOutcome;
      }
    >();
    for (const fee of tp.fees) {
      const side = fee.side;
      const outcome = matchFee({ feeType: fee.fee_type, side, feeName: fee.fee_name });
      const key = `${fee.fee_type}|${outcome.qualifier ?? ""}`;
      const entry = feeKeys.get(key) ?? {
        type: fee.fee_type,
        side,
        name: fee.fee_name,
        count: 0,
        amount: 0,
        outcome
      };
      entry.count += Number(fee.count);
      entry.amount += Number(fee.amount);
      feeKeys.set(key, entry);
    }
    for (const fee of feeKeys.values())
      await applyRule(
        client,
        {
          system: "ticketpay",
          type: "tp_fee_type",
          no: fee.type,
          eventRowId: null,
          label: fee.name,
          metrics: { line_count: fee.count, amount_cents: fee.amount },
          amountCents: fee.amount,
          credits: null,
          role: "BUCHHALTUNG"
        },
        fee.outcome
      );

    // Voucher pools per edition and status (codes are never stored).
    const voucherRule = rules.get(VOUCHER_RULE.code);
    for (const voucher of tp.vouchers) {
      const eventRowId =
        voucher.event_source_id === null
          ? undefined
          : editions.byTicketpayEvent.get(voucher.event_source_id);
      if (
        voucher.event_source_id === null ||
        eventRowId === undefined ||
        voucherRule === undefined
      ) {
        reviews.push({
          system: "ticketpay",
          type: "tp_voucher_pool",
          no: voucher.event_source_id ?? "0",
          qualifier: voucher.status,
          eventRowId: null,
          label: null,
          metrics: { line_count: Number(voucher.count), amount_cents: Number(voucher.balance) },
          amountCents: Number(voucher.balance),
          credits: null,
          proposedItemRowId: itemOf("AR-DUR-GSC")?.itemRowId ?? null,
          proposedVariant: "STANDARD",
          proposedIssueType: null,
          proposedCategory: "DUR-GSC",
          ruleRowId: null,
          reason: "missing_event",
          role: "BUCHHALTUNG"
        });
        continue;
      }
      await applyRule(
        client,
        {
          system: "ticketpay",
          type: "tp_voucher_pool",
          no: voucher.event_source_id,
          eventRowId,
          label: null,
          metrics: { line_count: Number(voucher.count), amount_cents: Number(voucher.balance) },
          amountCents: Number(voucher.balance),
          credits: null,
          role: "BUCHHALTUNG"
        },
        {
          kind: "match",
          rule: VOUCHER_RULE,
          target: { item: VOUCHER_RULE.targetItem, variant: "STANDARD" },
          qualifier:
            voucher.status === null || voucher.status.trim() === ""
              ? null
              : voucher.status.trim().slice(0, 100)
        }
      );
    }

    // GET system keys (product key + variant key), system-wide; unknown keys grouped for review.
    const keyTotals = new Map<
      string,
      { key: string; variant: string | null; count: number; credits: number }
    >();
    for (const row of get.keys) {
      const key = `${row.product_key}|${row.product_variant_key ?? ""}`;
      const entry = keyTotals.get(key) ?? {
        key: row.product_key,
        variant: row.product_variant_key,
        count: 0,
        credits: 0
      };
      entry.count += Number(row.count);
      entry.credits += Number(row.credits);
      keyTotals.set(key, entry);
    }
    const unmatched = new Map<
      string,
      {
        reason: string;
        qualifier: string | null;
        count: number;
        credits: number;
        keys: number;
        proposal?: { item: string; variant: string };
      }
    >();
    const activeKeyReferences = new Map<string, string>();
    for (const entry of keyTotals.values()) {
      const outcome = matchSystemKey(entry.key, entry.variant);
      const keyValid =
        /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(entry.key) &&
        (entry.variant === null || entry.variant.length <= 100);
      if (outcome.kind === "review" || !keyValid) {
        const reviewKey = reviewSystemKey(entry.key);
        const reason = outcome.kind === "review" ? outcome.reason : "no_rule";
        const qualifier = /\*/.test(reviewKey) ? null : entry.variant;
        const group = `${reviewKey}|${qualifier ?? ""}|${reason}`;
        const total = unmatched.get(group) ?? {
          reason,
          qualifier,
          count: 0,
          credits: 0,
          keys: 0,
          ...(outcome.kind === "review" && outcome.proposal !== undefined
            ? { proposal: outcome.proposal }
            : {})
        };
        total.count += entry.count;
        total.credits += entry.credits;
        total.keys += 1;
        unmatched.set(group, total);
        continue;
      }
      const written = await applyRule(
        client,
        {
          system: "get",
          type: "get_system_key",
          no: entry.key,
          eventRowId: null,
          label: null,
          metrics: { line_count: entry.count },
          amountCents: null,
          credits: String(entry.credits),
          role: "GASTRONOMIE"
        },
        outcome
      );
      if (written?.active === true && written.rowId !== null)
        activeKeyReferences.set(`${entry.key}|${entry.variant ?? ""}`, written.rowId);
    }
    for (const [group, total] of unmatched) {
      const reviewKey = group.split("|")[0] as string;
      reviews.push({
        system: "get",
        type: "get_system_key",
        no: reviewKey,
        qualifier: total.qualifier,
        eventRowId: null,
        label: null,
        metrics: { line_count: total.count, quantity: total.keys },
        amountCents: null,
        credits: String(total.credits),
        proposedItemRowId:
          total.proposal === undefined ? null : (itemOf(total.proposal.item)?.itemRowId ?? null),
        proposedVariant: total.proposal?.variant ?? null,
        proposedIssueType: null,
        proposedCategory: null,
        ruleRowId: null,
        reason: total.reason,
        role: "GASTRONOMIE"
      });
    }
    // Position-key records carry the item once their reference is verified.
    const keyRecords = get.keys.filter((row) =>
      activeKeyReferences.has(`${row.product_key}|${row.product_variant_key ?? ""}`)
    );
    const keyDomain = sourceDomain("get", "position_keys");
    const keyRecordRows = await recordRowIds(
      client,
      tenantKey,
      "get:position_keys",
      keyRecords.map((row) =>
        context.pseudonyms.hmac(
          keyDomain,
          positionKeySourceId(row.project_source_id, row.product_key, row.product_variant_key)
        )
      )
    );
    for (const row of keyRecords) {
      const recordRowId = keyRecordRows.get(
        context.pseudonyms.hmac(
          keyDomain,
          positionKeySourceId(row.project_source_id, row.product_key, row.product_variant_key)
        )
      );
      const referenceRowId = activeKeyReferences.get(
        `${row.product_key}|${row.product_variant_key ?? ""}`
      );
      if (recordRowId === undefined || referenceRowId === undefined) continue;
      const link = await client.query(
        `INSERT INTO openbeatz_link.ob_item_source_link
           (tenant_key, item_row_id, item_variant_row_id, item_reference_row_id, source_record_row_id,
            link_method, link_status, evidence_reference, linked_by, linked_at, mapping_version)
         SELECT $1, reference.item_row_id, reference.item_variant_row_id, reference.row_id, $3,
           'rule_verified', 'active', reference.evidence_reference, $4, clock_timestamp(), $5
         FROM openbeatz_link.ob_item_reference AS reference
         WHERE reference.tenant_key = $1 AND reference.row_id = $2 AND reference.status = 'active'
           AND NOT EXISTS (
             SELECT 1 FROM openbeatz_link.ob_item_source_link
             WHERE tenant_key = $1 AND source_record_row_id = $3 AND link_status = 'active'
           )
         ON CONFLICT (tenant_key, item_row_id, source_record_row_id) DO NOTHING`,
        [tenantKey, referenceRowId, recordRowId, LINKED_BY, PROJECTOR_MAPPING_VERSION]
      );
      result.deterministic.positionKeyLinks += link.rowCount ?? 0;
    }

    // GET position types without product (value activations, payouts …).
    for (const row of get.itemTypes) {
      const outcome = matchItemType(row.item_type);
      if (outcome === null) continue;
      if (!/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(row.item_type)) continue;
      await applyRule(
        client,
        {
          system: "get",
          type: "get_item_type",
          no: row.item_type,
          eventRowId: null,
          label: null,
          metrics: { line_count: Number(row.count) },
          amountCents: null,
          credits: row.credits,
          role: "BUCHHALTUNG"
        },
        outcome
      );
    }
  });

  // ─── GET products and ticket types: proposals only (plan §4.6, §4.7) ──────
  for (const product of get.products) {
    const eventRowId =
      product.project_source_id === null
        ? undefined
        : editions.byProject(product.project_source_id);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        product.product_source_id
      )
    )
      continue;
    reviews.push({
      system: "get",
      type: "get_product",
      no: product.product_source_id,
      qualifier: null,
      eventRowId: eventRowId ?? null,
      label: product.name,
      metrics: { line_count: Number(product.count) },
      amountCents: null,
      credits: product.credits,
      proposedItemRowId: null,
      proposedVariant: "STANDARD",
      proposedIssueType: "VERKAUF",
      proposedCategory:
        product.category_key === null
          ? null
          : (ACCOUNTING_CATEGORY_CATEGORIES[product.category_key] ?? null),
      ruleRowId: null,
      reason: !product.has_master
        ? "missing_master"
        : eventRowId === undefined
          ? "missing_event"
          : "new_proposal",
      role: "GASTRONOMIE"
    });
  }
  const typeTotals = new Map<
    string,
    {
      eventRowId: string | null;
      key: string;
      item: string | null;
      variant: string | null;
      count: number;
      names: number;
    }
  >();
  for (const row of get.ticketTypes) {
    const proposal = proposeGetTicketType(row.ticket_type_name);
    if (proposal === null || proposal.excluded) continue;
    const eventRowId = editions.byProject(row.project_source_id) ?? null;
    const group = `${eventRowId ?? ""}|${proposal.key}`;
    const total = typeTotals.get(group) ?? {
      eventRowId,
      key: proposal.key,
      item: proposal.item,
      variant: proposal.variant,
      count: 0,
      names: 0
    };
    total.count += Number(row.count);
    total.names += 1;
    typeTotals.set(group, total);
  }
  for (const total of typeTotals.values())
    reviews.push({
      system: "get",
      type: "get_ticket_type",
      no: total.key,
      qualifier: null,
      eventRowId: total.eventRowId,
      label: total.key,
      metrics: { line_count: total.count, quantity: total.names },
      amountCents: null,
      credits: null,
      proposedItemRowId: total.item === null ? null : (itemOf(total.item)?.itemRowId ?? null),
      proposedVariant: total.variant,
      proposedIssueType: total.item === "AR-EIN-AKK" ? "AKKREDITIERUNG" : null,
      proposedCategory: total.item === "AR-EIN-AKK" ? "ERL-EIN-AKK" : null,
      ruleRowId: null,
      reason: total.item === null ? "no_rule" : "new_proposal",
      role: "TICKETING"
    });

  // ─── Review list (50037) ──────────────────────────────────────────────────
  for (const batch of chunks(reviews, 1_000)) {
    const written = await writeOpenbeatz(context, (client) =>
      writeReviews(client, tenantKey, batch)
    );
    result.review.inserted += written.inserted;
    result.review.refreshed += written.refreshed;
  }
  // Proposals whose rule the accounting has approved by now are decided.
  result.review.accepted = await writeOpenbeatz(context, async (client) => {
    const accepted = await client.query(
      `UPDATE openbeatz_link.ob_item_mapping_review AS review
          SET status = 'accepted', decided_by = rule.approved_by, decided_at = clock_timestamp(),
              resulting_reference_row_id = reference.row_id,
              decision_note = 'Regel ' || rule.rule_code || ' freigegeben'
         FROM openbeatz_link.ob_item_mapping_rule AS rule
         JOIN openbeatz_link.ob_item_reference AS reference
           ON reference.tenant_key = rule.tenant_key AND reference.mapping_rule_row_id = rule.row_id
          AND reference.status = 'active' AND reference.link_method = 'rule_verified'
        WHERE review.tenant_key = $1 AND rule.tenant_key = $1
          AND review.status = 'open' AND review.reason_code = 'new_proposal'
          AND review.proposed_by_rule_row_id = rule.row_id AND rule.status = 'approved'
          AND reference.reference_type = review.reference_type AND reference.reference_no = review.reference_no
          AND reference.reference_qualifier IS NOT DISTINCT FROM review.reference_qualifier
          AND reference.event_row_id IS NOT DISTINCT FROM review.event_row_id`,
      [tenantKey]
    );
    return accepted.rowCount ?? 0;
  });
  context.progress(
    `Artikel: neu ${result.articles.items}, Referenzen OB26 neu ${result.ob26.references.inserted}, Prüfliste neu ${result.review.inserted}`
  );
  return result;
};

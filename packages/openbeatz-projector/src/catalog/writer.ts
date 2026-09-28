import type { Queryable } from "../db.js";
import { PROJECTOR_MAPPING_VERSION } from "../fence.js";
import type { ArticleDefinition, AttributeSeed, AttributeValues } from "./articles.js";
import { maskKey, maskLabel } from "./normalize.js";
import { type DeterministicRule, RULE_CREATED_BY } from "./rules.js";

export const LINKED_BY = "openbeatz-projector";

export interface CategoryInfo {
  readonly rowId: string;
  readonly kind: string | null;
  readonly productGroup: string | null;
  readonly vatGroup: string | null;
  readonly unit: string | null;
  readonly admission: boolean;
}

export const loadCategories = async (
  client: Queryable,
  tenantKey: string
): Promise<Map<string, CategoryInfo>> => {
  const result = await client.query<{
    category_code: string;
    row_id: string;
    default_item_kind: string | null;
    default_product_posting_group_code: string | null;
    default_vat_product_posting_group_code: string | null;
    default_base_unit_code: string | null;
    admission_relevant_default: boolean;
  }>(
    `SELECT category_code, row_id, default_item_kind, default_product_posting_group_code,
       default_vat_product_posting_group_code, default_base_unit_code, admission_relevant_default
     FROM openbeatz.ob_item_category WHERE tenant_key = $1`,
    [tenantKey]
  );
  return new Map(
    result.rows.map((row) => [
      row.category_code,
      {
        rowId: row.row_id,
        kind: row.default_item_kind,
        productGroup: row.default_product_posting_group_code,
        vatGroup: row.default_vat_product_posting_group_code,
        unit: row.default_base_unit_code,
        admission: row.admission_relevant_default
      }
    ])
  );
};

/** Attributes and values the catalog needs beyond the stage-2 reference seed. */
export const ensureAttributeExtensions = async (
  client: Queryable,
  tenantKey: string,
  extensions: readonly AttributeSeed[]
): Promise<number> => {
  let inserted = 0;
  for (const [index, attribute] of extensions.entries()) {
    const attributeRow = await client.query(
      `INSERT INTO openbeatz.ob_item_attribute (tenant_key, attribute_code, description, sort_order, mapping_version)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_key, attribute_code) DO NOTHING`,
      [
        tenantKey,
        attribute.code,
        attribute.description,
        1000 + index * 10,
        PROJECTOR_MAPPING_VERSION
      ]
    );
    inserted += attributeRow.rowCount ?? 0;
    for (const [valueIndex, [code, description]] of attribute.values.entries()) {
      const valueRow = await client.query(
        `INSERT INTO openbeatz.ob_item_attribute_value
           (tenant_key, attribute_code, value_code, description, sort_order, mapping_version)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_key, attribute_code, value_code) DO NOTHING`,
        [
          tenantKey,
          attribute.code,
          code,
          description,
          1000 + valueIndex * 10,
          PROJECTOR_MAPPING_VERSION
        ]
      );
      inserted += valueRow.rowCount ?? 0;
    }
  }
  return inserted;
};

export interface ArticleRows {
  readonly itemRowId: string;
  readonly variants: ReadonlyMap<string, string>;
}

export interface ArticleCounts {
  items: number;
  variants: number;
  variantAttributes: number;
}

/**
 * Creates an article with its variants and variant attributes (idempotent,
 * key: item code). Items stay `review` and not for sale: only a released
 * posting matrix may activate them (migration 0008). Existing items keep
 * their manual changes.
 */
export const upsertArticle = async (
  client: Queryable,
  tenantKey: string,
  article: ArticleDefinition,
  variants: ReadonlyMap<string, AttributeValues>,
  categories: ReadonlyMap<string, CategoryInfo>,
  editionRowId: string | null,
  counts: ArticleCounts
): Promise<ArticleRows> => {
  const category = categories.get(article.category);
  if (category === undefined) throw new Error(`Category ${article.category} is not seeded`);
  const kind = article.kind ?? category.kind ?? "unknown";
  const vatGroup = article.vatGroup ?? category.vatGroup;
  const productGroup = article.productGroup ?? category.productGroup;
  const unit = article.unit ?? category.unit ?? "STUECK";
  if (vatGroup === null || productGroup === null)
    throw new Error(`Article ${article.code} needs a VAT and a product posting group`);
  const inserted = await client.query<{ row_id: string }>(
    `INSERT INTO openbeatz.ob_item
       (tenant_key, item_code, display_name, item_kind, status, source_of_truth, item_category_row_id,
        product_posting_group_code, vat_product_posting_group_code, base_unit_code, admission_relevant,
        excluded_from_customer_kpi, is_system_item, has_components, sale_allowed, purchase_allowed,
        odoo_sync_level, edition_event_row_id, mapping_version)
     VALUES ($1, $2, $3, $4, 'review', $5, $6, $7, $8, $9, $10, $11, $12, $13, false, false, 'item', $14, $15)
     ON CONFLICT (tenant_key, item_code) DO NOTHING
     RETURNING row_id`,
    [
      tenantKey,
      article.code,
      article.name,
      kind,
      article.sourceOfTruth ?? "manual",
      category.rowId,
      productGroup,
      vatGroup,
      unit,
      category.admission && kind === "admission",
      article.excludedFromCustomerKpi ?? false,
      article.systemItem ?? false,
      kind === "package",
      kind === "package" ? editionRowId : null,
      PROJECTOR_MAPPING_VERSION
    ]
  );
  let itemRowId = inserted.rows[0]?.row_id;
  if (itemRowId === undefined) {
    const existing = await client.query<{ row_id: string }>(
      "SELECT row_id FROM openbeatz.ob_item WHERE tenant_key = $1 AND item_code = $2",
      [tenantKey, article.code]
    );
    itemRowId = existing.rows[0]?.row_id;
    if (itemRowId === undefined) throw new Error(`Item ${article.code} vanished`);
  } else counts.items += 1;

  const variantRows = new Map<string, string>();
  const entries = variants.size === 0 ? new Map([["STANDARD", {}]]) : variants;
  let sort = 0;
  for (const [code, values] of entries) {
    sort += 10;
    const variant = await client.query<{ row_id: string; inserted: boolean }>(
      `WITH inserted AS (
         INSERT INTO openbeatz.ob_item_variant (tenant_key, item_row_id, variant_code, sort_order, mapping_version)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_key, item_row_id, variant_code) DO NOTHING
         RETURNING row_id
       )
       SELECT row_id, true AS inserted FROM inserted
       UNION ALL
       SELECT row_id, false FROM openbeatz.ob_item_variant
        WHERE tenant_key = $1 AND item_row_id = $2 AND variant_code = $3
          AND NOT EXISTS (SELECT 1 FROM inserted)`,
      [tenantKey, itemRowId, code, sort, PROJECTOR_MAPPING_VERSION]
    );
    const row = variant.rows[0];
    if (row === undefined) throw new Error(`Variant ${article.code}/${code} vanished`);
    if (row.inserted) counts.variants += 1;
    variantRows.set(code, row.row_id);
    for (const [attribute, value] of Object.entries(values)) {
      const attributeRow = await client.query(
        `INSERT INTO openbeatz.ob_item_variant_attribute
           (tenant_key, item_row_id, item_variant_row_id, attribute_code, value_code, mapping_version)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_key, item_variant_row_id, attribute_code) DO NOTHING`,
        [tenantKey, itemRowId, row.row_id, attribute, value, PROJECTOR_MAPPING_VERSION]
      );
      counts.variantAttributes += attributeRow.rowCount ?? 0;
    }
  }
  return { itemRowId, variants: variantRows };
};

export interface RuleRow {
  readonly rowId: string;
  readonly code: string;
  readonly version: number;
  /** Approved `auto_link` rule: its references are `rule_verified`. */
  readonly approved: boolean;
}

/**
 * Stores the deterministic rules as drafts (created by the projector) and
 * returns the rule that applies: the approved version if the accounting has
 * approved one (four-eyes: approver ≠ creator), otherwise the newest draft.
 */
export const ensureRules = async (
  client: Queryable,
  tenantKey: string,
  rules: readonly DeterministicRule[],
  itemRowIds: ReadonlyMap<string, string>
): Promise<{ rules: Map<string, RuleRow>; inserted: number }> => {
  let inserted = 0;
  const result = new Map<string, RuleRow>();
  for (const rule of rules) {
    const target = itemRowIds.get(rule.targetItem);
    if (target === undefined) throw new Error(`Rule ${rule.code} names an unknown article`);
    const written = await client.query(
      `INSERT INTO openbeatz_link.ob_item_mapping_rule
         (tenant_key, rule_code, version, priority, source_system_code, reference_type, match_field,
          match_operator, match_pattern, target_item_row_id, variant_template, attribute_extraction,
          result_mode, status, created_by, valid_from_mapping_version, mapping_version)
       SELECT $1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, 'auto_link', 'draft', $12, 1, $13
       WHERE NOT EXISTS (
         SELECT 1 FROM openbeatz_link.ob_item_mapping_rule WHERE tenant_key = $1 AND rule_code = $2
       )`,
      [
        tenantKey,
        rule.code,
        rule.priority,
        rule.system,
        rule.referenceType,
        rule.matchField,
        rule.matchOperator,
        rule.matchPattern,
        target,
        rule.variantTemplate,
        JSON.stringify(rule.attributeExtraction),
        RULE_CREATED_BY,
        PROJECTOR_MAPPING_VERSION
      ]
    );
    inserted += written.rowCount ?? 0;
    const current = await client.query<{
      row_id: string;
      version: number;
      status: string;
      result_mode: string;
    }>(
      `SELECT row_id, version, status, result_mode FROM openbeatz_link.ob_item_mapping_rule
        WHERE tenant_key = $1 AND rule_code = $2 AND status IN ('approved', 'draft')
        ORDER BY (status = 'approved') DESC, version DESC
        LIMIT 1`,
      [tenantKey, rule.code]
    );
    const row = current.rows[0];
    if (row === undefined) continue; // only retired versions: the rule no longer applies
    result.set(rule.code, {
      rowId: row.row_id,
      code: rule.code,
      version: row.version,
      approved: row.status === "approved" && row.result_mode === "auto_link"
    });
  }
  return { rules: result, inserted };
};

export interface ReferenceInput {
  readonly system: "ticketpay" | "get";
  readonly type: string;
  readonly no: string;
  readonly qualifier: string | null;
  readonly eventRowId: string | null;
  readonly itemRowId: string;
  readonly variantRowId: string | null;
  readonly sourceRecordRowId: string | null;
  readonly issueType: string | null;
  readonly nameSnapshot: string | null;
  readonly nameHash: string | null;
  /** Manual evidence (checked mapping) or a rule. */
  readonly method:
    | { readonly kind: "manual"; readonly evidence: string }
    | { readonly kind: "rule"; readonly rule: RuleRow };
  readonly validFrom: Date | null;
}

export interface ReferenceOutcome {
  readonly rowId: string | null;
  readonly status: "inserted" | "existing" | "upgraded" | "conflict";
  readonly active: boolean;
}

/**
 * Writes one item reference (50032) for a source key and edition. A live
 * reference of another item or variant is a conflict (a manual override
 * wins, plan §5.6); a proposal of a rule that is approved by now becomes
 * `rule_verified`.
 */
export const writeReference = async (
  client: Queryable,
  tenantKey: string,
  input: ReferenceInput
): Promise<ReferenceOutcome> => {
  const existing = await client.query<{
    row_id: string;
    item_row_id: string;
    item_variant_row_id: string | null;
    status: string;
    link_method: string;
    mapping_rule_row_id: string | null;
  }>(
    `SELECT row_id, item_row_id, item_variant_row_id, status, link_method, mapping_rule_row_id
     FROM openbeatz_link.ob_item_reference
     WHERE tenant_key = $1 AND source_system_code = $2 AND reference_type = $3 AND reference_no = $4
       AND reference_qualifier IS NOT DISTINCT FROM $5 AND event_row_id IS NOT DISTINCT FROM $6
       AND status IN ('proposed', 'active')`,
    [tenantKey, input.system, input.type, input.no, input.qualifier, input.eventRowId]
  );
  const live = existing.rows[0];
  const rule = input.method.kind === "rule" ? input.method.rule : null;
  if (live !== undefined) {
    if (live.item_row_id !== input.itemRowId || live.item_variant_row_id !== input.variantRowId)
      return { rowId: live.row_id, status: "conflict", active: live.status === "active" };
    if (
      live.status === "proposed" &&
      rule?.approved === true &&
      live.mapping_rule_row_id === rule.rowId
    ) {
      await client.query(
        `UPDATE openbeatz_link.ob_item_reference
            SET status = 'active', link_method = 'rule_verified', linked_at = clock_timestamp()
          WHERE tenant_key = $1 AND row_id = $2`,
        [tenantKey, live.row_id]
      );
      return { rowId: live.row_id, status: "upgraded", active: true };
    }
    return { rowId: live.row_id, status: "existing", active: live.status === "active" };
  }
  const active = rule === null || rule.approved;
  const method =
    rule === null ? "manual_verified" : rule.approved ? "rule_verified" : "rule_proposed";
  const evidence =
    input.method.kind === "manual"
      ? input.method.evidence
      : `rule:${input.method.rule.code}@${input.method.rule.version}`;
  const inserted = await client.query<{ row_id: string }>(
    `INSERT INTO openbeatz_link.ob_item_reference
       (tenant_key, item_row_id, item_variant_row_id, source_system_code, reference_type, reference_no,
        reference_qualifier, event_row_id, source_record_row_id, issue_type_code, source_name_snapshot,
        observed_name_hash, link_method, mapping_rule_row_id, status, valid_from, evidence_reference,
        linked_by, linked_at, mapping_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
       clock_timestamp(), $19)
     RETURNING row_id`,
    [
      tenantKey,
      input.itemRowId,
      input.variantRowId,
      input.system,
      input.type,
      input.no,
      input.qualifier,
      input.eventRowId,
      input.sourceRecordRowId,
      input.issueType,
      maskLabel(input.nameSnapshot),
      input.nameHash,
      method,
      rule?.rowId ?? null,
      active ? "active" : "proposed",
      input.validFrom,
      evidence,
      LINKED_BY,
      PROJECTOR_MAPPING_VERSION
    ]
  );
  return { rowId: inserted.rows[0]?.row_id ?? null, status: "inserted", active };
};

/** Reference types whose key is a source id (UUID or number): stored as is. */
const ID_REFERENCE_TYPES: ReadonlySet<string> = new Set([
  "tp_product",
  "tp_ticket",
  "tp_voucher_pool",
  "tp_donation",
  "tp_sold_article",
  "get_product",
  "get_product_variant"
]);

/**
 * Observed metrics of a review entry: the fixed numeric keys the store
 * accepts (ob_item_mapping_review_metrics_valid), never free text.
 */
export interface ReviewMetrics {
  readonly line_count?: number;
  readonly quantity?: number;
  readonly amount_cents?: number;
  readonly vat_rate_basis_points?: number;
  readonly price_min_cents?: number;
  readonly price_max_cents?: number;
}

export interface ReviewInput {
  readonly system: "ticketpay" | "get";
  readonly type: string;
  readonly no: string;
  readonly qualifier: string | null;
  readonly eventRowId: string | null;
  readonly label: string | null;
  readonly metrics: ReviewMetrics;
  readonly amountCents: number | null;
  readonly credits: string | null;
  readonly proposedItemRowId: string | null;
  readonly proposedVariant: string | null;
  readonly proposedIssueType: string | null;
  readonly proposedCategory: string | null;
  readonly ruleRowId: string | null;
  readonly reason: string;
  readonly role: "TICKETING" | "GASTRONOMIE" | "BUCHHALTUNG" | null;
}

/**
 * Writes review entries (50037), one per source key, edition and reason. A
 * key that already has an entry for the reason in any status (also a
 * rejected one) gets none again; open entries get fresh metrics only.
 */
export const writeReviews = async (
  client: Queryable,
  tenantKey: string,
  entries: readonly ReviewInput[]
): Promise<{ inserted: number; refreshed: number }> => {
  if (entries.length === 0) return { inserted: 0, refreshed: 0 };
  const column = <T>(pick: (entry: ReviewInput) => T) => entries.map(pick);
  const result = await client.query<{ inserted: string; refreshed: string }>(
    `WITH input AS (
       SELECT * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::uuid[], $7::text[],
         $8::jsonb[], $9::bigint[], $10::numeric[], $11::uuid[], $12::text[], $13::text[], $14::text[],
         $15::uuid[], $16::text[], $17::text[])
         AS input(system, type, no, qualifier, event_row_id, label, metrics, amount, credits, item, variant,
           issue_type, category, rule, reason, role)
     ), refreshed AS (
       UPDATE openbeatz_link.ob_item_mapping_review AS review
          SET observed_metrics = input.metrics, affected_amount_cents = input.amount,
              affected_credits = input.credits
         FROM input
        WHERE review.tenant_key = $1 AND review.source_system_code = input.system
          AND review.reference_type = input.type AND review.reference_no = input.no
          AND review.reference_qualifier IS NOT DISTINCT FROM input.qualifier
          AND review.event_row_id IS NOT DISTINCT FROM input.event_row_id
          AND review.reason_code = input.reason
          AND review.status IN ('open', 'in_review', 'deferred', 'reopened')
          AND (review.observed_metrics, review.affected_amount_cents, review.affected_credits)
            IS DISTINCT FROM (input.metrics, input.amount, input.credits)
       RETURNING 1
     ), inserted AS (
       INSERT INTO openbeatz_link.ob_item_mapping_review
         (tenant_key, source_system_code, reference_type, reference_no, reference_qualifier, event_row_id,
          source_label, observed_metrics, affected_amount_cents, affected_credits, proposed_item_row_id,
          proposed_variant_code, proposed_issue_type_code, proposed_category_code, proposed_by_rule_row_id,
          reason_code, status, assigned_role, mapping_version)
       SELECT DISTINCT ON (input.system, input.type, input.no, input.qualifier, input.event_row_id, input.reason)
         $1, input.system, input.type, input.no, input.qualifier, input.event_row_id, input.label,
         input.metrics, input.amount, input.credits, input.item, input.variant, input.issue_type,
         input.category, input.rule, input.reason, 'open', input.role, $18
       FROM input
       WHERE NOT EXISTS (
         SELECT 1 FROM openbeatz_link.ob_item_mapping_review AS review
         WHERE review.tenant_key = $1 AND review.source_system_code = input.system
           AND review.reference_type = input.type AND review.reference_no = input.no
           AND review.reference_qualifier IS NOT DISTINCT FROM input.qualifier
           AND review.event_row_id IS NOT DISTINCT FROM input.event_row_id
           AND review.reason_code = input.reason
       )
       RETURNING 1
     )
     SELECT (SELECT COUNT(*) FROM inserted)::text AS inserted, (SELECT COUNT(*) FROM refreshed)::text AS refreshed`,
    [
      tenantKey,
      column((entry) => entry.system),
      column((entry) => entry.type),
      column((entry) => (ID_REFERENCE_TYPES.has(entry.type) ? entry.no : maskKey(entry.no))),
      column((entry) => (entry.qualifier === null ? null : maskKey(entry.qualifier).slice(0, 100))),
      column((entry) => entry.eventRowId),
      column((entry) => maskLabel(entry.label)),
      column((entry) => JSON.stringify(entry.metrics)),
      column((entry) => entry.amountCents),
      column((entry) => entry.credits),
      column((entry) => entry.proposedItemRowId),
      column((entry) => entry.proposedVariant),
      column((entry) => entry.proposedIssueType),
      column((entry) => entry.proposedCategory),
      column((entry) => entry.ruleRowId),
      column((entry) => entry.reason),
      column((entry) => entry.role),
      PROJECTOR_MAPPING_VERSION
    ]
  );
  return {
    inserted: Number(result.rows[0]?.inserted ?? 0),
    refreshed: Number(result.rows[0]?.refreshed ?? 0)
  };
};

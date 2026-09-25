import { pathToFileURL } from "node:url";

const REQUIRED_COUNTS = Object.freeze({
  costAreas: 16,
  positions: 213,
  budgetLines: 213
});

const requests = Object.freeze([
  {
    model: "account.analytic.plan",
    fields: ["id", "name", "root_id"],
    limit: 200
  },
  {
    model: "account.analytic.account",
    fields: ["id", "name", "code", "plan_id", "root_plan_id", "company_id"],
    limit: 500
  },
  {
    model: "budget.analytic",
    fields: ["id", "name", "state"],
    limit: 200
  },
  {
    model: "product.template",
    fields: ["id", "default_code", "name", "type", "purchase_ok", "sale_ok"],
    limit: 1000
  },
  {
    model: "res.partner",
    domain: [["supplier_rank", ">", 0]],
    fields: ["id", "supplier_rank"],
    limit: 1000
  },
  {
    model: "product.product",
    fields: ["id", "default_code", "product_tmpl_id"],
    limit: 1000
  },
  {
    model: "account.analytic.distribution.model",
    fields: ["id", "product_id", "company_id", "analytic_distribution"],
    limit: 1000
  },
  {
    model: "ir.model",
    domain: [
      [
        "model",
        "in",
        [
          "x_openbeatz_ai_request",
          "openbeatz.marketing.ingestion",
          "openbeatz.marketing.sync.checkpoint"
        ]
      ]
    ],
    fields: ["id", "model", "name"],
    limit: 20
  },
  {
    model: "ir.model.fields",
    domain: [["model", "=", "x_openbeatz_ai_request"]],
    fields: ["name", "field_description", "ttype", "relation", "required"],
    limit: 100
  }
]);

const REQUIRED_AI_REQUEST_FIELDS = Object.freeze([
  "x_name",
  "x_studio_approval_status",
  "x_studio_capability",
  "x_studio_correlation_id",
  "x_studio_evidence",
  "x_studio_mailing",
  "x_studio_proposal",
  "x_studio_provider",
  "x_studio_status",
  "x_studio_suggested_actions"
]);

const asRelationId = (value) =>
  Array.isArray(value) && Number.isSafeInteger(value[0]) ? value[0] : undefined;

const nonEmptyJsonArray = (value, isAllowedItem) => {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.length > 0 && parsed.every(isAllowedItem);
  } catch {
    return false;
  }
};

const sourceSetup = (environment) => ({
  getTokenConfigured: Boolean(environment.OPENBEATZ_GET_BEARER_TOKEN?.trim()),
  getProjectAllowlistConfigured: nonEmptyJsonArray(
    environment.OPENBEATZ_GET_PROJECT_IDS_JSON,
    (item) => typeof item === "string" && item.trim() !== ""
  ),
  ticketpayKeyConfigured: Boolean(environment.TICKETPAY_API_KEY?.trim()),
  ticketpayEventAllowlistConfigured: nonEmptyJsonArray(
    environment.TICKETPAY_EVENT_IDS_JSON,
    (item) =>
      (typeof item === "string" && item.trim() !== "") ||
      (typeof item === "number" && Number.isSafeInteger(item) && item > 0)
  )
});

const issue = (issues, condition, message) => {
  if (!condition) issues.push(message);
};

const catalogReviewReferences = Object.freeze({
  budgetReserves: new Set(["OB26-04-021", "OB26-05-017"]),
  payrollAndPayrollTax: new Set(["OB26-10-001", "OB26-10-002", "OB26-10-003"]),
  financialCharges: new Set(["OB26-12-003", "OB26-12-015"])
});

export const catalogReviewCategoryForReference = (reference) => {
  if (typeof reference !== "string") return undefined;
  return Object.entries(catalogReviewReferences).find(([, references]) =>
    references.has(reference)
  )?.[0];
};

export const budgetLineAuditFieldsFromMetadata = (rows) => {
  if (!Array.isArray(rows)) throw new TypeError("Budget line field metadata must be an array");
  const dynamicFields = rows
    .filter(
      (row) =>
        row !== null &&
        typeof row === "object" &&
        typeof row.name === "string" &&
        /^x_plan\d+_id$/.test(row.name)
    )
    .map((row) => row.name);
  return ["id", "budget_analytic_id", "account_id", ...new Set(dynamicFields), "budget_amount"];
};

/** Build a privacy-safe readiness report from already-read Odoo records. */
export const auditOb26Data = (data, environment = {}) => {
  const issues = [];
  const pending = [];
  const accountsById = new Map(data.accounts.map((record) => [record.id, record]));
  const projectAccount = data.accounts.find((record) => record.code === "OB26-FESTIVAL");
  const projectPlan = data.plans.find(
    (record) => record.id === asRelationId(projectAccount?.plan_id)
  );
  const areaPlan = data.plans.find((record) => record.name === "Kostenbereiche OB26 2026");
  const positionPlan = data.plans.find((record) => record.name === "Kostenpositionen OB26 2026");
  const areas = data.accounts.filter(
    (record) =>
      typeof record.code === "string" &&
      /^OB26-AREA-\d{2}$/.test(record.code) &&
      asRelationId(record.root_plan_id) === areaPlan?.id
  );
  const positions = data.accounts.filter(
    (record) =>
      typeof record.code === "string" &&
      /^OB26-26-\d{2}-\d{3}$/.test(record.code) &&
      asRelationId(record.root_plan_id) === positionPlan?.id
  );
  const budget = data.budgets.find((record) => record.name === "OB26 2026 – Festivalbudget");
  const supplierPartners = data.suppliers.length;
  const budgetLines = data.budgetLines.filter(
    (record) => asRelationId(record.budget_analytic_id) === budget?.id
  );
  const ob26Products = data.products.filter((record) =>
    /^OB26-\d{2}-\d{3}$/.test(record.default_code ?? "")
  );
  const catalogReviewCounts = Object.fromEntries(
    Object.keys(catalogReviewReferences).map((category) => [
      category,
      ob26Products.filter(
        (record) => catalogReviewCategoryForReference(record.default_code) === category
      ).length
    ])
  );
  const productsRequiringCatalogReview = Object.values(catalogReviewCounts).reduce(
    (total, count) => total + count,
    0
  );
  const templateIds = new Set(ob26Products.map((record) => record.id));
  const variantsById = new Map(
    data.variants
      .filter((record) => templateIds.has(asRelationId(record.product_tmpl_id)))
      .map((record) => [record.id, record])
  );
  const rules = data.distributionRules.filter((record) =>
    variantsById.has(asRelationId(record.product_id))
  );
  const rulesByVariant = new Map();
  for (const rule of rules) {
    const variantId = asRelationId(rule.product_id);
    const matches = rulesByVariant.get(variantId) ?? [];
    matches.push(rule);
    rulesByVariant.set(variantId, matches);
  }
  const marketingModels = new Set(data.models.map((record) => record.model));
  const aiRequestFieldNames = new Set(data.aiRequestFields.map((record) => record.name));
  const source = sourceSetup(environment);

  issue(issues, Boolean(projectPlan && areaPlan && positionPlan), "analytic_plan_missing");
  issue(
    issues,
    Boolean(areaPlan && positionPlan && areaPlan.id !== positionPlan.id),
    "cost_area_and_position_plans_must_be_distinct_roots"
  );
  issue(
    issues,
    Boolean(
      projectAccount && projectPlan && asRelationId(projectAccount.plan_id) === projectPlan.id
    ),
    "festival_project_account_missing"
  );
  issue(issues, areas.length === REQUIRED_COUNTS.costAreas, "cost_area_count_mismatch");
  issue(issues, positions.length === REQUIRED_COUNTS.positions, "cost_position_count_mismatch");
  issue(issues, Boolean(budget), "festival_budget_missing");
  issue(issues, budgetLines.length === REQUIRED_COUNTS.budgetLines, "budget_line_count_mismatch");

  const invalidBudgetLines = budgetLines.filter((record) => {
    const areaField = areaPlan ? `x_plan${areaPlan.id}_id` : "";
    const positionField = positionPlan ? `x_plan${positionPlan.id}_id` : "";
    const areaId = asRelationId(record[areaField]);
    const positionId = asRelationId(record[positionField]);
    const area = accountsById.get(areaId);
    const position = accountsById.get(positionId);
    return (
      asRelationId(record.account_id) !== projectAccount?.id ||
      areaId === undefined ||
      positionId === undefined ||
      asRelationId(area?.root_plan_id) !== areaPlan?.id ||
      asRelationId(position?.root_plan_id) !== positionPlan?.id
    );
  });
  issue(issues, invalidBudgetLines.length === 0, "budget_line_analytic_mapping_invalid");

  const productCodes = new Set(ob26Products.map((record) => record.default_code));
  issue(issues, productCodes.size === ob26Products.length, "duplicate_product_reference");
  issue(
    issues,
    ob26Products.every((record) => record.purchase_ok === true),
    "product_not_purchase_enabled"
  );
  issue(
    issues,
    ob26Products.every((record) => record.sale_ok === false),
    "product_sale_flag_unexpected"
  );
  issue(
    issues,
    data.products.every(
      (record) => !/hackschnitzel/i.test(record.name ?? "") || record.type !== "service"
    ),
    "hackschnitzel_product_marked_as_service"
  );
  issue(
    issues,
    productsRequiringCatalogReview === 0,
    "non_orderable_cost_categories_in_product_catalog"
  );
  const invalidRules = [];
  for (const product of ob26Products) {
    const variant = data.variants.find(
      (record) => asRelationId(record.product_tmpl_id) === product.id
    );
    const productRules = variant === undefined ? [] : (rulesByVariant.get(variant.id) ?? []);
    if (variant === undefined || productRules.length !== 1) {
      invalidRules.push("missing_or_duplicate_rule");
      continue;
    }
    const rule = productRules[0];
    const distribution = rule.analytic_distribution;
    const distributionKeys =
      distribution !== null && typeof distribution === "object" ? Object.keys(distribution) : [];
    const parts = distributionKeys.length === 1 ? distributionKeys[0].split(",") : [];
    const project = accountsById.get(Number(parts[0]));
    const area = accountsById.get(Number(parts[1]));
    const position = accountsById.get(Number(parts[2]));
    const expectedPositionCode = `OB26-26-${product.default_code.slice(5)}`;
    if (
      parts.length !== 3 ||
      asRelationId(rule.company_id) !== asRelationId(projectAccount?.company_id) ||
      project?.id !== projectAccount?.id ||
      asRelationId(area?.plan_id) !== areaPlan?.id ||
      asRelationId(position?.plan_id) !== positionPlan?.id ||
      position?.code !== expectedPositionCode ||
      distribution[distributionKeys[0]] !== 100
    ) {
      invalidRules.push("analytic_distribution_mismatch");
    }
  }
  issue(issues, invalidRules.length === 0, "product_rule_mapping_invalid");

  const budgetAmountsEntered = budgetLines.filter(
    (record) => typeof record.budget_amount === "number" && record.budget_amount !== 0
  ).length;
  if (budgetAmountsEntered !== budgetLines.length) pending.push("budget_amounts_not_fully_entered");
  if (ob26Products.length === 0) pending.push("procurement_catalog_not_configured");
  if (supplierPartners === 0) pending.push("supplier_catalog_empty");
  if (!marketingModels.has("x_openbeatz_ai_request"))
    pending.push("studio_ai_request_model_missing");
  if (REQUIRED_AI_REQUEST_FIELDS.some((fieldName) => !aiRequestFieldNames.has(fieldName)))
    pending.push("studio_ai_request_fields_incomplete");
  if (aiRequestFieldNames.has("x_studio_many2one_1"))
    pending.push("duplicate_studio_mailing_field_present");
  if (!marketingModels.has("openbeatz.marketing.ingestion"))
    pending.push("marketing_addon_missing");
  if (!marketingModels.has("openbeatz.marketing.sync.checkpoint"))
    pending.push("marketing_sync_checkpoint_missing");
  if (!source.getTokenConfigured || !source.getProjectAllowlistConfigured)
    pending.push("get_source_connection_or_allowlist_missing");
  if (!source.ticketpayKeyConfigured || !source.ticketpayEventAllowlistConfigured)
    pending.push("ticketpay_source_connection_or_allowlist_missing");

  const productTypes = Object.fromEntries(
    [...new Set(ob26Products.map((record) => record.type))]
      .sort()
      .map((type) => [type, ob26Products.filter((record) => record.type === type).length])
  );
  return {
    overall: issues.length === 0 && pending.length === 0 ? "complete" : "incomplete",
    issues: [...new Set(issues)].sort(),
    pending: [...new Set(pending)].sort(),
    counts: {
      analyticPlans: [projectPlan, areaPlan, positionPlan].filter(Boolean).length,
      costAreas: areas.length,
      costPositions: positions.length,
      budgetLines: budgetLines.length,
      budgetLinesWithAllAnalyticDimensions: budgetLines.length - invalidBudgetLines.length,
      budgetAmountsEntered,
      supplierPartners,
      procurementProducts: ob26Products.length,
      procurementProductTypes: productTypes,
      productsRequiringCatalogReview,
      productsWithValidBudgetDistribution: ob26Products.length - invalidRules.length,
      productDistributionRules: rules.length
    },
    procurementCatalogReview: catalogReviewCounts,
    marketing: {
      studioAiRequestModelPresent: marketingModels.has("x_openbeatz_ai_request"),
      studioAiRequestRequiredFieldCount: REQUIRED_AI_REQUEST_FIELDS.filter((fieldName) =>
        aiRequestFieldNames.has(fieldName)
      ).length,
      studioAiRequestDuplicateMailingFieldPresent: aiRequestFieldNames.has("x_studio_many2one_1"),
      marketingIngestionAddonPresent: marketingModels.has("openbeatz.marketing.ingestion"),
      durableSyncCheckpointPresent: marketingModels.has("openbeatz.marketing.sync.checkpoint"),
      sourceConnectionsConfigured: source
    }
  };
};

export const parseOb26AuditConfig = (environment) => {
  const rawUrl = environment.ODOO_URL?.trim() || "https://openbeatz.odoo.com";
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new TypeError("ODOO_URL must be an absolute HTTPS URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new TypeError("ODOO_URL must use HTTPS and contain no credentials, query, or fragment");
  const apiKey = environment.ODOO_API_KEY_RPC?.trim();
  if (!apiKey) throw new TypeError("ODOO_API_KEY_RPC is required");
  const database = environment.ODOO_DATABASE?.trim() || undefined;
  const timeoutMs = Number(environment.ODOO_REQUEST_TIMEOUT_MS ?? "15000");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000)
    throw new TypeError("ODOO_REQUEST_TIMEOUT_MS must be an integer between 1 and 300000");
  return { url, apiKey, ...(database ? { database } : {}), timeoutMs };
};

export const createOdooJson2Reader = (
  { url, apiKey, database, timeoutMs = 15_000 },
  fetchImpl = fetch
) => {
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");
  return async ({ model, domain = [], fields, limit }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(new URL(`json/2/${model}/search_read`, url), {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
          ...(database ? { "x-odoo-database": database } : {})
        },
        body: JSON.stringify({ domain, fields, limit })
      });
      if (!response.ok)
        throw new Error(`Odoo JSON-2 read failed for ${model} (HTTP ${response.status})`);
      const payload = await response.json();
      if (!Array.isArray(payload))
        throw new Error(`Odoo JSON-2 returned invalid rows for ${model}`);
      return payload;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError")
        throw new Error(`Odoo JSON-2 read timed out for ${model}`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
};

export const runOb26Audit = async (config, fetchImpl = fetch, environment = {}) => {
  const read = createOdooJson2Reader(config, fetchImpl);
  const data = {};
  const plansRequest = {
    model: "account.analytic.plan",
    fields: ["id", "name", "root_id"],
    limit: 200
  };
  data.plans = await read(plansRequest);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const analyticBudgetFields = await read({
    model: "ir.model.fields",
    domain: [
      ["model", "=", "budget.line"],
      ["name", "ilike", "x_plan"]
    ],
    fields: ["name"],
    limit: 500
  });
  const dynamicBudgetFields = budgetLineAuditFieldsFromMetadata(analyticBudgetFields);
  const orderedRequests = [
    ...requests.slice(1, 2),
    {
      model: "budget.analytic",
      fields: ["id", "name", "state"],
      limit: 200
    },
    { model: "budget.line", fields: dynamicBudgetFields, limit: 500 },
    ...requests.slice(3)
  ];
  for (const request of orderedRequests) {
    if (request.model === "account.analytic.plan") continue;
    data[
      {
        "account.analytic.plan": "plans",
        "account.analytic.account": "accounts",
        "budget.analytic": "budgets",
        "budget.line": "budgetLines",
        "product.template": "products",
        "res.partner": "suppliers",
        "product.product": "variants",
        "account.analytic.distribution.model": "distributionRules",
        "ir.model": "models",
        "ir.model.fields": "aiRequestFields"
      }[request.model]
    ] = await read(request);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return auditOb26Data(data, environment);
};

const run = async () => {
  const config = parseOb26AuditConfig(process.env);
  const report = await runOb26Audit(config, fetch, process.env);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.overall !== "complete") process.exitCode = 2;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void run().catch((error) => {
    const message = error instanceof Error ? error.message : "OB26 Odoo audit failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}

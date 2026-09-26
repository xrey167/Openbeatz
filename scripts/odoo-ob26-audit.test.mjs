import { describe, expect, it, vi } from "vitest";
import {
  auditOb26Data,
  budgetLineAuditFieldsFromMetadata,
  catalogReviewCategoryForReference,
  createOdooJson2Reader,
  parseOb26AuditConfig,
  runOb26Audit,
  runOb26AuditWithNativeMcp
} from "./odoo-ob26-audit.mjs";

const relation = (id, name) => [id, name];

const fixture = () => {
  const plans = [
    { id: 1, name: "Projektplan", root_id: relation(1, "Projektplan") },
    { id: 41, name: "Kostenbereiche OB26 2026", root_id: relation(41, "Kostenbereiche OB26 2026") },
    {
      id: 42,
      name: "Kostenpositionen OB26 2026",
      root_id: relation(42, "Kostenpositionen OB26 2026")
    }
  ];
  const accounts = [
    {
      id: 100,
      code: "OB26-FESTIVAL",
      name: "Openbeatz Festival 2026",
      plan_id: relation(1, "Projektplan"),
      root_plan_id: relation(1, "Projektplan"),
      company_id: relation(1, "Openbeatz")
    }
  ];
  const areas = [];
  const positions = [];
  const areaCounts = [13, 8, 12, 22, 17, 16, 3, 12, 17, 4, 10, 15, 3, 15, 31, 15];
  for (let index = 1; index <= areaCounts.length; index += 1) {
    const code = `OB26-AREA-${String(index).padStart(2, "0")}`;
    const account = {
      id: 200 + index,
      code,
      name: `Area ${index}`,
      plan_id: relation(41, "Kostenbereiche OB26 2026"),
      root_plan_id: relation(41, "Kostenbereiche OB26 2026"),
      company_id: relation(1, "Openbeatz")
    };
    areas.push(account);
    accounts.push(account);
  }
  const sourcePositionAreas = areaCounts.flatMap((count, index) =>
    Array.from({ length: count }, () => index + 1)
  );
  const positionCounts = new Map();
  for (let index = 0; index < sourcePositionAreas.length; index += 1) {
    const areaNumber = sourcePositionAreas[index];
    const itemNumber = (positionCounts.get(areaNumber) ?? 0) + 1;
    positionCounts.set(areaNumber, itemNumber);
    const code = `OB26-26-${String(areaNumber).padStart(2, "0")}-${String(itemNumber).padStart(3, "0")}`;
    const account = {
      id: 300 + index,
      code,
      name: `Area ${areaNumber} - item ${itemNumber}`,
      areaNumber,
      plan_id: relation(42, "Kostenpositionen OB26 2026"),
      root_plan_id: relation(42, "Kostenpositionen OB26 2026"),
      company_id: relation(1, "Openbeatz")
    };
    positions.push(account);
    accounts.push(account);
  }

  const budget = { id: 50, name: "OB26 2026 – Festivalbudget", state: "draft" };
  const applicabilities = plans.flatMap((plan) =>
    ["purchase_order", "bill"].map((business_domain) => ({
      analytic_plan_id: relation(plan.id, plan.name),
      business_domain,
      applicability: "mandatory",
      company_id: relation(1, "Openbeatz")
    }))
  );
  applicabilities.push(
    ...plans.map((plan) => ({
      analytic_plan_id: relation(plan.id, plan.name),
      business_domain: "general",
      applicability: "mandatory",
      company_id: relation(1, "Openbeatz"),
      product_categ_id: relation(2, "Expenses")
    }))
  );
  const budgetLines = positions.map((position, index) => ({
    id: 1000 + index,
    budget_analytic_id: relation(budget.id, budget.name),
    account_id: relation(100, "Openbeatz Festival 2026"),
    x_plan41_id: relation(areas[position.areaNumber - 1].id, areas[position.areaNumber - 1].name),
    x_plan42_id: relation(position.id, position.name),
    budget_amount: 0
  }));

  const products = [];
  const variants = [];
  const distributionRules = [];
  for (let index = 0; index < 12; index += 1) {
    const position = index === 0 ? positions[17] : positions[index - 1];
    const productCode = `OB26-${position.code.slice(8)}`;
    const product = {
      id: 500 + index,
      default_code: productCode,
      name: productCode === "OB26-02-005" ? "Hackschnitzel" : position.name,
      type: index === 0 ? "consu" : "service",
      purchase_ok: true,
      sale_ok: false
    };
    const variant = {
      id: 700 + index,
      default_code: productCode,
      product_tmpl_id: relation(product.id, product.name)
    };
    const area = areas[position.areaNumber - 1];
    distributionRules.push({
      id: 900 + index,
      product_id: relation(variant.id, product.name),
      company_id: relation(1, "Openbeatz"),
      analytic_distribution: { [`100,${area.id},${position.id}`]: 100 }
    });
    products.push(product);
    variants.push(variant);
  }

  return {
    plans,
    applicabilities,
    accounts,
    budgets: [budget],
    budgetLines,
    products,
    variants,
    distributionRules,
    productCategories: [
      "Personal",
      "Anschaffungen / Abschreibungen",
      "Unterjährig Kosten",
      "Weiterberechnungen Ausgaben",
      "Bühnen",
      "Infrastruktur"
    ].map((name, index) => ({
      id: 20 + index,
      complete_name: `OpenBeatz / Festival 2026 / Beschaffung / ${name}`,
      property_account_expense_categ_id: relation(908, "Wareneingang 19 % Vorsteuer")
    })),
    models: [{ id: 10, model: "x_openbeatz_ai_request", name: "OpenBeatz AI Request" }],
    suppliers: [],
    aiRequestFields: [
      "x_name",
      "x_studio_approval_status",
      "x_studio_capability",
      "x_studio_correlation_id",
      "x_studio_evidence",
      "x_studio_mailing",
      "x_studio_proposal",
      "x_studio_provider",
      "x_studio_status",
      "x_studio_suggested_actions",
      "x_studio_many2one_1"
    ].map((name) => ({ name }))
  };
};

describe("OB26 Odoo audit", () => {
  it("recognizes the current Odoo names and an active SKU-free good without counting archived placeholders", () => {
    const data = fixture();
    data.plans[1].name = "Kostenbereiche";
    data.plans[2].name = "Kostenpositionen";
    data.budgets[0].name = "Festivalbudget OB26 2026";
    data.products.forEach((product) => {
      product.active = false;
    });
    data.products.push({
      id: 900,
      name: "Hackschnitzel",
      default_code: false,
      active: true,
      type: "consu",
      purchase_ok: true,
      sale_ok: false,
      seller_ids: [],
      categ_id: relation(99, "OpenBeatz / Festival 2026 / Beschaffung / Material & Anschaffungen")
    });
    data.variants.push({ id: 901, product_tmpl_id: relation(900, "Hackschnitzel") });
    data.distributionRules.push({
      id: 902,
      product_id: relation(901, "Hackschnitzel"),
      company_id: relation(1, "Openbeatz"),
      analytic_distribution: {
        [`100,${data.accounts.find((account) => account.code === "OB26-AREA-02").id},${data.accounts.find((account) => account.code === "OB26-26-02-005").id}`]: 100
      }
    });

    const result = auditOb26Data(data);

    expect(result.issues).toEqual([]);
    expect(result.counts).toMatchObject({
      analyticPlans: 3,
      costAreas: 16,
      costPositions: 213,
      budgetLines: 213,
      procurementProducts: 1,
      procurementProductTypes: { consu: 1 },
      productsWithValidBudgetDistribution: 1
    });
    expect(result.pending).toContain("procurement_supplier_terms_missing");
    expect(result.pending).toContain("festival_budget_not_open");
  });

  it("rejects duplicate budget coverage and a position assigned to the wrong cost area", () => {
    const data = fixture();
    const duplicatedPosition = data.budgetLines[1].x_plan42_id;
    data.budgetLines[0].x_plan42_id = duplicatedPosition;
    data.budgetLines[2].x_plan41_id = relation(202, "Area 2");

    const result = auditOb26Data(data);

    expect(result.issues).toContain("budget_position_coverage_incomplete");
    expect(result.issues).toContain("budget_line_analytic_mapping_invalid");
  });

  it("detects when a purchase order or vendor bill can omit a budget dimension", () => {
    const data = fixture();
    data.applicabilities = data.applicabilities.filter(
      (rule) => !(rule.analytic_plan_id[0] === 42 && rule.business_domain === "bill")
    );

    const result = auditOb26Data(data);

    expect(result.issues).toContain("purchase_and_bill_analytic_enforcement_missing");
    expect(result.counts.mandatoryPurchaseAndBillPlanRules).toBe(5);
  });

  it("does not count category-restricted mandatory rules as universal coverage", () => {
    const data = fixture();
    const purchaseAreaRule = data.applicabilities.find(
      (rule) => rule.analytic_plan_id[0] === 41 && rule.business_domain === "purchase_order"
    );
    purchaseAreaRule.product_categ_id = relation(99, "Festival Procurement");

    const result = auditOb26Data(data);

    expect(result.issues).toContain("purchase_and_bill_analytic_enforcement_missing");
    expect(result.counts.mandatoryPurchaseAndBillPlanRules).toBe(5);
  });

  it("accepts a plan that is mandatory by default when it has no domain override", () => {
    const data = fixture();
    data.plans[0].default_applicability = "mandatory";
    data.applicabilities = data.applicabilities.filter(
      (rule) =>
        rule.analytic_plan_id[0] !== 1 ||
        (rule.business_domain !== "purchase_order" && rule.business_domain !== "bill")
    );

    const result = auditOb26Data(data);

    expect(result.issues).toEqual([]);
    expect(result.counts.mandatoryPurchaseAndBillPlanRules).toBe(6);
  });

  it("requires expense-category analytics on all three festival plans", () => {
    const data = fixture();
    data.applicabilities = data.applicabilities.filter(
      (rule) =>
        !(
          rule.analytic_plan_id[0] === 42 &&
          rule.business_domain === "general" &&
          rule.product_categ_id?.[0] === 2
        )
    );

    const result = auditOb26Data(data);

    expect(result.issues).toContain("expense_analytic_enforcement_missing");
    expect(result.counts.mandatoryExpensePlanRules).toBe(2);
  });

  it("reports distribution defaults that still point to archived product variants", () => {
    const data = fixture();
    data.products[0].active = false;
    data.variants[0].active = false;
    data.archivedVariants = [{ id: data.variants[0].id, active: false }];

    const result = auditOb26Data(data);

    expect(result.pending).toContain("archived_product_distribution_rules");
    expect(result.counts.archivedProductDistributionRules).toBe(1);
  });

  it("flags mixed-nature OB26 categories whose expense-account defaults need review", () => {
    const result = auditOb26Data(fixture());

    expect(result.pending).toContain("cost_category_account_review");
    expect(result.counts.costCategoriesNeedingAccountReview).toBe(6);
    expect(result.costCategoryAccountReview[0]).toEqual({
      name: "OpenBeatz / Festival 2026 / Beschaffung / Personal",
      currentExpenseAccount: "Wareneingang 19 % Vorsteuer"
    });
  });

  it("clears the merchandise-default warning after the category account changes", () => {
    const data = fixture();
    data.productCategories.forEach((category) => {
      category.property_account_expense_categ_id = relation(879, "Fremdleistungen");
    });

    const result = auditOb26Data(data);

    expect(result.pending).not.toContain("cost_category_account_review");
    expect(result.counts.costCategoriesNeedingAccountReview).toBe(0);
  });

  it("does not require a nonzero plan amount on every position", () => {
    const data = fixture();
    data.budgets[0].state = "open";
    data.budgetLines[0].budget_amount = 1000;

    const result = auditOb26Data(data);

    expect(result.pending).not.toContain("budget_amounts_not_entered");
    expect(result.pending).not.toContain("festival_budget_not_open");
    expect(result.counts.budgetAmountsEntered).toBe(1);
  });

  it("selects dynamic analytic columns from Odoo model metadata", () => {
    expect(
      budgetLineAuditFieldsFromMetadata([
        { name: "x_plan41_id" },
        { name: "x_plan42_id" },
        { name: "x_plan_whatever_id" },
        { name: "account_id" },
        null
      ])
    ).toEqual([
      "id",
      "budget_analytic_id",
      "account_id",
      "x_plan41_id",
      "x_plan42_id",
      "budget_amount"
    ]);
    expect(() => budgetLineAuditFieldsFromMetadata(null)).toThrow(/metadata must be an array/);
  });

  it("discovers budget-line columns from Odoo metadata before reading budget lines", async () => {
    const data = fixture();
    const requestedModels = [];
    const fetchImpl = vi.fn(async (url, options) => {
      const model = new URL(url).pathname.split("/")[3];
      const request = JSON.parse(options.body);
      requestedModels.push({ model, fields: request.fields, domain: request.domain });
      let result;
      if (model === "account.analytic.plan") result = data.plans;
      else if (model === "account.analytic.applicability") result = data.applicabilities;
      else if (model === "account.analytic.account") result = data.accounts;
      else if (model === "budget.analytic") result = data.budgets;
      else if (model === "budget.line") result = data.budgetLines;
      else if (model === "product.template") result = data.products;
      else if (model === "res.partner") result = data.suppliers;
      else if (model === "product.product") result = data.variants;
      else if (model === "account.analytic.distribution.model") result = data.distributionRules;
      else if (model === "ir.model") result = data.models;
      else if (model === "product.category") result = data.productCategories;
      else if (model === "ir.model.fields") {
        result = request.domain.some((term) => term.includes("budget.line"))
          ? [{ name: "x_plan41_id" }, { name: "x_plan42_id" }]
          : data.aiRequestFields;
      } else throw new Error(`Unexpected model ${model}`);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    });

    vi.useFakeTimers();
    try {
      const auditPromise = runOb26Audit(
        {
          url: new URL("https://openbeatz.odoo.com/"),
          apiKey: "test-key",
          database: "openbeatz",
          timeoutMs: 1000
        },
        fetchImpl
      );
      await vi.runAllTimersAsync();
      const result = await auditPromise;
      const metadataRead = requestedModels.findIndex(
        (request) =>
          request.model === "ir.model.fields" &&
          request.domain.some((term) => term.includes("budget.line"))
      );
      const budgetLineRead = requestedModels.findIndex(
        (request) => request.model === "budget.line"
      );
      expect(metadataRead).toBeGreaterThan(-1);
      expect(budgetLineRead).toBeGreaterThan(metadataRead);
      expect(requestedModels[budgetLineRead]?.fields).toContain("x_plan41_id");
      expect(requestedModels[budgetLineRead]?.fields).toContain("x_plan42_id");
      expect(requestedModels[budgetLineRead]?.fields).not.toContain("x_plan7_id");
      expect(
        requestedModels.some((request) => request.model === "account.analytic.applicability")
      ).toBe(true);
      expect(result.counts.budgetLinesWithAllAnalyticDimensions).toBe(213);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports incomplete prerequisites without rejecting analytic coding", () => {
    const result = auditOb26Data(fixture());

    expect(result.overall).toBe("incomplete");
    expect(result.issues).toEqual([]);
    expect(result.counts).toMatchObject({
      analyticPlans: 3,
      costAreas: 16,
      costPositions: 213,
      budgetLines: 213,
      budgetLinesWithAllAnalyticDimensions: 213,
      budgetAmountsEntered: 0,
      supplierPartners: 0,
      procurementProducts: 12,
      procurementProductTypes: { consu: 1, service: 11 },
      productsWithValidBudgetDistribution: 12,
      productDistributionRules: 12
    });
    expect(result.pending).toContain("budget_amounts_not_entered");
    expect(result.pending).toContain("supplier_catalog_empty");
    expect(result.pending).toContain("marketing_addon_missing");
    expect(result.pending).toContain("duplicate_studio_mailing_field_present");
    expect(result.marketing.studioAiRequestRequiredFieldCount).toBe(10);
    expect(result.marketing.studioAiRequestDuplicateMailingFieldPresent).toBe(true);
    expect(result.pending).toContain("get_source_connection_or_full_catalog_mode_missing");
    expect(result.pending).toContain("ticketpay_source_connection_or_allowlist_missing");
  });

  it("reports the explicit account-wide GET catalog mode instead of an obsolete allowlist", () => {
    const result = auditOb26Data(fixture(), {
      OPENBEATZ_GET_BEARER_TOKEN: "test-token",
      OPENBEATZ_GET_PROJECT_CATALOG_MODE: "all"
    });

    expect(result.marketing.sourceConnectionsConfigured).toMatchObject({
      getTokenConfigured: true,
      getFullCatalogModeConfigured: true
    });
    expect(result.pending).not.toContain("get_source_connection_or_full_catalog_mode_missing");
  });

  it("detects a product rule that points to a different budget position", () => {
    const data = fixture();
    data.distributionRules[0].analytic_distribution = { "100,201,302": 100 };

    const result = auditOb26Data(data);

    expect(result.issues).toContain("product_rule_mapping_invalid");
    expect(result.counts.productsWithValidBudgetDistribution).toBe(11);
  });

  it("flags Hackschnitzel when the product is configured as a service", () => {
    const data = fixture();
    const hackschnitzel = data.products.find((record) => record.default_code === "OB26-02-005");
    hackschnitzel.default_code = "";
    hackschnitzel.type = "service";

    const result = auditOb26Data(data);

    expect(result.issues).toContain("hackschnitzel_product_marked_as_service");
  });

  it("flags finance-only budget positions if they were imported as products", () => {
    const data = fixture();
    data.products[0].default_code = "OB26-10-001";

    const result = auditOb26Data(data);

    expect(result.issues).toContain("non_orderable_cost_categories_in_product_catalog");
    expect(result.counts.productsRequiringCatalogReview).toBe(1);
    expect(result.procurementCatalogReview.payrollAndPayrollTax).toBe(1);
  });

  it("classifies catalog review references independently of translated product names", () => {
    expect(catalogReviewCategoryForReference("OB26-04-021")).toBe("budgetReserves");
    expect(catalogReviewCategoryForReference("OB26-10-001")).toBe("payrollAndPayrollTax");
    expect(catalogReviewCategoryForReference("OB26-12-015")).toBe("financialCharges");
    expect(catalogReviewCategoryForReference("OB26-01-001")).toBeUndefined();
  });

  it("finds the festival analytic plan through its account instead of translated plan text", () => {
    const data = fixture();
    data.plans[0].name = "Projektplan OpenBeatz";
    data.plans[0].root_id = relation(1, "Projektplan OpenBeatz");

    const result = auditOb26Data(data);

    expect(result.issues).toEqual([]);
    expect(result.counts.analyticPlans).toBe(3);
  });

  it("reports an unconfigured catalog without forcing fabricated products", () => {
    const data = fixture();
    data.products = [];
    data.variants = [];
    data.distributionRules = [];

    const result = auditOb26Data(data);

    expect(result.issues).toEqual([]);
    expect(result.pending).toContain("procurement_catalog_not_configured");
    expect(result.counts).toMatchObject({
      procurementProducts: 0,
      productsWithValidBudgetDistribution: 0,
      productDistributionRules: 0
    });
  });

  it("validates secure JSON-2 configuration without exposing the API key", () => {
    const defaultConfig = parseOb26AuditConfig({ ODOO_API_KEY_RPC: "secret-key" });
    expect(defaultConfig.url.href).toBe("https://openbeatz.odoo.com/");
    expect(defaultConfig.database).toBeUndefined();
    expect(() =>
      parseOb26AuditConfig({ ODOO_URL: "http://openbeatz.odoo.com", ODOO_API_KEY_RPC: "key" })
    ).toThrow(/HTTPS/);
    expect(() =>
      parseOb26AuditConfig({
        ODOO_URL: "https://user:pass@openbeatz.odoo.com",
        ODOO_API_KEY_RPC: "key"
      })
    ).toThrow(/credentials/);
    expect(() => parseOb26AuditConfig({})).toThrow(
      "ODOO_API_KEY_MCP or ODOO_API_KEY_RPC is required"
    );
  });

  it("accepts the existing Odoo bot key name from the local env file", () => {
    const config = parseOb26AuditConfig({ OpenBeatz_AI_Bot_API_KEY_RPC: " bot-key " });

    expect(config.apiKey).toBe("bot-key");
  });

  it("accepts a native MCP credential without requiring JSON-2 access", () => {
    const config = parseOb26AuditConfig({ OpenBeatz_AI_Bot_API_KEY_MCP: " mcp-key " });

    expect(config.apiKey).toBeUndefined();
    expect(config.mcpToken).toBe("mcp-key");
  });

  it("builds the audit dataset through read-only native MCP tools", async () => {
    const data = fixture();
    const fieldText = [
      "field_name|display_name|type|sortable|groupable|readonly|dependencies",
      "x_plan41_id|Area|many2one|false|false|false|()",
      "x_plan42_id|Position|many2one|false|false|false|()"
    ].join("\n");
    const modelText = [
      "# Available Models (ir.model)",
      "id|model|description",
      "1|x_openbeatz_ai_request|AI request"
    ].join("\n");
    const resultText = (value) => ({
      isError: false,
      content: [{ type: "text", text: JSON.stringify(value) }]
    });
    const client = {
      initialize: vi.fn().mockResolvedValue({ protocolVersion: "2025-11-25", capabilities: {} }),
      callTool: vi.fn(async (name, args) => {
        if (name === "ai_tool_mcp_retrieve_initial_context") return resultText("context");
        if (name === "ai_tool_get_models") return resultText(modelText);
        if (name === "ai_tool_get_fields") return resultText(fieldText);
        if (name !== "ai_tool_search") throw new Error(`Unexpected MCP tool ${name}`);
        if (args.model_name === "product.product" && args.domain.includes("False"))
          return resultText([]);
        const rows = {
          "account.analytic.plan": data.plans,
          "account.analytic.account": data.accounts,
          "account.analytic.applicability": data.applicabilities,
          "budget.line": data.budgetLines,
          "product.template": data.products,
          "res.partner": data.suppliers,
          "product.product": data.variants,
          "account.analytic.distribution.model": data.distributionRules,
          "product.category": data.productCategories
        }[args.model_name];
        return resultText(rows ?? []);
      })
    };
    const config = {
      url: new URL("https://openbeatz.odoo.com/"),
      mcpToken: "test-mcp-token",
      timeoutMs: 1000
    };

    const report = await runOb26AuditWithNativeMcp(config, {}, () => client);

    expect(client.initialize).toHaveBeenCalledTimes(1);
    expect(
      client.callTool.mock.calls.filter(([name]) => name === "ai_tool_mcp_retrieve_initial_context")
    ).toHaveLength(1);
    expect(
      client.callTool.mock.calls.every(([name]) =>
        [
          "ai_tool_mcp_retrieve_initial_context",
          "ai_tool_get_models",
          "ai_tool_get_fields",
          "ai_tool_search"
        ].includes(name)
      )
    ).toBe(true);
    expect(report.counts).toMatchObject({
      analyticPlans: 3,
      costAreas: 16,
      costPositions: 213,
      budgetLines: 213,
      mandatoryExpensePlanRules: 3
    });
  });

  it("uses bounded read-only JSON-2 calls and never includes response bodies in errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("token-that-must-not-leak", { status: 403 }));
    const read = createOdooJson2Reader(
      {
        url: new URL("https://openbeatz.odoo.com/"),
        apiKey: "secret-key",
        database: "openbeatz",
        timeoutMs: 1000
      },
      fetchImpl
    );

    await expect(read({ model: "budget.line", fields: ["id"], limit: 1 })).rejects.toThrow(
      "Odoo JSON-2 read failed for budget.line (HTTP 403)"
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url.href).toBe("https://openbeatz.odoo.com/json/2/budget.line/search_read");
    expect(options.method).toBe("POST");
    expect(options.headers.authorization).toBe("Bearer secret-key");
    expect(options.headers["x-odoo-database"]).toBe("openbeatz");
    expect(JSON.parse(options.body)).toEqual({ domain: [], fields: ["id"], limit: 1 });
  });

  it("omits the database header when a single-database host does not require it", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json([]));
    const read = createOdooJson2Reader(
      {
        url: new URL("https://openbeatz.odoo.com/"),
        apiKey: "secret-key",
        timeoutMs: 1000
      },
      fetchImpl
    );

    await read({ model: "budget.line", fields: ["id"], limit: 1 });

    const [, options] = fetchImpl.mock.calls[0];
    expect(options.headers).not.toHaveProperty("x-odoo-database");
  });
});

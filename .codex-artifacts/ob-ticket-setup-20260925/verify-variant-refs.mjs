import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const folder = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(folder, "..", "..");
const updates = JSON.parse(await fs.readFile(path.join(folder, "variant-reference-updates.json"), "utf8"));
const env = await fs.readFile(path.join(root, ".env"), "utf8");
const apiKey = env
  .split(/\r?\n/)
  .find((line) => line.startsWith("OpenBeatz_AI_Bot_API_KEY_RPC="))
  ?.split("=")
  .slice(1)
  .join("=")
  .trim()
  .replace(/^["']|["']$/g, "");
if (!apiKey) throw new Error("Odoo key not configured");

const response = await fetch("https://openbeatz.odoo.com/json/2/product.product/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    domain: [["id", "in", updates.map(({ id }) => id)]],
    fields: ["id", "default_code"],
    limit: updates.length
  })
});
if (!response.ok) throw new Error(`Odoo read failed (HTTP ${response.status})`);
const actual = await response.json();
const byId = new Map(actual.map(({ id, default_code }) => [id, default_code]));
const mismatches = updates.filter(({ id, code }) => byId.get(id) !== code);
const missing = updates.filter(({ id }) => !byId.has(id));
const productResponse = await fetch("https://openbeatz.odoo.com/json/2/product.template/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    domain: [["categ_id", "=", 29]],
    fields: ["id", "sale_ok", "purchase_ok", "active", "list_price"],
    limit: 100
  })
});
if (!productResponse.ok) throw new Error(`Odoo product read failed (HTTP ${productResponse.status})`);
const templates = await productResponse.json();
if (!Array.isArray(templates)) throw new Error("Odoo product read returned invalid rows");
const variantResponse = await fetch("https://openbeatz.odoo.com/json/2/product.product/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    domain: [["categ_id", "=", 29]],
    fields: ["id", "default_code", "product_tmpl_id"],
    limit: 200
  })
});
if (!variantResponse.ok) throw new Error(`Odoo variant read failed (HTTP ${variantResponse.status})`);
const allVariants = await variantResponse.json();
if (!Array.isArray(allVariants)) throw new Error("Odoo variant read returned invalid rows");
const plansResponse = await fetch("https://openbeatz.odoo.com/json/2/account.analytic.plan/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    fields: ["id", "name", "root_id", "default_applicability"],
    limit: 100
  })
});
if (!plansResponse.ok) throw new Error(`Odoo analytic-plan read failed (HTTP ${plansResponse.status})`);
const plans = await plansResponse.json();
if (!Array.isArray(plans)) throw new Error("Odoo analytic-plan read returned invalid rows");
const applicabilityResponse = await fetch("https://openbeatz.odoo.com/json/2/account.analytic.applicability/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    fields: ["analytic_plan_id", "business_domain", "applicability", "account_prefix", "product_categ_id"],
    limit: 500
  })
});
if (!applicabilityResponse.ok)
  throw new Error(`Odoo analytic-applicability read failed (HTTP ${applicabilityResponse.status})`);
const applicability = await applicabilityResponse.json();
if (!Array.isArray(applicability))
  throw new Error("Odoo analytic-applicability read returned invalid rows");
const planName = new Map(plans.map(({ id, name }) => [id, name]));
const applicabilitySummary = applicability
  .filter(({ business_domain }) => ["purchase_order", "bill", "sale_order", "invoice"].includes(business_domain))
  .map(({ analytic_plan_id, business_domain, applicability: level, account_prefix, product_categ_id }) => ({
    plan: Array.isArray(analytic_plan_id) ? planName.get(analytic_plan_id[0]) : undefined,
    domain: business_domain,
    level,
    scoped: Boolean(account_prefix || product_categ_id)
  }));
const variants = new Set(updates.map(({ templateId }) => templateId));
const templateIds = new Set(templates.map(({ id }) => id));
const variantRefs = allVariants.map(({ default_code }) => default_code).filter(Boolean);
const uniqueVariantRefs = new Set(variantRefs);
const safeTemplates = templates.filter(
  ({ sale_ok, purchase_ok, active, list_price }) =>
    sale_ok === false && purchase_ok === false && active === true && list_price === 0
);
process.stdout.write(JSON.stringify({
  expected: updates.length,
  found: actual.length,
  matched: updates.length - mismatches.length,
  mismatches: mismatches.length,
  missing: missing.length,
  catalogTemplates: templates.length,
  catalogVariants: allVariants.length,
  variantReferencesUnique: uniqueVariantRefs.size === variantRefs.length,
  catalogTemplatesAllNonSaleableAtZeroPrice: safeTemplates.length === templates.length,
  templatesRepresentedInReferenceWorkbook: variants.size,
  templateIdsOutsideCatalog: [...variants].filter((id) => !templateIds.has(id)).length,
  analyticApplicability: applicabilitySummary
}) + "\n");
if (
  mismatches.length ||
  missing.length ||
  safeTemplates.length !== templates.length ||
  uniqueVariantRefs.size !== variantRefs.length ||
  [...variants].some((id) => !templateIds.has(id))
) process.exitCode = 1;

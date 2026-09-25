import fs from "node:fs/promises";
import { FileBlob, SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const sourcePath = "C:/Users/ReyDa/Downloads/OpenBeatz_Ticketartikel_Stamm_und_Mapping.xlsx";
const env = await fs.readFile(`${root}/.env`, "utf8");
const apiKey = env
  .split(/\r?\n/)
  .find((line) => line.startsWith("OpenBeatz_AI_Bot_API_KEY_RPC="))
  ?.split("=")
  .slice(1)
  .join("=")
  .trim()
  .replace(/^["']|["']$/g, "");
if (!apiKey) throw new Error("Odoo key not configured");

const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
const variantRows = source.worksheets.getItem("Varianten").getRange("A6:I142").values
  .filter((row) => typeof row[0] === "string" && row[0] !== "");
const templateRows = source.worksheets.getItem("Artikelstamm").getRange("A6:G28").values
  .filter((row) => typeof row[0] === "string" && row[0] !== "");
const historyRows = source.worksheets.getItem("Historische Zuordnung").getRange("A6:S1225").values
  .filter((row) => typeof row[6] === "string" && row[6] !== "");
const mappedVariants = new Set(historyRows.filter((row) => row[13] === "Mapped").map((row) => row[6]));
const excluded = new Set(["ACCESS-BACKSTAGE", "SPECIAL-OTHER", "GIFT-VOUCHER"]);
const sourceTemplates = new Map(templateRows.filter((row) => !excluded.has(row[0])).map((row) => [row[0], row]));
const specs = {
  "ADD-HELI": ["Hubschrauberrundflug", "Flugtag"], "ADD-RIDES": ["Riesenrad-Flatrate", null],
  "ADD-SKYDIVE": ["Tandem-Fallschirmsprung", "Sprungtag"], "ADM-FEST": ["Festivalticket", "Ticket-Ausführung"],
  "BUS-SHUTTLE": ["Festivalbus-Shuttle", "Busfahrt"], "CAMP-CAR": ["Car Camping", null],
  "CAMP-DRINK": ["Getränke-Vorbestellung Camping", "Getränkepaket"], "CAMP-PASS": ["Camping-Pass", "Campingart"],
  "CAMP-POWER": ["Stromanschluss Camping", null], "CAMP-TOILET": ["Private Camping-Toilette", null],
  "DELUXECAMP-TENT": ["Deluxe-Camping-Unterkunft", "Unterkunft"], "EASYCAMP-ADDON": ["Easy-Camping-Zusatzartikel", "Zubehör"],
  "EASYCAMP-PICKUP": ["Easy-Camping-Abholartikel", "Abholartikel"], "EASYCAMP-TENT": ["Easy-Camping-Zelt", "Zelt-Ausführung"],
  "HOSP-BREAKFAST": ["Breakfast Club", null], "LOCKER-CAMP": ["Schließfach Camping", "Schließfachausführung Camping"],
  "LOCKER-INFIELD": ["Schließfach Festivalgelände", "Schließfachausführung Festival"], "PARK-FEST": ["Festival-Parkplatz", "Parkdauer"],
  "UPG-TICKET": ["Ticket-Upgrade-Service", null], "VIP-TABLE": ["VIP-Tischpaket", "Tisch-Ausführung"]
};
const normalize = (variant, template) => {
  const raw = String(variant[3]);
  const prefix = `${template[1]} · `;
  const stripped = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
  if (stripped === template[1] && String(variant[0]).endsWith("__ALL")) return "Alle Tage";
  return stripped.replaceAll("General admission", "Regulär").replaceAll("Two days", "2 Tage")
    .replaceAll("Weekend", "Wochenende").replaceAll("Day", "Tag").replaceAll("Fri", "Freitag")
    .replaceAll("Sat", "Samstag").replaceAll("Sun", "Sonntag").replaceAll("Thu", "Donnerstag")
    .replaceAll("afternoon evening", "Nachmittag und Abend").replaceAll("afternoon", "Nachmittag")
    .replaceAll("evening", "Abend").replaceAll("High table", "Stehtisch").replaceAll("Table", "Tisch")
    .replaceAll("Large", "Groß").replaceAll("Small", "Klein").replaceAll("adapter", "Adapter")
    .replaceAll("Powerbank", "Powerbank").replaceAll("Air mattresses included", "inkl. Luftmatratzen")
    .replaceAll("Dark mode", "Dark Mode").replaceAll("1P", "1 Person").replaceAll("2P", "2 Personen")
    .replaceAll("4P", "4 Personen").replaceAll("6P", "6 Personen");
};
const request = async (model, method, body) => {
  const response = await fetch(`https://openbeatz.odoo.com/json/2/${model}/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Odoo ${model}/${method} failed (HTTP ${response.status})`);
  return response.json();
};
const templates = await request("product.template", "search_read", {
  domain: [["categ_id", "=", 29]], fields: ["id", "name", "default_code"], limit: 100
});
const templateByName = new Map(templates.map((row) => [row.name, row]));
const sourceOptions = new Map();
for (const variant of variantRows) {
  if (excluded.has(variant[1]) || !mappedVariants.has(variant[0])) continue;
  const sourceTemplate = sourceTemplates.get(variant[1]);
  const option = specs[variant[1]][1] ? normalize(variant, sourceTemplate) : null;
  sourceOptions.set(`${variant[1]}:${option ?? ""}`, variant[0]);
}
const products = await request("product.product", "search_read", {
  domain: [["categ_id", "=", 29]],
  fields: ["id", "product_tmpl_id", "product_template_variant_value_ids", "default_code"],
  limit: 200
});
const valueIds = [...new Set(products.flatMap((row) => row.product_template_variant_value_ids))];
const values = await request("product.template.attribute.value", "search_read", {
  domain: [["id", "in", valueIds]], fields: ["id", "name", "attribute_id"], limit: 200
});
const valueById = new Map(values.map((row) => [row.id, row]));
const codeByTemplateId = new Map(
  templates.map((row) => [row.id, Object.entries(specs).find(([, spec]) => spec[0] === row.name)?.[0]])
);
const updates = [];
const unresolved = [];
for (const product of products) {
  const templateCode = codeByTemplateId.get(product.product_tmpl_id[0]);
  if (!templateCode || !specs[templateCode]) continue;
  const option = product.product_template_variant_value_ids.length
    ? valueById.get(product.product_template_variant_value_ids[0])?.name
    : null;
  const sourceCode = sourceOptions.get(`${templateCode}:${option ?? ""}`);
  if (!sourceCode) {
    unresolved.push({ productId: product.id, templateCode, option: option ?? null });
    continue;
  }
  if (product.default_code !== sourceCode)
    updates.push({ id: product.id, templateId: product.product_tmpl_id[0], templateCode, code: sourceCode });
}
if (unresolved.length) throw new Error(`Unresolved variants: ${JSON.stringify(unresolved)}`);
if (updates.length !== 119)
  throw new Error(`Expected 118 multivariant refs plus one singleton correction; found ${updates.length}`);
const productById = new Map(products.map((row) => [row.id, row]));
const variantBook = Workbook.create();
const variantSheet = variantBook.worksheets.add("Varianten-Referenzen");
variantSheet.getRange("A1:D1").values = [["Database ID", "Internal Reference", "Artikel", "Attributwert"]];
variantSheet.getRange(`A2:D${updates.length + 1}`).values = updates.map(({ id, code }) => {
  const product = productById.get(id);
  const templateCode = code.split("__")[0];
  const attributeValue = product.product_template_variant_value_ids.length
    ? valueById.get(product.product_template_variant_value_ids[0])?.name ?? ""
    : "";
  return [id, code, templateByName.get(specs[templateCode]?.[0])?.name ?? product.product_tmpl_id[1], attributeValue];
});
variantSheet.showGridLines = false;
variantSheet.freezePanes.freezeRows(1);
variantSheet.getRange(`A1:D${updates.length + 1}`).format.font = { name: "Aptos", size: 11, color: "#1D2939" };
variantSheet.getRange("A1:A121").format.columnWidth = 17;
variantSheet.getRange("B1:B121").format.columnWidth = 45;
variantSheet.getRange("C1:C121").format.columnWidth = 38;
variantSheet.getRange("D1:D121").format.columnWidth = 62;
variantSheet.getRange("A2:D121").format.fill = "#FFFFFF";
variantSheet.getRange("A1:D1").format = { fill: "#163A5F", font: { name: "Aptos", bold: true, color: "#FFFFFF", size: 11 } };
const output = `${root}/.codex-artifacts/ob-ticket-setup-20260925/Ticketartikel_Varianten_Referenzen.xlsx`;
await (await SpreadsheetFile.exportXlsx(variantBook)).save(output);
process.stdout.write(`Prepared ${updates.length} variant-reference corrections for Odoo import; five references already matched.\n`);
await fs.writeFile(
  `${root}/.codex-artifacts/ob-ticket-setup-20260925/variant-reference-updates.json`,
  JSON.stringify(updates),
  "utf8"
);

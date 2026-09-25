import fs from "node:fs/promises";
import path from "node:path";
import { FileBlob, SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const projectRoot = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const sourcePath = "C:/Users/ReyDa/Downloads/OpenBeatz_Ticketartikel_Stamm_und_Mapping.xlsx";
const outputDir = path.join(projectRoot, "outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096");

const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
const templateRows = source.worksheets
  .getItem("Artikelstamm")
  .getRange("A6:G28")
  .values.filter((row) => typeof row[0] === "string" && row[0] !== "");
const variantRows = source.worksheets
  .getItem("Varianten")
  .getRange("A6:I142")
  .values.filter((row) => typeof row[0] === "string" && row[0] !== "");
const historyRows = source.worksheets
  .getItem("Historische Zuordnung")
  .getRange("A6:S1225")
  .values.filter((row) => typeof row[6] === "string" && row[6] !== "");

const mappedVariants = new Set(
  historyRows.filter((row) => row[13] === "Mapped").map((row) => row[6])
);
const excludedTemplates = new Set([
  "ACCESS-BACKSTAGE", // no approved mapping
  "SPECIAL-OTHER", // miscellaneous review-only items
  "GIFT-VOUCHER" // requires voucher/liability accounting, not a generic sales product
]);
const stagedTemplates = templateRows.filter((row) => !excludedTemplates.has(row[0]));
const stagedVariants = variantRows.filter(
  (row) => !excludedTemplates.has(row[1]) && mappedVariants.has(row[0])
);
const templateSpecs = {
  "ADD-HELI": ["Hubschrauberrundflug", "Flugtag", "service"],
  "ADD-RIDES": ["Riesenrad-Flatrate", null, "service"],
  "ADD-SKYDIVE": ["Tandem-Fallschirmsprung", "Sprungtag", "service"],
  "ADM-FEST": ["Festivalticket", "Ticket-Ausführung", "service"],
  "BUS-SHUTTLE": ["Festivalbus-Shuttle", "Busfahrt", "service"],
  "CAMP-CAR": ["Car Camping", null, "service"],
  "CAMP-DRINK": ["Getränke-Vorbestellung Camping", "Getränkepaket", "consu"],
  "CAMP-PASS": ["Camping-Pass", "Campingart", "service"],
  "CAMP-POWER": ["Stromanschluss Camping", null, "service"],
  "CAMP-TOILET": ["Private Camping-Toilette", null, "service"],
  "DELUXECAMP-TENT": ["Deluxe-Camping-Unterkunft", "Unterkunft", "service"],
  "EASYCAMP-ADDON": ["Easy-Camping-Zusatzartikel", "Zubehör", "service"],
  "EASYCAMP-PICKUP": ["Easy-Camping-Abholartikel", "Abholartikel", "service"],
  "EASYCAMP-TENT": ["Easy-Camping-Zelt", "Zelt-Ausführung", "service"],
  "HOSP-BREAKFAST": ["Breakfast Club", null, "service"],
  "LOCKER-CAMP": ["Schließfach Camping", "Schließfachausführung Camping", "service"],
  "LOCKER-INFIELD": ["Schließfach Festivalgelände", "Schließfachausführung Festival", "service"],
  "PARK-FEST": ["Festival-Parkplatz", "Parkdauer", "service"],
  "UPG-TICKET": ["Ticket-Upgrade-Service", null, "service"],
  "VIP-TABLE": ["VIP-Tischpaket", "Tisch-Ausführung", "service"]
};
const normalizeOption = (variant, template) => {
  const raw = String(variant[3]);
  const prefix = `${template[1]} · `;
  const stripped = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
  if (stripped === template[1] && String(variant[0]).endsWith("__ALL")) return "Alle Tage";
  return stripped
    .replaceAll("General admission", "Regulär")
    .replaceAll("Two days", "2 Tage")
    .replaceAll("Weekend", "Wochenende")
    .replaceAll("Day", "Tag")
    .replaceAll("Fri", "Freitag")
    .replaceAll("Sat", "Samstag")
    .replaceAll("Sun", "Sonntag")
    .replaceAll("Thu", "Donnerstag")
    .replaceAll("afternoon evening", "Nachmittag und Abend")
    .replaceAll("afternoon", "Nachmittag")
    .replaceAll("evening", "Abend")
    .replaceAll("High table", "Stehtisch")
    .replaceAll("Table", "Tisch")
    .replaceAll("Large", "Groß")
    .replaceAll("Small", "Klein")
    .replaceAll("adapter", "Adapter")
    .replaceAll("Powerbank", "Powerbank")
    .replaceAll("Air mattresses included", "inkl. Luftmatratzen")
    .replaceAll("Dark mode", "Dark Mode")
    .replaceAll("1P", "1 Person")
    .replaceAll("2P", "2 Personen")
    .replaceAll("4P", "4 Personen")
    .replaceAll("6P", "6 Personen");
};
const optionRows = stagedVariants.map((variant) => {
  const template = stagedTemplates.find((item) => item[0] === variant[1]);
  if (!template) throw new Error(`Missing template for ${variant[0]}`);
  return { variant, option: normalizeOption(variant, template) };
});
if (templateRows.length !== 23 || variantRows.length !== 137)
  throw new Error("Ticket article source workbook changed; rebuild the mapping deliberately");
if (stagedTemplates.length !== 20 || stagedVariants.length !== 125)
  throw new Error("Staging counts changed; inspect review-only variants before import");
for (const template of stagedTemplates) {
  const values = optionRows.filter((row) => row.variant[1] === template[0]).map((row) => row.option);
  if (new Set(values).size !== values.length || values.some((value) => value.includes(",")))
    throw new Error(`Duplicate or comma-containing option labels for ${template[0]}`);
  if (!templateSpecs[template[0]]) throw new Error(`Missing Odoo template rule for ${template[0]}`);
  if ((values.length > 1) !== Boolean(templateSpecs[template[0]][1]))
    throw new Error(`Attribute multiplicity mismatch for ${template[0]}`);
}
await fs.writeFile(
  path.join(projectRoot, ".codex-artifacts/ob-ticket-setup-20260925/variant-labels.json"),
  JSON.stringify(stagedVariants.map((row) => ({ code: row[0], template: row[1], label: row[3] }))),
  "utf8"
);

const formatImportSheet = (sheet, columns, rowCount) => {
  const lastColumn = columns.at(-1)[0];
  sheet.showGridLines = false;
  sheet.freezePanes.freezeRows(1);
  sheet.getRange(`A1:${lastColumn}${rowCount + 1}`).format.font = {
    name: "Aptos",
    size: 11,
    color: "#1D2939"
  };
  for (const [column, width] of columns)
    sheet.getRange(`${column}1:${column}${rowCount + 1}`).format.columnWidth = width;
  sheet.getRange(`A2:${lastColumn}${rowCount + 1}`).format.fill = "#FFFFFF";
  sheet.getRange(`A1:${lastColumn}1`).format = {
    fill: "#163A5F",
    font: { name: "Aptos", bold: true, color: "#FFFFFF", size: 11 }
  };
  sheet.getRange(`A1:${lastColumn}1`).format.rowHeight = 28;
};

const attributeBook = Workbook.create();
const attributeSheet = attributeBook.worksheets.add("Attribute");
attributeSheet.getRange("A1:E1").values = [
  ["External ID", "Attribute", "Display Type", "Variant Creation Mode", "Values / Value"]
];
const attributeRows = [];
for (const template of stagedTemplates) {
  const code = template[0];
  const attrName = templateSpecs[code][1];
  if (!attrName) continue;
  const values = optionRows.filter((row) => row.variant[1] === code).map((row) => row.option);
  for (const [index, value] of values.entries())
    attributeRows.push(index === 0
      ? [`openbeatz_option_${code.toLowerCase().replaceAll("-", "_")}`, attrName, "Auswählen", "Sofort", value]
      : [null, null, null, null, value]);
}
attributeSheet.getRange(`A2:E${attributeRows.length + 1}`).values = attributeRows;
formatImportSheet(
  attributeSheet,
  [
    ["A", 42],
    ["B", 33],
    ["C", 18],
    ["D", 23],
    ["E", 74]
  ],
  attributeRows.length
);

const productBook = Workbook.create();
const productSheet = productBook.worksheets.add("Artikel");
productSheet.getRange("A1:J1").values = [
  [
    "External ID",
    "Name",
    "Internal Reference",
    "Product Category",
    "Product Type",
    "Can be Sold",
    "Can be Purchased",
    "Sales Price",
    "Product Attributes / Attribute",
    "Product Attributes / Values / Database ID"
  ]
];
productSheet.getRange(`A2:J${stagedTemplates.length + 1}`).values = stagedTemplates.map(
  (row) => {
    const code = row[0];
    const values = optionRows.filter((item) => item.variant[1] === code).map((item) => item.option);
    if (values.length === 0) throw new Error(`No mapped variant for ${code}`);
    return [
      `openbeatz_ticket_${code.toLowerCase().replaceAll("-", "_")}`,
      templateSpecs[code][0],
      code,
      "OpenBeatz / Ticketkatalog",
      templateSpecs[code][2],
      false,
      false,
      0,
      templateSpecs[code][1],
      templateSpecs[code][1] ? values.join(",") : null
    ];
  }
);
formatImportSheet(
  productSheet,
  [
    ["A", 40],
    ["B", 36],
    ["C", 22],
    ["D", 36],
    ["E", 20],
    ["F", 17],
    ["G", 20],
    ["H", 18],
    ["I", 31],
    ["J", 86]
  ],
  stagedTemplates.length
);

const env = await fs.readFile(path.join(projectRoot, ".env"), "utf8");
const keyLine = env.split(/\r?\n/).find((line) => line.startsWith("OpenBeatz_AI_Bot_API_KEY_RPC="));
if (!keyLine) throw new Error("Existing Odoo read-only bot key is missing");
const apiKey = keyLine.slice(keyLine.indexOf("=") + 1).replace(/^['"]|['"]$/g, "");
const odooRead = async (model, parameters) => {
  const result = await fetch(`https://openbeatz.odoo.com/json/2/${model}/search_read`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      accept: "application/json",
      "content-type": "application/json"
    },
    body: JSON.stringify(parameters)
  });
  if (!result.ok) throw new Error(`Odoo ${model} read failed (HTTP ${result.status})`);
  return result.json();
};
const response = await fetch("https://openbeatz.odoo.com/json/2/budget.line/search_read", {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    accept: "application/json",
    "content-type": "application/json"
  },
  body: JSON.stringify({
    domain: [["budget_analytic_id", "=", 10]],
    fields: [
      "id",
      "budget_analytic_id",
      "account_id",
      "x_plan7_id",
      "x_plan8_id",
      "budget_amount"
    ],
    limit: 500
  })
});
if (!response.ok) throw new Error(`Odoo budget read failed (HTTP ${response.status})`);
const budgetRows = await response.json();
if (!Array.isArray(budgetRows) || budgetRows.length !== 213)
  throw new Error("Expected 213 existing OB26 budget lines; inspect tenant before preparing plan sheet");
if (
  budgetRows.some(
    (row) =>
      row.budget_analytic_id?.[1] !== "Festivalbudget OB26 2026" ||
      !row.account_id?.[1] ||
      !row.x_plan7_id?.[1] ||
      !row.x_plan8_id?.[1] ||
      row.budget_amount !== 0
  )
)
  throw new Error("OB26 budget dimensions or amounts changed; do not overwrite existing plans");
budgetRows.sort((left, right) =>
  String(left.x_plan8_id[1]).localeCompare(String(right.x_plan8_id[1]), "de")
);

const expectedNames = stagedTemplates.map((row) => templateSpecs[row[0]][1]).filter(Boolean);
const attributes = await odooRead("product.attribute", {
  domain: [["name", "in", expectedNames]],
  fields: ["id", "name", "value_ids", "active"],
  limit: 100
});
if (!Array.isArray(attributes) || attributes.length !== 14 || attributes.some((row) => !row.active))
  throw new Error("Expected exactly fourteen active Odoo ticket attributes");
const attrByName = new Map(attributes.map((row) => [row.name, row]));
if (attrByName.size !== 14) throw new Error("Duplicate Odoo attribute names");
const valueRows = await odooRead("product.attribute.value", {
  domain: [["attribute_id", "in", attributes.map((row) => row.id)]],
  fields: ["id", "name", "attribute_id"],
  limit: 200
});
if (!Array.isArray(valueRows) || valueRows.length !== 119)
  throw new Error("Expected 119 active attribute values in Odoo");
const valueByKey = new Map(valueRows.map((row) => [`${row.attribute_id[0]}:${row.name}`, row.id]));
if (valueByKey.size !== valueRows.length) throw new Error("Duplicate values within an attribute");
const odooValueId = (templateCode, option) => {
  const attribute = attrByName.get(templateSpecs[templateCode][1]);
  const valueId = attribute && valueByKey.get(`${attribute.id}:${option}`);
  if (!valueId) throw new Error(`Missing Odoo value for ${templateCode}: ${option}`);
  return valueId;
};
productSheet.getRange(`J2:J${stagedTemplates.length + 1}`).values = stagedTemplates.map((row) => {
  const code = row[0];
  if (!templateSpecs[code][1]) return [null];
  return [optionRows
    .filter((item) => item.variant[1] === code)
    .map((item) => odooValueId(code, item.option))
    .join(",")];
});

const mappingSheet = productBook.worksheets.add("Varianten und Regeln");
mappingSheet.getRange("A1:K1").values = [[
  "Variantencode",
  "Stammcode",
  "Stammname Odoo",
  "Attribut",
  "Attributwert",
  "Odoo-Wert-ID",
  "Zugang",
  "Besuchsdauer",
  "Tag(e)",
  "Camping-Bundle",
  "Historische Zuordnungen"
]];
mappingSheet.getRange(`A2:K${optionRows.length + 1}`).values = optionRows.map((item) => {
  const code = item.variant[1];
  const attribute = templateSpecs[code][1];
  return [
    item.variant[0], code, templateSpecs[code][0], attribute, item.option,
    attribute ? odooValueId(code, item.option) : null,
    item.variant[4] ?? null, item.variant[5] ?? null,
    item.variant[6] ?? null, item.variant[7] ?? null, item.variant[8] ?? null
  ];
});
formatImportSheet(mappingSheet, [
  ["A", 52], ["B", 23], ["C", 38], ["D", 35], ["E", 65], ["F", 17],
  ["G", 23], ["H", 23], ["I", 24], ["J", 24], ["K", 27]
], optionRows.length);

const ticketpaySnapshot = JSON.parse(await fs.readFile(
  path.join(projectRoot, ".codex-artifacts/ob-ticket-setup-20260925/ticketpay-catalog-snapshot.json"),
  "utf8"
));
const providerRows = ticketpaySnapshot.products.filter((row) => Number(row.eventId) === 125447);
if (providerRows.length !== 330) throw new Error("TicketPAY product snapshot changed");
const providerSheet = productBook.worksheets.add("TicketPAY OB27 Quelle");
providerSheet.getRange("A1:I1").values = [[
  "TicketPAY Produkt-ID", "Event-ID", "Name DE", "Status", "Betrag Cent",
  "USt-Satz Quelle", "Verkauf bis", "Artikelgruppe Quelle", "Variante Quelle"
]];
providerSheet.getRange(`A2:I${providerRows.length + 1}`).values = providerRows.map((row) => [
  row.id, row.eventId, row.nameDe, row.status, row.amountCents,
  row.vatPercentage, row.salesEnd, row.group?.nameDe ?? null, row.variant?.nameDe ?? null
]);
formatImportSheet(providerSheet, [
  ["A", 24], ["B", 16], ["C", 53], ["D", 18], ["E", 20],
  ["F", 20], ["G", 30], ["H", 42], ["I", 42]
], providerRows.length);

const budgetBook = Workbook.create();
const budgetSheet = budgetBook.worksheets.add("Planwerte OB26");
budgetSheet.getRange("A1:H1").values = [
  [
    "Odoo-Zeilen-ID",
    "Budget",
    "Projekt",
    "Kostenbereich",
    "Kostenposition",
    "Aktueller Plan EUR",
    "Freigegebener Plan EUR",
    "Freigabe / Quelle"
  ]
];
budgetSheet.getRange(`A2:H${budgetRows.length + 1}`).values = budgetRows.map((row) => [
  row.id,
  row.budget_analytic_id[1],
  row.account_id[1],
  row.x_plan7_id[1],
  row.x_plan8_id[1],
  row.budget_amount,
  null,
  null
]);
formatImportSheet(
  budgetSheet,
  [
    ["A", 18],
    ["B", 32],
    ["C", 42],
    ["D", 42],
    ["E", 75],
    ["F", 22],
    ["G", 25],
    ["H", 42]
  ],
  budgetRows.length
);
budgetSheet.getRange(`F2:G${budgetRows.length + 1}`).format.numberFormat = '#,##0.00 "€"';
budgetSheet.getRange(`G2:H${budgetRows.length + 1}`).format.fill = "#FFF4D6";

const notes = budgetBook.worksheets.add("Hinweise");
notes.showGridLines = false;
notes.getRange("A1:B6").values = [
  ["Zweck", "Planbeträge je bestehender OB26-Budgetzeile freigeben"],
  ["Stand", "Odoo-Livebestand vom 25.09.2026; 213 Zeilen, derzeit je 0 EUR"],
  ["Eingabe", "Nur Spalte G und die Freigabequelle in Spalte H ausfüllen"],
  ["Status", "Dieses Blatt ist kein ungeprüfter Direktimport nach Odoo"],
  ["Regel", "Keine Werte aus dem 2025er Sammelbetrag ableiten"],
  ["Abgleich", "Nach Freigabe bestehende Odoo-Zeilen aktualisieren und Budgetbericht prüfen"]
];
notes.getRange("A1:A6").format.font = { name: "Aptos", bold: true, color: "#163A5F" };
notes.getRange("A1:A6").format.columnWidth = 22;
notes.getRange("B1:B6").format.columnWidth = 85;

await fs.mkdir(outputDir, { recursive: true });
for (const [book, filename] of [
  [attributeBook, "Ticketartikel_Attribute_Odoo.xlsx"],
  [productBook, "Ticketartikel_Stamm_Odoo.xlsx"],
  [budgetBook, "OB26_Planwerte_Arbeitsblatt.xlsx"]
]) {
  const exported = await SpreadsheetFile.exportXlsx(book);
  await exported.save(path.join(outputDir, filename));
}

for (const [book, sheetName, range] of [
  [attributeBook, "Attribute", "A1:E6"],
  [productBook, "Artikel", "A1:J4"],
  [budgetBook, "Planwerte OB26", "A1:H4"]
]) {
  const result = await book.inspect({
    kind: "region",
    sheetId: sheetName,
    range,
    include: "values",
    maxChars: 2500
  });
  process.stdout.write(`${sheetName}: ${result.ndjson}\n`);
  const errors = await book.inspect({
    kind: "match",
    searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!",
    options: { useRegex: true, maxResults: 50 },
    summary: "formula error scan"
  });
  if (errors.ndjson.includes('"results":[') && !errors.ndjson.includes('"results":[]'))
    throw new Error(`Formula errors in ${sheetName}`);
  const preview = await book.render({ sheetName, range, scale: 1, format: "png" });
  await fs.writeFile(
    path.join(outputDir, `${sheetName.replaceAll(" ", "_")}_preview.png`),
    new Uint8Array(await preview.arrayBuffer())
  );
}
process.stdout.write(
  `Prepared ${stagedTemplates.length} non-saleable templates, ${stagedVariants.length} mapped variants, and ${budgetRows.length} budget planning rows.\n`
);

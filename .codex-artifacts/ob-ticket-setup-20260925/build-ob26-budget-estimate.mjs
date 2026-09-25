import fs from "node:fs/promises";
import { FileBlob, SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const sourcePath = `${root}/outputs/odoo-ob26-budget-roundtrip-20260925/02_OB26_Budgetplanung_und_Odoo_Update.xlsx`;
const outputDir = `${root}/outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096`;
const outputPath = `${outputDir}/OB26_Budget_Schaetzung_Entwurf.xlsx`;
const areaShares = new Map([
  ["Produktion", 0.1],
  ["Material & Anschaffungen", 0.03],
  ["Bühnen", 0.17],
  ["Creativ Produktion", 0.08],
  ["Creativ Marketing", 0.05],
  ["Dienstleistungen", 0.1],
  ["Infrastruktur", 0.08],
  ["Künstler", 0.25],
  ["Marketing", 0.05],
  ["Personal", 0.05],
  ["Backstage Bar", 0.01],
  ["Unterjährig Kosten", 0.01],
  ["Anschaffungen / Abschreibungen", 0.01],
  ["Weiterberechnungen Ausgaben", 0.01]
]);
const revenueAreas = new Set(["Einnahmen", "Einnahmen Weiterberechnungen"]);
const envelope = 1_100_000;

const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
const rows = source.worksheets.getItem("Budgeteingabe").getRange("A1:F214").values;
const [sourceHeaders, ...sourceRows] = rows;
if (
  sourceHeaders[0] !== "Kostenbereich (Info)" ||
  sourceHeaders[1] !== "Kostenpunkt (Info)" ||
  sourceHeaders[2] !== "Nummer (Info)" ||
  sourceHeaders[3] !== "budget_amount" ||
  sourceHeaders[4] !== "id" ||
  sourceRows.length !== 213
) {
  throw new Error("Unexpected Odoo budget workbook structure");
}

const areaCounts = new Map();
for (const row of sourceRows) areaCounts.set(row[0], (areaCounts.get(row[0]) ?? 0) + 1);
const shareTotal = [...areaShares.values()].reduce((sum, share) => sum + share, 0);
if (Math.abs(shareTotal - 1) > 1e-9) throw new Error(`Cost-area shares sum to ${shareTotal}`);
for (const area of areaCounts.keys()) {
  if (!revenueAreas.has(area) && !areaShares.has(area)) {
    throw new Error(`Missing estimate weight for cost area: ${area}`);
  }
}

const proposedByArea = new Map();
for (const [area, share] of areaShares) {
  const lineCount = areaCounts.get(area);
  if (!lineCount) throw new Error(`No budget lines found for ${area}`);
  const areaAmount = Math.round(envelope * share);
  const floor = Math.floor(areaAmount / lineCount);
  const remainder = areaAmount - floor * lineCount;
  proposedByArea.set(area, { areaAmount, lineCount, floor, remainder, assigned: 0 });
}

const importRows = [];
const totalRows = [];
for (const row of sourceRows) {
  const [area, position, code, currentAmount, externalId] = row;
  if (typeof externalId !== "string" || !externalId.startsWith("__import__.openbeatz_ob26_budget_line_")) {
    throw new Error(`Invalid external ID for OB26 budget line ${code}`);
  }
  if (currentAmount !== 0) throw new Error(`Unexpected live amount in source workbook for ${code}`);
  if (revenueAreas.has(area)) {
    totalRows.push({ area, position, code, externalId, amount: null, status: "Nicht geschätzt" });
    continue;
  }
  const allocation = proposedByArea.get(area);
  const amount = allocation.floor + (allocation.assigned < allocation.remainder ? 1 : 0);
  allocation.assigned += 1;
  importRows.push({ area, position, code, externalId, amount, status: "Schätzung" });
  totalRows.push({ area, position, code, externalId, amount, status: "Schätzung" });
}

for (const [area, allocation] of proposedByArea) {
  if (allocation.assigned !== allocation.lineCount || allocation.assigned * allocation.floor + allocation.remainder !== allocation.areaAmount) {
    throw new Error(`Allocation does not reconcile for ${area}`);
  }
}
if (importRows.length !== 167) throw new Error(`Expected 167 cost lines; got ${importRows.length}`);
if (importRows.reduce((sum, row) => sum + row.amount, 0) !== envelope) {
  throw new Error("Line estimates do not reconcile to the assumed envelope");
}

const workbook = Workbook.create();
const overview = workbook.worksheets.add("Übersicht");
const importer = workbook.worksheets.add("OdooImport");
const assumptions = workbook.worksheets.add("Annahmen");
const font = "Arial";

overview.showGridLines = false;
overview.getRange("B2:F2").merge();
overview.getRange("B2").values = [["OB26 Budgetplanung"]];
overview.getRange("B3:F3").merge();
overview.getRange("B3").values = [["Vorläufiger Kostenrahmen und Positionsvorschlag | nicht freigegeben"]];
overview.getRange("B6:D6").values = [["Kennzahl", "Betrag (EUR)", "Einordnung"]];
overview.getRange("B7:D10").values = [
  ["Kostenrahmen Basis", null, "Übernommene Annahme aus der Blanko-Kalkulation: 1,1 Mio. € bei Restbudget; keine freigegebene OB26-Planung."],
  ["Niedrige Orientierung", null, "20 % unter dem Basisrahmen; reine Sensitivität."],
  ["Hohe Orientierung", null, "20 % über dem Basisrahmen; reine Sensitivität."],
  ["Positionsvorschlag Kosten", null, "Summe der 167 vorläufig verteilten Kostenpositionen; gleichmäßige Verteilung je Kostenbereich."]
];
overview.getRange("C7").formulas = [["=Annahmen!$C$6"]];
overview.getRange("C8").formulas = [["=C7*80%"]];
overview.getRange("C9").formulas = [["=C7*120%"]];
overview.getRange("C10").formulas = [["=SUM(OdooImport!$B$2:$B$168)"]];
overview.getRange("B13:F13").values = [["Kostenbereich", "Budgetpositionen", "Vorschlag (EUR)", "Anteil am Kostenrahmen", "Status"]];
const areaNames = [...areaCounts.keys()];
const areaSummaryRows = areaNames.map((area, i) => {
  const r = 14 + i;
  return [area, areaCounts.get(area), null, null, revenueAreas.has(area) ? "Nicht geschätzt" : "Schätzung"];
});
overview.getRange(`B14:F${13 + areaNames.length}`).values = areaSummaryRows;
for (let i = 0; i < areaNames.length; i += 1) {
  const r = 14 + i;
  if (revenueAreas.has(areaNames[i])) {
    overview.getRange(`D${r}:E${r}`).formulas = [[`=""`, `=""`]];
  } else {
    overview.getRange(`D${r}`).formulas = [[`=SUMIF(OdooImport!$C$2:$C$168,B${r},OdooImport!$B$2:$B$168)`]];
    overview.getRange(`E${r}`).formulas = [[`=IFERROR(D${r}/$C$7,0)`]];
  }
}
const totalRow = 14 + areaNames.length;
overview.getRange(`B${totalRow}:F${totalRow}`).values = [["Summe Kosten", null, null, null, "Schätzung"]];
overview.getRange(`C${totalRow}`).formulas = [["=SUM(C14:C27)"]];
overview.getRange(`D${totalRow}`).formulas = [[`=SUM(D14:D${totalRow - 1})`]];
overview.getRange(`E${totalRow}`).formulas = [[`=SUM(E14:E${totalRow - 1})`]];
overview.getRange(`B${totalRow + 3}:F${totalRow + 7}`).merge(true);
overview.getRange(`B${totalRow + 3}`).values = [["Einordnung: Die Quelle enthält keine belastbaren Beträge je OB26-Position. Die 1,1 Mio. € sind nur ein Größenanker aus der Zeile Restbudget. Der Kostenrahmen wurde als Annahme auf Kostenbereiche verteilt und innerhalb jedes Bereichs gleich auf die Positionen aufgeteilt. Erlöse sind nicht geschätzt, da Ticketmengen, ausgezahlte Umsätze und Sponsoringwerte nicht vollständig vorliegen. Vor Import durch die Budgetverantwortlichen prüfen."]];
overview.getRange(`B${totalRow + 3}:F${totalRow + 7}`).format.wrapText = true;
overview.getRange(`B${totalRow + 3}:F${totalRow + 7}`).format.verticalAlignment = "top";
overview.getRange(`${totalRow + 3}:${totalRow + 7}`).format.rowHeight = 30;
overview.getRange("D7:D10").format.wrapText = true;
overview.getRange("B7:D10").format.verticalAlignment = "top";
overview.getRange("7:10").format.rowHeight = 34;
overview.getRange("B2:F2").format.font = { name: font, size: 16, bold: true, color: "#111827" };
overview.getRange("B2:F2").format.borders = { bottom: { style: "thin", color: "#64748B" } };
overview.getRange("B3:F3").format = { font: { name: font, size: 10, italic: true, color: "#475569" } };
for (const headerRange of ["B6:D6", "B13:F13"]) {
  overview.getRange(headerRange).format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };
}
overview.getRange(`B${totalRow}:F${totalRow}`).format.font = { name: font, bold: true };
overview.getRange("C7:C10").format.numberFormat = '€ #,##0;[Red](€ #,##0);-';
overview.getRange(`D14:D${totalRow}`).format.numberFormat = '€ #,##0;[Red](€ #,##0);-';
overview.getRange(`E14:E${totalRow}`).format.numberFormat = "0.0%";
overview.getRange("B6:F40").format.font = { name: font, size: 10 };
overview.getRange("B2:F2").format.font = { name: font, size: 16, bold: true, color: "#111827" };
overview.getRange("B6:D6").format.font = { name: font, size: 10, bold: true, color: "#FFFFFF" };
overview.getRange("B13:F13").format.font = { name: font, size: 10, bold: true, color: "#FFFFFF" };
overview.getRange("B:B").format.columnWidth = 34;
overview.getRange("C:C").format.columnWidth = 18;
overview.getRange("D:D").format.columnWidth = 58;
overview.getRange("E:E").format.columnWidth = 22;
overview.getRange("F:F").format.columnWidth = 25;
overview.freezePanes.freezeRows(13);

const importHeaders = ["id", "budget_amount", "Kostenbereich (Info)", "Kostenposition (Info)", "OB26-Code (Info)", "Schätzstatus (Info)"];
const importValues = importRows.map((row) => [row.externalId, row.amount, row.area, row.position, row.code, row.status]);
importer.getRange(`A1:F${importRows.length + 1}`).values = [importHeaders, ...importValues];
importer.getRange("A1:F1").format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };
importer.getRange(`A2:F${importRows.length + 1}`).format.font = { name: font, size: 10 };
importer.getRange(`B2:B${importRows.length + 1}`).format = { fill: "#FFF2CC", font: { name: font, size: 10, color: "#0000FF" }, numberFormat: '€ #,##0;[Red](€ #,##0);-' };
importer.getRange("A:A").format.columnWidth = 48;
importer.getRange("B:B").format.columnWidth = 18;
importer.getRange("C:C").format.columnWidth = 32;
importer.getRange("D:D").format.columnWidth = 50;
importer.getRange("E:E").format.columnWidth = 24;
importer.getRange("F:F").format.columnWidth = 22;
importer.freezePanes.freezeRows(1);
importer.tables.add(`A1:F${importRows.length + 1}`, true, "OdooBudgetImport");

assumptions.getRange("B2:E2").merge();
assumptions.getRange("B2").values = [["Annahmen und Quellen"]];
assumptions.getRange("B3:E3").merge();
assumptions.getRange("B3").values = [["Die Anteile sind ein bearbeitbarer Erstvorschlag, keine historischen Ist-Anteile."]];
assumptions.getRange("B6:D6").values = [["Kostenrahmen (EUR)", envelope, "Bearbeitbare Planungsannahme; Größenanker aus der 2025-Spalte der Blanko-Kalkulation."]];
assumptions.getRange("B8:E8").values = [["Kostenbereich", "Anteil", "Vorschlag (EUR)", "Basis / Hinweis"]];
const assumptionRows = areaNames.map((area, i) => [
  area,
  areaShares.get(area) ?? null,
  null,
  revenueAreas.has(area)
    ? "Nicht geschätzt: keine vollständigen Ticketumsatz-/Sponsoringmengen."
    : "Annahme: Anteil am vorläufigen Kostenrahmen; gleichmäßig je Position verteilt."
]);
assumptions.getRange(`B9:E${8 + areaNames.length}`).values = assumptionRows;
for (let i = 0; i < areaNames.length; i += 1) {
  const r = 9 + i;
  assumptions.getRange(`D${r}`).formulas = [[`=IF(C${r}="","",$C$6*C${r})`]];
}
const shareTotalRow = 9 + areaNames.length;
assumptions.getRange(`B${shareTotalRow}:E${shareTotalRow}`).values = [["Kostenanteile gesamt", null, null, "Muss 100 % ergeben."]];
assumptions.getRange(`C${shareTotalRow}`).formulas = [[`=SUM(C9:C${shareTotalRow - 1})`]];
assumptions.getRange(`D${shareTotalRow}`).formulas = [[`=SUM(D9:D${shareTotalRow - 1})`]];
assumptions.getRange(`C${shareTotalRow}`).format.numberFormat = "0.0%";
assumptions.getRange("C6").format = { fill: "#FFF2CC", font: { name: font, size: 10, color: "#0000FF" }, numberFormat: '€ #,##0;[Red](€ #,##0);-' };
assumptions.getRange(`C9:C${shareTotalRow - 1}`).format = { fill: "#FFF2CC", font: { name: font, size: 10, color: "#0000FF" }, numberFormat: "0.0%" };
assumptions.getRange(`D9:D${shareTotalRow}`).format.numberFormat = '€ #,##0;[Red](€ #,##0);-';
assumptions.getRange("B2:E2").format.font = { name: font, size: 16, bold: true, color: "#111827" };
assumptions.getRange("B2:E2").format.borders = { bottom: { style: "thin", color: "#64748B" } };
assumptions.getRange("B3:E3").format = { font: { name: font, size: 10, italic: true, color: "#475569" } };
assumptions.getRange("B8:E8").format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };
assumptions.getRange(`B${shareTotalRow}:E${shareTotalRow}`).format.font = { name: font, size: 10, bold: true };
assumptions.getRange("B:B").format.columnWidth = 34;
assumptions.getRange("C:C").format.columnWidth = 18;
assumptions.getRange("D:D").format.columnWidth = 22;
assumptions.getRange("E:E").format.columnWidth = 62;
assumptions.getRange("D6").format.wrapText = true;
assumptions.getRange("B6:D6").format.verticalAlignment = "top";
assumptions.getRange("6:6").format.rowHeight = 34;
assumptions.getRange("B29:E32").values = [
  ["Quelle", "Datei", "Fundstelle", "Einschränkung"],
  ["Budgetstruktur", "02_OB26_Budgetplanung_und_Odoo_Update.xlsx", "Budgeteingabe: 213 Budgetzeilen, alle bisher 0 €", "Bestätigt Struktur und Odoo-IDs, nicht die Beträge."],
  ["Planungsanker", "Budgetplanung Blanko.xlsx", "Zeile Restbudget: 1.100.000 € in Kalkuliert/Kosten; Überschrift 2025", "Ein Einzelwert, kein freigegebenes OB26-Gesamtbudget."],
  ["Bankexport", "OB26.csv", "1.035 Zeilen, Felder Datum/Wertstellung/Kategorie/Name/Verwendungszweck", "Kein Betragsfeld; Beträge in Freitext sind nicht verlässlich aggregierbar."]
];
assumptions.getRange("B29:E29").format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };
assumptions.getRange("B30:E32").format = { font: { name: font, size: 9 }, wrapText: true, verticalAlignment: "top" };
assumptions.getRange("30:32").format.rowHeight = 58;
assumptions.freezePanes.freezeRows(8);

for (const sheet of [overview, importer, assumptions]) {
  sheet.getUsedRange().format.font = { name: font, size: 10 };
}
overview.getRange("B2:F2").format.font = { name: font, size: 16, bold: true, color: "#111827" };
overview.getRange("B3:F3").format.font = { name: font, size: 10, italic: true, color: "#475569" };
overview.getRange("B6:D6").format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };
overview.getRange("B13:F13").format = { fill: "#273248", font: { name: font, size: 10, bold: true, color: "#FFFFFF" }, wrapText: true };

const errorScan = await workbook.inspect({
  kind: "match",
  searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!",
  options: { useRegex: true, maxResults: 200 },
  summary: "budget estimate formula error scan"
});
if (!errorScan.ndjson.includes("Cell search matched 0 entries.")) {
  throw new Error(`Formula errors found: ${errorScan.ndjson.slice(0, 500)}`);
}

const overviewCheck = await workbook.inspect({
  kind: "table",
  sheetId: "Übersicht",
  range: `B2:F${totalRow}`,
  include: "values,formulas",
  tableMaxRows: 32,
  tableMaxCols: 5,
  maxChars: 6000
});
const importCheck = await workbook.inspect({
  kind: "table",
  sheetId: "OdooImport",
  range: "A1:F8",
  include: "values,formulas",
  tableMaxRows: 8,
  tableMaxCols: 6,
  maxChars: 2500
});
if (!overviewCheck.ndjson.includes("1100000") || !importCheck.ndjson.includes("budget_amount")) {
  throw new Error("Workbook summary or import schema failed verification");
}

await fs.mkdir(outputDir, { recursive: true });
for (const sheetName of ["Übersicht", "OdooImport", "Annahmen"]) {
  const preview = await workbook.render({ sheetName, autoCrop: "all", scale: 1, format: "png" });
  await fs.writeFile(`${outputDir}/budget-estimate-${sheetName}.png`, new Uint8Array(await preview.arrayBuffer()));
}
const xlsx = await SpreadsheetFile.exportXlsx(workbook);
await xlsx.save(outputPath);
console.log(JSON.stringify({
  outputPath,
  expenseLines: importRows.length,
  incomeLinesNotEstimated: totalRows.filter((row) => revenueAreas.has(row.area)).length,
  costEnvelope: envelope,
  shareTotal,
  expenseLinesTotal: importRows.reduce((sum, row) => sum + row.amount, 0),
  areaCount: areaCounts.size,
  sampleImportRows: importRows.slice(0, 3).map(({ externalId, amount, area, position }) => ({ externalId, amount, area, position })),
  errorScan: errorScan.ndjson || "none",
  overviewCheck: overviewCheck.ndjson.slice(0, 2500),
  importCheck: importCheck.ndjson.slice(0, 1200)
}, null, 2));

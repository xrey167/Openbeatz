import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";

const templatePath = "C:/Users/ReyDa/Downloads/Kostenstelle (account.analytic.account).xlsx";
const sourcePath = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz/outputs/odoo-demo-setup-20260924/OB26_Odoo_Demo_Setup.xlsx";

const template = await SpreadsheetFile.importXlsx(await FileBlob.load(templatePath));
const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));

const summary = {
  template: (await template.inspect({
    kind: "workbook,sheet,table,region",
    maxChars: 6000,
    tableMaxRows: 12,
    tableMaxCols: 16,
    tableMaxCellChars: 100,
  })).ndjson,
  source: (await source.inspect({
    kind: "workbook,sheet,table,region",
    maxChars: 8000,
    tableMaxRows: 10,
    tableMaxCols: 16,
    tableMaxCellChars: 100,
  })).ndjson,
};

console.log(JSON.stringify(summary));

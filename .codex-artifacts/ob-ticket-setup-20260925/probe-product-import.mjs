import path from "node:path";
import { FileBlob, SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const sourcePath = path.join(root, "outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096/Ticketartikel_Stamm_Odoo.xlsx");
const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
const rows = source.worksheets.getItem("Artikel").getRange("A1:J21").values;
if (rows.length !== 21 || rows[1][2] !== "ADD-HELI") throw new Error("Product staging changed");
for (const [name, selected] of [
  ["pilot-product.xlsx", [rows[0], rows[1]]],
  ["remaining-products.xlsx", [rows[0], ...rows.slice(2)]]
]) {
  const book = Workbook.create();
  const sheet = book.worksheets.add("Artikel");
  sheet.getRange(`A1:J${selected.length}`).values = selected;
  const blob = await SpreadsheetFile.exportXlsx(book);
  await blob.save(path.join(root, ".codex-artifacts/ob-ticket-setup-20260925", name));
}
process.stdout.write("Prepared one pilot and nineteen remaining product templates.\n");

import path from "node:path";
import { SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const output = path.join(
  "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz",
  ".codex-artifacts/ob-ticket-setup-20260925/attribute-import-probe.xlsx"
);
const workbook = Workbook.create();
const sheet = workbook.worksheets.add("Attribut");
sheet.getRange("A1:E3").values = [
  ["External ID", "Attribute", "Display Type", "Variant Creation Mode", "Values / Value"],
  ["openbeatz_nested_attribute_probe", "OB-Attributprobe", "Auswählen", "Sofort", "Helicopter scenic flight"],
  [null, null, null, null, "Helicopter scenic flight · Fri"]
];
const blob = await SpreadsheetFile.exportXlsx(workbook);
await blob.save(output);
process.stdout.write(output + "\n");

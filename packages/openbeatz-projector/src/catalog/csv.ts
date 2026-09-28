/**
 * Minimal RFC 4180 CSV parser (comma separator, double-quote escaping,
 * CRLF or LF). Returns one record per data row keyed by the header.
 */
export const parseCsv = (content: string): Record<string, string>[] => {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  const text = content.startsWith("﻿") ? content.slice(1) : content;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field === "") quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new SyntaxError("CSV ends inside a quoted field");
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  const [header, ...data] = rows;
  if (header === undefined) return [];
  return data.map((values, line) => {
    if (values.length !== header.length)
      throw new SyntaxError(
        `CSV line ${line + 2} has ${values.length} fields, expected ${header.length}`
      );
    return Object.fromEntries(header.map((name, index) => [name.trim(), values[index] ?? ""]));
  });
};

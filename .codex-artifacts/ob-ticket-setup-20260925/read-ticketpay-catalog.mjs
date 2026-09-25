import fs from "node:fs/promises";
import path from "node:path";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const env = await fs.readFile(path.join(root, ".env"), "utf8");
const keyLine = env.split(/\r?\n/).find((line) => line.startsWith("TICKETPAY_API_KEY="));
if (!keyLine) throw new Error("TicketPAY key not configured");
const apiKey = keyLine.slice(keyLine.indexOf("=") + 1).replace(/^[\"']|[\"']$/g, "");
if (!apiKey) throw new Error("TicketPAY key is blank");

const readPage = async (resource, parameters) => {
  const url = new URL(`https://tnapi.ticketpay.de/exports/${resource}`);
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, String(value));
  const response = await fetch(url, {
    headers: { authorization: apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`TicketPAY ${resource} returned HTTP ${response.status}`);
  const page = await response.json();
  if (!Array.isArray(page.data) || !Number.isInteger(page.total))
    throw new Error(`TicketPAY ${resource} response shape changed`);
  return page;
};

const readAll = async (resource, filter = {}) => {
  const first = await readPage(resource, { ...filter, page: 1, per_page: 100 });
  if (first.total > 1000) throw new Error(`Unbounded ${resource} export refused`);
  const items = [...first.data];
  const pages = Math.ceil(first.total / 100);
  for (let page = 2; page <= pages; page += 1) {
    const next = await readPage(resource, { ...filter, page, per_page: 100 });
    if (next.total !== first.total) throw new Error(`TicketPAY ${resource} total changed during scan`);
    items.push(...next.data);
  }
  if (items.length !== first.total) throw new Error(`TicketPAY ${resource} page count mismatch`);
  return items;
};

const text = (value) => typeof value === "string" ? value : null;
const metadata = (value) => value && typeof value === "object"
  ? { id: value.id ?? null, nameDe: text(value.name_de), nameEn: text(value.name_en) }
  : null;
const product = (row) => ({
  id: row.id,
  eventId: row.event_id,
  shopId: row.shop_id ?? null,
  nameDe: text(row.name_de),
  nameEn: text(row.name_en),
  status: text(row.status),
  type: text(row.type),
  amountCents: Number.isInteger(row.amount_cents) ? row.amount_cents : null,
  posAmountCents: Number.isInteger(row.pos_amount_cents) ? row.pos_amount_cents : null,
  vatPercentage: typeof row.vat_percentage === "number" ? row.vat_percentage : null,
  salesStart: text(row.sales_start),
  salesEnd: text(row.sales_end),
  validFrom: text(row.valid_from),
  validUntil: text(row.valid_until),
  group: metadata(row.article_group),
  variant: metadata(row.article_variant)
});

const eventRows = await readAll("events");
const eventIds = new Set([118605, 125447]);
const events = eventRows
  .filter((row) => eventIds.has(Number(row.id)))
  .map((row) => ({ id: row.id, nameDe: text(row.name_de), startTime: text(row.start_time), endTime: text(row.end_time) }));
if (events.length !== 2) throw new Error("OB26/OB27 TicketPAY events not found");
const products2026 = (await readAll("products", { event_id: 118605 })).map(product);
const products2027 = (await readAll("products", { event_id: 125447 })).map(product);
const snapshot = { checkedAt: new Date().toISOString(), events, products: [...products2026, ...products2027] };
const destination = path.join(root, ".codex-artifacts/ob-ticket-setup-20260925/ticketpay-catalog-snapshot.json");
await fs.writeFile(destination, JSON.stringify(snapshot, null, 2), "utf8");
const stats = (items) => ({
  total: items.length,
  active: items.filter((item) => item.status === "active").length,
  groups: [...new Set(items.map((item) => item.group?.nameDe).filter(Boolean))].sort(),
  noAmountCents: items.filter((item) => item.amountCents === null).length,
  noNameDe: items.filter((item) => !item.nameDe).length
});
process.stdout.write(JSON.stringify({
  destination,
  events,
  products2026: stats(products2026),
  products2027: stats(products2027)
}, null, 2) + "\n");

import fs from "node:fs/promises";
import path from "node:path";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const env = await fs.readFile(path.join(root, ".env"), "utf8");
const line = env.split(/\r?\n/).find((entry) => entry.startsWith("TICKETPAY_API_KEY="));
const apiKey = line?.slice(line.indexOf("=") + 1).replace(/^["']|["']$/g, "");
if (!apiKey) throw new Error("TicketPAY key is not configured");

const events = [118605, 125447];
const resources = ["shop_orders", "transactions", "tickets", "sold_articles", "cancellations"];
const output = [];
for (const eventId of events) {
  for (const resource of resources) {
    const url = new URL(`https://tnapi.ticketpay.de/exports/${resource}`);
    url.searchParams.set("event_id", String(eventId));
    url.searchParams.set("page", "1");
    url.searchParams.set("per_page", "1");
    const response = await fetch(url, {
      headers: { authorization: apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) {
      output.push({ eventId, resource, status: response.status, reachable: false });
      continue;
    }
    const page = await response.json();
    const rows = Array.isArray(page.data) ? page.data : [];
    const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].sort();
    output.push({
      eventId,
      resource,
      reachable: true,
      total: Number.isInteger(page.total) ? page.total : null,
      sampleKeys: keys
    });
  }
}
process.stdout.write(JSON.stringify(output, null, 2) + "\n");

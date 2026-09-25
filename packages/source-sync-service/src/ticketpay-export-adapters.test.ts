import { TicketpayClient, type TicketpayFetch } from "@openbeatz/ticketpay-client";
import { TicketPayToOdooSync } from "@openbeatz/ticketpay-to-odoo";
import { describe, expect, it } from "vitest";
import { createTicketpayExportAdapters } from "./ticketpay-export-adapters.js";

const success = (data: unknown[]) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  json: () => Promise.resolve({ total: data.length, page: 1, size: data.length, data })
});

describe("TicketPAY export adapters", () => {
  it("uses the event identity filter for events and the event relationship for child exports", async () => {
    const urls: string[] = [];
    const fetch: TicketpayFetch = (url) => {
      urls.push(url);
      const resource = new URL(url).pathname.split("/").at(-1);
      const data =
        resource === "events"
          ? [
              {
                id: "event-26",
                name_en: "OpenBeatz",
                start_time: "2026-07-01T10:00:00Z",
                end_time: "2026-07-02T10:00:00Z",
                updated_iso: "2026-01-01T00:00:00Z"
              }
            ]
          : resource === "products"
            ? [{ id: "product-1", event_id: "event-26", updated_iso: "2026-01-01T00:00:00Z" }]
            : [{ id: "order-1", event_id: "event-26", updated_iso: "2026-01-01T00:00:00Z" }];
      return Promise.resolve(success(data));
    };
    const client = new TicketpayClient({
      apiKey: "test-key",
      baseUrl: "https://ticketpay.example.test",
      fetch,
      retry: { maxAttempts: 1 }
    });
    const workflow = new TicketPayToOdooSync({
      audit: { record: () => Promise.resolve() },
      marketingIngestion: { ingest: () => Promise.resolve({ outcome: "accepted" }) }
    });
    const adapters = createTicketpayExportAdapters(client, workflow);

    const eventPage = await adapters.events.pages.list({
      eventId: "event-26",
      page: 1,
      perPage: 25
    });
    const productPage = await adapters.products.pages.list({
      eventId: "event-26",
      page: 1,
      perPage: 25
    });
    const orderPage = await adapters.orders.pages.list({
      eventId: "event-26",
      page: 1,
      perPage: 25
    });

    expect(eventPage.items[0]?.id).toBe("event-26");
    expect(productPage.items[0]?.event_id).toBe("event-26");
    expect(orderPage.items[0]?.event_id).toBe("event-26");
    expect(urls.map((url) => new URL(url).pathname + new URL(url).search)).toEqual([
      "/exports/events?id=event-26&per_page=25&page=1",
      "/exports/products?event_id=event-26&per_page=25&page=1",
      "/exports/shop_orders?event_id=event-26&per_page=25&page=1"
    ]);
  });
});

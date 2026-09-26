import { describe, expect, it } from "vitest";

import { TicketpayClient, type TicketpayFetch } from "@openbeatz/ticketpay-client";

import { createTicketpayAnalyticsAccountSource } from "./ticketpay-source.js";

describe("TicketPAY analytics source adapter", () => {
  it("uses only the typed, event-scoped export endpoint", async () => {
    const fetch: TicketpayFetch = (url) => {
      const request = new URL(url);
      expect(request.pathname).toBe("/exports/shop_orders");
      expect(Object.fromEntries(request.searchParams)).toEqual({
        event_id: "event-1",
        from: "2026-09-25T11:50:00.000Z",
        filter_by: "updated_iso",
        per_page: "50",
        page: "2"
      });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            total: 1,
            page: 2,
            size: 1,
            data: [
              {
                id: "order-1",
                event_id: "event-1",
                updated_iso: "2026-09-25T12:00:00.000Z",
                amount_cents: 2900
              }
            ]
          })
      });
    };
    const source = createTicketpayAnalyticsAccountSource(
      new TicketpayClient({
        apiKey: "ticketpay-secret",
        baseUrl: "https://ticketpay.example.test",
        fetch
      })
    );

    await expect(
      source.list({
        resource: "orders",
        eventId: "event-1",
        page: 2,
        cursor: "2",
        updatedAfter: "2026-09-25T11:50:00.000Z",
        perPage: 50
      })
    ).resolves.toMatchObject({
      total: 1,
      page: 2,
      sourceUpdatedAt: "2026-09-25T12:00:00.000Z",
      items: [{ id: "order-1" }]
    });
  });

  it("rejects an opaque page cursor instead of silently issuing the wrong TicketPAY page", async () => {
    const source = createTicketpayAnalyticsAccountSource(
      new TicketpayClient({
        apiKey: "ticketpay-secret",
        fetch: () => Promise.reject(new Error("not called"))
      })
    );

    await expect(
      source.list({
        resource: "orders",
        eventId: "event-1",
        page: 2,
        cursor: "opaque",
        perPage: 50
      })
    ).rejects.toThrow("source cursor state is unsupported");
  });

  it("has no enabled route for source contracts awaiting validation", async () => {
    const source = createTicketpayAnalyticsAccountSource(
      new TicketpayClient({
        apiKey: "ticketpay-secret",
        fetch: () => Promise.reject(new Error("not called"))
      })
    );

    await expect(
      source.list({ resource: "sold_articles" as never, page: 1, perPage: 50 })
    ).rejects.toThrow("disabled or unknown");
  });
});

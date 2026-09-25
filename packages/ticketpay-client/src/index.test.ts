import { describe, expect, it } from "vitest";

import {
  TicketpayClient,
  TicketpayResponseValidationError,
  isTicketpayArticleMetadata,
  parseTicketpayArticleMetadata,
  type TicketpayFetch
} from "./index.js";

const successResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(body)
});

describe("TicketpayClient", () => {
  it("validates TicketPAY order paid flags as booleans", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve(
          successResponse({
            total: 1,
            page: 1,
            size: 1,
            data: [
              {
                id: 42,
                event_id: 7,
                status: "approved",
                paid: "true",
                updated_iso: "2026-09-23T10:00:00+00:00"
              }
            ]
          })
        )
    });

    await expect(client.orders.list({ eventId: 7 })).rejects.toBeInstanceOf(
      TicketpayResponseValidationError
    );
  });

  it("accepts null optional event fields returned by the live TicketPAY export", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve(
          successResponse({
            total: 1,
            page: 1,
            size: 1,
            data: [
              {
                id: 42,
                name_de: "Test event",
                name_en: null,
                homepage: null,
                logo_url: null,
                location_name: "Berlin",
                location_address: "Berlin",
                start_time: "2026-09-23T10:00:00+00:00",
                end_time: "2026-09-24T10:00:00+00:00",
                status: "active"
              }
            ]
          })
        )
    });

    const page = await client.events.list({ perPage: 1 });
    expect(page.items[0]).toMatchObject({ id: 42, name_en: null, homepage: null, logo_url: null });
  });

  it("uses the documented products export with auth and normalized query parameters", async () => {
    const fetch: TicketpayFetch = (url, init) => {
      const query = new URL(url).searchParams;
      expect(new URL(url).pathname).toBe("/exports/products");
      expect(Object.fromEntries(query)).toEqual({
        event_id: "42",
        filter_by: "updated_iso",
        per_page: "50",
        page: "2"
      });
      expect(init.headers).toEqual({ accept: "application/json", authorization: "Bearer secret" });
      return Promise.resolve(
        successResponse({
          total: 1,
          page: 2,
          size: 1,
          data: [{ id: 99, event_id: 42, updated_iso: "2026-09-23T10:00:00+00:00" }]
        })
      );
    };
    const client = new TicketpayClient({
      apiKey: "Bearer secret",
      baseUrl: "https://example.test",
      fetch
    });

    const page = await client.products.list({
      eventId: 42,
      filterBy: "updated_iso",
      perPage: 50,
      page: 2
    });

    expect(page.items[0]?.id).toBe(99);
    expect(page.nextPage).toBeUndefined();
  });

  it("accepts nullable names and structured article metadata from live product exports", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve(
          successResponse({
            total: 1,
            page: 1,
            size: 1,
            data: [
              {
                id: 99,
                event_id: 118605,
                name_de: "Festival Ticket",
                name_en: null,
                article_group: {
                  id: 313939,
                  name_de: "FREE TICKETS",
                  name_en: "",
                  priority: 1,
                  slug: ""
                },
                article_variant: {}
              }
            ]
          })
        )
    });

    const page = await client.products.list({ eventId: 118605 });
    expect(page.items[0]?.article_group).toMatchObject({ id: 313939, name_de: "FREE TICKETS" });
    expect(page.items[0]?.article_variant).toEqual({});
  });

  it("rejects malformed article group metadata", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve(
          successResponse({
            total: 1,
            page: 1,
            size: 1,
            data: [{ id: 99, article_group: { id: [], name_de: "Tickets" } }]
          })
        )
    });

    await expect(client.products.list()).rejects.toBeInstanceOf(TicketpayResponseValidationError);
  });

  it("exports runtime guards for article group and variant metadata", () => {
    expect(isTicketpayArticleMetadata({ id: 313939, name_de: "FREE TICKETS" })).toBe(true);
    expect(isTicketpayArticleMetadata({})).toBe(true);
    expect(isTicketpayArticleMetadata({ id: [] })).toBe(false);
    expect(() => parseTicketpayArticleMetadata({ id: [] })).toThrow();
  });

  it("iterates all TicketPAY pages without losing a filter", async () => {
    const requestedPages: string[] = [];
    const fetch: TicketpayFetch = (url) => {
      const parsed = new URL(url);
      const page = parsed.searchParams.get("page") ?? "1";
      requestedPages.push(page);
      expect(parsed.searchParams.get("sso_user_id")).toBe("sso-42");
      return Promise.resolve(
        successResponse({
          total: 2,
          page: Number(page),
          size: 1,
          data: [{ id: page, updated_iso: "2026-09-23T10:00:00+00:00" }]
        })
      );
    };
    const client = new TicketpayClient({ apiKey: "key", fetch });
    const ids: Array<string | number | undefined> = [];
    for await (const order of client.orders.iterate({ ssoUserId: "sso-42", perPage: 1 })) {
      ids.push(order.id);
    }

    expect(requestedPages).toEqual(["1", "2"]);
    expect(ids).toEqual(["1", "2"]);
  });

  it("stops after a partial final page instead of requesting an empty page", async () => {
    const requestedPages: string[] = [];
    const fetch: TicketpayFetch = (url) => {
      const page = new URL(url).searchParams.get("page") ?? "1";
      requestedPages.push(page);
      const payload =
        page === "1"
          ? {
              total: 150,
              page: 1,
              size: 100,
              data: Array.from({ length: 100 }, (_, index) => ({ id: index + 1 }))
            }
          : {
              total: 150,
              page: 2,
              size: 50,
              data: Array.from({ length: 50 }, (_, index) => ({ id: index + 101 }))
            };
      return Promise.resolve(successResponse(payload));
    };
    const client = new TicketpayClient({ apiKey: "key", fetch });
    const ids: Array<string | number | undefined> = [];
    for await (const event of client.events.iterate({ perPage: 100 })) ids.push(event.id);

    expect(requestedPages).toEqual(["1", "2"]);
    expect(ids).toHaveLength(150);
  });

  it("exposes every documented export as a client resource", async () => {
    const requestedPaths: string[] = [];
    const fetch: TicketpayFetch = (url) => {
      requestedPaths.push(new URL(url).pathname);
      return Promise.resolve(successResponse({ total: 0, page: 1, size: 0, data: [] }));
    };
    const client = new TicketpayClient({ apiKey: "key", fetch });

    await Promise.all([
      client.shops.list(),
      client.events.list(),
      client.products.list(),
      client.orders.list(),
      client.transactions.list(),
      client.tickets.list(),
      client.soldArticles.list(),
      client.cancellations.list(),
      client.shopVisitors.list(),
      client.employees.list(),
      client.vouchers.list(),
      client.donations.list(),
      client.fees.list(),
      client.campaigns.list()
    ]);

    expect(new Set(requestedPaths)).toEqual(
      new Set([
        "/exports/shops",
        "/exports/events",
        "/exports/products",
        "/exports/shop_orders",
        "/exports/transactions",
        "/exports/tickets",
        "/exports/sold_articles",
        "/exports/cancellations",
        "/exports/shop_visitors",
        "/exports/employees",
        "/exports/vouchers",
        "/exports/paid_donations",
        "/exports/fees",
        "/exports/campaigns"
      ])
    );
  });

  it("retries transient errors and surfaces non-retryable errors", async () => {
    let attempts = 0;
    const retryingFetch: TicketpayFetch = () => {
      attempts += 1;
      return Promise.resolve(
        attempts === 1
          ? { ok: false, status: 503, json: () => Promise.resolve({}) }
          : successResponse({ total: 0, page: 1, size: 0, data: [] })
      );
    };
    const retryingClient = new TicketpayClient({
      apiKey: "key",
      fetch: retryingFetch,
      retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 }
    });
    await retryingClient.events.list();
    expect(attempts).toBe(2);

    const unauthorizedClient = new TicketpayClient({
      apiKey: "key",
      fetch: () => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) })
    });
    await expect(unauthorizedClient.events.list()).rejects.toMatchObject({
      status: 401,
      retryable: false
    });
  });

  it("rejects invalid responses before callers can consume them", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () => Promise.resolve(successResponse({ total: "one", page: 1, size: 0, data: [] }))
    });

    await expect(client.events.list()).rejects.toBeInstanceOf(TicketpayResponseValidationError);
  });
});

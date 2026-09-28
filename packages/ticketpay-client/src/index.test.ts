import { describe, expect, it, vi } from "vitest";

import {
  TicketpayClient,
  TicketpayResponseValidationError,
  isTicketpayArticleMetadata,
  isTicketpayCampaign,
  isTicketpayLiveDetailRequest,
  isTicketpayTicket,
  parseTicketpayArticleMetadata,
  parseTicketpayDisabledResourceContract,
  parseTicketpayCampaign,
  parseTicketpayLiveDetailRequest,
  parseTicketpayOrder,
  parseTicketpayProduct,
  parseTicketpayTicket,
  parseTicketpayShop,
  ticketpayEmployeesDisabledContract,
  ticketpaySoldArticlesDisabledContract,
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

  it("fetches a live detail only through its fixed resource export and exact provider tuple", async () => {
    const fetch: TicketpayFetch = (url) => {
      const parsed = new URL(url);
      expect(parsed.pathname).toBe("/exports/tickets");
      expect(Object.fromEntries(parsed.searchParams)).toEqual({
        id: "ticket-7",
        event_id: "event-1",
        per_page: "2",
        page: "1"
      });
      return Promise.resolve(
        successResponse({
          total: 2,
          page: 1,
          size: 2,
          data: [
            { id: "ticket-7", event_id: "event-1", barcode: "provider-raw-barcode" },
            { id: "other-ticket", event_id: "event-1" }
          ]
        })
      );
    };
    const client = new TicketpayClient({ apiKey: "key", baseUrl: "https://example.test", fetch });

    await expect(
      client.getLiveDetail({ resource: "tickets", sourceId: "ticket-7", eventId: "event-1" })
    ).resolves.toMatchObject({ id: "ticket-7", event_id: "event-1" });
    expect(
      isTicketpayLiveDetailRequest({
        resource: "employees",
        sourceId: "employee-1",
        eventId: "event-1"
      })
    ).toBe(false);
    expect(() =>
      parseTicketpayLiveDetailRequest({
        resource: "employees",
        sourceId: "employee-1",
        eventId: "event-1"
      })
    ).toThrow();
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

  it("exports concrete, passthrough-safe source contracts for active analytics resources", () => {
    const shop = {
      id: "shop-42",
      city: "Beeskow",
      contact_email: "not-an-analytics-field@example.test"
    };
    expect(parseTicketpayShop(shop)).toMatchObject({ id: "shop-42", city: "Beeskow" });
    expect(
      isTicketpayCampaign({ id: 7, event_id: "event-1", clicks: 12, new_provider_field: true })
    ).toBe(true);
    // Campaigns of older events (OB22/OB23) report null metrics when nobody visited them.
    expect(
      isTicketpayCampaign({ id: 8, event_id: 33962, conversion_rate: null, sum_sales: null })
    ).toBe(true);
    expect(
      isTicketpayTicket({ id: "ticket-1", event_id: "event-1", paid: true, checked_in: false })
    ).toBe(true);
    expect(isTicketpayTicket({ id: "ticket-1", paid: "true" })).toBe(false);
    expect(() => parseTicketpayShop({ id: [] })).toThrow();
  });

  it("supports JSON article metadata values without loosening malformed metadata", () => {
    const parsed = parseTicketpayProduct({
      id: "product-42",
      article_group: '{"id":313939,"name_de":"FREE TICKETS"}'
    });
    expect(parsed.article_group).toBe('{"id":313939,"name_de":"FREE TICKETS"}');
    expect(
      isTicketpayArticleMetadata({ id: 313939, name_de: "FREE TICKETS", unrecognised: true })
    ).toBe(true);
    expect(() => parseTicketpayProduct({ id: "product-42", article_group: { id: [] } })).toThrow();
  });

  it("marks sold articles and employees as disabled source contracts", () => {
    expect(parseTicketpayDisabledResourceContract(ticketpaySoldArticlesDisabledContract)).toEqual(
      ticketpaySoldArticlesDisabledContract
    );
    expect(parseTicketpayDisabledResourceContract(ticketpayEmployeesDisabledContract)).toEqual(
      ticketpayEmployeesDisabledContract
    );
    expect(() =>
      parseTicketpayDisabledResourceContract({ resource: "employees", enabled: true })
    ).toThrow();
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

  it("caps a provider Retry-After at the configured maximum retry delay", async () => {
    vi.useFakeTimers();
    let request: Promise<unknown> | undefined;
    try {
      let attempts = 0;
      const client = new TicketpayClient({
        apiKey: "key",
        fetch: () => {
          attempts += 1;
          return Promise.resolve(
            attempts === 1
              ? {
                  ok: false,
                  status: 429,
                  headers: { get: (name: string) => (name === "retry-after" ? "60" : null) },
                  json: () => Promise.resolve({})
                }
              : successResponse({ total: 0, page: 1, size: 0, data: [] })
          );
        },
        retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 }
      });

      request = client.events.list();
      await vi.advanceTimersByTimeAsync(0);
      expect(attempts).toBe(2);
      await request;
    } finally {
      await vi.runAllTimersAsync();
      await request?.catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it("rejects invalid responses before callers can consume them", async () => {
    const client = new TicketpayClient({
      apiKey: "key",
      fetch: () => Promise.resolve(successResponse({ total: "one", page: 1, size: 0, data: [] }))
    });

    await expect(client.events.list()).rejects.toBeInstanceOf(TicketpayResponseValidationError);
  });

  it("types the commercial order and ticket fields of the live export", () => {
    const order = parseTicketpayOrder({
      id: 1,
      channel: "personalization_payment",
      parent_id: 2,
      payment_method: "KLPL",
      used_code: "SYNTH10",
      campaign: 4711,
      language: "en",
      bill_number: null
    });
    const ticket = parseTicketpayTicket({
      id: 3,
      parent_id: 4,
      channel: "resale_payment",
      personalize: true,
      personalize_status: "auto_closed",
      personalization_due: "2026-07-01 00:00:00",
      original_price: "139.90",
      ticket_fee: 4.9,
      vat_percentage: "7.00"
    });
    const campaign = parseTicketpayCampaign({ id: 5, revenue: 17133281, conversion_rate: null });

    expect(order).toMatchObject({ payment_method: "KLPL", used_code: "SYNTH10", campaign: 4711 });
    expect(ticket).toMatchObject({
      parent_id: 4,
      personalize_status: "auto_closed",
      ticket_fee: 4.9
    });
    expect(campaign.revenue).toBe(17133281);
    expect(() => parseTicketpayTicket({ id: 3, personalize: "yes" })).toThrow();
  });
});

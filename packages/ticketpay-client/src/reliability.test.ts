import { ValidationError } from "@openbeatz/integration-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TicketpayApiError,
  TicketpayTransport,
  createTicketpayClient,
  parseTicketpayRetryAfter,
  type TicketpayFetch
} from "./index.js";

const emptyPage = { total: 0, page: 1, size: 0, data: [] };
const successResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(body),
  text: () => Promise.resolve("id\n1\n")
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TicketPAY transport reliability", () => {
  it("parses Retry-After as delta seconds and as an HTTP date", () => {
    const now = Date.parse("2026-09-28T10:00:00Z");
    expect(parseTicketpayRetryAfter("3", now)).toBe(3_000);
    expect(parseTicketpayRetryAfter("Mon, 28 Sep 2026 10:00:05 GMT", now)).toBe(5_000);
    expect(parseTicketpayRetryAfter("Mon, 28 Sep 2026 09:59:00 GMT", now)).toBe(0);
    expect(parseTicketpayRetryAfter("-1", now)).toBeUndefined();
    expect(parseTicketpayRetryAfter("not a date", now)).toBeUndefined();
    expect(parseTicketpayRetryAfter(null, now)).toBeUndefined();
  });

  it("stops waiting for the next attempt as soon as the caller aborts", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let attempts = 0;
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () => {
        attempts += 1;
        return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) });
      },
      retry: { maxAttempts: 4, baseDelayMs: 60_000, maxDelayMs: 60_000 }
    });

    const request = client.events.list({}, { signal: controller.signal });
    const assertion = expect(request).rejects.toMatchObject({
      message: "TicketPAY request was aborted",
      retryable: false
    });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await assertion;
    expect(attempts).toBe(1);
  });

  it("retries a transient CSV failure through the same retry policy as JSON", async () => {
    let attempts = 0;
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () => {
        attempts += 1;
        return Promise.resolve(
          attempts === 1
            ? { ok: false, status: 502, json: () => Promise.resolve({}) }
            : successResponse(emptyPage)
        );
      },
      retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 }
    });

    await expect(client.orders.downloadCsv()).resolves.toBe("id\n1\n");
    expect(attempts).toBe(2);
  });

  it("does not retry invalid JSON", async () => {
    let attempts = 0;
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () => {
        attempts += 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.reject(new SyntaxError("Unexpected token"))
        });
      },
      retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0 }
    });

    await expect(client.events.list()).rejects.toMatchObject({
      message: "TicketPAY returned invalid JSON",
      retryable: false
    });
    expect(attempts).toBe(1);
  });

  it("rejects an invalid timeout or retry configuration", () => {
    const fetch: TicketpayFetch = () => Promise.resolve(successResponse(emptyPage));
    expect(() => new TicketpayTransport({ apiKey: "key", fetch, timeoutMs: 0 })).toThrow(
      TicketpayApiError
    );
    expect(
      () => new TicketpayTransport({ apiKey: "key", fetch, retry: { maxAttempts: 1.5 } })
    ).toThrow(TicketpayApiError);
  });
});

describe("TicketPAY export filters and pagination", () => {
  it("rejects a malformed filter before any request is sent", async () => {
    const fetch = vi.fn<TicketpayFetch>(() => Promise.resolve(successResponse(emptyPage)));
    const client = createTicketpayClient({ apiKey: "key", fetch });

    await expect(client.orders.list({ perPage: 1_000 })).rejects.toBeInstanceOf(ValidationError);
    await expect(client.orders.list({ from: "2026-09-23" })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(client.orders.list({ email: "not-an-email" })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(client.orders.downloadCsv({ page: 0 })).rejects.toBeInstanceOf(ValidationError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps order and transaction specific filters", async () => {
    const queries: Array<Record<string, string>> = [];
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: (url) => {
        queries.push(Object.fromEntries(new URL(url).searchParams));
        return Promise.resolve(successResponse(emptyPage));
      }
    });

    await client.orders.list({ ssoUserId: "sso-1", email: "fan@example.test" });
    await client.transactions.list({ shopOrderId: 42 });

    expect(queries[0]).toMatchObject({ sso_user_id: "sso-1", email: "fan@example.test" });
    expect(queries[1]).toMatchObject({ shop_order_id: "42" });
  });

  it("reports a provider that does not advance its page instead of looping forever", async () => {
    let requests = 0;
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () => {
        requests += 1;
        // The provider ignores the requested page and always answers with page 1.
        return Promise.resolve(
          successResponse({ total: 10, page: 1, size: 1, data: [{ id: requests }] })
        );
      }
    });

    const ids: Array<string | number | undefined> = [];
    await expect(
      (async () => {
        for await (const event of client.events.iterate({ perPage: 1 })) ids.push(event.id);
      })()
    ).rejects.toBeInstanceOf(ValidationError);
    expect(requests).toBe(2);
    expect(ids).toEqual([1, 2]);
  });

  it("types the ticket barcode as the bridge key to GET tickets", async () => {
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve(
          successResponse({
            total: 1,
            page: 1,
            size: 1,
            data: [{ id: "t-1", event_id: 7, barcode: "TP-123" }]
          })
        )
    });

    const page = await client.tickets.list({ eventId: 7 });
    expect(page.items[0]?.barcode).toBe("TP-123");
  });
});

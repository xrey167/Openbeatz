import { describe, expect, it } from "vitest";

import { createTicketpayClient, type TicketpayFetch } from "./index.js";

describe("TicketPAY production conveniences", () => {
  it("downloads a CSV export with the same normalized filters as JSON", async () => {
    const fetch: TicketpayFetch = (url, init) => {
      const requestUrl = new URL(url);
      expect(requestUrl.pathname).toBe("/exports/shop_orders.csv");
      expect(Object.fromEntries(requestUrl.searchParams)).toEqual({
        event_id: "42",
        filter_by: "updated_iso",
        per_page: "100"
      });
      expect(init.headers.authorization).toBe("key");
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({}),
        text: () => Promise.resolve("id,status\\n1,approved\\n")
      });
    };
    const client = createTicketpayClient({ apiKey: "key", baseUrl: "https://example.test", fetch });

    await expect(client.orders.downloadCsv({ eventId: 42, filterBy: "updated_iso" })).resolves.toBe(
      "id,status\\n1,approved\\n"
    );
  });

  it("does not retry a caller-aborted export", async () => {
    const controller = new AbortController();
    controller.abort();
    let attempts = 0;
    const fetch: TicketpayFetch = (_url, init) => {
      attempts += 1;
      expect(init.signal?.aborted).toBe(true);
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    };
    const client = createTicketpayClient({
      apiKey: "key",
      fetch,
      retry: { maxAttempts: 4, baseDelayMs: 0, maxDelayMs: 0 }
    });

    await expect(client.events.list({}, { signal: controller.signal })).rejects.toMatchObject({
      retryable: false
    });
    expect(attempts).toBe(1);
  });

  it("resumes an export from an explicitly supplied page", async () => {
    const pages: string[] = [];
    const fetch: TicketpayFetch = (url) => {
      const page = new URL(url).searchParams.get("page") ?? "1";
      pages.push(page);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ total: 2, page: Number(page), size: 1, data: [{ id: page }] })
      });
    };
    const client = createTicketpayClient({ apiKey: "key", fetch });
    const ids: Array<string | number | undefined> = [];
    for await (const event of client.events.iterate({ page: 2, perPage: 1 })) ids.push(event.id);

    expect(pages).toEqual(["2"]);
    expect(ids).toEqual(["2"]);
  });
});

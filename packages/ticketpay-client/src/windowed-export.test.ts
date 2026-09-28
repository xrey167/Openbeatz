import { ValidationError } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";

import { TICKETPAY_TOTAL_CAP, createTicketpayClient, type TicketpayFetch } from "./index.js";

/**
 * Simulates the live export: `total` never exceeds the cap, and `from`/`to`
 * filter on `created_iso` with inclusive bounds.
 */
const cappedProvider = (records: readonly { id: number; created_iso: string }[], cap = 10) => {
  const windows: string[] = [];
  const fetch: TicketpayFetch = (url) => {
    const query = new URL(url).searchParams;
    const from = Date.parse(query.get("from") ?? "1970-01-01T00:00:00Z");
    const to = Date.parse(query.get("to") ?? "2100-01-01T00:00:00Z");
    const perPage = Number(query.get("per_page"));
    const page = Number(query.get("page") ?? "1");
    expect(query.get("filter_by")).toBe("created_iso");
    const matching = records.filter(
      (r) => Date.parse(r.created_iso) >= from && Date.parse(r.created_iso) <= to
    );
    if (page === 1) windows.push(`${query.get("from")}..${query.get("to")}=${matching.length}`);
    const data = matching.slice((page - 1) * perPage, page * perPage);
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ total: Math.min(matching.length, cap), page, size: data.length, data })
    });
  };
  return { fetch, windows };
};

const records = Array.from({ length: 37 }, (_, index) => ({
  id: index + 1,
  // Several records share a second, some lie exactly on later window boundaries.
  created_iso: new Date(
    Date.parse("2026-03-01T00:00:00Z") + Math.floor(index / 2) * 3_600_000
  ).toISOString()
}));

describe("TicketPAY windowed export", () => {
  it("splits capped windows until every record is read exactly once, oldest first", async () => {
    const { fetch, windows } = cappedProvider(records);
    const client = createTicketpayClient({ apiKey: "key", fetch });
    const seen: number[] = [];
    for await (const order of client.orders.iterateAll(
      { eventId: 118605 },
      { from: "2026-03-01T00:00:00Z", to: "2026-03-02T00:00:00Z", perPage: 4, capThreshold: 10 }
    )) {
      seen.push(Number(order.id));
    }

    expect(seen).toEqual(records.map((r) => r.id));
    expect(windows.length).toBeGreaterThan(4);
  });

  it("reports a window that cannot be split any further", async () => {
    const sameSecond = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      created_iso: "2026-03-01T10:00:00Z"
    }));
    const { fetch } = cappedProvider(sameSecond);
    const client = createTicketpayClient({ apiKey: "key", fetch });

    await expect(
      (async () => {
        for await (const order of client.orders.iterateAll(
          {},
          { from: "2026-03-01T10:00:00Z", to: "2026-03-01T10:00:00Z", capThreshold: 10 }
        )) {
          void order;
        }
      })()
    ).rejects.toThrow("cannot be split further");
  });

  it("refuses to silently truncate a capped export in iterate()", async () => {
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ total: TICKETPAY_TOTAL_CAP, page: 1, size: 1, data: [{ id: 1 }] })
        })
    });

    const page = await client.tickets.list({ eventId: 1 });
    expect(page.capped).toBe(true);
    await expect(
      (async () => {
        for await (const ticket of client.tickets.iterate({ eventId: 1 })) void ticket;
      })()
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("TicketPAY live contract", () => {
  it("accepts the documented and observed field shapes", async () => {
    const payloads: Record<string, unknown> = {
      "/exports/shop_orders": {
        id: 1,
        mail: "fan@example.test",
        sso_user_id: null,
        payment_method: "KLARNA",
        bill_number: null,
        parent_id: null,
        phone: "0123",
        zip: "59065"
      },
      "/exports/fees": {
        id: 2,
        shop_order_id: null,
        fee_name: "System",
        payout_done: false,
        percentage: true
      },
      "/exports/shops": { id: 3, name: "Open Beatz", title: { de: "Open Beatz Festival" } },
      "/exports/tickets": {
        id: 4,
        barcode_value: "992LFU8HB",
        qrcode_value: "992LFU8HB",
        ticketnumber: "992LFU8HB",
        source_item_id: 11708,
        source_item_type: "EventTicket",
        ticket_name: "Early Bird",
        price: 100,
        original_price: 119,
        ticket_fee: 1.99,
        vat_percentage: 0.19,
        phone: null,
        age: null
      },
      "/exports/transactions": {
        id: 5,
        payment_handle: "PPST",
        payment_handle_translated: "Paypal",
        reference: "TX-1",
        payout_done: false,
        amount: 10.99
      },
      "/exports/campaigns": {
        id: 6,
        name: "Instagram",
        count_clicks: 12,
        count_sales: 3,
        sum_sales: 311.5,
        conversion_rate: 0.25
      },
      "/exports/cancellations": {
        id: 7,
        type: "ticket",
        related_to: 4,
        used_by_type: "Admin",
        action: "refund",
        reason: {}
      }
    };
    const client = createTicketpayClient({
      apiKey: "key",
      fetch: (url) => {
        const body = payloads[new URL(url).pathname];
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ total: 1, page: 1, size: 1, data: [body] })
        });
      }
    });

    const [order] = (await client.orders.list()).items;
    const [ticket] = (await client.tickets.list()).items;
    const [transaction] = (await client.transactions.list()).items;
    expect(order).toMatchObject({ mail: "fan@example.test", sso_user_id: null });
    expect(ticket).toMatchObject({
      barcode_value: "992LFU8HB",
      source_item_id: 11708,
      ticket_name: "Early Bird"
    });
    expect(transaction).toMatchObject({ payment_handle_translated: "Paypal", payout_done: false });
    await expect(client.fees.list()).resolves.toMatchObject({ items: [{ shop_order_id: null }] });
    await expect(client.shops.list()).resolves.toMatchObject({
      items: [{ title: { de: "Open Beatz Festival" } }]
    });
    await expect(client.campaigns.list()).resolves.toMatchObject({ items: [{ count_clicks: 12 }] });
    await expect(client.cancellations.list()).resolves.toMatchObject({
      items: [{ related_to: 4 }]
    });
  });
});

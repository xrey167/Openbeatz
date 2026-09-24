import { describe, expect, it } from "vitest";
import { createTicketpayAnalyticsTools } from "./index.js";

const client = {
  events: { list: () => Promise.resolve({ items: [{ id: 42, name_de: "OpenBeatz Fest" }] }) },
  orders: {
    list: () =>
      Promise.resolve({
        items: [
          { id: 1, event_id: 42, status: "paid", email: "private@example.test" },
          { id: 2, event_id: 42, status: "cancelled", email: "private@example.test" }
        ]
      })
  },
  tickets: { list: () => Promise.resolve({ items: [{ id: 9, event_id: 42, status: "valid" }] }) }
};

describe("TicketPAY analytics MCP tools", () => {
  it("allows only configured events and returns aggregate rather than purchaser data", async () => {
    const tools = createTicketpayAnalyticsTools(client, {
      tenantId: "openbeatz",
      allowedEventIds: [42],
      maxRecords: 10
    });
    await expect(tools.callTool("ticketpay_event_overview", { eventId: 7 })).rejects.toThrow(
      "not allowed"
    );
    await expect(
      tools.callTool("ticketpay_order_metrics", { eventId: 42, limit: 10 })
    ).resolves.toEqual({
      metrics: { ordersCount: 2, cancellationsCount: 1 }
    });
    await expect(
      tools.callTool("ticketpay_list_records", { eventId: 42, resource: "orders", limit: 10 })
    ).resolves.toEqual({
      records: [
        { id: 1, eventId: 42, status: "paid" },
        { id: 2, eventId: 42, status: "cancelled" }
      ]
    });
    await expect(
      tools.callTool("ticketpay_record_detail", { eventId: 42, resource: "orders", id: 1 })
    ).resolves.toEqual({
      record: { id: 1, event_id: 42, status: "paid", email: "private@example.test" }
    });
  });

  it("does not return a detail record whose event does not match the authorized event", async () => {
    const mismatchedClient = {
      ...client,
      tickets: {
        list: () => Promise.resolve({ items: [{ id: 9, event_id: 7, status: "valid" }] })
      }
    };
    const tools = createTicketpayAnalyticsTools(mismatchedClient, {
      tenantId: "openbeatz",
      allowedEventIds: [42]
    });

    await expect(
      tools.callTool("ticketpay_record_detail", { eventId: 42, resource: "tickets", id: 9 })
    ).resolves.toEqual({ record: null });
  });

  it("does not return a detail record when the provider omits its event identity", async () => {
    const unscopedClient = {
      ...client,
      tickets: {
        list: () =>
          Promise.resolve({
            items: [{ id: 9, status: "valid", email: "private@example.test" }]
          })
      }
    };
    const tools = createTicketpayAnalyticsTools(unscopedClient, {
      tenantId: "openbeatz",
      allowedEventIds: [42]
    });

    await expect(
      tools.callTool("ticketpay_record_detail", { eventId: 42, resource: "tickets", id: 9 })
    ).resolves.toEqual({ record: null });
  });
});

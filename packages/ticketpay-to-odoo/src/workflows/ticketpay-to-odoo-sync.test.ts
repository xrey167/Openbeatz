import type { AuditEvent } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  MarketingIngestionResponse,
  NormalizedMarketingEvent
} from "@openbeatz/marketing-ingestion";
import type { TicketpayEvent, TicketpayOrder, TicketpayProduct } from "@openbeatz/ticketpay-client";
import { describe, expect, it } from "vitest";
import { TicketPayToOdooSync } from "./ticketpay-to-odoo-sync.js";

const order: TicketpayOrder = {
  id: "order-42",
  created_iso: "2026-09-23T12:00:00.000Z",
  updated_iso: "2026-09-23T12:01:00.000Z",
  event_id: "event-2026",
  status: "paid",
  paid: true,
  email: "buyer@example.test",
  sso_user_id: "customer-42"
};

const accepted: MarketingIngestionResponse = { outcome: "accepted", runId: 1, targetId: 1 };

const event: TicketpayEvent = {
  id: "event-2026",
  name_de: "OpenBeatz Festival",
  start_time: "2026-07-24T12:00:00.000Z",
  end_time: "2026-07-26T12:00:00.000Z",
  updated_iso: "2026-06-01T12:00:00.000Z"
};

const product: TicketpayProduct = {
  id: "product-42",
  event_id: "event-2026",
  name_de: "Weekend Ticket",
  amount_cents: 12900,
  updated_iso: "2026-06-01T12:00:00.000Z"
};

describe("TicketPAY marketing ingestion workflow", () => {
  it("reports updated source definitions as updates", async () => {
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: () => Promise.resolve({ outcome: "updated", targetId: 8 })
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncEvent(event, "ticketpay-event-update")).resolves.toEqual({
      created: 0,
      updated: 1,
      skipped: 0
    });
  });

  it("projects a customer identity and purchase instead of creating an order partner", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const audit: AuditEvent[] = [];
    const marketingIngestion: MarketingIngestionPort = {
      ingest: (event) => {
        events.push(event);
        return Promise.resolve(accepted);
      }
    };
    const workflow = new TicketPayToOdooSync({
      marketingIngestion,
      audit: { record: (event) => Promise.resolve(void audit.push(event)) }
    });

    await expect(workflow.syncOrder(order, "ticketpay-42")).resolves.toEqual({
      created: 2,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "ticketpay",
        entityType: "contact",
        externalId: "customer-42",
        data: {
          name: "buyer@example.test",
          emailVerified: false,
          email: "buyer@example.test"
        }
      }),
      expect.objectContaining({
        source: "ticketpay",
        entityType: "order",
        externalId: "order-42",
        data: {
          engagementType: "purchase",
          orderExternalId: "order-42",
          name: "TicketPAY order order-42",
          paid: true,
          partnerIdentity: {
            source: "ticketpay",
            entityType: "contact",
            externalId: "customer-42"
          },
          eventIdentity: {
            source: "ticketpay",
            entityType: "event",
            externalId: "event-2026"
          }
        }
      })
    ]);
    expect(audit.map((event) => event.outcome)).toEqual(["started", "succeeded"]);
  });

  it("keeps an order without a stable customer identity on the Odoo review path", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: (event) => {
          events.push(event);
          return Promise.resolve({ outcome: "reviewRequired", runId: 2, reviewId: 3 });
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(
      workflow.syncOrder({ ...order, sso_user_id: undefined }, "ticketpay-review")
    ).resolves.toEqual({ created: 0, updated: 0, skipped: 1 });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entityType: "order", externalId: "order-42" });
    expect(events[0]?.data).not.toHaveProperty("partnerIdentity");
  });

  it("does not project an explicitly unpaid order as a purchase or create its contact", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: (event) => {
          events.push(event);
          return Promise.resolve(accepted);
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(
      workflow.syncOrder({ ...order, paid: false }, "ticketpay-unpaid")
    ).resolves.toEqual({
      created: 0,
      updated: 0,
      skipped: 1
    });
    expect(events).toEqual([]);
  });

  it("fails closed before writing when TicketPAY omits the documented paid flag", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: (event) => {
          events.push(event);
          return Promise.resolve(accepted);
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(
      workflow.syncOrder({ ...order, paid: undefined }, "ticketpay-missing-paid")
    ).rejects.toThrow("TicketPAY order requires the documented paid flag");
    expect(events).toEqual([]);
  });

  it("projects a dated TicketPAY event definition before orders reference it", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: (payload) => {
          events.push(payload);
          return Promise.resolve(accepted);
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncEvent(event, "ticketpay-event-2026")).resolves.toEqual({
      created: 1,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "ticketpay",
        entityType: "event",
        externalId: "event-2026",
        data: {
          name: "OpenBeatz Festival",
          startsAt: "2026-07-24T12:00:00.000Z",
          endsAt: "2026-07-26T12:00:00.000Z"
        }
      })
    ]);
  });

  it("projects a TicketPAY product definition without treating its list price as recognised revenue", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new TicketPayToOdooSync({
      marketingIngestion: {
        ingest: (payload) => {
          events.push(payload);
          return Promise.resolve(accepted);
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncProduct(product, "ticketpay-product-42")).resolves.toEqual({
      created: 1,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "ticketpay",
        entityType: "product",
        externalId: "product-42",
        data: {
          name: "Weekend Ticket",
          listedAmountCents: 12900,
          eventIdentity: {
            source: "ticketpay",
            entityType: "event",
            externalId: "event-2026"
          }
        }
      })
    ]);
  });
});

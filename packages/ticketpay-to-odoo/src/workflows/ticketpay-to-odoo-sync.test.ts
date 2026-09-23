import type { AuditEvent } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  MarketingIngestionResponse,
  NormalizedMarketingEvent
} from "@openbeatz/marketing-ingestion";
import type { TicketpayOrder } from "@openbeatz/ticketpay-client";
import { describe, expect, it } from "vitest";
import { TicketPayToOdooSync } from "./ticketpay-to-odoo-sync.js";

const order: TicketpayOrder = {
  id: "order-42",
  created_iso: "2026-09-23T12:00:00.000Z",
  updated_iso: "2026-09-23T12:01:00.000Z",
  event_id: "event-2026",
  status: "paid",
  email: "buyer@example.test",
  sso_user_id: "customer-42"
};

const accepted: MarketingIngestionResponse = { outcome: "accepted", runId: 1, targetId: 1 };

describe("TicketPAY marketing ingestion workflow", () => {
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
});

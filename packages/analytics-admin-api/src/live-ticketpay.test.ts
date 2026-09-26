import { createAnalyticsSourceLocatorCipher } from "@openbeatz/analytics-store";
import { deriveTicketpayAnalyticsHmac } from "@openbeatz/ticketpay-to-analytics";
import { describe, expect, it } from "vitest";

import {
  createTicketpayLiveDetailLoader,
  type LiveSourceLocatorReader,
  type TicketpayLiveDetailClient
} from "./live-ticketpay.js";

const tenantKey = "openbeatz";
const hmacSecret = "ticketpay-live-detail-test-secret";
const eventKey = "1d3413c1-5f52-4e40-989b-55b6cee4760d";
const caller = { accountId: "account-1" };
const cipher = createAnalyticsSourceLocatorCipher({
  activeKey: { key: Buffer.alloc(32, 19).toString("base64"), keyVersion: 1 }
});

const subjectKeyFor = (resource: "ticket" | "voucher", providerId: string): string =>
  deriveTicketpayAnalyticsHmac({ tenantKey, resource, sourceId: providerId, secret: hmacSecret });

describe("TicketPAY live detail loader", () => {
  it("resolves a fixed TicketPAY ticket only after matching the encrypted event, resource, and HMAC", async () => {
    const providerId = "ticket-provider-42";
    const eventSourceId = "ticketpay-event-7";
    const subjectKey = subjectKeyFor("ticket", providerId);
    const locator = cipher.encrypt({
      tenantKey,
      resource: "tickets",
      subjectHmac: subjectKey,
      plaintext: { providerId, eventSourceId }
    });
    const resolveCalls: unknown[] = [];
    const ticketpayCalls: unknown[] = [];
    const locators: LiveSourceLocatorReader = {
      resolve: (input) => {
        resolveCalls.push(input);
        return Promise.resolve(locator);
      }
    };
    const ticketpay: TicketpayLiveDetailClient = {
      getLiveDetail: (input) => {
        ticketpayCalls.push(input);
        return Promise.resolve({
          id: providerId,
          event_id: eventSourceId,
          qr_code: "raw-qr-value"
        });
      }
    };
    const loader = createTicketpayLiveDetailLoader({
      tenantKey,
      hmacSecret,
      cipher,
      locators,
      ticketpay
    });

    await expect(
      loader.load({ eventKey, resource: "tickets", subjectKey }, caller)
    ).resolves.toEqual({
      id: providerId,
      event_id: eventSourceId,
      qr_code: "raw-qr-value"
    });
    expect(resolveCalls).toEqual([{ eventKey, resource: "tickets", subjectKey }]);
    expect(ticketpayCalls).toEqual([
      { resource: "tickets", sourceId: providerId, eventId: eventSourceId }
    ]);
    expect(JSON.stringify(resolveCalls)).not.toContain(providerId);
    expect(JSON.stringify(resolveCalls)).not.toContain(eventSourceId);
  });

  it("handles vouchers through the same fixed resource allowlist and refuses an HMAC mismatch before TicketPAY", async () => {
    const providerId = "voucher-provider-11";
    const eventSourceId = "ticketpay-event-7";
    const subjectKey = subjectKeyFor("voucher", providerId);
    const locator = cipher.encrypt({
      tenantKey,
      resource: "vouchers",
      subjectHmac: subjectKey,
      plaintext: { providerId, eventSourceId }
    });
    let ticketpayCalls = 0;
    const loader = createTicketpayLiveDetailLoader({
      tenantKey,
      hmacSecret,
      cipher,
      locators: { resolve: () => Promise.resolve(locator) },
      ticketpay: {
        getLiveDetail: (input) => {
          ticketpayCalls += 1;
          expect(input).toEqual({
            resource: "vouchers",
            sourceId: providerId,
            eventId: eventSourceId
          });
          return Promise.resolve({
            id: providerId,
            event_id: eventSourceId,
            voucher_code: "raw-voucher-value"
          });
        }
      }
    });

    await expect(
      loader.load({ eventKey, resource: "vouchers", subjectKey }, caller)
    ).resolves.toMatchObject({
      voucher_code: "raw-voucher-value"
    });
    await expect(
      loader.load({ eventKey, resource: "vouchers", subjectKey: "a".repeat(64) }, caller)
    ).resolves.toBeUndefined();
    expect(ticketpayCalls).toBe(1);
  });
});

import { describe, expect, it } from "vitest";

import {
  isTicketpayCampaign,
  isTicketpayCampaignMetric,
  isTicketpayCancellation,
  isTicketpayDonation,
  isTicketpayFee,
  isTicketpayShop,
  isTicketpayTicket,
  isTicketpayVisitorSnapshot,
  isTicketpayVoucher,
  parseTicketpayCampaign,
  parseTicketpayCampaignMetric,
  parseTicketpayCancellation,
  parseTicketpayDonation,
  parseTicketpayFee,
  parseTicketpayShop,
  parseTicketpayTicket,
  parseTicketpayVisitorSnapshot,
  parseTicketpayVoucher
} from "./index.js";

describe("TicketPAY analytics source contracts", () => {
  it("provides paired parse/is contracts for every currently enabled non-core resource", () => {
    const shop = { id: "shop-1", name: "OpenBeatz", postal_code: "15848" };
    const campaign = { id: "campaign-1", event_id: "event-1", clicks: 4, sales: 2 };
    const campaignMetric = {
      id: "campaign-1",
      event_id: "event-1",
      observed_iso: "2026-09-25T12:00:00.000Z",
      conversion_rate: "0.5"
    };
    const ticket = {
      id: "ticket-1",
      event_id: "event-1",
      shop_order_id: "order-1",
      paid: true,
      checked_in: false
    };
    const cancellation = { id: "cancellation-1", event_id: "event-1", related_id: "ticket-1" };
    const visitors = { event_id: "event-1", visitors_today: 20, visitors_total: 300 };
    const voucher = { event_id: "event-1", status: "active", balance_cents: 500 };
    const donation = { id: "donation-1", event_id: "event-1", amount_cents: 500 };
    const fee = { id: "fee-1", event_id: "event-1", fee_type: "service", amount: "2.50" };

    expect(isTicketpayShop(shop)).toBe(true);
    expect(isTicketpayCampaign(campaign)).toBe(true);
    expect(isTicketpayCampaignMetric(campaignMetric)).toBe(true);
    expect(isTicketpayTicket(ticket)).toBe(true);
    expect(isTicketpayCancellation(cancellation)).toBe(true);
    expect(isTicketpayVisitorSnapshot(visitors)).toBe(true);
    expect(isTicketpayVoucher(voucher)).toBe(true);
    expect(isTicketpayDonation(donation)).toBe(true);
    expect(isTicketpayFee(fee)).toBe(true);

    expect(parseTicketpayShop(shop).id).toBe("shop-1");
    expect(parseTicketpayCampaign(campaign).id).toBe("campaign-1");
    expect(parseTicketpayCampaignMetric(campaignMetric).observed_iso).toBe(
      "2026-09-25T12:00:00.000Z"
    );
    expect(parseTicketpayTicket(ticket).shop_order_id).toBe("order-1");
    expect(parseTicketpayCancellation(cancellation).related_id).toBe("ticket-1");
    expect(parseTicketpayVisitorSnapshot(visitors).visitors_total).toBe(300);
    expect(parseTicketpayVoucher(voucher).balance_cents).toBe(500);
    expect(parseTicketpayDonation(donation).amount_cents).toBe(500);
    expect(parseTicketpayFee(fee).fee_type).toBe("service");
  });

  it("rejects malformed typed fields while preserving unknown provider additions", () => {
    expect(isTicketpayCampaign({ id: "campaign-1", clicks: -1 })).toBe(false);
    expect(isTicketpayVisitorSnapshot({ event_id: "event-1", visitors_total: -1 })).toBe(false);
    expect(isTicketpayFee({ id: "fee-1", payout: "yes" })).toBe(false);
    expect(
      parseTicketpayTicket({
        id: "ticket-1",
        provider_future_field: { safe_to_parse_at_source_boundary: true }
      })
    ).toMatchObject({ id: "ticket-1" });
  });
});

import { describe, expect, it } from "vitest";

import {
  createTicketpayAnalyticsMapper,
  ticketpayCampaignCents,
  deriveTicketpayAnalyticsHmac,
  isTicketpayAnalyticsProjection,
  parseTicketpayAnalyticsEnabledResource,
  parseTicketpayAnalyticsProjection
} from "./index.js";

describe("TicketPAY analytics projections", () => {
  it("pseudonymises order identities consistently without retaining PII", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const projection = mapper.projectOrder({
      id: "order-42",
      event_id: "event-2026",
      shop_id: "shop-1",
      email: "buyer@example.test",
      status: "paid",
      paid: true,
      amount_cents: 12900,
      updated_iso: "2026-09-25T12:00:00.000Z"
    });

    expect(projection).toMatchObject({
      resource: "order",
      eventSourceId: "event-2026",
      shopSourceId: "shop-1",
      status: "paid",
      paid: true,
      amountCents: 12900
    });
    expect(projection).not.toHaveProperty("email");
    expect(JSON.stringify(projection)).not.toContain("buyer@example.test");
    expect(isTicketpayAnalyticsProjection(projection)).toBe(true);
    expect(parseTicketpayAnalyticsProjection(projection)).toEqual(projection);
    expect(() =>
      parseTicketpayAnalyticsProjection({ ...projection, email: "buyer@example.test" })
    ).toThrow("TicketPAY analytics projection failed validation");
  });

  it("uses tenant-scoped HMAC namespaces and shares an order join key with transactions", () => {
    const hmac = deriveTicketpayAnalyticsHmac({
      tenantKey: "tenant-a",
      resource: "order",
      sourceId: "order-42",
      secret: "test-only-secret"
    });
    expect(hmac).toMatch(/^[a-f0-9]{64}$/);
    expect(hmac).not.toBe(
      deriveTicketpayAnalyticsHmac({
        tenantKey: "tenant-b",
        resource: "order",
        sourceId: "order-42",
        secret: "test-only-secret"
      })
    );

    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "tenant-a",
      hmacSecret: "test-only-secret"
    });
    const order = mapper.projectOrder({ id: "order-42" });
    const transaction = mapper.projectTransaction({
      id: "transaction-7",
      shop_order_id: "order-42"
    });
    expect(transaction.orderHmac).toBe(order.sourceHmac);
  });

  it("removes URL credentials, query parameters, and fragments from display metadata", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const event = mapper.projectEvent({
      id: "event-2026",
      homepage: "https://user:password@example.test/path?email=buyer@example.test#section",
      logo_url: "http://example.test/logo.png?token=unsafe"
    });

    expect(event.homepage).toBe("https://example.test/path");
    expect(event.logoUrl).toBeUndefined();
  });

  it("does not retain ticket credentials or personal fields in a ticket projection", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const ticket = mapper.projectTicket({
      id: "ticket-7",
      event_id: "event-2026",
      shop_order_id: "order-42",
      barcode: "very-sensitive-barcode",
      qr_code: "very-sensitive-qr",
      email: "buyer@example.test",
      first_name: "Ada",
      last_name: "Lovelace",
      checked_in: true
    });

    expect(ticket).toMatchObject({ resource: "ticket", checkedIn: true });
    expect(ticket.orderHmac).toBe(
      deriveTicketpayAnalyticsHmac({
        tenantKey: "openbeatz",
        resource: "order",
        sourceId: "order-42",
        secret: "test-only-secret"
      })
    );
    expect(JSON.stringify(ticket)).not.toContain("very-sensitive");
    expect(JSON.stringify(ticket)).not.toContain("buyer@example.test");
    expect(JSON.stringify(ticket)).not.toContain("Lovelace");
  });

  it("gives a voucher snapshot a live-resolvable opaque HMAC without persisting its voucher code", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const voucher = mapper.projectVoucherSnapshot({
      id: "voucher-provider-11",
      event_id: "event-2026",
      voucher_code: "very-sensitive-voucher-code",
      balance_cents: 500
    });

    expect(voucher.sourceHmac).toBe(
      deriveTicketpayAnalyticsHmac({
        tenantKey: "openbeatz",
        resource: "voucher",
        sourceId: "voucher-provider-11",
        secret: "test-only-secret"
      })
    );
    expect(JSON.stringify(voucher)).not.toContain("very-sensitive-voucher-code");
  });

  it("keeps provider timestamps separate from the per-cycle observation timestamp", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret",
      observedAt: "2026-09-25T12:00:00.000Z"
    });

    const order = mapper.projectOrder({
      id: "order-42",
      created_iso: "2026-08-01T09:00:00.000Z",
      updated_iso: "2026-08-02T09:00:00.000Z"
    });

    expect(order).toMatchObject({
      sourceCreatedAt: "2026-08-01T09:00:00.000Z",
      sourceUpdatedAt: "2026-08-02T09:00:00.000Z",
      observedAt: "2026-09-25T12:00:00.000Z"
    });
  });

  it("rejects resources that have no verified source contract", () => {
    expect(() => parseTicketpayAnalyticsEnabledResource("sold_articles")).toThrow(
      "TicketPAY analytics resource is disabled or unknown"
    );
    expect(() => parseTicketpayAnalyticsEnabledResource("employees")).toThrow(
      "TicketPAY analytics resource is disabled or unknown"
    );
  });

  it("maps the documented live TicketPAY field names", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const ticket = mapper.projectTicket({
      id: 4,
      event_id: 118605,
      shop_order_id: 322333,
      source_item_id: 11708,
      source_item_type: "EventTicket",
      barcode_value: "992LFU8HB",
      price: 100,
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const transaction = mapper.projectTransaction({
      id: 5,
      shop_order_id: 322333,
      payment_handle: "PPST",
      payment_handle_translated: "Paypal",
      payout_done: true,
      amount: 10.99,
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const fee = mapper.projectFee({
      id: 6,
      shop_order_id: null,
      fee_name: "System",
      payout_done: false,
      amount: 0.99,
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const campaign = mapper.projectCampaignMetric({
      id: 7,
      count_clicks: 12,
      count_sales: 3,
      // TicketPAY reports campaign revenue and average cart in cents (audit H16).
      sum_sales: 31150,
      average_cart: "10383.33",
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const shop = mapper.projectShop({ id: 8, title: { de: "Open Beatz Festival" } });

    expect(ticket).toMatchObject({ productSourceId: "11708", sourceItemType: "EventTicket" });
    expect(JSON.stringify(ticket)).not.toContain("992LFU8HB");
    expect(transaction).toMatchObject({ paymentHandleCategory: "Paypal", payoutCompleted: true });
    expect(fee).toMatchObject({ payoutCompleted: false });
    expect(fee).not.toHaveProperty("orderHmac");
    expect(campaign).toMatchObject({
      clicks: 12,
      sales: 3,
      revenue: "311.50",
      revenueCents: 31150,
      averageCart: "103.83",
      averageCartCents: 10383
    });
    expect(shop).toMatchObject({ title: "Open Beatz Festival" });
  });

  it("prefers explicit campaign cents and falls back to the payment code", () => {
    const mapper = createTicketpayAnalyticsMapper({
      tenantKey: "openbeatz",
      hmacSecret: "test-only-secret"
    });
    const campaign = mapper.projectCampaignMetric({
      id: 8,
      revenue_cents: 5000,
      revenue: 9999,
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const withCode = mapper.projectTransaction({
      id: 6,
      payment_handle: "KLPL",
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    const freeText = mapper.projectTransaction({
      id: 7,
      payment_handle: "not a code",
      updated_iso: "2026-09-25T12:00:00.000Z"
    });
    // A payment reference is not upper-cased into a code.
    const reference = mapper.projectTransaction({
      id: 8,
      payment_handle: "pi_3AbCdEfGhIjKlMnOpQrStUvW",
      updated_iso: "2026-09-25T12:00:00.000Z"
    });

    expect(campaign).toMatchObject({ revenue: "50.00", revenueCents: 5000 });
    expect(campaign).not.toHaveProperty("averageCart");
    expect(ticketpayCampaignCents(null, "12.6")).toBe(13);
    expect(withCode).toMatchObject({ paymentHandleCategory: "KLPL" });
    expect(freeText).not.toHaveProperty("paymentHandleCategory");
    expect(reference).not.toHaveProperty("paymentHandleCategory");
  });
});

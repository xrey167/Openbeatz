import { describe, expect, it } from "vitest";

import { parseAnalyticsConfig } from "./config.js";
import { contentHash, rowHash, sha256 } from "./hash.js";
import { lifecycleStage } from "./lifecycle.js";
import type { KpiVersion } from "./model.js";
import {
  calendarDate,
  daysBetween,
  isValidTicket,
  orderClassOf,
  paymentMethodOf,
  saleKindOf,
  soldFlags
} from "./rules.js";
import { clvBandOf, rfmSegmentOf, scoreAsc, scoreDesc } from "./scoring.js";
import { NOT_EVALUATED_SEGMENTS } from "./segments.js";

const version = {
  code: "KPI-TEST",
  recencyThresholds: [1, 2, 4, 8],
  frequencyThresholds: [8, 4, 2, 1],
  monetaryThresholdsCents: [100_000, 50_000, 20_000, 5_000],
  soldTicketRule: "price_gt_0",
  claimedCountsAsSold: true,
  includeVouchered: false,
  carryover2020Policy: "invitation",
  rfmMap: [
    { lineNo: 2, pattern: "[1-5][1-5][1-5]", segmentCode: "OTHER" },
    { lineNo: 1, pattern: "5[45][45]", segmentCode: "CHAMPION" }
  ]
} as unknown as KpiVersion;

describe("hashing", () => {
  it("is independent of key order and treats undefined as absent", () => {
    expect(sha256({ a: 1, b: [2, { c: 3, d: undefined }] })).toBe(
      sha256({ b: [2, { c: 3 }], a: 1 })
    );
  });

  it("builds 32 hex character row hashes and order independent content hashes", () => {
    expect(rowHash({ x: 1 })).toMatch(/^[0-9a-f]{32}$/);
    expect(contentHash(["b", "a"])).toBe(contentHash(["a", "b"]));
  });
});

describe("order and ticket rules", () => {
  it("classifies orders and leaves unknown statuses open", () => {
    expect(orderClassOf("approved", true, "shop")).toBe("sale");
    expect(orderClassOf("approved", false, "shop")).toBe("pending_payment");
    expect(orderClassOf("timedout", null, null)).toBe("not_concluded");
    expect(orderClassOf("mystery", null, null)).toBeNull();
  });

  const base = {
    eventKind: "festival_edition",
    orderStatus: "approved",
    orderPaid: true,
    orderChannel: "shop",
    orderClass: "sale" as const,
    ticketStatus: "approved",
    ticketChannel: null,
    hasParentTicket: false,
    productAmountCents: 5000,
    priceCents: 5000
  };

  it("derives the sale kind by the first matching branch", () => {
    expect(saleKindOf(base)).toBe("FIRST_SALE");
    expect(saleKindOf({ ...base, orderChannel: "addon" })).toBe("ADDON_SALE");
    expect(saleKindOf({ ...base, orderChannel: "resale_payment" })).toBe("RESALE_SUCCESSOR");
    expect(saleKindOf({ ...base, eventKind: "test" })).toBe("TEST");
    expect(saleKindOf({ ...base, priceCents: 0, productAmountCents: 0 })).toBe("FREE");
  });

  it("counts a sold ticket only for sale origins with a positive price", () => {
    expect(soldFlags("FIRST_SALE", "approved", 5000, false, version).isSold).toBe(true);
    expect(soldFlags("FIRST_SALE", "approved", 0, false, version).isSold).toBe(false);
    expect(soldFlags("INVITATION", "approved", 5000, false, version).isSold).toBe(false);
    expect(soldFlags("VOUCHER_SALE", "approved", 5000, false, version).isSold).toBe(false);
    expect(soldFlags("FIRST_SALE", "refunded", 5000, false, version)).toEqual({
      isSold: false,
      wasSoldOrigin: true
    });
  });

  it("knows valid entitlements, payment fallbacks and calendar dates", () => {
    expect(isValidTicket("approved")).toBe(true);
    expect(isValidTicket("refunded")).toBe(false);
    expect(paymentMethodOf(null, null, "INVITATION")).toBe("NONE");
    expect(paymentMethodOf(null, "PAYPAL", "FIRST_SALE")).toBe("PAYPAL");
    expect(calendarDate(new Date("2025-08-01T23:30:00Z"), "Europe/Berlin")).toBe("2025-08-02");
    expect(daysBetween("2025-08-01", "2025-08-31")).toBe(30);
  });
});

describe("scoring", () => {
  it("scores recency ascending and frequency descending", () => {
    expect(scoreAsc(1, version.recencyThresholds)).toBe(5);
    expect(scoreAsc(9, version.recencyThresholds)).toBe(1);
    expect(scoreAsc(null, version.recencyThresholds)).toBeNull();
    expect(scoreDesc(8, version.frequencyThresholds)).toBe(5);
    expect(scoreDesc(0, version.frequencyThresholds)).toBe(1);
  });

  it("maps RFM codes by line number and bands the CLV", () => {
    expect(rfmSegmentOf("555", version.rfmMap)).toBe("CHAMPION");
    expect(rfmSegmentOf("311", version.rfmMap)).toBe("OTHER");
    expect(rfmSegmentOf("999", version.rfmMap)).toBeNull();
    expect(clvBandOf(120_000, version)).toBe("CLV5");
    expect(clvBandOf(100, version)).toBe("CLV1");
  });
});

describe("lifecycle", () => {
  const stage = (purchaseEditions: number[], accredited = false, participation: never[] = []) =>
    lifecycleStage({ accredited, purchaseEditions, participation }, 25);

  it("assigns the first matching stage", () => {
    expect(stage([], true)).toBe("EXCLUDED");
    expect(stage([])).toBe("CONTACT_ONLY");
    expect(stage([25])).toBe("NEW");
    expect(stage([23, 25])).toBe("REACTIVATED");
    expect(stage([23, 24, 25])).toBe("LOYAL");
    expect(stage([24, 25])).toBe("RETURNING");
    expect(stage([24])).toBe("LAPSED");
    expect(stage([20])).toBe("LOST");
  });
});

describe("segments and configuration", () => {
  it("lists the JUNE segments that cannot be evaluated from the store", () => {
    expect(NOT_EVALUATED_SEGMENTS).toContain("VIP");
    expect(new Set(NOT_EVALUATED_SEGMENTS).size).toBe(NOT_EVALUATED_SEGMENTS.length);
  });

  it("validates the configuration", () => {
    const environment = {
      TICKETPAY_STORE_DATABASE_URL: "postgresql://x/tp",
      OPENBEATZ_STORE_DATABASE_URL: "postgresql://x/ob"
    };
    const config = parseAnalyticsConfig(environment);
    expect(config.tenantKey).toBe("openbeatz");
    expect(config.retentionYears).toBe(3);
    expect(() => parseAnalyticsConfig({})).toThrow(/Missing configuration/);
    expect(() =>
      parseAnalyticsConfig({ ...environment, OPENBEATZ_ANALYTICS_FACT_ROLE: "x; drop" })
    ).toThrow(/role name/);
  });
});

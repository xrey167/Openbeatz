import { describe, expect, it } from "vitest";

import { parseAnalyticsConfig } from "./config.js";
import { contentHash, rowHash, sha256 } from "./hash.js";
import { idempotenceGate, identityRunGate } from "./gates.js";
import { lifecycleStage } from "./lifecycle.js";
import type { IdentityData, KpiVersion } from "./model.js";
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
import { buildSnapshot, type CustomerHistory, type EditionStat } from "./profile.js";
import { NOT_EVALUATED_SEGMENTS, segmentPredicates } from "./segments.js";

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

  it("requires a purchase in the last closed or the running edition for active stages", () => {
    expect(stage([22, 23])).toBe("LOST");
    expect(stage([23, 24])).toBe("LAPSED");
    expect(stage([21, 24])).toBe("LAPSED");
    expect(stage([21, 22, 24])).toBe("LAPSED");
    expect(stage([24, 26])).toBe("REACTIVATED");
    expect(stage([26])).toBe("NEW");
    expect(stage([24, 25, 26])).toBe("LOYAL");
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

const editionStat = (editionNo: number, overrides: Partial<EditionStat> = {}): EditionStat => ({
  customerRowId: "customer",
  editionEventRowId: `event-${editionNo}`,
  editionNo,
  boughtFlag: false,
  heldFlag: false,
  attendedFlag: null,
  attendanceMeasurable: false,
  ordersCount: 0,
  ticketsBoughtCount: 0,
  ticketsHeldCount: 0,
  ticketNetCents: 0,
  ticketsForOthers: 0,
  distinctOtherHolders: 0,
  repersonalizedOutToOther: 0,
  heldInviteFree: 0,
  orderSizes: new Map(),
  otherHolders: new Set(),
  orders: new Set(),
  checkedInLines: 0,
  ...overrides
});

const historyOf = (stats: EditionStat[]): CustomerHistory => ({
  customerRowId: "customer",
  accredited: false,
  stats: new Map(stats.map((stat) => [stat.editionNo, stat])),
  hasChip: false,
  resaleSeller: false
});

const snapshotContext = (activeDefinition: string) => ({
  version: { ...version, activeDefinition, monetaryWindowEditions: 3 } as unknown as KpiVersion,
  asOf: new Date("2026-09-01T00:00:00Z"),
  lastClosed: 25,
  currentEditionNo: 26,
  editionByNo: new Map(),
  retentionUntil: "2029-09-01",
  irRunRowId: null
});

describe("active definition and frequency window", () => {
  const holderOnly = historyOf([
    editionStat(24, { boughtFlag: true, ticketNetCents: 5_000 }),
    editionStat(25, { heldFlag: true, ticketsHeldCount: 1 })
  ]);

  it("counts held editions as active for buyer_or_participant", () => {
    const snapshot = buildSnapshot(holderOnly, snapshotContext("buyer_or_participant"));
    expect(snapshot.stable["frequency_value"]).toBe(2);
    expect(snapshot.stable["recency_editions"]).toBe(1);
  });

  it("counts only purchases as active for buyer_only", () => {
    const snapshot = buildSnapshot(holderOnly, snapshotContext("buyer_only"));
    expect(snapshot.stable["frequency_value"]).toBe(1);
    expect(snapshot.stable["recency_editions"]).toBe(2);
  });

  it("limits the frequency to the last five editions", () => {
    const stats = [20, 21, 22, 23, 24, 25, 26].map((edition) =>
      editionStat(edition, { boughtFlag: true })
    );
    const snapshot = buildSnapshot(historyOf(stats), snapshotContext("buyer_only"));
    expect(snapshot.stable["frequency_value"]).toBe(5);
  });

  it("has no RFM code for customers that were never active", () => {
    const snapshot = buildSnapshot(historyOf([]), snapshotContext("buyer_or_participant"));
    expect(snapshot.stable["rfm_code"]).toBeNull();
  });
});

describe("group segment", () => {
  it("uses the group minimum of the calculation version", () => {
    const groupSnapshot = buildSnapshot(
      historyOf([editionStat(25, { boughtFlag: true, orderSizes: new Map([["order", 4]]) })]),
      snapshotContext("buyer_only")
    );
    const predicateFor = (groupMinTickets: number) =>
      segmentPredicates({
        version: { ...version, groupMinTickets },
        asOf: new Date("2026-09-01T00:00:00Z"),
        lastClosed: 25
      }).find(([code]) => code === "GRUPPE")?.[1];
    expect(predicateFor(4)?.(groupSnapshot)).toBe(true);
    expect(predicateFor(5)?.(groupSnapshot)).toBe(false);
  });
});

describe("identity and idempotence gates", () => {
  const identity = (overrides: Partial<IdentityData>): IdentityData => ({
    buyerByRecord: new Map(),
    holderByRecord: new Map(),
    chipUsers: new Set(),
    generation: 1,
    irRunRowId: "run-1",
    irRunPublished: true,
    protectionBreaches: 0,
    ...overrides
  });

  it("passes Q-20 for a published identity run without protection breaches", () => {
    expect(identityRunGate(identity({})).result).toBe("pass");
  });

  it("fails Q-20 for an unpublished run or a protection breach", () => {
    expect(identityRunGate(identity({ irRunPublished: false })).result).toBe("fail");
    expect(identityRunGate(identity({ protectionBreaches: 2 })).result).toBe("fail");
  });

  it("reports Q-20 as not measurable without a run or without readable quality", () => {
    expect(identityRunGate(identity({ irRunRowId: null })).result).toBe("not_measurable");
    expect(identityRunGate(identity({ protectionBreaches: null })).result).toBe("not_measurable");
  });

  it("passes Q-13 only when no partition hash differs", () => {
    expect(idempotenceGate({ partitions: 4, differing: 0 }).result).toBe("pass");
    expect(idempotenceGate({ partitions: 4, differing: 1 }).result).toBe("fail");
    expect(idempotenceGate(null).result).toBe("not_measurable");
  });
});

import { describe, expect, it } from "vitest";

import { deriveEventDays, eventStatusOf, localDate } from "./catalog/event-seed.js";
import { parseProjectorConfig } from "./config.js";
import { projectorScopeHash } from "./fence.js";
import {
  type BridgeGetTicket,
  type BridgeTicketpayTicket,
  matchBridges,
  ticketpayEventOfSourceName
} from "./jobs/bridge.js";
import { derivedRevisionHash, observationProjectionHash } from "./ob-writer.js";
import { GET_SPECS, positionKeySourceId, TICKETPAY_SPECS } from "./source-specs.js";

const hex = (seed: string) => seed.repeat(64).slice(0, 64);
const tp = (
  sourceId: string,
  barcode: string | null,
  external: string | null,
  event = "100"
): BridgeTicketpayTicket => ({
  sourceId,
  eventSourceId: event,
  barcodeHmac: barcode === null ? null : hex(barcode),
  externalIdHmac: external === null ? null : hex(external)
});
const getTicket = (
  sourceId: string,
  barcode: string | null,
  external: string | null,
  sourceName: string | null = "SyntheticApi_100"
): BridgeGetTicket => ({
  sourceId,
  sourceName,
  barcodeHmac: barcode === null ? null : hex(barcode),
  externalIdHmac: external === null ? null : hex(external)
});

describe("bridge matching (T-31, audit M1/M2)", () => {
  it("bridges over both keys and refuses contradictions, foreign events and ambiguous keys", () => {
    const result = matchBridges(
      [
        tp("t1", "1", "a"),
        tp("t2", "2", null),
        tp("t3", "3", "c"),
        tp("t4", "4", null, "200"),
        tp("t5", "5", null),
        tp("t6", "5", null)
      ],
      [
        getTicket("g1", "1", "a"),
        getTicket("g2", "2", "b"),
        getTicket("g3", "3", "d"),
        getTicket("g3b", "e", "c"),
        getTicket("g4", "4", null),
        getTicket("g5", "5", null),
        getTicket("g6", "6", null, "manual")
      ]
    );
    expect(
      result.pairs
        .map((pair) => `${pair.ticketpaySourceId}-${pair.getSourceId}-${pair.keyType}`)
        .sort()
    ).toEqual(["t1-g1-barcode_hmac", "t1-g1-external_ticket_id_hmac", "t2-g2-barcode_hmac"]);
    expect(result.contradictions).toBe(1);
    expect(result.eventMismatches).toBe(1);
    expect(result.ambiguousKeys).toBe(1);
    expect(result.getTicketpayCopies).toBe(6);
    expect(result.bridgedCopies).toBe(2);
  });

  it("reads the TicketPAY event from the GET source name", () => {
    expect(ticketpayEventOfSourceName("TicketpayNewApi_118605")).toBe("118605");
    expect(ticketpayEventOfSourceName("manual")).toBeNull();
    expect(ticketpayEventOfSourceName(null)).toBeNull();
  });
});

describe("event days (50023)", () => {
  it("derives festival, arrival and departure days in the event time zone", () => {
    const days = deriveEventDays({
      startsAt: new Date("2026-07-24T12:00:00Z"),
      endsAt: new Date("2026-07-26T21:00:00Z"),
      timeZone: "Europe/Berlin",
      validity: [
        { date: "2026-07-22", validFrom: 10, validUntil: 0 },
        { date: "2026-07-23", validFrom: 1200, validUntil: 0 },
        { date: "2026-07-24", validFrom: 2800, validUntil: 0 },
        { date: "2026-07-26", validFrom: 300, validUntil: 3500 },
        { date: "2026-07-27", validFrom: 0, validUntil: 1280 },
        { date: "2026-08-10", validFrom: 0, validUntil: 1 }
      ]
    });
    expect(days.map((day) => `${day.date}:${day.code}:${day.dayNo}`)).toEqual([
      "2026-07-23:ANREISE:-1",
      "2026-07-24:FR:0",
      "2026-07-25:SA:1",
      "2026-07-26:SO:2",
      "2026-07-27:ABREISE:3"
    ]);
    expect(days.find((day) => day.code === "SO")?.weekday).toBe(7);
  });

  it("starts a Thursday-to-Sunday edition with DO and uses local dates", () => {
    const days = deriveEventDays({
      startsAt: new Date("2022-07-28T08:00:00Z"),
      endsAt: new Date("2022-07-31T16:00:00Z"),
      timeZone: "Europe/Berlin",
      validity: []
    });
    expect(days.map((day) => day.code)).toEqual(["DO", "FR", "SA", "SO"]);
    expect(localDate(new Date("2026-07-26T22:30:00Z"), "Europe/Berlin")).toBe("2026-07-27");
  });

  it("maps TicketPAY event status", () => {
    const now = new Date("2026-09-28T00:00:00Z");
    expect(eventStatusOf("occurred", null, now)).toBe("completed");
    expect(eventStatusOf("archived", null, now)).toBe("completed");
    expect(eventStatusOf("active", new Date("2027-07-25T21:00:00Z"), now)).toBe("planned");
    expect(eventStatusOf("active", new Date("2025-07-25T21:00:00Z"), now)).toBe("completed");
    expect(eventStatusOf(null, null, now)).toBe("unknown");
  });
});

describe("projector configuration", () => {
  const environment = {
    TICKETPAY_STORE_DATABASE_URL: "postgresql://localhost/tp",
    GET_STORE_DATABASE_URL: "postgresql://localhost/get",
    OPENBEATZ_STORE_DATABASE_URL: "postgresql://localhost/ob",
    OPENBEATZ_STORE_HMAC_SECRET: "synthetic-secret-synthetic-secret-01"
  };

  it("runs the selected jobs in the fixed order", () => {
    const config = parseProjectorConfig(environment, { jobs: ["item_catalog", "bridge"] });
    expect(config.jobs).toEqual(["bridge", "item_catalog"]);
    expect(config.tenantKey).toBe("openbeatz");
    expect(parseProjectorConfig(environment).jobs).toEqual([
      "source_projection",
      "bridge",
      "event_master",
      "item_catalog"
    ]);
  });

  it("names missing settings without values and rejects unknown jobs", () => {
    expect(() => parseProjectorConfig({})).toThrow(
      /OPENBEATZ_STORE_HMAC_SECRET.*TICKETPAY_STORE_DATABASE_URL.*GET_STORE_DATABASE_URL.*OPENBEATZ_STORE_DATABASE_URL/
    );
    expect(() =>
      parseProjectorConfig({ ...environment, OPENBEATZ_STORE_HMAC_SECRET: "short" })
    ).toThrow(/≥ 32/);
    expect(() => parseProjectorConfig(environment, { jobs: ["identity"] })).toThrow(
      /Unknown projector job/
    );
    expect(() => parseProjectorConfig(environment, { batchSize: 0 })).toThrow(/batch size/);
    expect(() =>
      parseProjectorConfig({ ...environment, OPENBEATZ_STORE_WRITER_ROLE: "writer; DROP" })
    ).toThrow(/role name/);
  });
});

describe("source specifications", () => {
  it("covers the resources with their parent relations", () => {
    const tickets = TICKETPAY_SPECS.find((spec) => spec.storeResource === "tickets");
    expect(tickets?.relations.map((relation) => relation.kind)).toEqual([
      "order",
      "item",
      "event",
      "ticket"
    ]);
    const positions = GET_SPECS.find((spec) => spec.storeResource === "transaction_items");
    expect(positions?.relations.map((relation) => relation.kind)).toEqual(["transaction", "item"]);
    // Parents come first, so relations can be written right after each batch.
    const order = TICKETPAY_SPECS.map((spec) => spec.storeResource);
    expect(order.indexOf("shop_orders")).toBeLessThan(order.indexOf("tickets"));
    expect(order.indexOf("tickets")).toBeLessThan(order.indexOf("cancellations"));
  });

  it("builds stable hashes and position-key ids", () => {
    expect(positionKeySourceId("p", "sys_tip", null)).toBe("p|sys_tip|");
    expect(observationProjectionHash("a".repeat(64))).toMatch(/^[a-f0-9]{64}$/);
    expect(derivedRevisionHash("get:position_keys", "p|k|v")).toBe(
      derivedRevisionHash("get:position_keys", "p|k|v")
    );
    expect(projectorScopeHash("get", ["b", "a"])).toBe(projectorScopeHash("get", ["a", "b"]));
  });
});

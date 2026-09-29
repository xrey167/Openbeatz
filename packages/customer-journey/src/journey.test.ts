import { ValidationError } from "@openbeatz/integration-core";
import type { GetFetch } from "@openbeatz/get-client";
import type { TicketpayFetch } from "@openbeatz/ticketpay-client";
import { describe, expect, it } from "vitest";

import {
  buildCustomerJourneyReport,
  formatJourneyReport,
  listJourneySources,
  parseCustomerJourneyConfig,
  parseGetTagSession,
  runCustomerJourney,
  type JourneySnapshot
} from "./index.js";

const projectId = "11111111-1111-4111-8111-111111111111";
const G1 = "22222222-2222-4222-8222-222222222201";
const G3 = "22222222-2222-4222-8222-222222222203";
const G4 = "22222222-2222-4222-8222-222222222204";
const A1 = "33333333-3333-4333-8333-333333333301";
const A2 = "33333333-3333-4333-8333-333333333302";
const T1 = "44444444-4444-4444-8444-444444444401";
const T2 = "44444444-4444-4444-8444-444444444402";
const updateDate = "2026-07-24T12:00:00+00:00";

const environment = {
  TICKETPAY_API_KEY: "tp-key",
  OPENBEATZ_GET_BEARER_TOKEN: "get-token",
  TICKETPAY_EVENT_IDS_JSON: "[7]",
  OPENBEATZ_GET_PROJECT_ID: projectId
};

const ticketpayData: Record<string, unknown[]> = {
  "/exports/shop_orders": [
    {
      id: 9001,
      event_id: 7,
      sso_user_id: "sso-customer-42",
      mail: "fan@example.test",
      status: "approved",
      paid: true,
      channel: "online",
      amount_cents: 17450,
      currency: "EUR",
      created_iso: "2026-03-02T10:00:00+00:00"
    },
    { id: 9002, event_id: 7, mail: "Guest@Example.test", paid: true, amount: "39.00" }
  ],
  "/exports/tickets": [
    {
      id: "t1",
      event_id: 7,
      shop_order_id: 9001,
      source_item_id: 11,
      barcode_value: "TP-0001",
      checked_in: true
    },
    { id: "t2", event_id: 7, shop_order_id: 9001, source_item_id: 12, barcode_value: "TP-0002" },
    { id: "t3", event_id: 7, shop_order_id: 9002, source_item_id: 12, barcode: null },
    { id: "t4", event_id: 7, shop_order_id: 9999, barcode_value: "TP-0004" }
  ],
  "/exports/products": [
    { id: 11, event_id: 7, name_de: "Festival-Ticket Weekend", amount_cents: 12900 },
    { id: 12, event_id: 7, name_de: "Camping-Upgrade" }
  ],
  "/exports/transactions": [
    {
      id: 55,
      event_id: 7,
      shop_order_id: 9001,
      amount_cents: 17450,
      currency: "EUR",
      payment_handle_translated: "paypal",
      transaction_type: "payment",
      created_iso: "2026-03-02T10:01:00+00:00"
    }
  ]
};

const getData: Record<string, unknown[]> = {
  [`/projects/${projectId}/tickets`]: [
    {
      id: G1,
      barcode: "TP-0001",
      externalId: "t1",
      sourceName: "TicketPAY",
      ticketTypeName: "Weekend",
      cancelled: false,
      updateDate
    },
    {
      id: G3,
      barcode: "REISSUED-9",
      externalId: "t2",
      sourceName: "TicketPAY",
      ticketTypeName: "Camping",
      cancelled: false,
      updateDate
    },
    {
      id: G4,
      barcode: "TP-7777",
      externalId: "t-unknown",
      sourceName: "TicketPAY",
      cancelled: false,
      updateDate
    }
  ],
  [`/projects/${projectId}/tag-assignments`]: [
    {
      id: A1,
      type: "TicketScan",
      status: "Ok",
      ticketId: G1,
      tagSession: "04A1B2-3",
      updateDate,
      isIdentityProvider: false,
      isPrimaryIdentity: true
    },
    {
      id: A2,
      type: "TicketScan",
      status: "Ok",
      externalTicketId: "t2",
      tagSession: "unlesbar",
      updateDate,
      isIdentityProvider: false,
      isPrimaryIdentity: false
    }
  ],
  [`/projects/${projectId}/tags/04A1B2/sessions/3/transactions`]: [
    {
      id: T2,
      siteName: "Bar Nord",
      tagSession: "04A1B2-3",
      payment: { name: "Cashless" },
      finances: [
        {
          id: "55555555-5555-4555-8555-555555555501",
          productId: "66666666-6666-4666-8666-666666666601",
          name: "Bier 0,4 l",
          count: 2,
          itemRealCreditsGross: "-11.00",
          itemGiftCreditsGross: "0",
          itemCurrencyValueGross: "-11.00",
          taxRateRate: "19",
          type: "SellProduct",
          accountingCategoryName: "Getränke"
        }
      ],
      totalCreditsGross: "-11.00",
      realCreditsGross: "-11.00",
      giftCreditsGross: "0",
      currencyValueGross: "-11.00",
      status: "Ok",
      type: "SellProduct",
      updateDate,
      transactionDate: "2026-07-24T20:15:00+00:00",
      serverReceiveDate: "2026-07-24T20:15:01+00:00"
    },
    {
      id: T1,
      siteName: "Aufladung Ost",
      totalCreditsGross: 50,
      realCreditsGross: 50,
      giftCreditsGross: 0,
      currencyValueGross: 50,
      status: "Ok",
      type: "TopUp",
      updateDate,
      transactionDate: "2026-07-24T14:02:00+00:00",
      serverReceiveDate: "2026-07-24T14:02:01+00:00"
    }
  ]
};

const ticketpayFetch: TicketpayFetch = (url, init) => {
  expect(init.headers.authorization).toBe("tp-key");
  const parsed = new URL(url);
  const data = ticketpayData[parsed.pathname];
  if (data === undefined)
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
  expect(parsed.searchParams.get("event_id")).toBe("7");
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ total: data.length, page: 1, size: data.length, data })
  });
};

const requestedGetPaths: string[] = [];
const getFetch: GetFetch = (url, init) => {
  expect(init.headers.authorization).toBe("Bearer get-token");
  const path = new URL(url).pathname;
  requestedGetPaths.push(path);
  const data = getData[path];
  if (data === undefined)
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ data, nextAvailable: false })
  });
};

describe("runCustomerJourney", () => {
  it("links customer, TicketPAY sale, GET ticket, chip session and cashless transactions", async () => {
    const report = await runCustomerJourney({
      environment,
      ticketpayFetch,
      getFetch,
      now: new Date("2026-09-28T10:00:00Z")
    });

    expect(report.statistics).toMatchObject({
      customers: 2,
      orders: 2,
      ordersWithoutCustomerKey: 0,
      tickets: 4,
      ticketsMatched: 2,
      matchedByBarcode: 1,
      matchedByExternalId: 1,
      matchesSourceConfirmed: 2,
      ticketsUnmatched: 2,
      chipSessions: 2,
      chipSessionsUnresolved: 1,
      getTransactions: 2,
      payments: 1
    });

    const [fan, guest] = report.customers;
    expect(fan?.customerKey).toBe("sso:sso-…");
    expect(fan?.keyType).toBe("sso_user");
    expect(fan?.totals).toMatchObject({
      orderAmountCents: 17450,
      paymentAmountCents: 17450,
      tickets: 2,
      ticketsMatched: 2,
      realCredits: 39,
      currencyValue: 39
    });
    const order = fan?.orders[0];
    expect(order?.payments[0]).toMatchObject({
      paymentId: "55",
      paymentMethod: "paypal",
      amountCents: 17450
    });
    const [weekend, camping] = order?.tickets ?? [];
    expect(weekend).toMatchObject({
      ticketId: "t1",
      productName: "Festival-Ticket Weekend",
      barcode: "••••0001",
      amountCents: 12900,
      checkedIn: true,
      match: {
        status: "matched",
        method: "barcode",
        sourceConfirmed: true,
        getTicketType: "Weekend"
      }
    });
    expect(weekend?.chipSessions[0]).toMatchObject({
      tagSession: "••••B2-3",
      assignmentType: "TicketScan",
      transactionsStatus: "loaded",
      totals: { realCredits: 39, giftCredits: 0, currencyValue: 39 }
    });
    expect(weekend?.chipSessions[0]?.transactions.map((t) => t.type)).toEqual([
      "TopUp",
      "SellProduct"
    ]);
    expect(camping?.match).toMatchObject({ status: "matched", method: "external_id" });
    expect(camping?.chipSessions[0]).toMatchObject({
      transactionsStatus: "unresolved",
      reason: "Format der GET-Tag-Session nicht erkannt; mit --get-transactions project laden"
    });

    expect(guest?.customerKey).toBe("email:g***@example.test");
    expect(guest?.orders[0]?.amountCents).toBe(3900);
    expect(guest?.orders[0]?.tickets[0]?.match).toMatchObject({
      status: "unmatched",
      reason: "TicketPAY liefert keinen Barcode und keine GET externalId passt"
    });

    expect(report.unmatched.ticketpayTicketsWithoutOrder.map((t) => t.ticketId)).toEqual(["t4"]);
    expect(report.unmatched.getTicketsWithoutTicketpayTicket).toEqual([
      { getTicketId: "2222…", externalId: "t-unknown", ticketType: null, sourceName: "TicketPAY" }
    ]);
    expect(requestedGetPaths).toContain(
      `/projects/${projectId}/tags/04A1B2/sessions/3/transactions`
    );

    const text = formatJourneyReport(report);
    expect(text).toContain("[MATCH Barcode] GET-Ticket 2222…");
    expect(text).toContain("[MATCH externe ID]");
    expect(text).toContain("[KEIN MATCH]");
    expect(text).toContain("TopUp");
    expect(text).toContain("2 × Bier 0,4 l · SellProduct · real -11,00 · MwSt 19 % · Getränke");
    expect(text).toContain("GET-Transaktionen 2 mit 1 Positionen");
    expect(text).not.toContain("TP-0001");
    expect(text).not.toContain("sso-customer-42");
    expect(text).not.toContain("fan@example.test");
  });

  it("loads project transactions once and assigns them by tag session", async () => {
    const sessionTransactions =
      getData[`/projects/${projectId}/tags/04A1B2/sessions/3/transactions`] ?? [];
    const projectTransactions = [
      ...sessionTransactions.map((t) => ({ ...(t as object), tagSession: "04A1B2-3" })),
      {
        id: "44444444-4444-4444-8444-444444444403",
        tagSession: "unlesbar",
        totalCreditsGross: 20,
        realCreditsGross: 20,
        giftCreditsGross: 0,
        currencyValueGross: 20,
        status: "Ok",
        type: "Credit",
        updateDate,
        serverReceiveDate: updateDate
      },
      {
        id: "44444444-4444-4444-8444-444444444404",
        tagSession: "fremder-chip-9",
        totalCreditsGross: 5,
        realCreditsGross: 5,
        giftCreditsGross: 0,
        currencyValueGross: 5,
        status: "Ok",
        type: "Pos",
        updateDate,
        serverReceiveDate: updateDate
      }
    ];
    const paths: string[] = [];
    const report = await runCustomerJourney({
      environment: { ...environment, OPENBEATZ_JOURNEY_GET_TRANSACTIONS: "project" },
      ticketpayFetch,
      getFetch: (url, init) => {
        const path = new URL(url).pathname;
        paths.push(path);
        if (path === `/projects/${projectId}/transactions`) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ data: projectTransactions, nextAvailable: false })
          });
        }
        return getFetch(url, init);
      }
    });

    const [weekend, camping] = report.customers[0]?.orders[0]?.tickets ?? [];
    expect(weekend?.chipSessions[0]?.transactions).toHaveLength(2);
    expect(camping?.chipSessions[0]).toMatchObject({
      transactionsStatus: "loaded",
      totals: { realCredits: 20 }
    });
    expect(report.statistics.chipSessionsUnresolved).toBe(0);
    expect(report.statistics.getTransactions).toBe(3);
    expect(paths.some((path) => path.includes("/tags/"))).toBe(false);
  });

  it("restricts the report to one customer and can show unmasked values", async () => {
    const report = await runCustomerJourney({
      environment,
      ticketpayFetch,
      getFetch,
      mask: false,
      customer: "SSO-CUSTOMER-42"
    });

    expect(report.customers).toHaveLength(1);
    expect(report.customers[0]?.customerKey).toBe("sso:sso-customer-42");
    expect(report.customers[0]?.orders[0]?.tickets[0]?.barcode).toBe("TP-0001");
    expect(report.customers[0]?.orders[0]?.tickets[0]?.chipSessions[0]?.tagSession).toBe(
      "04A1B2-3"
    );
  });

  it("lists TicketPAY events and GET projects for the scope configuration", async () => {
    const overview = await listJourneySources({
      environment: { TICKETPAY_API_KEY: "tp-key", OPENBEATZ_GET_BEARER_TOKEN: "get-token" },
      ticketpayFetch: (url) => {
        expect(new URL(url).pathname).toBe("/exports/events");
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              total: 1,
              page: 1,
              size: 1,
              data: [{ id: 7, name_de: "Open Beatz 2026" }]
            })
        });
      },
      getFetch: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              data: [{ id: projectId, name: "OB26", updateDate }],
              nextAvailable: false
            })
        })
    });

    expect(overview.ticketpayEvents).toEqual([
      { id: "7", name: "Open Beatz 2026", startsAt: null }
    ]);
    expect(overview.getProjects).toEqual([{ id: projectId, name: "OB26", beginDate: null }]);
  });
});

describe("matching rules", () => {
  const empty: JourneySnapshot = {
    ticketpay: { orders: [], tickets: [], products: [], transactions: [] },
    get: {
      tickets: [],
      tagAssignments: [],
      transactionsBySession: new Map(),
      unresolvedSessions: new Map()
    }
  };

  it("never picks one of several GET tickets and flags double claims", () => {
    const report = buildCustomerJourneyReport(
      {
        ...empty,
        ticketpay: {
          ...empty.ticketpay,
          orders: [{ id: 1, sso_user_id: "a" }],
          tickets: [
            { id: "x", shop_order_id: 1, barcode: "DUP" },
            { id: "y", shop_order_id: 1, barcode: "SHARED" },
            { id: "z", shop_order_id: 1, barcode: "SHARED" }
          ]
        },
        get: {
          ...empty.get,
          tickets: [
            { id: G1, barcode: "DUP", cancelled: false, updateDate },
            { id: G3, barcode: "DUP", cancelled: false, updateDate },
            { id: G4, barcode: "SHARED", sourceName: "TicketPAY", cancelled: false, updateDate }
          ]
        }
      },
      { ticketpayEventIds: [1], getProjectId: projectId }
    );

    const tickets = report.customers[0]?.orders[0]?.tickets ?? [];
    expect(tickets.map((t) => t.match.status)).toEqual(["ambiguous", "ambiguous", "ambiguous"]);
    expect(tickets[0]?.match.reason).toBe("2 GET-Tickets passen zu diesem Barcode");
    expect(tickets[1]?.match.reason).toBe("GET-Ticket wird von 2 TicketPAY-Tickets beansprucht");
    expect(report.statistics.ticketsMatched).toBe(0);
  });

  it("uses a GET externalId only when GET names TicketPAY as the source", () => {
    const report = buildCustomerJourneyReport(
      {
        ...empty,
        ticketpay: {
          ...empty.ticketpay,
          orders: [{ id: 1 }],
          tickets: [{ id: "x", shop_order_id: 1 }]
        },
        get: {
          ...empty.get,
          tickets: [
            { id: G1, externalId: "x", sourceName: "Eventim", cancelled: false, updateDate }
          ]
        }
      },
      { ticketpayEventIds: [1], getProjectId: projectId }
    );

    expect(report.customers[0]?.orders[0]?.tickets[0]?.match.status).toBe("unmatched");
    expect(report.statistics.ordersWithoutCustomerKey).toBe(1);
    expect(report.customers[0]?.customerKey).toBe("auftrag:1");
  });
});

describe("configuration and tag sessions", () => {
  it("names every missing variable at once", () => {
    expect(() => parseCustomerJourneyConfig({})).toThrow(
      "Missing configuration: TICKETPAY_API_KEY, OPENBEATZ_GET_BEARER_TOKEN, TICKETPAY_EVENT_IDS_JSON"
    );
    expect(() =>
      parseCustomerJourneyConfig({ ...environment, TICKETPAY_EVENT_IDS_JSON: "7" })
    ).toThrow(ValidationError);
    expect(() =>
      parseCustomerJourneyConfig({ ...environment, OPENBEATZ_JOURNEY_PAGE_SIZE: "900" })
    ).toThrow("OPENBEATZ_JOURNEY_PAGE_SIZE");
    expect(() =>
      parseCustomerJourneyConfig({ ...environment, OPENBEATZ_JOURNEY_GET_TRANSACTIONS: "all" })
    ).toThrow("OPENBEATZ_JOURNEY_GET_TRANSACTIONS");
    expect(parseCustomerJourneyConfig(environment)).toMatchObject({
      ticketpayEventIds: [7],
      pageSize: 100,
      getTransactionSource: "chip-session"
    });
  });

  it("splits a tag session into tag number and counter only when the format is clear", () => {
    expect(parseGetTagSession("04A1B2C3-12")).toEqual({ tagNr: "04A1B2C3", sessionCounter: "12" });
    expect(parseGetTagSession("04:A1:B2/3")).toEqual({ tagNr: "04:A1:B2", sessionCounter: "3" });
    expect(parseGetTagSession("04A1B2C3")).toBeUndefined();
    expect(parseGetTagSession("-3")).toBeUndefined();
  });
});

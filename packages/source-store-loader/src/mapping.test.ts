import { describe, expect, it } from "vitest";

import {
  createPseudonymizer,
  getDerivedProductRow,
  getDerivedProductVariantRow,
  getDerivedSiteRow,
  getDerivedUnitRow,
  getTagAssignmentRow,
  getTicketRow,
  getTransactionItemRow,
  getTransactionRow,
  ticketSourceName,
  parseLoaderConfig,
  projectionHash,
  ticketpayBarcodeHmac,
  ticketpayOrderRow,
  ticketpayShopRow,
  ticketpayTicketRow,
  ticketpayTransactionRow,
  ticketpayVoucherRow
} from "./index.js";
import { cents, displayUrl } from "./values.js";

const pseudonyms = createPseudonymizer("openbeatz", "x".repeat(40));
const projectId = "110b2730-762f-4858-9758-e7c267ae0189";
const updateDate = "2026-07-24T12:00:00+00:00";

const personal = [
  "fan@example.test",
  "Max",
  "Mustermann",
  "Neue Bahnhofstr",
  "0171",
  "992LFU8HB",
  "87.123.87.96",
  "XC23XS2",
  "DE89370400440532013000",
  "04A1B2C3D4E5F6-3",
  "R-2026-1"
];
const expectNoPersonalData = (value: unknown): void => {
  const serialized = JSON.stringify(value);
  for (const item of personal) expect(serialized).not.toContain(item);
};

describe("TicketPAY store projections", () => {
  it("keeps only allowlisted order and ticket fields", () => {
    const order = ticketpayOrderRow(
      {
        id: 3256520,
        event_id: 118605,
        shop_id: 14669,
        mail: "fan@example.test",
        firstname: "Max",
        lastname: "Mustermann",
        street: "Neue Bahnhofstr. 1-3",
        phone: "0171",
        customer_ip: "87.123.87.96",
        used_code: "XC23XS2",
        amount: 20,
        amount_cents: 2000,
        paid: true,
        status: "approved",
        currency: "EUR",
        sso_user_id: null,
        created_iso: "2026-02-26T19:29:42+01:00",
        updated_iso: "2026-02-26T19:29:43+01:00"
      },
      pseudonyms
    );
    const ticket = ticketpayTicketRow(
      {
        id: 6256520,
        event_id: 118605,
        shop_order_id: 3256520,
        source_item_id: 11708,
        source_item_type: "EventTicket",
        barcode_value: "992LFU8HB",
        qrcode_value: "992LFU8HB",
        ticketnumber: "992LFU8HB",
        price: 129.9,
        checked_in: true
      },
      pseudonyms
    );

    expect(order).toMatchObject({
      sourceId: "3256520",
      columns: { event_source_id: "118605", amount: "20", amount_cents: 2000, currency_code: "EUR" }
    });
    expect(ticket.columns).toMatchObject({
      order_source_id: "3256520",
      product_source_id: "11708",
      price: "129.9",
      price_cents: 12990,
      checked_in: true,
      barcode_hmac: ticketpayBarcodeHmac({ id: 1, barcode_value: "992LFU8HB" }, pseudonyms)
    });
    expectNoPersonalData(order);
    expectNoPersonalData(ticket);
    expect(ticketpayBarcodeHmac({ id: 1, barcode_value: "992LFU8HB" }, pseudonyms)).toMatch(
      /^[a-f0-9]{64}$/
    );
  });

  it("stores the payment method name, not the payment handle, and no voucher secrets", () => {
    const transaction = ticketpayTransactionRow(
      {
        id: 5,
        payment_handle: "PPST",
        payment_handle_translated: "Paypal",
        payout_done: true,
        amount: 10.99
      },
      pseudonyms
    );
    const voucher = ticketpayVoucherRow(
      {
        id: 6,
        event_id: 1,
        status: "active",
        ...{ code: "XC23XS2", pin: "1234", iban: "DE89370400440532013000", saldo: 25.5 }
      },
      pseudonyms
    );
    const shop = ticketpayShopRow(
      { id: 7, name: "Open Beatz", title: { de: "Open Beatz Festival" } },
      pseudonyms
    );

    expect(transaction.columns).toMatchObject({
      payment_handle_type: "Paypal",
      payout_completed: true,
      amount_cents: 1099
    });
    expect(JSON.stringify(transaction)).not.toContain("PPST");
    expect(voucher.columns).toMatchObject({ balance: "25.5", balance_cents: 2550 });
    expectNoPersonalData(voucher);
    expect(shop.columns).toMatchObject({ title: "Open Beatz Festival" });
  });
});

describe("GET store projections", () => {
  it("stores tickets, chip sessions and positions with HMAC keys only", () => {
    const ticket = getTicketRow(
      {
        id: "22222222-2222-4222-8222-222222222201",
        barcode: "992LFU8HB",
        externalId: "6256520",
        sourceName: "TicketpayNewApi_118605",
        givenName: "Max",
        email: "fan@example.test",
        cancelled: false,
        updateDate
      },
      pseudonyms,
      projectId
    );
    const assignment = getTagAssignmentRow(
      {
        id: "33333333-3333-4333-8333-333333333301",
        type: "TicketScan",
        status: "Ok",
        ticketId: "22222222-2222-4222-8222-222222222201",
        externalTicketId: "6256520",
        tagSession: "04A1B2C3D4E5F6-3",
        familyName: "Mustermann",
        isIdentityProvider: false,
        isPrimaryIdentity: true,
        updateDate
      },
      pseudonyms,
      projectId
    );
    const transaction = {
      id: "44444444-4444-4444-8444-444444444401",
      totalCreditsGross: "-11.00",
      realCreditsGross: "-11.00",
      giftCreditsGross: "0",
      currencyValueGross: "-11.00",
      status: "Ok",
      type: "Pos",
      tagSession: "04A1B2C3D4E5F6-3",
      receiptNr: "R-2026-1",
      updateDate,
      serverReceiveDate: updateDate,
      finances: [],
      ticketValidations: []
    };
    const transactionRow = getTransactionRow(transaction, pseudonyms, projectId);
    const item = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555501",
        type: "SellProduct",
        name: "Bier 0,4 l",
        count: 2,
        itemRealCreditsGross: "-11.00",
        taxRateRate: "19"
      },
      0,
      transaction,
      pseudonyms
    );

    expect(ticket.columns.barcode_hmac).toBe(
      ticketpayBarcodeHmac({ id: 1, barcode_value: "992LFU8HB" }, pseudonyms)
    );
    expect(ticket.requiredParents).toEqual([
      { column: "project_row_id", table: "get.get_project", sourceId: projectId }
    ]);
    expect(assignment.columns.tag_session_hmac).toBe(transactionRow.columns.tag_session_hmac);
    expect(item).toMatchObject({
      columns: {
        item_type: "SellProduct",
        item_count: "2",
        item_real_credits_gross: "-11.00",
        tax_rate: "19"
      },
      requiredParents: [
        { column: "transaction_row_id", table: "get.get_transaction", sourceId: transaction.id }
      ]
    });
    for (const row of [ticket, assignment, transactionRow, item]) expectNoPersonalData(row);
  });
});

describe("GET ticket source name", () => {
  it("keeps integration names and hides who created a ticket by hand", () => {
    expect(ticketSourceName("TicketpayNewApi_118605")).toBe("TicketpayNewApi_118605");
    expect(ticketSourceName("Added by Erika Musterfrau (TL)")).toBe("manual");
    expect(ticketSourceName("Added by user")).toBe("manual");
    expect(ticketSourceName(null)).toBeNull();
  });
});

describe("GET master data derived from movements", () => {
  it("marks derived rows, maps position types and never stores the raw EAN", () => {
    const productId = "66666666-6666-4666-8666-666666666601";
    const product = getDerivedProductRow(
      {
        productId,
        projectId,
        name: "Bier 0,4 l",
        productKey: "BEER04",
        ean: "4001234567890",
        itemType: "SellProduct"
      },
      pseudonyms
    );
    const topUp = getDerivedProductRow(
      {
        productId,
        projectId,
        name: "Aufladung",
        productKey: null,
        ean: null,
        itemType: "TopupProduct"
      },
      pseudonyms
    );
    const variant = getDerivedProductVariantRow(
      {
        variantId: "77777777-7777-4777-8777-777777777701",
        productId,
        ordinal: 0,
        variantKey: "BEER04-DEFAULT",
        taxRate: "19",
        accountingCategoryName: "Getränke"
      },
      pseudonyms
    );
    const unit = getDerivedUnitRow(
      { unitId: "88888888-8888-4888-8888-888888888801", projectId, name: "Gastro Nord" },
      pseudonyms
    );
    const site = getDerivedSiteRow(
      {
        siteId: "99999999-9999-4999-8999-999999999901",
        projectId,
        unitId: "88888888-8888-4888-8888-888888888801",
        name: "Bar 3"
      },
      pseudonyms
    );

    expect(product.columns).toMatchObject({
      product_type: "Debit",
      product_key: "BEER04",
      derivation: "transaction_items"
    });
    expect(product.columns.ean_hmac).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(product)).not.toContain("4001234567890");
    expect(topUp.columns.product_type).toBe("Credit");
    expect(variant).toMatchObject({
      columns: { tax_rate: "19", variant_ordinal: 0, derivation: "transaction_items" },
      requiredParents: [{ column: "product_row_id", table: "get.get_product", sourceId: productId }]
    });
    expect(variant.columns).not.toHaveProperty("is_default");
    expect(unit.columns).toMatchObject({ name: "Gastro Nord", derivation: "transactions" });
    expect(site.columns).toMatchObject({ status: "Unknown", derivation: "transactions" });
    expect(() =>
      getDerivedProductRow(
        {
          productId,
          projectId,
          name: null,
          productKey: null,
          ean: null,
          itemType: "TicketValidation"
        },
        pseudonyms
      )
    ).toThrow("no product type");
  });
});

describe("loader helpers", () => {
  it("converts euro decimals to cents exactly and strips URL queries", () => {
    expect(cents(129.9)).toBe(12990);
    expect(cents("0.07")).toBe(7);
    expect(cents(-10.99)).toBe(-1099);
    expect(displayUrl("https://shop.example.test/c/instagram?utm_source=ig&uid=42")).toBe(
      "https://shop.example.test/c/instagram"
    );
  });

  it("hashes projections independent of key order", () => {
    expect(projectionHash({ a: 1, b: "x" })).toBe(projectionHash({ b: "x", a: 1 }));
    expect(projectionHash({ a: 1 })).not.toBe(projectionHash({ a: 2 }));
  });

  it("requires a strong HMAC secret and names every missing variable", () => {
    expect(() => createPseudonymizer("t", "short")).toThrow("at least 32");
    expect(() => parseLoaderConfig({})).toThrow(
      "Missing configuration: OPENBEATZ_STORE_HMAC_SECRET (≥ 32 Zeichen), TICKETPAY_API_KEY, TICKETPAY_STORE_DATABASE_URL, TICKETPAY_EVENT_IDS_JSON, OPENBEATZ_GET_BEARER_TOKEN, GET_STORE_DATABASE_URL, OPENBEATZ_GET_PROJECT_IDS_JSON"
    );
    expect(
      parseLoaderConfig(
        {
          OPENBEATZ_STORE_HMAC_SECRET: "y".repeat(32),
          OPENBEATZ_GET_BEARER_TOKEN: "t",
          GET_STORE_DATABASE_URL: "postgresql://localhost/get",
          OPENBEATZ_GET_PROJECT_IDS_JSON: JSON.stringify([projectId])
        },
        "get"
      )
    ).toMatchObject({ get: { projectIds: [projectId] } });
  });
});

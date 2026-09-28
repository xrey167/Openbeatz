import { describe, expect, it } from "vitest";

import {
  createPseudonymizer,
  guardPlaintext,
  promoCodeHmac,
  sensitiveValues,
  ticketpayCampaignRow,
  ticketpayFeeRow,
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
import {
  boundedText,
  cents,
  displayUrl,
  enumValue,
  euroFromCents,
  languageCode,
  providerCode,
  wholeCents,
  withoutTagNumbers
} from "./values.js";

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
      payment_method_label: "Paypal",
      payment_method_code: "PPST",
      payout_completed: true,
      amount_cents: 1099
    });
    expect(transaction.columns).not.toHaveProperty("payment_handle_type");
    expect(
      ticketpayTransactionRow({ id: 9, payment_handle: "tok_4f9a 8b21 c3d4" }, pseudonyms).columns
        .payment_method_code
    ).toBeNull();
    expect(voucher.columns).toMatchObject({ balance: "25.5", balance_cents: 2550 });
    expectNoPersonalData(voucher);
    expect(shop.columns).toMatchObject({ title: "Open Beatz Festival" });
  });
});

describe("TicketPAY commercial fields (mapping version 2)", () => {
  it("stores payment method, redeemed code, campaign and language of an order", () => {
    const order = ticketpayOrderRow(
      {
        id: 3256521,
        event_id: 118605,
        channel: "shop",
        paid: true,
        payment_method: "KLPL",
        used_code: " xc23xs2 ",
        campaign: 4711,
        language: "de-DE",
        bill_number: "RE-2026-000123",
        amount_cents: 13480
      },
      pseudonyms
    );

    expect(order.columns).toMatchObject({
      payment_method_code: "KLPL",
      used_code_hmac: promoCodeHmac("XC23XS2", pseudonyms),
      campaign_code: "4711",
      language_code: "de"
    });
    expect(order.columns.bill_number_hmac).toMatch(/^[a-f0-9]{64}$/);
    expect(order.columns).not.toHaveProperty("bill_number");
    expect(JSON.stringify(order)).not.toContain("RE-2026-000123");
    expectNoPersonalData(order);
  });

  it("drops an overlong campaign value instead of losing the whole order", () => {
    const order = ticketpayOrderRow(
      { id: 3256522, event_id: 118605, campaign: "c".repeat(201), payment_method: "klpl" },
      pseudonyms
    );

    expect(order.columns.campaign_code).toBeNull();
    // Codes are checked as delivered; a lower-case value is not a TicketPAY code.
    expect(order.columns.payment_method_code).toBeNull();
    expect(order.columns.event_source_id).toBe("118605");
  });

  it("stores the ticket line, personalization and commercial ticket fields", () => {
    const ticket = ticketpayTicketRow(
      {
        id: 6256521,
        event_id: 118605,
        shop_order_id: 3256521,
        parent_id: 6256520,
        channel: "Shop",
        personalize: true,
        personalize_status: "auto_closed",
        personalization_due: "2026-07-01T00:00:00+02:00",
        ticket_name: "Festivalticket inkl. Camping",
        price: 129.9,
        original_price: "139.90",
        ticket_fee: 4.9,
        vat_percentage: 7,
        barcode_value: "992LFU8HB"
      },
      pseudonyms
    );
    const getTicket = getTicketRow(
      {
        id: "22222222-2222-4222-8222-222222222202",
        externalId: "6256521",
        cancelled: false,
        updateDate
      },
      pseudonyms,
      projectId
    );

    expect(ticket.columns).toMatchObject({
      parent_ticket_source_id: "6256520",
      channel: "shop",
      personalize: true,
      personalize_status: "auto_closed",
      personalization_due: "2026-07-01T00:00:00+02:00",
      ticket_name: "Festivalticket inkl. Camping",
      original_price: "139.90",
      original_price_cents: 13990,
      ticket_fee: "4.9",
      ticket_fee_cents: 490,
      vat_percentage: "7"
    });
    expect(ticket.columns.external_ticket_id_hmac).toBe(getTicket.columns.external_id_hmac);
    expectNoPersonalData(ticket);
  });

  it("takes campaign revenue and average cart as cents (audit H16)", () => {
    const campaign = ticketpayCampaignRow(
      { id: 12, event_id: 118605, revenue: 17133281, average_cart: 25812, count_sales: 664 },
      pseudonyms
    );
    const explicit = ticketpayCampaignRow(
      { id: 13, revenue_cents: 5000, sum_sales: 7000, revenue: 9000 },
      pseudonyms
    );
    const empty = ticketpayCampaignRow({ id: 14, revenue: null, average_cart: null }, pseudonyms);

    expect(campaign.columns).toMatchObject({
      revenue: "171332.81",
      revenue_cents: 17133281,
      average_cart: "258.12",
      average_cart_cents: 25812,
      sales: 664
    });
    expect(explicit.columns).toMatchObject({ revenue: "50.00", revenue_cents: 5000 });
    expect(
      ticketpayCampaignRow({ id: 15, sum_sales: 7000, revenue: 9000 }, pseudonyms).columns
    ).toMatchObject({ revenue_cents: 7000 });
    expect(empty.columns).toMatchObject({ revenue: null, revenue_cents: null, average_cart: null });
  });

  it("keeps the percentage flag of a fee", () => {
    expect(
      ticketpayFeeRow({ id: 16, rate: "3.5", percentage: true }, pseudonyms).columns
    ).toMatchObject({ rate: "3.5", percentage: true });
  });
});

describe("plain-text guard", () => {
  it("collects personal values of a record, including ticket barcodes of validations", () => {
    const secrets = sensitiveValues({
      mail: "fan@example.test",
      firstname: "Max",
      lastname: "Mustermann",
      zip: "12345",
      finances: [
        { type: "TicketValidation", productEan: "992LFU8HB" },
        { type: "SellProduct", productEan: "4001234567890" }
      ]
    });

    expect(secrets).toEqual(
      expect.arrayContaining(["fan@example.test", "Mustermann", "992LFU8HB"])
    );
    // Too short or without letters: not comparable, would only produce false alarms.
    expect(secrets).not.toContain("Max");
    expect(secrets).not.toContain("12345");
    expect(secrets).not.toContain("4001234567890");
  });

  it("empties a column that still contains a personal value and names only the column", () => {
    const row = ticketpayTicketRow(
      { id: 6256522, ticket_name: "Gästeliste Mustermann", barcode_value: "992LFU8HB" },
      pseudonyms
    );
    const guarded = guardPlaintext(row, ["Mustermann", "992LFU8HB"]);

    expect(guarded.redactedColumns).toEqual(["ticket_name"]);
    expect(guarded.row.columns.ticket_name).toBeNull();
    expect(guarded.row.columns.barcode_hmac).toBe(row.columns.barcode_hmac);
    expect(guardPlaintext(row, []).row).toBe(row);
  });

  it("knows company names, staff names, invoice numbers and redeemed codes (audit H1)", () => {
    const order = {
      id: 3256523,
      event_id: 118605,
      company_name: "Beispiel Veranstaltungs GmbH",
      bill_number: "RE-2026-000999",
      used_code: "CREW2026",
      campaign: "Beispiel Veranstaltungs GmbH RE-2026-000999 CREW2026"
    };
    const secrets = sensitiveValues(order);

    expect(secrets).toEqual(
      expect.arrayContaining(["Beispiel Veranstaltungs GmbH", "RE-2026-000999", "CREW2026"])
    );
    expect(
      sensitiveValues({
        companyName: "Muster AG",
        contactName: "Erika Beispiel",
        contactEmail: "kontakt@example.test",
        workerGivenName: "Beispielvorname",
        workerFamilyName: "Beispielname",
        operatorGivenName: "Testvorname",
        operatorFamilyName: "Testname"
      })
    ).toEqual(
      expect.arrayContaining([
        "Muster AG",
        "Erika Beispiel",
        "kontakt@example.test",
        "Beispielvorname",
        "Beispielname",
        "Testvorname",
        "Testname"
      ])
    );

    // A mapping mistake that copies them into another column is caught.
    const guarded = guardPlaintext(ticketpayOrderRow(order, pseudonyms), secrets);
    expect(guarded.redactedColumns).toEqual(["campaign_code"]);
    expect(guarded.row.columns.campaign_code).toBeNull();
    expect(guarded.row.columns.bill_number_hmac).toMatch(/^[a-f0-9]{64}$/);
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

  it("keeps ticket barcodes of validations only as HMAC and hides chip numbers", () => {
    const transaction = {
      id: "44444444-4444-4444-8444-444444444402",
      totalCreditsGross: "0",
      realCreditsGross: "0",
      giftCreditsGross: "0",
      currencyValueGross: "0",
      status: "Ok",
      type: "Pos",
      updateDate,
      serverReceiveDate: updateDate,
      payment: { name: "Karte", provider: "SumUp", brand: "Visa", variant: "Debit" },
      finances: [],
      ticketValidations: []
    };
    const validation = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555502",
        type: "TicketValidation",
        name: "Festivalticket",
        productEan: "992LFU8HB"
      },
      0,
      transaction,
      pseudonyms
    );
    const sale = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555503",
        type: "SellProduct",
        name: "Bier 0,4 l",
        productEan: "4001234567890"
      },
      1,
      transaction,
      pseudonyms
    );
    const swap = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555504",
        type: "TagRestoreToNewTagDest",
        name: "Tagswap, 04A1B2C3D4E5F6 -> 04F6E5D4C3B2A1"
      },
      2,
      transaction,
      pseudonyms
    );

    expect(validation.columns).toMatchObject({
      product_ean: null,
      ticket_barcode_hmac: ticketpayBarcodeHmac({ id: 1, barcode_value: "992LFU8HB" }, pseudonyms)
    });
    expect(sale.columns).toMatchObject({ product_ean: "4001234567890", ticket_barcode_hmac: null });
    expect(swap.columns.name).toBe("Tagswap, [tag] -> [tag]");
    // A clear EAN only for product positions; an EAN number in a product name stays.
    const transfer = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555505",
        type: "MoneyTransfer",
        name: "Umbuchung",
        productEan: "4001234567890"
      },
      3,
      transaction,
      pseudonyms
    );
    expect(transfer.columns).toMatchObject({ product_ean: null, ticket_barcode_hmac: null });
    const namedSale = getTransactionItemRow(
      {
        id: "55555555-5555-4555-8555-555555555506",
        type: "SellProduct",
        name: "Pfand 4001234567890"
      },
      4,
      transaction,
      pseudonyms
    );
    expect(namedSale.columns.name).toBe("Pfand 4001234567890");
    expect(getTransactionRow(transaction, pseudonyms, projectId).columns).toMatchObject({
      payment_name: "Karte",
      payment_provider: "SumUp",
      payment_brand: "Visa",
      payment_variant: "Debit"
    });
    expectNoPersonalData(validation);
    expectNoPersonalData(swap);
  });

  it("keeps type names only for integration tickets and stores a company flag", () => {
    const manual = getTicketRow(
      {
        id: "22222222-2222-4222-8222-222222222203",
        sourceName: "Added by Erika Musterfrau (TL)",
        ticketTypeName: "Crew Beispiel GmbH",
        ticketTypeAlias: "Crew",
        companyName: "Beispiel GmbH",
        cancelled: false,
        realCredits: "10.00",
        giftCredits: 5,
        updateDate
      },
      pseudonyms,
      projectId
    );
    const imported = getTicketRow(
      {
        id: "22222222-2222-4222-8222-222222222204",
        sourceName: "TicketpayNewApi_118605",
        ticketTypeName: "Festivalticket",
        ticketTypeAlias: "Festivalticket (Stufe 2)",
        cancelled: false,
        updateDate
      },
      pseudonyms,
      projectId
    );

    expect(manual.columns).toMatchObject({
      source_name: "manual",
      ticket_type_name: null,
      ticket_type_alias: null,
      has_company_name: true,
      real_credits: "10.00",
      gift_credits: "5"
    });
    expect(manual.columns.ticket_type_name_hmac).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(manual)).not.toMatch(/Beispiel|Musterfrau/);
    expect(imported.columns).toMatchObject({
      ticket_type_name: "Festivalticket",
      ticket_type_alias: "Festivalticket (Stufe 2)",
      has_company_name: false
    });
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

  it("reads provider cents, codes, languages and enum values strictly", () => {
    expect(wholeCents("17133281")).toBe(17133281);
    expect(wholeCents(12.5)).toBe(13);
    expect(wholeCents("abc")).toBeNull();
    expect(euroFromCents(17133281)).toBe("171332.81");
    expect(euroFromCents(-5)).toBe("-0.05");
    expect(euroFromCents(null)).toBeNull();
    expect(providerCode("STDCC")).toBe("STDCC");
    expect(providerCode("TPCCVC")).toBe("TPCCVC");
    // Checked as delivered: no upper-casing that would turn references into codes.
    expect(providerCode("stdcc")).toBeNull();
    expect(providerCode("pi_3AbCdEfGhIjKlMnOpQrStUvW")).toBeNull();
    expect(providerCode("PI_3ABCDEFGHIJKLMNOPQRSTUVW")).toBeNull();
    expect(providerCode("pay pal")).toBeNull();
    expect(boundedText("x".repeat(200), 200)).toBe("x".repeat(200));
    expect(boundedText("x".repeat(201), 200)).toBeNull();
    expect(languageCode("EN")).toBe("en");
    expect(languageCode("de_AT")).toBe("de");
    expect(languageCode("deutsch")).toBeNull();
    expect(enumValue("Personalization_Payment")).toBe("personalization_payment");
    expect(enumValue("a b")).toBeNull();
    expect(
      withoutTagNumbers("Aufladung 5.0 Credits von Tag: 04a1b2c3d4e5f6", "MoneyTransfer")
    ).toBe("Aufladung 5.0 Credits von Tag: [tag]");
    expect(
      withoutTagNumbers("Tagswap, 04A1B2C3D4E5F6 -> 04F6E5D4C3B2A1", "TagRestoreToNewTagSrc")
    ).toBe("Tagswap, [tag] -> [tag]");
    // EAN or article numbers in the names of other positions stay intact.
    expect(withoutTagNumbers("Wasser 0,5l 4006381333931", "SellProduct")).toBe(
      "Wasser 0,5l 4006381333931"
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

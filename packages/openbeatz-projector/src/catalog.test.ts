import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { decomposeVariant, OB26_ARTICLES, SYSTEM_ARTICLES } from "./catalog/articles.js";
import { parseCsv } from "./catalog/csv.js";
import { proposeGetTicketType, proposeTicketpayProduct } from "./catalog/names.js";
import { maskLabel, nameHash, normalizeN1 } from "./catalog/normalize.js";
import { parseOb26Mapping, parseStageCell, parseVariantCell } from "./catalog/ob26-mapping.js";
import {
  DETERMINISTIC_RULES,
  matchFee,
  matchItemType,
  matchSystemKey,
  paymentMethodOfFeeName,
  reviewSystemKey
} from "./catalog/rules.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("checked OB26 article mapping", () => {
  it("maps all 206 products onto 20 articles and 66 variants with attribute values", async () => {
    const mappings = parseOb26Mapping(
      await readFile(
        resolve(repositoryRoot, "data/article-mapping/ob26-ticketpay-products.csv"),
        "utf8"
      )
    );
    expect(mappings).toHaveLength(206);
    expect(new Set(mappings.map((mapping) => mapping.article)).size).toBe(20);
    const variants = new Map<string, Set<string>>();
    for (const mapping of mappings) {
      const values = decomposeVariant(mapping.article, mapping.variant);
      expect(values, `${mapping.article}/${mapping.variant}`).not.toBeNull();
      const set = variants.get(mapping.article) ?? new Set<string>();
      set.add(mapping.variant);
      variants.set(mapping.article, set);
    }
    expect([...variants.values()].reduce((sum, set) => sum + set.size, 0)).toBe(66);
    // Attribute combinations are unique per article (Odoo product.product).
    for (const [article, codes] of variants) {
      const combinations = [...codes].map((code) =>
        JSON.stringify(Object.entries(decomposeVariant(article, code) ?? {}).sort())
      );
      expect(new Set(combinations).size, article).toBe(codes.size);
    }
    expect(mappings.filter((mapping) => mapping.qualifier !== null)).toHaveLength(10);
    expect(mappings.filter((mapping) => mapping.priceStage === "TK")).toHaveLength(8);
    expect(mappings.filter((mapping) => mapping.channel === "manager")).toHaveLength(14);
  });

  it("parses variant and stage cells of the mapping", () => {
    expect(parseVariantCell("CHAIR (Bezugsweg addon)")).toEqual({
      variant: "CHAIR",
      qualifier: "addon"
    });
    expect(parseVariantCell("PAVILLON (pickup)")).toEqual({
      variant: "PAVILLON",
      qualifier: "pickup"
    });
    expect(parseVariantCell("STANDARD (Merkmal GUELTIGKEIT SASO)")).toEqual({
      variant: "STANDARD",
      qualifier: null
    });
    expect(parseVariantCell("OHNE-BEREICH (Prüfliste: Regular oder Green unbekannt)").variant).toBe(
      "OHNE-BEREICH"
    );
    expect(parseStageCell("PS03/10")).toEqual({
      channel: "presale_online",
      priceStage: { no: 3, count: 10 }
    });
    expect(parseStageCell("PS10/10 (Kassenpreis 91 statt 93)").priceStage).toEqual({
      no: 10,
      count: 10
    });
    expect(parseStageCell("TK")).toEqual({ channel: "box_office", priceStage: "TK" });
    expect(parseStageCell("Einladung")).toEqual({ channel: "manager", priceStage: null });
    expect(parseStageCell("Vorverkauf, Preis dynamisch")).toEqual({
      channel: "presale_online",
      priceStage: null
    });
    expect(() => parseStageCell("Irgendwann")).toThrow(/Unknown stage/);
  });

  it("rejects mapping rows with unknown articles or mismatching categories", () => {
    const header =
      "source_id,tp_name,article,article_name,category,variant,issue_type,stage_channel";
    expect(() =>
      parseOb26Mapping(`${header}\n1,Synthetic,AR-XYZ,Name,ERL-EIN-WE,STD,VERKAUF,PS01/10`)
    ).toThrow(/unknown article/);
    expect(() =>
      parseOb26Mapping(`${header}\n1,Synthetic,AR-EIN-WE,Name,ERL-EIN-1T,STD,VERKAUF,PS01/10`)
    ).toThrow(/category/);
    expect(() =>
      parseOb26Mapping(
        `${header}\n1,Synthetic,AR-EIN-WE,Name,ERL-EIN-WE,STD,VERKAUF,TK\n1,Synthetic,AR-EIN-WE,Name,ERL-EIN-WE,VIP,VERKAUF,TK`
      )
    ).toThrow(/duplicate/);
  });

  it("parses quoted CSV fields", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([{ a: "x, y", b: 'say "hi"' }]);
    expect(() => parseCsv('a\n"open')).toThrow(/quoted/);
  });
});

describe("article catalog data", () => {
  it("names only valid codes and seeded categories", () => {
    const codes = [...OB26_ARTICLES, ...SYSTEM_ARTICLES].map((article) => article.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^AR-[A-Z0-9-]{1,17}$/);
    for (const article of SYSTEM_ARTICLES)
      for (const [variant, values] of Object.entries(article.variants ?? {})) {
        expect(variant).toMatch(/^[A-Z0-9][A-Z0-9-]{0,19}$/);
        expect(Object.keys(values)).toEqual(article.attributes);
      }
  });

  it("points every deterministic rule at an existing article and variant", () => {
    const articles = new Map(SYSTEM_ARTICLES.map((article) => [article.code, article]));
    for (const rule of DETERMINISTIC_RULES) {
      expect(rule.code).toMatch(/^[A-Z0-9][A-Z0-9-]{0,19}$/);
      expect(["fee_type_sign", "product_variant_key", "item_type"]).toContain(rule.matchField);
      const article = articles.get(rule.targetItem);
      expect(article, rule.code).toBeDefined();
      if (!rule.variantTemplate.startsWith("{")) {
        const variants = Object.keys(article?.variants ?? { STANDARD: {} });
        expect(variants, rule.code).toContain(rule.variantTemplate);
      }
    }
  });
});

describe("deterministic rules", () => {
  it("maps fee types by sign and payment method", () => {
    const provider = matchFee({ feeType: "ticket_fee", side: "provider", feeName: "Ticketgebühr" });
    expect(provider).toMatchObject({
      kind: "match",
      target: { item: "AR-GEB-ANB-TIC", variant: "STANDARD" },
      qualifier: "provider"
    });
    expect(matchFee({ feeType: "ticket_fee", side: "customer", feeName: null })).toMatchObject({
      target: { item: "AR-GEB-KUN-VVK" },
      qualifier: "customer"
    });
    expect(
      matchFee({
        feeType: "commission_fee",
        side: "provider",
        feeName: "Zahlungsabwicklungsgebühr Vorkasse (Überweisung) (TicketPAY)"
      })
    ).toMatchObject({
      target: { item: "AR-GEB-ANB-ZAH", variant: "VORKASSE" },
      qualifier: "provider:VORKASSE"
    });
    expect(
      matchFee({
        feeType: "refund_fee",
        side: "provider",
        feeName: "Rücküberweisungsgebühr PayPal"
      })
    ).toMatchObject({ kind: "review", reason: "unknown_attribute_value" });
    expect(matchFee({ feeType: "printing_fee_", side: "customer", feeName: null })).toMatchObject({
      kind: "review",
      reason: "new_source_key"
    });
    expect(
      matchFee({ feeType: "chargeback_bank_fee", side: "provider", feeName: null })
    ).toMatchObject({
      kind: "review",
      reason: "new_source_key"
    });
    expect(
      matchFee({ feeType: "accessibility_fee", side: "provider", feeName: null })
    ).toMatchObject({
      kind: "match",
      reviewReason: "new_source_key"
    });
    expect(paymentMethodOfFeeName("Zahlungsabwicklungsgebühr")).toBe("OHNE");
    expect(paymentMethodOfFeeName("Zahlungsabwicklungsgebühr Klarna Pay over time")).toBe(
      "KLARNA-OVERTIME"
    );
  });

  it("maps GET system keys and groups unknown ones", () => {
    expect(matchSystemKey("sys_m_se_pawn_return", "becherpfand_2_")).toMatchObject({
      kind: "match",
      target: { item: "AR-DUR-PFW", variant: "BECHER" },
      qualifier: "becherpfand_2_"
    });
    expect(matchSystemKey("sys_m_se_pawn", "niuway_50_")).toMatchObject({
      target: { item: "AR-DUR-KAU", variant: "NIUWAY-50" }
    });
    expect(matchSystemKey("sys_tip", "percent_10.0000000000")).toMatchObject({
      target: { item: "AR-DUR-TRI", variant: "P10" }
    });
    expect(matchSystemKey("topup-50", "standard")).toMatchObject({
      target: { item: "AR-DUR-AUF", variant: "50" }
    });
    expect(matchSystemKey("topup-custom", "standard")).toMatchObject({
      target: { variant: "FREI" }
    });
    expect(matchSystemKey("gift-custom", "standard")).toMatchObject({
      target: { item: "AR-MIN-FGU", variant: "KASSE" }
    });
    expect(matchSystemKey("sys_m_se_discount", "saturday_discount")).toMatchObject({
      target: { item: "AR-MIN-AKT", variant: "SAMSTAG" },
      reviewReason: "new_source_key"
    });
    expect(matchSystemKey("topup-150", "standard")).toMatchObject({
      kind: "review",
      reason: "unknown_attribute_value"
    });
    expect(matchSystemKey("sys_m_se_pawn", "cupPawn")).toMatchObject({
      kind: "review",
      reason: "unknown_attribute_value"
    });
    expect(matchSystemKey("sys_m_api_0a1b2c3d-0000-4000-8000-000000000001", "x")).toMatchObject({
      kind: "review",
      reason: "no_rule"
    });
    expect(reviewSystemKey("sys_m_api_0a1b2c3d-0000-4000-8000-000000000001")).toBe("sys_m_api_*");
  });

  it("maps GET position types without product", () => {
    expect(matchItemType("OnlineDeliveryValueActivation")).toMatchObject({
      target: { item: "AR-DUR-WAK", variant: "ONLINE" }
    });
    expect(matchItemType("OnlinePayout")).toMatchObject({ target: { item: "AR-DUR-AUS" } });
    expect(matchItemType("TicketValidation")).toBeNull();
    expect(matchItemType("SellProduct")).toBeNull();
    expect(matchItemType("SomethingNew")).toMatchObject({ kind: "review", reason: "no_rule" });
  });
});

describe("name rules (proposals only)", () => {
  it("proposes articles, variants, stages and issue types for TicketPAY names", () => {
    expect(
      proposeTicketpayProduct("VIP Dayticket Saturday (Preisstufe 2/8)", "EventTicket")
    ).toMatchObject({
      item: "AR-EIN-1T",
      variant: "VIP-SA",
      issueType: "VERKAUF",
      priceStage: { no: 2, count: 8 }
    });
    expect(
      proposeTicketpayProduct("VIP 2 Days Ticket  Sa+Su (Tageskasse)", "EventTicket")
    ).toMatchObject({
      item: "AR-EIN-2T",
      variant: "VIP-SASO",
      priceStage: "TK"
    });
    expect(proposeTicketpayProduct("Weekend Ticket (Gewinnspiel)", "EventTicket")).toMatchObject({
      item: "AR-EIN-WE",
      variant: "STD",
      issueType: "GEWINNSPIEL",
      rule: "TP-FREI"
    });
    expect(proposeTicketpayProduct("Backstage Guest (Free)", "EventTicket")).toMatchObject({
      item: "AR-EIN-GST",
      issueType: "GAESTELISTE"
    });
    expect(
      proposeTicketpayProduct("Locker Small + 2x USB + 230V Adapter (Campground)", "EventTicket")
    ).toMatchObject({ item: "AR-ZUS-SCH", variant: "CMP-SUSB-WE" });
    expect(
      proposeTicketpayProduct("VIP Tisch Sonntagnachmittag / -abend", "EventTicket")
    ).toMatchObject({
      item: "AR-UPG-VIP",
      variant: "TISCH-SO-NMAB"
    });
    expect(
      proposeTicketpayProduct("Basic Camping Upgrade: Easy Chair", "EventTicket")
    ).toMatchObject({
      item: "AR-CMP-AUS",
      variant: "CHAIR",
      qualifier: "pickup"
    });
    expect(proposeTicketpayProduct("Weekend mit Camping", "EventPackage")).toBeNull();
    expect(proposeTicketpayProduct("Synthetic unknown product", "EventTicket")).toBeNull();
  });

  it("masks GET ticket type names that may name accounts or people", () => {
    expect(proposeGetTicketType("Crew Standard")).toMatchObject({
      item: "AR-EIN-AKK",
      variant: "CREW"
    });
    expect(proposeGetTicketType("Synthetic Company Manager")).toEqual({
      key: "[Konto] Manager",
      item: "AR-EIN-AKK",
      variant: "BETRIEB",
      excluded: false
    });
    expect(proposeGetTicketType("Some Person Name")).toMatchObject({
      key: "[Typname maskiert]",
      item: null
    });
    expect(proposeGetTicketType(null)).toMatchObject({ key: "[Typname maskiert]" });
    expect(proposeGetTicketType("0 Test Ticket")).toMatchObject({ excluded: true });
    expect(proposeGetTicketType("   ")).toBeNull();
  });
});

describe("normalizers", () => {
  it("normalizes names (N1) and masks labels", () => {
    expect(normalizeN1("  VIP 2 Days  Ticket Sa+Su ")).toBe("VIP Two Days Ticket Sa+So");
    expect(normalizeN1("VIP Tisch Sonntagnachmittag / -abend")).toBe(
      "VIP Tisch Sonntagnachmittag/-abend"
    );
    expect(nameHash("Weekend  Ticket")).toBe(nameHash("Weekend Ticket"));
    expect(maskLabel("Chip 04A1B2C3D4E5F6 of synthetic.person@example.org")).toBe(
      "Chip [Kennung] of [E-Mail]"
    );
    expect(maskLabel("Receipt 123456789012")).toBe("Receipt [Nummer]");
    expect(maskLabel("   ")).toBeNull();
  });
});

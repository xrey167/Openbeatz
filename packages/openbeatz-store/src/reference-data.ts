import type {
  openbeatzFinancialTreatmentValues,
  openbeatzItemKindValues,
  openbeatzRevenueClassValues,
  openbeatzVatCalculationTypeValues
} from "./schema.js";

/**
 * Reference catalogs of the item structure without any source relation
 * (docs/openbeatz-article-structure-plan.md §3.2, §3.5, §4.4, §4.6): units,
 * posting groups, issue types, the category tree, attributes with their
 * closed value lists and the VAT posting matrix. Items, variants, references,
 * rules, events and prices come from the source data (stage 3); nothing here
 * is personal data. Posting groups and matrices are seeded as `pruefung`:
 * only the accounting department releases them.
 */
export const OPENBEATZ_REFERENCE_CATALOG_VERSION = 1;

type ItemKind = (typeof openbeatzItemKindValues)[number];
type RevenueClass = (typeof openbeatzRevenueClassValues)[number];
type FinancialTreatment = (typeof openbeatzFinancialTreatmentValues)[number];
type VatCalculationType = (typeof openbeatzVatCalculationTypeValues)[number];

export interface UnitOfMeasureSeed {
  readonly code: string;
  readonly description: string;
  readonly descriptionEn: string;
}

/** 50045 OB Unit of Measure. */
export const unitOfMeasureSeeds: readonly UnitOfMeasureSeed[] = [
  { code: "STUECK", description: "Stück", descriptionEn: "Piece" },
  { code: "PERSON", description: "Person", descriptionEn: "Person" },
  { code: "PLATZ", description: "Platz", descriptionEn: "Pitch" },
  { code: "LITER", description: "Liter", descriptionEn: "Litre" },
  { code: "GUTHABEN", description: "Guthaben (Credit)", descriptionEn: "Credit" },
  { code: "EURO", description: "Euro", descriptionEn: "Euro" }
];

export interface CodeSeed {
  readonly code: string;
  readonly description: string;
}

/** 50057 OB Business Posting Group (from sales channel and issue type). */
export const businessPostingGroupSeeds: readonly CodeSeed[] = [
  { code: "ONLINE-SHOP", description: "TicketPAY Kanal shop" },
  { code: "ZUSATZKAUF", description: "TicketPAY Kanal addon" },
  { code: "MANAGER", description: "TicketPAY Kanal manager mit Preis" },
  { code: "TAGESKASSE", description: "Preiskanal Tageskasse" },
  { code: "VOR-ORT", description: "GET-Kasse vor Ort" },
  {
    code: "FREIKONTINGENT",
    description:
      "Ausgabe ohne Zahlung (frei, Gewinnspiel, barrierefrei, Gästeliste, Akkreditierung)"
  },
  { code: "WEITERVERKAUF", description: "TicketPAY resale_payment" },
  { code: "UMPERSONAL", description: "TicketPAY personalization_payment" },
  { code: "PERSONAL", description: "Nullpreisbuchung an VIP- und Backstagekassen in GET" },
  { code: "DIENSTLEISTER", description: "Positive TicketPAY-Gebühren (Aufwand)" }
];

/** 50058 OB VAT Business Posting Group. */
export const vatBusinessPostingGroupSeeds: readonly CodeSeed[] = [
  { code: "INLAND", description: "Inland, entgeltlich" },
  { code: "UNENTGELTLICH", description: "Unentgeltliche Ausgabe" }
];

export interface ProductPostingGroupSeed extends CodeSeed {
  readonly financialTreatment: FinancialTreatment;
  readonly requiresFinanceApproval: boolean;
}

/**
 * 50055 OB Product Posting Group. Credit, voucher, deposits, security
 * deposits, tips, donations and gift credit are never treated as revenue.
 */
export const productPostingGroupSeeds: readonly ProductPostingGroupSeed[] = (
  [
    { code: "EINTRITT", description: "Eintritt", financialTreatment: "revenue" },
    { code: "CAMPING", description: "Camping und Unterkunft", financialTreatment: "revenue" },
    { code: "ZUSATZ", description: "Zusatzleistungen und Upgrades", financialTreatment: "revenue" },
    { code: "GASTRO", description: "Gastronomie", financialTreatment: "revenue" },
    { code: "HANDEL", description: "Handelsware und Merchandise", financialTreatment: "revenue" },
    {
      code: "PAKET",
      description: "Pakete, aufgeteilt über Paketbestandteile",
      financialTreatment: "revenue_split"
    },
    { code: "KUNDGEB", description: "Kundengebühren", financialTreatment: "revenue_ancillary" },
    { code: "ANBGEB", description: "Anbietergebühren (Aufwand)", financialTreatment: "expense" },
    { code: "GUTHABEN", description: "Chip-Guthaben", financialTreatment: "liability_passthrough" },
    {
      code: "FREIGUTH",
      description: "Freiguthaben (Gift)",
      financialTreatment: "revenue_reduction_or_marketing"
    },
    { code: "PFAND-WARE", description: "Warenpfand", financialTreatment: "deposit_follows_supply" },
    {
      code: "KAUTION",
      description: "Kaution und Leihpfand",
      financialTreatment: "security_deposit_liability"
    },
    { code: "GUTSCHEIN", description: "Gutscheine", financialTreatment: "voucher_undecided" },
    { code: "TRINKGELD", description: "Trinkgeld", financialTreatment: "passthrough" },
    {
      code: "SPENDE",
      description: "Spende",
      financialTreatment: "passthrough_after_reconciliation"
    },
    { code: "RABATT", description: "Rabatte", financialTreatment: "revenue_reduction" },
    { code: "TECHNISCH", description: "Technische Bewegungen", financialTreatment: "none" }
  ] as const satisfies readonly (CodeSeed & { financialTreatment: FinancialTreatment })[]
).map((group) => ({ ...group, requiresFinanceApproval: group.financialTreatment !== "none" }));

export interface SourceRateSeed {
  readonly system: "ticketpay" | "get";
  readonly rate: string;
}

export interface VatProductPostingGroupSeed extends CodeSeed {
  /** Null for groups resolved per line (UST-HL) or still open (UST-OFFEN). */
  readonly rateBasisPoints: number | null;
  readonly sourceRateValues: readonly SourceRateSeed[];
  /** Source rates (basis points) accepted without a `vat_mismatch`. */
  readonly acceptedSourceRates: readonly number[];
  readonly postingBlocked: boolean;
}

/** 50056 OB VAT Product Posting Group. */
export const vatProductPostingGroupSeeds: readonly VatProductPostingGroupSeed[] = [
  {
    code: "UST07",
    description: "Umsatzsteuer 7 Prozent",
    rateBasisPoints: 700,
    sourceRateValues: [
      { system: "ticketpay", rate: "0.07" },
      { system: "get", rate: "0.07" }
    ],
    acceptedSourceRates: [700],
    postingBlocked: false
  },
  {
    code: "UST19",
    description: "Umsatzsteuer 19 Prozent",
    rateBasisPoints: 1900,
    sourceRateValues: [
      { system: "ticketpay", rate: "0.19" },
      { system: "get", rate: "0.19" }
    ],
    acceptedSourceRates: [1900],
    postingBlocked: false
  },
  {
    code: "UST-HL",
    description: "Folgt der Hauptleistung, je Zeile aufgelöst (Kundengebühr, Warenpfand)",
    rateBasisPoints: null,
    sourceRateValues: [],
    // A GET source rate of 0 is accepted for deposits (plan §3.2, correction 32).
    acceptedSourceRates: [0, 700, 1900],
    postingBlocked: false
  },
  {
    code: "UST00-NS",
    description: "Nicht steuerbar (Guthaben, Kaution, Trinkgeld, Spende)",
    rateBasisPoints: 0,
    sourceRateValues: [
      { system: "ticketpay", rate: "0" },
      { system: "get", rate: "0" }
    ],
    acceptedSourceRates: [0],
    postingBlocked: false
  },
  {
    code: "UST-OFFEN",
    description: "Steuerliche Behandlung offen, Buchung gesperrt",
    rateBasisPoints: null,
    sourceRateValues: [],
    acceptedSourceRates: [],
    postingBlocked: true
  },
  {
    code: "UST078",
    description: "GET-Stammsatz 7,8 Prozent, nie benutzt, gesperrt",
    rateBasisPoints: 780,
    sourceRateValues: [{ system: "get", rate: "0.078" }],
    acceptedSourceRates: [780],
    postingBlocked: true
  }
];

export interface VatPostingSetupSeed {
  readonly vatBusinessPostingGroupCode: string;
  readonly vatProductPostingGroupCode: string;
  readonly vatPercent: string | null;
  readonly vatCalculationType: VatCalculationType;
}

/**
 * 50060 OB VAT Posting Setup (status `pruefung`). The fiscal position
 * "Unentgeltliche Ausgabe" maps 7 and 19 percent to 0 percent. Blocked groups
 * (UST-OFFEN, UST078) get no row, so they can never post.
 */
export const vatPostingSetupSeeds: readonly VatPostingSetupSeed[] = (
  [
    ["INLAND", "UST07", "7.00", "normal"],
    ["INLAND", "UST19", "19.00", "normal"],
    ["INLAND", "UST00-NS", null, "none"],
    ["INLAND", "UST-HL", null, "follow_main_line"],
    ["UNENTGELTLICH", "UST07", "0.00", "normal"],
    ["UNENTGELTLICH", "UST19", "0.00", "normal"]
  ] as const
).map(([business, product, percent, type]) => ({
  vatBusinessPostingGroupCode: business,
  vatProductPostingGroupCode: product,
  vatPercent: percent,
  vatCalculationType: type
}));

export interface IssueTypeSeed extends CodeSeed {
  readonly descriptionEn: string;
  readonly isFreeIssue: boolean;
  readonly defaultBusinessPostingGroupCode: string;
  readonly defaultVatBusinessPostingGroupCode: string;
}

/** 50046 OB Issue Type with its default business and VAT business groups. */
export const issueTypeSeeds: readonly IssueTypeSeed[] = (
  [
    ["VERKAUF", "Verkauf", "Sale", false, "ONLINE-SHOP", "INLAND"],
    ["FREI", "Freiticket", "Free ticket", true, "FREIKONTINGENT", "UNENTGELTLICH"],
    ["GEWINNSPIEL", "Gewinnspiel", "Raffle", true, "FREIKONTINGENT", "UNENTGELTLICH"],
    ["BARRIEREFREI", "Barrierefrei", "Accessibility", true, "FREIKONTINGENT", "UNENTGELTLICH"],
    ["GAESTELISTE", "Gästeliste", "Guest list", true, "FREIKONTINGENT", "UNENTGELTLICH"],
    ["AKKREDITIERUNG", "Akkreditierung", "Accreditation", true, "FREIKONTINGENT", "UNENTGELTLICH"],
    ["PERSONAL", "Personal", "Staff", true, "PERSONAL", "UNENTGELTLICH"]
  ] as const
).map(([code, description, descriptionEn, isFreeIssue, business, vat]) => ({
  code,
  description,
  descriptionEn,
  isFreeIssue,
  defaultBusinessPostingGroupCode: business,
  defaultVatBusinessPostingGroupCode: vat
}));

export interface ItemCategorySeed {
  readonly code: string;
  readonly parentCode: string | null;
  readonly description: string;
  readonly itemKind: ItemKind | null;
  readonly productPostingGroupCode: string | null;
  /** Null where the item decides (gastronomy, goods, discounts). */
  readonly vatProductPostingGroupCode: string | null;
  readonly baseUnitCode: string | null;
  readonly admissionRelevant: boolean;
  readonly revenueClass: RevenueClass | null;
  readonly requiresAnalytic: boolean;
  readonly segmentable: boolean;
}

interface CategoryNode {
  readonly code: string;
  readonly description: string;
  readonly kind?: ItemKind;
  readonly group?: string;
  /** `null` explicitly clears an inherited VAT group (the item decides). */
  readonly vat?: string | null;
  readonly unit?: string;
  readonly admission?: boolean;
  readonly revenue?: RevenueClass;
  readonly children?: readonly CategoryNode[];
}

/** 50033 category tree (plan §3.5). Defaults are inherited down the tree. */
const categoryTree: readonly CategoryNode[] = [
  {
    code: "ERL",
    description: "Erlöse aus Verkauf",
    children: [
      {
        code: "ERL-EIN",
        description: "Eintritt",
        kind: "admission",
        group: "EINTRITT",
        vat: "UST07",
        unit: "PERSON",
        admission: true,
        revenue: "TICKET_ADMISSION",
        children: [
          { code: "ERL-EIN-WE", description: "Wochenende" },
          { code: "ERL-EIN-2T", description: "Zwei Tage" },
          { code: "ERL-EIN-1T", description: "Tag" },
          { code: "ERL-EIN-GST", description: "Gästezugang Backstage" },
          {
            code: "ERL-EIN-AKK",
            description: "Akkreditierung (Crew, Artist, Influencer, Betrieb)",
            kind: "accreditation",
            revenue: "ACCREDITATION"
          },
          {
            code: "ERL-EIN-BER",
            description: "Zutrittsberechtigung vor Ort ohne Geldwert",
            kind: "service",
            group: "TECHNISCH",
            vat: "UST00-NS",
            admission: false,
            revenue: "TECHNICAL"
          }
        ]
      },
      {
        code: "ERL-PAK",
        description: "Pakete",
        kind: "package",
        group: "PAKET",
        vat: "UST-OFFEN",
        unit: "STUECK",
        revenue: "TICKET_ADMISSION",
        children: [{ code: "ERL-PAK-KOM", description: "Kombipaket" }]
      },
      {
        code: "ERL-CMP",
        description: "Camping und Unterkunft",
        kind: "camping",
        group: "CAMPING",
        vat: "UST19",
        unit: "STUECK",
        revenue: "TICKET_ADDON",
        children: [
          {
            code: "ERL-CMP-STP",
            description: "Stellplatz und Campingpass",
            vat: "UST07",
            unit: "PLATZ",
            revenue: "TICKET_CAMPING"
          },
          {
            code: "ERL-CMP-GLA",
            description: "Glamping-Unterkunft",
            kind: "accommodation",
            revenue: "TICKET_CAMPING"
          },
          {
            code: "ERL-CMP-MIE",
            description: "Mietzelt, Mietausrüstung, Abholservice, Haftungsreduzierung",
            kind: "rental"
          },
          { code: "ERL-CMP-SAN", description: "Sanitär" },
          { code: "ERL-CMP-STR", description: "Strom und Laden" }
        ]
      },
      {
        code: "ERL-ZUS",
        description: "Zusatzleistungen",
        kind: "service",
        group: "ZUSATZ",
        vat: "UST19",
        unit: "STUECK",
        children: [
          {
            code: "ERL-ZUS-SCH",
            description: "Schließfach und Regalplatz",
            revenue: "TICKET_ADDON"
          },
          {
            code: "ERL-ZUS-ERL",
            description: "Erlebnis (Riesenrad, Hubschrauber, Tandem)",
            revenue: "EXPERIENCE"
          },
          {
            code: "ERL-ZUS-MOB",
            description: "Mobilität und Parken",
            revenue: "PARKING"
          },
          {
            code: "ERL-ZUS-DIE",
            description: "Dienstleistung vor Ort",
            revenue: "SERVICE"
          }
        ]
      },
      {
        code: "ERL-UPG",
        description: "Upgrades",
        kind: "upgrade",
        group: "ZUSATZ",
        unit: "STUECK",
        revenue: "TICKET_UPGRADE",
        children: [
          { code: "ERL-UPG-TIC", description: "Ticket-Upgrade Differenzbetrag", vat: "UST07" },
          { code: "ERL-UPG-VIP", description: "VIP-Tischreservierung", vat: "UST19" }
        ]
      },
      {
        code: "ERL-GAS",
        description: "Gastronomie",
        kind: "food_beverage",
        group: "GASTRO",
        vat: null,
        unit: "STUECK",
        children: [
          { code: "ERL-GAS-SPE", description: "Speisen", revenue: "FNB_FOOD" },
          { code: "ERL-GAS-FRU", description: "Frühstück", revenue: "FNB_FOOD" },
          { code: "ERL-GAS-BIE", description: "Bier", revenue: "FNB_BEVERAGE" },
          {
            code: "ERL-GAS-WEI",
            description: "Wein, Weinmischgetränk, Schaumwein",
            revenue: "FNB_BEVERAGE"
          },
          {
            code: "ERL-GAS-SPI",
            description: "Spirituosen, Shot, Longdrink",
            revenue: "FNB_BEVERAGE"
          },
          {
            code: "ERL-GAS-ALK",
            description: "Sonstige alkoholische Getränke",
            revenue: "FNB_BEVERAGE"
          },
          { code: "ERL-GAS-AFG", description: "Alkoholfreie Getränke", revenue: "FNB_BEVERAGE" },
          { code: "ERL-GAS-HEI", description: "Kaffee und Tee", revenue: "FNB_BEVERAGE" },
          { code: "ERL-GAS-VOR", description: "Vorbestellung Gastronomie", revenue: "FNB_OTHER" }
        ]
      },
      {
        code: "ERL-HAN",
        description: "Handelsware",
        kind: "goods",
        group: "HANDEL",
        vat: null,
        unit: "STUECK",
        revenue: "FNB_OTHER",
        children: [
          {
            code: "ERL-HAN-MER",
            description: "Merchandise",
            kind: "merchandise",
            revenue: "MERCH"
          },
          { code: "ERL-HAN-WAR", description: "Supermarkt und Handelsware" },
          { code: "ERL-HAN-TAB", description: "Tabak" }
        ]
      }
    ]
  },
  {
    code: "GEB",
    description: "Gebühren",
    unit: "EURO",
    revenue: "FEE",
    children: [
      {
        code: "GEB-KUN",
        description: "Kundengebühren (Nebenleistung)",
        kind: "fee_customer",
        group: "KUNDGEB",
        vat: "UST-HL",
        children: [
          { code: "GEB-KUN-VVK", description: "Vorverkaufsgebühr" },
          { code: "GEB-KUN-DRU", description: "Druck und Premiumticket" },
          { code: "GEB-KUN-VER", description: "Versand" },
          { code: "GEB-KUN-UMP", description: "Umpersonalisierung" },
          { code: "GEB-KUN-WVK", description: "Weiterverkauf" },
          { code: "GEB-KUN-GES", description: "Geschenkverpackung" },
          { code: "GEB-KUN-VOR", description: "Gebühr vor Ort", vat: "UST19" }
        ]
      },
      {
        code: "GEB-ANB",
        description: "Anbietergebühren (Aufwand)",
        kind: "fee_provider",
        group: "ANBGEB",
        vat: "UST19",
        children: [
          { code: "GEB-ANB-TIC", description: "Ticketgebühr" },
          { code: "GEB-ANB-BUC", description: "Buchungsgebühr" },
          { code: "GEB-ANB-ZAH", description: "Zahlungsabwicklung", vat: "UST-OFFEN" },
          {
            code: "GEB-ANB-SER",
            description: "Druck, Versand, Umpersonalisierung, Weiterverkauf, Verpackung"
          },
          { code: "GEB-ANB-RUE", description: "Rücküberweisung" },
          { code: "GEB-ANB-GSC", description: "Gutscheingebühr" },
          { code: "GEB-ANB-BAR", description: "Barrierefreiheit" }
        ]
      }
    ]
  },
  {
    code: "DUR",
    description: "Durchlaufende Posten, Verbindlichkeiten, Sicherheiten",
    children: [
      {
        code: "DUR-GUT",
        description: "Chip-Guthaben",
        kind: "credit",
        group: "GUTHABEN",
        vat: "UST00-NS",
        unit: "GUTHABEN",
        revenue: "CASHLESS_TOPUP",
        children: [
          { code: "DUR-GUT-AUF", description: "Aufladung vor Ort" },
          {
            code: "DUR-GUT-WAK",
            description: "Wertaktivierung Vorverkauf",
            revenue: "CASHLESS_PRELOAD"
          },
          { code: "DUR-GUT-KOR", description: "Guthabenkorrektur" },
          { code: "DUR-GUT-AUS", description: "Auszahlung", revenue: "CASHLESS_PAYOUT" }
        ]
      },
      {
        code: "DUR-PFW",
        description: "Warenpfand",
        kind: "deposit",
        group: "PFAND-WARE",
        vat: "UST-HL",
        unit: "STUECK",
        revenue: "DEPOSIT",
        children: [
          { code: "DUR-PFW-MEH", description: "Mehrweggebinde" },
          { code: "DUR-PFW-PET", description: "Einwegpfand PET" }
        ]
      },
      {
        code: "DUR-KAU",
        description: "Kaution und Leihpfand",
        kind: "security_deposit",
        group: "KAUTION",
        vat: "UST00-NS",
        unit: "STUECK",
        revenue: "DEPOSIT",
        children: [
          { code: "DUR-KAU-LEI", description: "Leihgegenstand" },
          { code: "DUR-KAU-CMP", description: "Kaution Mietausrüstung" }
        ]
      },
      {
        code: "DUR-GSC",
        description: "Gutscheine",
        kind: "voucher",
        group: "GUTSCHEIN",
        vat: "UST-OFFEN",
        unit: "EURO",
        revenue: "VOUCHER"
      },
      {
        code: "DUR-TRI",
        description: "Trinkgeld",
        kind: "tip",
        group: "TRINKGELD",
        vat: "UST00-NS",
        unit: "EURO",
        revenue: "TIP"
      },
      {
        code: "DUR-SPE",
        description: "Spende",
        kind: "donation",
        group: "SPENDE",
        vat: "UST00-NS",
        unit: "EURO",
        revenue: "DONATION"
      }
    ]
  },
  {
    code: "MIN",
    description: "Erlösschmälerung und Freiguthaben",
    revenue: "DISCOUNT",
    children: [
      {
        code: "MIN-RAB",
        description: "Rabatte",
        kind: "discount",
        group: "RABATT",
        vat: null,
        unit: "EURO",
        children: [
          { code: "MIN-RAB-FOO", description: "Foodmarke" },
          { code: "MIN-RAB-AKT", description: "Aktionsrabatt" }
        ]
      },
      {
        code: "MIN-FGU",
        description: "Freiguthaben (Gift)",
        kind: "gift_credit",
        group: "FREIGUTH",
        vat: "UST00-NS",
        unit: "GUTHABEN",
        children: [
          { code: "MIN-FGU-KAS", description: "Ausgabe an der Kasse" },
          { code: "MIN-FGU-TIC", description: "Ausgabe über Ticketeinlass" },
          { code: "MIN-FGU-KOR", description: "Korrektur über Schnittstelle" }
        ]
      }
    ]
  },
  {
    code: "TEC",
    description: "Technische Bewegungen (keine Geldwirkung, nicht nach Odoo)",
    kind: "unknown",
    group: "TECHNISCH",
    unit: "STUECK",
    revenue: "TECHNICAL",
    children: [
      { code: "TEC-PFR", description: "Kopfzeile Pfandrückgabe (ohne Menge und Wert)" },
      { code: "TEC-BEW", description: "Bewegungsarten ohne Artikel" },
      /** Holding leaf of items written before migration 0008 (re-assigned in stage 3). */
      { code: "TEC-UNK", description: "Altbestand ohne Zuordnung (vor Migration 0008)" }
    ]
  }
];

/** Categories under these codes require an analytic distribution (plan §5.8). */
const analyticRoots = new Set(["ERL", "GEB-KUN"]);
/** Fees and technical movements are no segment basis. */
const nonSegmentableRoots = new Set(["GEB", "TEC"]);

const flattenCategories = (
  nodes: readonly CategoryNode[],
  parent: ItemCategorySeed | null,
  lineage: readonly string[]
): ItemCategorySeed[] =>
  nodes.flatMap((node) => {
    const path = [...lineage, node.code];
    const seed: ItemCategorySeed = {
      code: node.code,
      parentCode: parent?.code ?? null,
      description: node.description,
      itemKind: node.kind ?? parent?.itemKind ?? null,
      productPostingGroupCode: node.group ?? parent?.productPostingGroupCode ?? null,
      vatProductPostingGroupCode:
        node.vat === undefined ? (parent?.vatProductPostingGroupCode ?? null) : node.vat,
      baseUnitCode: node.unit ?? parent?.baseUnitCode ?? null,
      admissionRelevant: node.admission ?? parent?.admissionRelevant ?? false,
      revenueClass: node.revenue ?? parent?.revenueClass ?? null,
      requiresAnalytic: path.some((code) => analyticRoots.has(code)),
      segmentable: !path.some((code) => nonSegmentableRoots.has(code))
    };
    return [seed, ...flattenCategories(node.children ?? [], seed, path)];
  });

/** 50033 categories in tree order (parents before children). */
export const itemCategorySeeds: readonly ItemCategorySeed[] = flattenCategories(
  categoryTree,
  null,
  []
);

const odooRootPaths: Readonly<Record<string, string>> = {
  ERL: "OpenBeatz / Verkauf",
  GEB: "OpenBeatz / Gebühren",
  "GEB-KUN": "OpenBeatz / Gebühren / Kunde",
  "GEB-ANB": "OpenBeatz / Gebühren / Anbieter",
  DUR: "OpenBeatz / Durchlaufende Posten",
  MIN: "OpenBeatz / Erlösschmälerung",
  TEC: "OpenBeatz / Technisch"
};

/** Odoo `product.category` path of a category (plan §5.8), e.g. "OpenBeatz / Verkauf / Eintritt". */
export const odooCategoryPath = (code: string): string => {
  const fixed = odooRootPaths[code];
  if (fixed !== undefined) return fixed;
  const seed = itemCategorySeeds.find((category) => category.code === code);
  if (seed === undefined) throw new Error(`Unknown item category ${code}`);
  if (seed.parentCode === null) return `OpenBeatz / ${seed.description}`;
  return `${odooCategoryPath(seed.parentCode)} / ${seed.description}`;
};

export interface ItemAttributeSeed {
  readonly code: string;
  readonly description: string;
  /** Closed value list; values not listed here come with the source data (stage 3). */
  readonly values: readonly CodeSeed[];
}

const values = (...codes: readonly (string | readonly [string, string])[]): CodeSeed[] =>
  codes.map((value) =>
    typeof value === "string"
      ? { code: value, description: value }
      : { code: value[0], description: value[1] }
  );

/** 50034 attributes and 50035 values named by the plan (§3.2, §4.4, §4.6, §4.7). */
export const itemAttributeSeeds: readonly ItemAttributeSeed[] = [
  { code: "BEREICH", description: "Bereich", values: values(["STD", "Standard"], ["VIP", "VIP"]) },
  {
    code: "GUELTIGKEIT",
    description: "Gültigkeit",
    values: values(
      ["DO", "Donnerstag"],
      ["FR", "Freitag"],
      ["SA", "Samstag"],
      ["SO", "Sonntag"],
      ["FRSA", "Freitag und Samstag"],
      ["SASO", "Samstag und Sonntag"],
      ["WE", "Wochenende"]
    )
  },
  {
    code: "STELLPLATZ",
    description: "Stellplatz",
    values: values(
      ["REGULAR", "Regular"],
      ["GREEN", "Green"],
      ["CAR", "Car"],
      ["OHNE-BEREICH", "Ohne Bereich"]
    )
  },
  { code: "UNTERKUNFT", description: "Unterkunft", values: [] },
  { code: "KAPAZITAET", description: "Kapazität", values: values("2P", "4P", "6P") },
  {
    code: "AUSSTATTUNG",
    description: "Ausstattung",
    values: values("CHAIR", "PAVILLON", "SLEEPINGBAG", "TABLE", "LUFTMATRATZE")
  },
  { code: "ZELTTYP", description: "Zelttyp", values: [] },
  {
    code: "ORT",
    description: "Ort",
    values: values(["INFIELD", "Infield"], ["CAMPGROUND", "Campground"])
  },
  { code: "SCHLIESSFACHTYP", description: "Schließfachtyp", values: [] },
  { code: "TISCHART", description: "Tischart", values: [] },
  { code: "ZEITFENSTER", description: "Zeitfenster", values: [] },
  {
    code: "PFANDART",
    description: "Pfandart",
    values: values(
      "BECHER",
      "KRUG",
      "FLASCHE",
      "SHOT",
      "PET",
      "BALL",
      "SCHLUESSEL",
      "CONTROLLER",
      "NIUWAY-05",
      "NIUWAY-15",
      "NIUWAY-50",
      "MATTE",
      "ZELT",
      "ZUBEHOER"
    )
  },
  {
    code: "ZAHLART",
    description: "Zahlart",
    values: values(
      "OHNE",
      "KLARNA-LATER",
      "KLARNA-NOW",
      "KLARNA-OVERTIME",
      "SEPA",
      "SOFORT",
      "VISA",
      "MASTERCARD",
      "VORKASSE",
      "IDEAL"
    )
  },
  {
    code: "VERSANDZONE",
    description: "Versandzone",
    values: values(["DE", "Deutschland"], ["EU", "EU"], ["NICHT-EU", "Nicht EU"])
  },
  {
    code: "TRINKGELDART",
    description: "Trinkgeldart",
    values: values(
      ["CUSTOM", "Freier Betrag"],
      ["P05", "5 Prozent"],
      ["P10", "10 Prozent"],
      ["P15", "15 Prozent"]
    )
  },
  {
    code: "BETRAG",
    description: "Betrag",
    values: values("10", "20", "30", "50", "70", "80", "100", ["FREI", "Freier Betrag"])
  },
  {
    code: "PERSONENGRUPPE",
    description: "Personengruppe",
    values: values(
      ["CREW", "Crew"],
      ["CREW-AAA", "Crew mit Backstage (AAA)"],
      ["KUENSTLER", "Künstler"],
      ["INFLUENCER", "Influencer"],
      ["BETRIEB", "Betrieb"]
    )
  },
  {
    code: "FAHRTART",
    description: "Fahrtart",
    values: values(["EINZELFAHRT", "Einzelfahrt"], ["FLATRATE", "Flatrate"], "EDEKA-FAHRT")
  },
  { code: "BERECHTIGUNG", description: "Berechtigung", values: [] }
];

/** Minimal query interface (a `pg` client or pool client inside a transaction). */
export interface ReferenceCatalogClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[]
  ): Promise<{ rows: Row[] }>;
}

export interface ReferenceCatalogTableSummary {
  readonly inserted: number;
  readonly updated: number;
}

export type ReferenceCatalogSummary = Readonly<
  Record<
    | "unitOfMeasure"
    | "businessPostingGroup"
    | "vatBusinessPostingGroup"
    | "productPostingGroup"
    | "vatProductPostingGroup"
    | "vatPostingSetup"
    | "issueType"
    | "itemCategory"
    | "itemAttribute"
    | "itemAttributeValue",
    ReferenceCatalogTableSummary
  >
>;

const count = (rows: readonly { inserted?: unknown }[]): ReferenceCatalogTableSummary => ({
  inserted: rows.filter((row) => row.inserted === true).length,
  updated: rows.filter((row) => row.inserted === false).length
});

const upsert = async (
  client: ReferenceCatalogClient,
  statement: string,
  rows: readonly (readonly unknown[])[]
): Promise<ReferenceCatalogTableSummary> => {
  const results: { inserted?: unknown }[] = [];
  for (const row of rows) {
    const result = await client.query<{ inserted: boolean }>(statement, row);
    results.push(...result.rows);
  }
  return count(results);
};

/**
 * Writes the reference catalogs for one tenant, idempotently. Existing rows
 * keep their release status and approvals; only descriptions and defaults of
 * unreleased rows are refreshed. Must run inside a transaction whose
 * `app.tenant_key` is `tenantKey` (forced RLS), usually as the store writer.
 */
export const seedReferenceCatalog = async (
  client: ReferenceCatalogClient,
  tenantKey: string,
  options: { readonly mappingVersion?: number } = {}
): Promise<ReferenceCatalogSummary> => {
  const mappingVersion = options.mappingVersion ?? OPENBEATZ_REFERENCE_CATALOG_VERSION;
  const tenant = await client.query<{ tenant: string | null }>(
    "SELECT current_setting('app.tenant_key', true) AS tenant"
  );
  if (tenant.rows[0]?.tenant !== tenantKey)
    throw new Error(
      "seedReferenceCatalog needs a transaction with app.tenant_key set to the tenant"
    );

  const unitOfMeasure = await upsert(
    client,
    `INSERT INTO openbeatz.ob_unit_of_measure (tenant_key, unit_code, description, description_en, mapping_version)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_key, unit_code) DO UPDATE
       SET description = EXCLUDED.description, description_en = EXCLUDED.description_en,
           mapping_version = EXCLUDED.mapping_version
       WHERE (ob_unit_of_measure.description, ob_unit_of_measure.description_en)
         IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.description_en)
     RETURNING (xmax = 0) AS inserted`,
    unitOfMeasureSeeds.map((unit) => [
      tenantKey,
      unit.code,
      unit.description,
      unit.descriptionEn,
      mappingVersion
    ])
  );

  const codeTable = (schemaTable: string, codeColumn: string, seeds: readonly CodeSeed[]) =>
    upsert(
      client,
      `INSERT INTO ${schemaTable} (tenant_key, ${codeColumn}, description, mapping_version)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_key, ${codeColumn}) DO UPDATE
         SET description = EXCLUDED.description, mapping_version = EXCLUDED.mapping_version
         WHERE ${schemaTable.split(".")[1]}.description IS DISTINCT FROM EXCLUDED.description
       RETURNING (xmax = 0) AS inserted`,
      seeds.map((seed) => [tenantKey, seed.code, seed.description, mappingVersion])
    );

  const businessPostingGroup = await codeTable(
    "openbeatz_ledger.ob_business_posting_group",
    "business_posting_group_code",
    businessPostingGroupSeeds
  );
  const vatBusinessPostingGroup = await codeTable(
    "openbeatz_ledger.ob_vat_business_posting_group",
    "vat_business_posting_group_code",
    vatBusinessPostingGroupSeeds
  );

  const productPostingGroup = await upsert(
    client,
    `INSERT INTO openbeatz_ledger.ob_product_posting_group
       (tenant_key, product_posting_group_code, description, financial_treatment, requires_finance_approval, mapping_version)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (tenant_key, product_posting_group_code) DO UPDATE
       SET description = EXCLUDED.description, financial_treatment = EXCLUDED.financial_treatment,
           requires_finance_approval = EXCLUDED.requires_finance_approval,
           mapping_version = EXCLUDED.mapping_version
       WHERE ob_product_posting_group.release_status = 'pruefung'
         AND (ob_product_posting_group.description, ob_product_posting_group.financial_treatment,
              ob_product_posting_group.requires_finance_approval)
           IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.financial_treatment, EXCLUDED.requires_finance_approval)
     RETURNING (xmax = 0) AS inserted`,
    productPostingGroupSeeds.map((group) => [
      tenantKey,
      group.code,
      group.description,
      group.financialTreatment,
      group.requiresFinanceApproval,
      mappingVersion
    ])
  );

  const vatProductPostingGroup = await upsert(
    client,
    `INSERT INTO openbeatz_ledger.ob_vat_product_posting_group
       (tenant_key, vat_product_posting_group_code, description, rate_basis_points, source_rate_values,
        accepted_source_rates, posting_blocked, mapping_version)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
     ON CONFLICT (tenant_key, vat_product_posting_group_code) DO UPDATE
       SET description = EXCLUDED.description, rate_basis_points = EXCLUDED.rate_basis_points,
           source_rate_values = EXCLUDED.source_rate_values,
           accepted_source_rates = EXCLUDED.accepted_source_rates,
           posting_blocked = EXCLUDED.posting_blocked, mapping_version = EXCLUDED.mapping_version
       WHERE ob_vat_product_posting_group.release_status = 'pruefung'
         AND (ob_vat_product_posting_group.description, ob_vat_product_posting_group.rate_basis_points,
              ob_vat_product_posting_group.source_rate_values, ob_vat_product_posting_group.accepted_source_rates,
              ob_vat_product_posting_group.posting_blocked)
           IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.rate_basis_points, EXCLUDED.source_rate_values,
              EXCLUDED.accepted_source_rates, EXCLUDED.posting_blocked)
     RETURNING (xmax = 0) AS inserted`,
    vatProductPostingGroupSeeds.map((group) => [
      tenantKey,
      group.code,
      group.description,
      group.rateBasisPoints,
      JSON.stringify(group.sourceRateValues),
      JSON.stringify(group.acceptedSourceRates),
      group.postingBlocked,
      mappingVersion
    ])
  );

  const vatPostingSetup = await upsert(
    client,
    `INSERT INTO openbeatz_ledger.ob_vat_posting_setup
       (tenant_key, vat_business_posting_group_code, vat_product_posting_group_code, vat_percent,
        vat_calculation_type, mapping_version)
     VALUES ($1, $2, $3, $4::numeric, $5, $6)
     ON CONFLICT (tenant_key, vat_business_posting_group_code, vat_product_posting_group_code) DO UPDATE
       SET vat_percent = EXCLUDED.vat_percent, vat_calculation_type = EXCLUDED.vat_calculation_type,
           mapping_version = EXCLUDED.mapping_version
       WHERE ob_vat_posting_setup.release_status = 'pruefung'
         AND (ob_vat_posting_setup.vat_percent, ob_vat_posting_setup.vat_calculation_type)
           IS DISTINCT FROM (EXCLUDED.vat_percent, EXCLUDED.vat_calculation_type)
     RETURNING (xmax = 0) AS inserted`,
    vatPostingSetupSeeds.map((setup) => [
      tenantKey,
      setup.vatBusinessPostingGroupCode,
      setup.vatProductPostingGroupCode,
      setup.vatPercent,
      setup.vatCalculationType,
      mappingVersion
    ])
  );

  const issueType = await upsert(
    client,
    `INSERT INTO openbeatz.ob_issue_type
       (tenant_key, issue_type_code, description, description_en, is_free_issue,
        default_business_posting_group_code, default_vat_business_posting_group_code, mapping_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tenant_key, issue_type_code) DO UPDATE
       SET description = EXCLUDED.description, description_en = EXCLUDED.description_en,
           is_free_issue = EXCLUDED.is_free_issue,
           default_business_posting_group_code = EXCLUDED.default_business_posting_group_code,
           default_vat_business_posting_group_code = EXCLUDED.default_vat_business_posting_group_code,
           mapping_version = EXCLUDED.mapping_version
       WHERE (ob_issue_type.description, ob_issue_type.description_en, ob_issue_type.is_free_issue,
              ob_issue_type.default_business_posting_group_code, ob_issue_type.default_vat_business_posting_group_code)
         IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.description_en, EXCLUDED.is_free_issue,
              EXCLUDED.default_business_posting_group_code, EXCLUDED.default_vat_business_posting_group_code)
     RETURNING (xmax = 0) AS inserted`,
    issueTypeSeeds.map((issue) => [
      tenantKey,
      issue.code,
      issue.description,
      issue.descriptionEn,
      issue.isFreeIssue,
      issue.defaultBusinessPostingGroupCode,
      issue.defaultVatBusinessPostingGroupCode,
      mappingVersion
    ])
  );

  const itemCategory = await upsert(
    client,
    `INSERT INTO openbeatz.ob_item_category
       (tenant_key, category_code, parent_category_row_id, level, description, default_item_kind,
        default_product_posting_group_code, default_vat_product_posting_group_code, default_base_unit_code,
        admission_relevant_default, revenue_class, odoo_category_path, requires_analytic, segmentable,
        mapping_version)
     SELECT $1, $2, parent.row_id, COALESCE(parent.level + 1, 1), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
     FROM (SELECT 1) AS one
     LEFT JOIN openbeatz.ob_item_category AS parent
       ON parent.tenant_key = $1 AND parent.category_code = $3
     WHERE $3::text IS NULL OR parent.row_id IS NOT NULL
     ON CONFLICT (tenant_key, category_code) DO UPDATE
       SET description = EXCLUDED.description, default_item_kind = EXCLUDED.default_item_kind,
           default_product_posting_group_code = EXCLUDED.default_product_posting_group_code,
           default_vat_product_posting_group_code = EXCLUDED.default_vat_product_posting_group_code,
           default_base_unit_code = EXCLUDED.default_base_unit_code,
           admission_relevant_default = EXCLUDED.admission_relevant_default,
           revenue_class = EXCLUDED.revenue_class, odoo_category_path = EXCLUDED.odoo_category_path,
           requires_analytic = EXCLUDED.requires_analytic, segmentable = EXCLUDED.segmentable,
           mapping_version = EXCLUDED.mapping_version
       WHERE (ob_item_category.description, ob_item_category.default_item_kind,
              ob_item_category.default_product_posting_group_code,
              ob_item_category.default_vat_product_posting_group_code, ob_item_category.default_base_unit_code,
              ob_item_category.admission_relevant_default, ob_item_category.revenue_class,
              ob_item_category.odoo_category_path, ob_item_category.requires_analytic, ob_item_category.segmentable)
         IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.default_item_kind,
              EXCLUDED.default_product_posting_group_code, EXCLUDED.default_vat_product_posting_group_code,
              EXCLUDED.default_base_unit_code, EXCLUDED.admission_relevant_default, EXCLUDED.revenue_class,
              EXCLUDED.odoo_category_path, EXCLUDED.requires_analytic, EXCLUDED.segmentable)
     RETURNING (xmax = 0) AS inserted`,
    itemCategorySeeds.map((category) => [
      tenantKey,
      category.code,
      category.parentCode,
      category.description,
      category.itemKind,
      category.productPostingGroupCode,
      category.vatProductPostingGroupCode,
      category.baseUnitCode,
      category.admissionRelevant,
      category.revenueClass,
      odooCategoryPath(category.code),
      category.requiresAnalytic,
      category.segmentable,
      mappingVersion
    ])
  );

  const itemAttribute = await upsert(
    client,
    `INSERT INTO openbeatz.ob_item_attribute (tenant_key, attribute_code, description, sort_order, mapping_version)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_key, attribute_code) DO UPDATE
       SET description = EXCLUDED.description, sort_order = EXCLUDED.sort_order,
           mapping_version = EXCLUDED.mapping_version
       WHERE (ob_item_attribute.description, ob_item_attribute.sort_order)
         IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.sort_order)
     RETURNING (xmax = 0) AS inserted`,
    itemAttributeSeeds.map((attribute, index) => [
      tenantKey,
      attribute.code,
      attribute.description,
      (index + 1) * 10,
      mappingVersion
    ])
  );

  const itemAttributeValue = await upsert(
    client,
    `INSERT INTO openbeatz.ob_item_attribute_value
       (tenant_key, attribute_code, value_code, description, sort_order, mapping_version)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (tenant_key, attribute_code, value_code) DO UPDATE
       SET description = EXCLUDED.description, sort_order = EXCLUDED.sort_order,
           mapping_version = EXCLUDED.mapping_version
       WHERE (ob_item_attribute_value.description, ob_item_attribute_value.sort_order)
         IS DISTINCT FROM (EXCLUDED.description, EXCLUDED.sort_order)
     RETURNING (xmax = 0) AS inserted`,
    itemAttributeSeeds.flatMap((attribute) =>
      attribute.values.map((value, index) => [
        tenantKey,
        attribute.code,
        value.code,
        value.description,
        (index + 1) * 10,
        mappingVersion
      ])
    )
  );

  return {
    unitOfMeasure,
    businessPostingGroup,
    vatBusinessPostingGroup,
    productPostingGroup,
    vatProductPostingGroup,
    vatPostingSetup,
    issueType,
    itemCategory,
    itemAttribute,
    itemAttributeValue
  };
};

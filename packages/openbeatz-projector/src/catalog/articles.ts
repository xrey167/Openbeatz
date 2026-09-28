/**
 * Canonical articles of the item catalog (article plan §4.1, §4.4–§4.7):
 * the 20 articles of the checked OB26 TicketPAY mapping and the system
 * articles for fees, vouchers, donations, deposits, tips, credit, discounts,
 * accreditation and technical rows. Codes, names and categories come from
 * the plan; nothing here is personal data.
 */

export type AttributeValues = Readonly<Record<string, string>>;

export interface ArticleDefinition {
  readonly code: string;
  readonly name: string;
  readonly category: string;
  /** Overrides the category default (e.g. accommodation under ERL-CMP-GLA). */
  readonly kind?: string;
  /** Required where the category leaves the VAT group to the item. */
  readonly vatGroup?: string;
  readonly productGroup?: string;
  readonly unit?: string;
  /** Attributes that form the variants, in code order. */
  readonly attributes: readonly string[];
  /** Variant code → attribute values; omitted: only STANDARD. */
  readonly variants?: Readonly<Record<string, AttributeValues>>;
  readonly systemItem?: boolean;
  readonly excludedFromCustomerKpi?: boolean;
  /** Edition-bound package (item kind `package`). */
  readonly editionCode?: string;
  readonly sourceOfTruth?: "ticketpay" | "get" | "manual";
}

/** Attributes introduced by the projector (the plan lists no attribute for these variant sets). */
export interface AttributeSeed {
  readonly code: string;
  readonly description: string;
  readonly values: readonly (readonly [string, string])[];
}

/**
 * Attribute values that come with the source data (reference-data.ts leaves
 * these lists open for stage 3) and three attributes for variant sets the
 * plan names without an attribute: LEISTUNG (provider service fees),
 * HERKUNFT (credit and gift origin) and AKTION (campaign discounts).
 */
export const ATTRIBUTE_EXTENSIONS: readonly AttributeSeed[] = [
  {
    code: "UNTERKUNFT",
    description: "Unterkunft",
    values: [
      ["LODGE", "Lodge"],
      ["LOTUS", "Lotus Belle"]
    ]
  },
  { code: "AUSSTATTUNG", description: "Ausstattung", values: [["OHNE", "Ohne Ausstattung"]] },
  {
    code: "ZELTTYP",
    description: "Zelttyp",
    values: [
      ["BASIC", "Basic"],
      ["SMALL", "Small"]
    ]
  },
  {
    code: "SCHLIESSFACHTYP",
    description: "Schließfachtyp",
    values: [
      ["LPB", "Large mit Powerbank"],
      ["SPB", "Small mit Powerbank"],
      ["V230", "Volt mit 230V-Adapter"],
      ["L230", "Large mit 230V-Adapter"],
      ["SUSB", "Small mit 2x USB und 230V-Adapter"]
    ]
  },
  {
    code: "TISCHART",
    description: "Tischart",
    values: [
      ["STEH", "Stehtisch"],
      ["TISCH", "Tisch"]
    ]
  },
  {
    code: "ZEITFENSTER",
    description: "Zeitfenster",
    values: [
      ["FR-NM", "Freitagnachmittag"],
      ["FR-AB", "Freitagabend"],
      ["SA-NM", "Samstagnachmittag"],
      ["SA-AB", "Samstagabend"],
      ["SO-NMAB", "Sonntagnachmittag und -abend"]
    ]
  },
  {
    code: "LEISTUNG",
    description: "Leistung",
    values: [
      ["DRUCK", "Druck"],
      ["VERSAND", "Versand"],
      ["UMPERS", "Umpersonalisierung"],
      ["RESALE", "Weiterverkauf"],
      ["VERPACKUNG", "Verpackung"]
    ]
  },
  {
    code: "HERKUNFT",
    description: "Herkunft",
    values: [
      ["ONLINE", "Online"],
      ["TICKET", "Ticket"],
      ["TICKET-ONLINE", "Ticket online"],
      ["VIP-TISCH", "VIP-Tisch"],
      ["KASSE", "Kasse"],
      ["EINLASS", "Einlass"],
      ["KORREKTUR", "Korrektur"]
    ]
  },
  {
    code: "AKTION",
    description: "Aktion",
    values: [
      ["RIESENRAD", "Riesenrad"],
      ["SAMSTAG", "Samstag"]
    ]
  }
];

const single = (attribute: string, codes: readonly string[]) =>
  Object.fromEntries(codes.map((code) => [code, { [attribute]: code }]));

const SERVICE_FEES = ["DRUCK", "VERSAND", "UMPERS", "RESALE", "VERPACKUNG"] as const;
const PAYMENT_METHODS = [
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
] as const;

/** OB26 TicketPAY articles (plan §4.1); variants come from the checked mapping file. */
export const OB26_ARTICLES: readonly ArticleDefinition[] = [
  { code: "AR-EIN-WE", name: "Wochenendticket", category: "ERL-EIN-WE", attributes: ["BEREICH"] },
  {
    code: "AR-EIN-2T",
    name: "Zwei-Tage-Ticket",
    category: "ERL-EIN-2T",
    attributes: ["BEREICH", "GUELTIGKEIT"]
  },
  {
    code: "AR-EIN-1T",
    name: "Tagesticket",
    category: "ERL-EIN-1T",
    attributes: ["BEREICH", "GUELTIGKEIT"]
  },
  { code: "AR-EIN-GST", name: "Backstage-Gastzugang", category: "ERL-EIN-GST", attributes: [] },
  { code: "AR-CMP-STP", name: "Campingpass", category: "ERL-CMP-STP", attributes: ["STELLPLATZ"] },
  {
    code: "AR-CMP-GLA",
    name: "Glamping-Unterkunft",
    category: "ERL-CMP-GLA",
    attributes: ["UNTERKUNFT", "KAPAZITAET"]
  },
  {
    code: "AR-CMP-ZLT",
    name: "Mietzelt Easy Tent",
    category: "ERL-CMP-MIE",
    attributes: ["KAPAZITAET", "AUSSTATTUNG"]
  },
  {
    code: "AR-CMP-AUS",
    name: "Campingausrüstung Miete",
    category: "ERL-CMP-MIE",
    attributes: ["AUSSTATTUNG"]
  },
  {
    code: "AR-CMP-ABH",
    name: "Abholservice Mietzelt",
    category: "ERL-CMP-MIE",
    attributes: ["ZELTTYP"]
  },
  {
    code: "AR-CMP-SAN",
    name: "Privattoilette Camping",
    category: "ERL-CMP-SAN",
    attributes: ["STELLPLATZ"]
  },
  { code: "AR-CMP-STR", name: "Battery Box Campingplatz", category: "ERL-CMP-STR", attributes: [] },
  {
    code: "AR-ZUS-SCH",
    name: "Schließfach",
    category: "ERL-ZUS-SCH",
    attributes: ["ORT", "SCHLIESSFACHTYP", "GUELTIGKEIT"]
  },
  { code: "AR-ZUS-HUB", name: "Hubschrauberrundflug", category: "ERL-ZUS-ERL", attributes: [] },
  {
    code: "AR-ZUS-RRF",
    name: "Riesenradflatrate",
    category: "ERL-ZUS-ERL",
    attributes: ["FAHRTART"]
  },
  { code: "AR-ZUS-TFS", name: "Tandemfallschirmsprung", category: "ERL-ZUS-ERL", attributes: [] },
  {
    code: "AR-UPG-TIC",
    name: "Ticket-Upgrade Differenzbetrag",
    category: "ERL-UPG-TIC",
    attributes: []
  },
  {
    code: "AR-UPG-VIP",
    name: "VIP-Tischreservierung",
    category: "ERL-UPG-VIP",
    attributes: ["TISCHART", "ZEITFENSTER"]
  },
  {
    code: "AR-GAS-BPO",
    name: "Bier-Vorbestellung",
    category: "ERL-GAS-VOR",
    vatGroup: "UST19",
    attributes: []
  },
  {
    code: "AR-GAS-BRK",
    name: "Breakfast Club Sonntag",
    category: "ERL-GAS-VOR",
    vatGroup: "UST19",
    attributes: []
  },
  {
    code: "AR-PAK-0001",
    name: "Paket Wochenende mit Regular Camping und Lotus Belle 2P (nur OB26)",
    category: "ERL-PAK-KOM",
    attributes: [],
    editionCode: "OB26"
  }
].map((article) => ({ ...article, sourceOfTruth: "ticketpay" as const }));

/** Components of AR-PAK-0001 (plan §4.1); the source's flat 19 % is not taken over. */
export const OB26_PACKAGE_COMPONENTS: readonly {
  readonly packageCode: string;
  readonly componentCode: string;
  readonly variantCode: string;
}[] = [
  { packageCode: "AR-PAK-0001", componentCode: "AR-EIN-WE", variantCode: "STD" },
  { packageCode: "AR-PAK-0001", componentCode: "AR-CMP-STP", variantCode: "REGULAR" },
  { packageCode: "AR-PAK-0001", componentCode: "AR-CMP-GLA", variantCode: "LOTUS-2P" }
];

const ORT_CODES: Readonly<Record<string, string>> = { INF: "INFIELD", CMP: "CAMPGROUND" };

/**
 * Attribute values of an OB26 variant code, per article (plan §4.1/§4.2):
 * e.g. AR-EIN-1T `VIP-SA` → BEREICH VIP, GUELTIGKEIT SA; AR-ZUS-SCH
 * `INF-LPB-FR` → ORT INFIELD, SCHLIESSFACHTYP LPB, GUELTIGKEIT FR. Returns
 * null for a code the article's attributes cannot express.
 */
export const decomposeVariant = (articleCode: string, code: string): AttributeValues | null => {
  if (code === "STANDARD") return {};
  const parts = code.split("-");
  switch (articleCode) {
    case "AR-EIN-WE":
      return { BEREICH: code };
    case "AR-EIN-2T":
    case "AR-EIN-1T":
      return parts.length === 2
        ? { BEREICH: parts[0] as string, GUELTIGKEIT: parts[1] as string }
        : null;
    case "AR-CMP-STP":
    case "AR-CMP-SAN":
      return { STELLPLATZ: code };
    case "AR-CMP-GLA":
      return parts.length === 2
        ? { UNTERKUNFT: parts[0] as string, KAPAZITAET: parts[1] as string }
        : null;
    case "AR-CMP-ZLT":
      return parts.length === 2
        ? {
            KAPAZITAET: parts[0] as string,
            AUSSTATTUNG: parts[1] === "MATRATZE" ? "LUFTMATRATZE" : (parts[1] as string)
          }
        : null;
    case "AR-CMP-AUS":
      return { AUSSTATTUNG: code };
    case "AR-CMP-ABH":
      return { ZELTTYP: code };
    case "AR-ZUS-SCH": {
      const ort = ORT_CODES[parts[0] ?? ""];
      return parts.length === 3 && ort !== undefined
        ? { ORT: ort, SCHLIESSFACHTYP: parts[1] as string, GUELTIGKEIT: parts[2] as string }
        : null;
    }
    case "AR-ZUS-RRF":
      return { FAHRTART: code };
    case "AR-UPG-VIP":
      return parts.length >= 3
        ? { TISCHART: parts[0] as string, ZEITFENSTER: parts.slice(1).join("-") }
        : null;
    default:
      return null;
  }
};

/** System articles (plan §4.4–§4.7); all `review` until the accounting releases their matrices. */
export const SYSTEM_ARTICLES: readonly ArticleDefinition[] = [
  // Customer fees (GEB-KUN, VAT follows the main line).
  { code: "AR-GEB-KUN-VVK", name: "Vorverkaufsgebühr", category: "GEB-KUN-VVK", attributes: [] },
  { code: "AR-GEB-KUN-DRU", name: "Druckgebühr", category: "GEB-KUN-DRU", attributes: [] },
  {
    code: "AR-GEB-KUN-VER",
    name: "Versandkosten",
    category: "GEB-KUN-VER",
    attributes: ["VERSANDZONE"],
    variants: single("VERSANDZONE", ["DE", "EU", "NICHT-EU"])
  },
  {
    code: "AR-GEB-KUN-UMP",
    name: "Umpersonalisierungsgebühr",
    category: "GEB-KUN-UMP",
    attributes: []
  },
  { code: "AR-GEB-KUN-WVK", name: "Weiterverkaufsgebühr", category: "GEB-KUN-WVK", attributes: [] },
  { code: "AR-GEB-KUN-GES", name: "Geschenkverpackung", category: "GEB-KUN-GES", attributes: [] },
  { code: "AR-GEB-KUN-VOR", name: "Gebühr vor Ort", category: "GEB-KUN-VOR", attributes: [] },
  // Provider fees (GEB-ANB, expense).
  {
    code: "AR-GEB-ANB-TIC",
    name: "Ticketgebühr Anbieter",
    category: "GEB-ANB-TIC",
    attributes: []
  },
  {
    code: "AR-GEB-ANB-BUC",
    name: "Buchungsgebühr Anbieter",
    category: "GEB-ANB-BUC",
    attributes: []
  },
  {
    code: "AR-GEB-ANB-ZAH",
    name: "Zahlungsabwicklung",
    category: "GEB-ANB-ZAH",
    attributes: ["ZAHLART"],
    variants: single("ZAHLART", PAYMENT_METHODS)
  },
  {
    code: "AR-GEB-ANB-SER",
    name: "Servicegebühr Anbieter",
    category: "GEB-ANB-SER",
    attributes: ["LEISTUNG"],
    variants: single("LEISTUNG", SERVICE_FEES)
  },
  {
    code: "AR-GEB-ANB-RUE",
    name: "Rücküberweisungsgebühr",
    category: "GEB-ANB-RUE",
    attributes: ["ZAHLART"],
    variants: single("ZAHLART", PAYMENT_METHODS)
  },
  { code: "AR-GEB-ANB-GSC", name: "Gutscheingebühr", category: "GEB-ANB-GSC", attributes: [] },
  {
    code: "AR-GEB-ANB-BAR",
    name: "Barrierefreiheitsgebühr",
    category: "GEB-ANB-BAR",
    attributes: []
  },
  // Vouchers and donations (plan §4.5).
  { code: "AR-DUR-GSC", name: "Wertgutschein TicketPAY", category: "DUR-GSC", attributes: [] },
  { code: "AR-DUR-GSG", name: "Wertgutschein GET", category: "DUR-GSC", attributes: [] },
  { code: "AR-DUR-SPE", name: "Spende", category: "DUR-SPE", attributes: [] },
  // GET system positions (plan §4.6).
  {
    code: "AR-DUR-PFW",
    name: "Warenpfand",
    category: "DUR-PFW-MEH",
    attributes: ["PFANDART"],
    variants: single("PFANDART", ["BECHER", "KRUG", "FLASCHE", "SHOT", "PET"])
  },
  {
    code: "AR-DUR-KAU",
    name: "Kaution Leihgegenstand",
    category: "DUR-KAU-LEI",
    attributes: ["PFANDART"],
    variants: single("PFANDART", [
      "BALL",
      "SCHLUESSEL",
      "CONTROLLER",
      "NIUWAY-05",
      "NIUWAY-15",
      "NIUWAY-50"
    ])
  },
  {
    code: "AR-DUR-KMI",
    name: "Kaution Mietausrüstung",
    category: "DUR-KAU-CMP",
    attributes: ["PFANDART"],
    variants: single("PFANDART", ["MATTE", "ZELT", "ZUBEHOER"])
  },
  {
    code: "AR-DUR-TRI",
    name: "Trinkgeld",
    category: "DUR-TRI",
    attributes: ["TRINKGELDART"],
    variants: single("TRINKGELDART", ["CUSTOM", "P05", "P10", "P15"])
  },
  {
    code: "AR-DUR-AUF",
    name: "Guthabenaufladung",
    category: "DUR-GUT-AUF",
    attributes: ["BETRAG"],
    variants: single("BETRAG", ["10", "20", "30", "50", "70", "80", "100", "FREI"])
  },
  { code: "AR-DUR-KOR", name: "Guthabenkorrektur", category: "DUR-GUT-KOR", attributes: [] },
  { code: "AR-DUR-AUS", name: "Guthabenauszahlung", category: "DUR-GUT-AUS", attributes: [] },
  {
    code: "AR-DUR-WAK",
    name: "Vorab-Guthaben",
    category: "DUR-GUT-WAK",
    attributes: ["HERKUNFT"],
    variants: single("HERKUNFT", ["ONLINE", "TICKET", "TICKET-ONLINE", "VIP-TISCH"])
  },
  {
    code: "AR-MIN-FGU",
    name: "Freiguthaben",
    category: "MIN-FGU-KAS",
    attributes: ["HERKUNFT"],
    variants: single("HERKUNFT", ["KASSE", "EINLASS", "KORREKTUR"])
  },
  {
    code: "AR-MIN-FOO",
    name: "Foodmarke",
    category: "MIN-RAB-FOO",
    vatGroup: "UST07",
    attributes: []
  },
  {
    code: "AR-MIN-AKT",
    name: "Aktionsrabatt",
    category: "MIN-RAB-AKT",
    vatGroup: "UST19",
    attributes: ["AKTION"],
    variants: single("AKTION", ["RIESENRAD", "SAMSTAG"])
  },
  // Technical row without quantity and value: not taxable.
  {
    code: "AR-TEC-PFR",
    name: "Kopfzeile Pfandrückgabe",
    category: "TEC-PFR",
    vatGroup: "UST00-NS",
    attributes: []
  },
  // Accreditation and on-site entitlements (plan §4.6, §4.7).
  {
    code: "AR-EIN-AKK",
    name: "Akkreditierung",
    category: "ERL-EIN-AKK",
    attributes: ["PERSONENGRUPPE"],
    variants: single("PERSONENGRUPPE", ["CREW", "CREW-AAA", "KUENSTLER", "INFLUENCER", "BETRIEB"]),
    excludedFromCustomerKpi: true
  },
  {
    code: "AR-EIN-BER",
    name: "Zutrittsberechtigung vor Ort",
    category: "ERL-EIN-BER",
    attributes: []
  }
].map((article) => ({ ...article, systemItem: true, sourceOfTruth: "manual" as const }));

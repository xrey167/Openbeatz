import { normalizeN1 } from "./normalize.js";

/**
 * Name rules of the article plan (§5.4, §4.7). They only ever propose: a hit
 * becomes a review entry (50037) with the proposed article, variant and issue
 * type; nothing is linked automatically.
 */

export interface NameProposal {
  readonly rule: string;
  readonly item: string;
  readonly variant: string;
  readonly issueType: string;
  /** Bezugsweg (`addon`, `pickup`) as the reference qualifier. */
  readonly qualifier: string | null;
  readonly priceStage: { readonly no: number; readonly count: number } | "TK" | null;
}

const DAYS: Readonly<Record<string, string>> = {
  Thursday: "DO",
  Donnerstag: "DO",
  Friday: "FR",
  Freitag: "FR",
  Saturday: "SA",
  Samstag: "SA",
  Sunday: "SO",
  Sonntag: "SO"
};

const FREE_ISSUE: Readonly<Record<string, string>> = {
  Free: "FREI",
  Kostenlos: "FREI",
  Gewinnspiel: "GEWINNSPIEL",
  Handicapped: "BARRIEREFREI"
};

const STAGE = String.raw`(?: \((?:Preisstufe (?<n>\d+)/(?<m>\d+)|(?<tk>Tageskasse))\))?`;

const stageOf = (groups: Record<string, string | undefined>): NameProposal["priceStage"] => {
  if (groups.tk !== undefined) return "TK";
  if (groups.n !== undefined && groups.m !== undefined)
    return { no: Number(groups.n), count: Number(groups.m) };
  return null;
};

const LOCKER_TYPES: Readonly<Record<string, string>> = {
  "Large|Powerbank": "LPB",
  "Small|Powerbank": "SPB",
  "Volt|230V Adapter": "V230",
  "Large|230V Adapter": "L230",
  "Small|2x USB + 230V Adapter": "SUSB"
};

const EXACT_NAMES: Readonly<Record<string, readonly [string, string]>> = {
  Hubschrauberrundflug: ["AR-ZUS-HUB", "STANDARD"],
  Riesenradflatrate: ["AR-ZUS-RRF", "FLATRATE"],
  Tandemfallschirmsprung: ["AR-ZUS-TFS", "STANDARD"],
  "Tandemfallschirmsprung (Saturday & Sunday)": ["AR-ZUS-TFS", "STANDARD"],
  "Ticket Upgrade": ["AR-UPG-TIC", "STANDARD"],
  "Beer Pre Order": ["AR-GAS-BPO", "STANDARD"],
  "Battery Box (Campground)": ["AR-CMP-STR", "STANDARD"],
  "Private Dixi Car Camping": ["AR-CMP-SAN", "CAR"],
  "Private Dixi Regular Camping": ["AR-CMP-SAN", "REGULAR"],
  "Backstage Guest": ["AR-EIN-GST", "STANDARD"]
};

type Matcher = (name: string) => Omit<NameProposal, "issueType"> | null;

const matchers: readonly Matcher[] = [
  (name) => {
    const hit = new RegExp(`^(?<vip>VIP )?Weekend Ticket${STAGE}$`).exec(name);
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-EIN-WE",
      item: "AR-EIN-WE",
      variant: hit.groups.vip === undefined ? "STD" : "VIP",
      qualifier: null,
      priceStage: stageOf(hit.groups)
    };
  },
  (name) => {
    const hit = new RegExp(`^(?<vip>VIP )?Two Days Ticket (?<pair>Fr\\+Sa|Sa\\+So)${STAGE}$`).exec(
      name
    );
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-EIN-2T",
      item: "AR-EIN-2T",
      variant: `${hit.groups.vip === undefined ? "STD" : "VIP"}-${hit.groups.pair === "Fr+Sa" ? "FRSA" : "SASO"}`,
      qualifier: null,
      priceStage: stageOf(hit.groups)
    };
  },
  (name) => {
    const hit = new RegExp(
      `^(?<vip>VIP )?Dayticket (?<day>Thursday|Friday|Saturday|Sunday)${STAGE}$`
    ).exec(name);
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-EIN-1T",
      item: "AR-EIN-1T",
      variant: `${hit.groups.vip === undefined ? "STD" : "VIP"}-${DAYS[hit.groups.day ?? ""] ?? ""}`,
      qualifier: null,
      priceStage: stageOf(hit.groups)
    };
  },
  (name) => {
    const hit = new RegExp(
      `^(?<art>Car Camping|Green Camping Pass|Regular Camping Pass|Camping Pass)${STAGE}$`
    ).exec(name);
    if (hit?.groups === undefined) return null;
    const art = hit.groups.art ?? "";
    return {
      rule: "TP-CMP-STP",
      item: "AR-CMP-STP",
      variant: art.startsWith("Car")
        ? "CAR"
        : art.startsWith("Green")
          ? "GREEN"
          : art.startsWith("Regular")
            ? "REGULAR"
            : "OHNE-BEREICH",
      qualifier: null,
      priceStage: stageOf(hit.groups)
    };
  },
  (name) => {
    const hit = /^(?<typ>Lodge|Lotus Belle) (?<p>\d)P$/.exec(name);
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-CMP-GLA",
      item: "AR-CMP-GLA",
      variant: `${hit.groups.typ === "Lodge" ? "LODGE" : "LOTUS"}-${hit.groups.p}P`,
      qualifier: null,
      priceStage: null
    };
  },
  (name) => {
    const hit = /^Easy Tent (?<p>\d)P(?<m> \+ \d Luftmatratzen)?$/.exec(name);
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-CMP-ZLT",
      item: "AR-CMP-ZLT",
      variant: `${hit.groups.p}P-${hit.groups.m === undefined ? "OHNE" : "MATRATZE"}`,
      qualifier: null,
      priceStage: null
    };
  },
  (name) => {
    const hit = /Pick Up Easy Tent (?<t>Basic|small)$/.exec(name);
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-CMP-ABH",
      item: "AR-CMP-ABH",
      variant: hit.groups.t === "Basic" ? "BASIC" : "SMALL",
      qualifier: "pickup",
      priceStage: null
    };
  },
  (name) => {
    const hit =
      /^(?<weg>Add on|Basic Camping Upgrade): (?:Easy |Zzz )?(?<a>Chair|Pavillon|Sleepingbag|Table|Luftmatratze)$/.exec(
        name
      );
    if (hit?.groups === undefined) return null;
    return {
      rule: "TP-CMP-AUS",
      item: "AR-CMP-AUS",
      variant: (hit.groups.a ?? "").toUpperCase(),
      qualifier: hit.groups.weg === "Add on" ? "addon" : "pickup",
      priceStage: null
    };
  },
  (name) => {
    const hit =
      /^Locker (?<size>Large|Small|Volt) \+ (?<extra>.+?)(?: - (?<day>Friday|Saturday|Sunday))? \((?<ort>Infield|Campground)\)$/.exec(
        name
      );
    if (hit?.groups === undefined) return null;
    const type = LOCKER_TYPES[`${hit.groups.size}|${hit.groups.extra}`];
    if (type === undefined) return null;
    return {
      rule: "TP-ZUS-SCH",
      item: "AR-ZUS-SCH",
      variant: `${hit.groups.ort === "Infield" ? "INF" : "CMP"}-${type}-${hit.groups.day === undefined ? "WE" : (DAYS[hit.groups.day] ?? "")}`,
      qualifier: null,
      priceStage: null
    };
  },
  (name) => {
    const hit =
      /^VIP (?<art>Stehtisch|Tisch) (?<day>Freitag|Samstag|Sonntag)(?<f>nachmittag\/-abend|nachmittag|abend)$/.exec(
        name
      );
    if (hit?.groups === undefined) return null;
    const window = hit.groups.f === "nachmittag" ? "NM" : hit.groups.f === "abend" ? "AB" : "NMAB";
    return {
      rule: "TP-UPG-VIP",
      item: "AR-UPG-VIP",
      variant: `${hit.groups.art === "Stehtisch" ? "STEH" : "TISCH"}-${DAYS[hit.groups.day ?? ""] ?? ""}-${window}`,
      qualifier: null,
      priceStage: null
    };
  },
  (name) => {
    const exact = EXACT_NAMES[name];
    if (exact !== undefined)
      return {
        rule: "TP-EINZEL",
        item: exact[0],
        variant: exact[1],
        qualifier: null,
        priceStage: null
      };
    if (name.startsWith("Breakfast Club"))
      return {
        rule: "TP-EINZEL",
        item: "AR-GAS-BRK",
        variant: "STANDARD",
        qualifier: null,
        priceStage: null
      };
    return null;
  }
];

/**
 * Proposal for a TicketPAY product name (after N1). Free issues ("(Free)",
 * "(Gewinnspiel)", "(Handicapped)", "(Kostenlos)") set the issue type;
 * "Backstage Guest" as a free ticket is a guest-list issue.
 */
export const proposeTicketpayProduct = (
  rawName: string,
  productType: string | null
): NameProposal | null => {
  if (productType === "EventPackage") return null;
  const name = normalizeN1(rawName);
  const free = /^(?<base>.+) \((?<a>Free|Gewinnspiel|Handicapped|Kostenlos)\)$/.exec(name);
  const base = free?.groups?.base ?? name;
  for (const matcher of matchers) {
    const hit = matcher(base);
    if (hit === null) continue;
    const issueType =
      free?.groups === undefined
        ? "VERKAUF"
        : hit.item === "AR-EIN-GST"
          ? "GAESTELISTE"
          : (FREE_ISSUE[free.groups.a ?? ""] ?? "FREI");
    return { ...hit, rule: free === null ? hit.rule : "TP-FREI", issueType };
  }
  return null;
};

export interface TicketTypeProposal {
  /** Masked, normalized type name used as `reference_no` (plan §4.7). */
  readonly key: string;
  readonly item: string | null;
  readonly variant: string | null;
  readonly excluded: boolean;
}

/** Accreditation and staff type names of hand-made GET tickets (plan §4.7). */
const TICKET_TYPE_NAMES: readonly [RegExp, string, string | null, string | null][] = [
  [/^crew standard$/i, "Crew Standard", "AR-EIN-AKK", "CREW"],
  [/^crew mit (backstage|aaa)/i, "Crew mit Backstage", "AR-EIN-AKK", "CREW-AAA"],
  [/^artist$/i, "Artist", "AR-EIN-AKK", "KUENSTLER"],
  [/^influencer$/i, "Influencer", "AR-EIN-AKK", "INFLUENCER"],
  [/^influencerferry$/i, "InfluencerFerry", "AR-EIN-AKK", "INFLUENCER"],
  [/^influencercreatorcamp$/i, "influencerCreatorCamp", "AR-EIN-AKK", "INFLUENCER"],
  [/^producely$/i, "Producely", "AR-EIN-AKK", "BETRIEB"],
  [/^global worker$/i, "Global Worker", "AR-EIN-AKK", "BETRIEB"],
  [/^backstage guest$/i, "Backstage Guest", "AR-EIN-GST", "STANDARD"],
  [/^vip upgrade$/i, "VIP Upgrade", null, null],
  [/^weekendandcamping$/i, "WeekendAndCamping", null, null]
];

/**
 * Proposal for the type name of a GET ticket without TicketPAY origin. Names
 * outside the known list can be account or holder names: they are never
 * stored, only as the masked keys `[Konto] Manager` (manager accounts) or
 * `[Typname maskiert]` (also when the store keeps only the name's HMAC).
 * `0 Test Ticket` is excluded, an empty name ignored.
 */
export const proposeGetTicketType = (rawName: string | null): TicketTypeProposal | null => {
  // Stores from ticketpay/get-store 0008 on keep hand-made type names only as HMAC.
  if (rawName === null)
    return { key: "[Typname maskiert]", item: null, variant: null, excluded: false };
  const name = normalizeN1(rawName);
  if (name === "") return null;
  if (/^0 test ticket$/i.test(name))
    return { key: "0 Test Ticket", item: null, variant: null, excluded: true };
  for (const [pattern, key, item, variant] of TICKET_TYPE_NAMES)
    if (pattern.test(name)) return { key, item, variant, excluded: false };
  if (/\bmanager$/i.test(name))
    return { key: "[Konto] Manager", item: "AR-EIN-AKK", variant: "BETRIEB", excluded: false };
  return { key: "[Typname maskiert]", item: null, variant: null, excluded: false };
};

import { domainToASCII } from "node:url";

import { parsePhoneNumberFromString } from "libphonenumber-js/max";

/**
 * Normalizers of the identity-resolution spec (§2), version 1. Every function
 * is pure and returns `null` for a missing value; a `null` never becomes a key
 * component, it only sets a quality flag. The version is part of every key
 * domain, so a change here must bump it.
 */
export const NORMALIZER_VERSION = 1;

export type QualityFlag =
  | "email_invalid"
  | "email_role"
  | "email_is_buyers"
  | "dob_suspect"
  | "dob_sentinel"
  | "dob_implausible"
  | "dob_unparsed"
  | "phone_invalid"
  | "name_placeholder"
  | "organization"
  | "personalized"
  | "get_drift"
  | "chip_transfer_suspect";

export const QUALITY_FLAGS: readonly QualityFlag[] = [
  "email_invalid",
  "email_role",
  "email_is_buyers",
  "dob_suspect",
  "dob_sentinel",
  "dob_implausible",
  "dob_unparsed",
  "phone_invalid",
  "name_placeholder",
  "organization",
  "personalized",
  "get_drift",
  "chip_transfer_suspect"
];

// ─── 2.1 text ────────────────────────────────────────────────────────────────

const TEXT_PLACEHOLDERS = new Set([
  "",
  "-",
  ".",
  "x",
  "xx",
  "xxx",
  "n/a",
  "na",
  "null",
  "none",
  "keine",
  "unbekannt",
  "test",
  "asdf"
]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F\u200B-\u200D\u2060\uFEFF]/g;

export const normText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const cleaned = value
    .normalize("NFKC")
    .replace(CONTROL_CHARACTERS, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("de-DE");
  return TEXT_PLACEHOLDERS.has(cleaned) ? null : cleaned;
};

// ─── 2.2 German folding ──────────────────────────────────────────────────────

const SPECIAL_LETTERS: Readonly<Record<string, string>> = {
  ł: "l",
  đ: "d",
  ø: "o",
  æ: "ae",
  œ: "oe",
  þ: "th",
  Ł: "l",
  Đ: "d",
  Ø: "o",
  Æ: "ae",
  Œ: "oe",
  Þ: "th"
};

export const foldGerman = (value: string): string =>
  value
    .normalize("NFC")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/[ßẞ]/g, "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[łđøæœþŁĐØÆŒÞ]/g, (letter) => SPECIAL_LETTERS[letter] ?? letter);

// ─── 2.3 names ───────────────────────────────────────────────────────────────

const TITLE_TOKENS = new Set([
  "herr",
  "frau",
  "hr",
  "fr",
  "dr",
  "prof",
  "dipl",
  "ing",
  "dipl.-ing",
  "med",
  "mag",
  "mr",
  "mrs",
  "ms"
]);
const FAMILY_PARTICLES = new Set([
  "von",
  "van",
  "de",
  "der",
  "den",
  "zu",
  "zur",
  "vom",
  "di",
  "da",
  "le",
  "la"
]);
const PLACEHOLDER_NAMES = new Set(["max mustermann", "erika mustermann"]);

export interface NormalizedName {
  readonly givenStrict: string;
  readonly givenPrimary: string;
  readonly familyStrict: string;
  readonly familyCore: string;
  /** Kölner Phonetik of `familyCore`; review keys only. */
  readonly familyPhonetic: string;
}

export interface NameResult {
  readonly name: NormalizedName | null;
  readonly flags: readonly QualityFlag[];
}

const withoutTitles = (value: string): string =>
  value
    .split(" ")
    .filter((token) => !TITLE_TOKENS.has(token) && !TITLE_TOKENS.has(token.replace(/\.$/, "")))
    .join(" ");

const nameTokens = (value: string): string[] =>
  foldGerman(withoutTitles(value))
    .replace(/[-‐‑–—'’`´.]/g, " ")
    .replace(/[^a-z ]/g, "")
    .split(" ")
    .filter((token) => token.length > 0);

/** Name keys exist only if both parts are present and not a placeholder. */
export const normName = (given: unknown, family: unknown): NameResult => {
  const givenText = normText(given);
  const familyText = normText(family);
  if (givenText === null || familyText === null) return { name: null, flags: [] };
  const givenTokens = nameTokens(givenText);
  const familyTokens = nameTokens(familyText);
  if (givenTokens.length === 0 || familyTokens.length === 0) return { name: null, flags: [] };
  const givenStrict = givenTokens.join(" ");
  const givenPrimary = givenTokens[0] as string;
  const familyStrict = familyTokens.join(" ");
  const coreTokens = familyTokens.filter((token) => !FAMILY_PARTICLES.has(token));
  const familyCore = (coreTokens.length > 0 ? coreTokens : familyTokens).join(" ");
  if (
    PLACEHOLDER_NAMES.has(`${givenStrict} ${familyStrict}`) ||
    familyStrict.length < 2 ||
    givenPrimary === familyStrict
  )
    return { name: null, flags: ["name_placeholder"] };
  return {
    name: {
      givenStrict,
      givenPrimary,
      familyStrict,
      familyCore,
      familyPhonetic: koelnerPhonetik(familyCore)
    },
    flags: []
  };
};

/** Kölner Phonetik (Postel 1969) on an already folded `[a-z ]` string. */
export const koelnerPhonetik = (value: string): string => {
  const letters = value.replace(/[^a-z]/g, "");
  const codes: string[] = [];
  for (let index = 0; index < letters.length; index += 1) {
    const letter = letters[index] as string;
    const previous = index > 0 ? letters[index - 1] : undefined;
    const next = letters[index + 1];
    let code: string;
    switch (letter) {
      case "a":
      case "e":
      case "i":
      case "j":
      case "o":
      case "u":
      case "y":
        code = "0";
        break;
      case "h":
        code = "";
        break;
      case "b":
        code = "1";
        break;
      case "p":
        code = next === "h" ? "3" : "1";
        break;
      case "d":
      case "t":
        code = next !== undefined && "csz".includes(next) ? "8" : "2";
        break;
      case "f":
      case "v":
      case "w":
        code = "3";
        break;
      case "g":
      case "k":
      case "q":
        code = "4";
        break;
      case "c":
        if (index === 0) code = next !== undefined && "ahkloqrux".includes(next) ? "4" : "8";
        else
          code =
            previous !== undefined &&
            "sz".includes(previous) === false &&
            next !== undefined &&
            "ahkoqux".includes(next)
              ? "4"
              : "8";
        break;
      case "x":
        code = previous !== undefined && "ckq".includes(previous) ? "8" : "48";
        break;
      case "l":
        code = "5";
        break;
      case "m":
      case "n":
        code = "6";
        break;
      case "r":
        code = "7";
        break;
      case "s":
      case "z":
        code = "8";
        break;
      default:
        code = "";
    }
    codes.push(code);
  }
  let collapsed = "";
  for (const code of codes.join("")) {
    if (collapsed.endsWith(code)) continue;
    collapsed += code;
  }
  if (collapsed.length === 0) return "";
  return collapsed[0] + collapsed.slice(1).replace(/0/g, "");
};

// ─── 2.4 e-mail ──────────────────────────────────────────────────────────────

const ROLE_LOCAL_PARTS = new Set([
  "info",
  "kontakt",
  "office",
  "mail",
  "tickets",
  "ticket",
  "buchhaltung",
  "noreply",
  "no-reply",
  "admin",
  "service"
]);
const DOMAIN_ALIASES: Readonly<Record<string, string>> = {
  "googlemail.com": "gmail.com",
  "me.com": "icloud.com",
  "mac.com": "icloud.com"
};
/** Common typing errors; they only produce the review key `person-email-typo:v1`. */
export const DEFAULT_TYPO_DOMAINS: Readonly<Record<string, string>> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmail.de": "gmail.com",
  "gmail.co": "gmail.com",
  "gmx.dee": "gmx.de",
  "gmx.dr": "gmx.de",
  "web.dd": "web.de",
  "wed.de": "web.de",
  "weg.de": "web.de",
  "t-onlien.de": "t-online.de",
  "t-onine.de": "t-online.de",
  "hotmial.com": "hotmail.com",
  "outlok.com": "outlook.com",
  "icoud.com": "icloud.com"
};

export interface EmailOptions {
  /** Organizer domains; their addresses never identify a person. */
  readonly festivalDomains?: readonly string[];
  readonly disposableDomains?: readonly string[];
  readonly typoDomains?: Readonly<Record<string, string>>;
}

export interface NormalizedEmail {
  readonly exact: string;
  readonly canonical: string;
  /** Canonical form of the corrected address when the domain is a known typo. */
  readonly typoCorrected: string | null;
}

export interface EmailResult {
  readonly email: NormalizedEmail | null;
  readonly flags: readonly QualityFlag[];
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/;

const canonicalLocal = (local: string, domain: string): string => {
  if (domain === "gmail.com") return local.replace(/\+.*$/, "").replace(/\./g, "");
  if (
    /^(outlook|hotmail|live|protonmail)\.[a-z.]+$/.test(domain) ||
    ["icloud.com", "posteo.de", "mailbox.org", "proton.me"].includes(domain)
  )
    return local.replace(/\+.*$/, "");
  return local;
};

export const normEmail = (value: unknown, options: EmailOptions = {}): EmailResult => {
  let text = normText(value);
  if (text === null) return { email: null, flags: [] };
  text = text
    .replace(/^mailto:/, "")
    .replace(/^[<"']+/, "")
    .replace(/[>"'.,;]+$/, "");
  const first = text.split(/[;, ]/)[0] ?? "";
  if (!EMAIL_PATTERN.test(first)) return { email: null, flags: ["email_invalid"] };
  const at = first.lastIndexOf("@");
  const local = first.slice(0, at);
  const rawDomain = first.slice(at + 1);
  if (rawDomain.includes("..") || local.length === 0)
    return { email: null, flags: ["email_invalid"] };
  const asciiDomain = domainToASCII(rawDomain);
  if (asciiDomain === "") return { email: null, flags: ["email_invalid"] };
  const exact = `${local}@${asciiDomain}`;
  const domain = DOMAIN_ALIASES[asciiDomain] ?? asciiDomain;
  const canonical = `${canonicalLocal(local, domain)}@${domain}`;
  const typoDomains = options.typoDomains ?? DEFAULT_TYPO_DOMAINS;
  const corrected = typoDomains[domain];
  const typoCorrected =
    corrected === undefined ? null : `${canonicalLocal(local, corrected)}@${corrected}`;
  const role =
    ROLE_LOCAL_PARTS.has(local) ||
    (options.festivalDomains ?? []).includes(domain) ||
    (options.disposableDomains ?? []).includes(domain);
  return { email: { exact, canonical, typoCorrected }, flags: role ? ["email_role"] : [] };
};

// ─── 2.5 birth date ──────────────────────────────────────────────────────────

export const FIXED_DOB_SENTINELS: ReadonlySet<string> = new Set([
  "1900-01-01",
  "1901-01-01",
  "1970-01-01",
  "1980-01-01",
  "1990-01-01",
  "2000-01-01"
]);

export interface DobOptions {
  /** Event start (`YYYY-MM-DD` or ISO); the age must lie between 14 and 99 there. */
  readonly eventStartDate?: string | null;
  /** Import date of the run; a DOB equal to it is a sentinel. */
  readonly importDate?: string;
  /** TicketPAY ticket `age`; a mismatch of more than one year marks the DOB suspect. */
  readonly ticketAge?: number | null;
}

export interface DobResult {
  readonly dob: string | null;
  readonly flags: readonly QualityFlag[];
}

const berlinDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

const calendarDate = (year: number, month: number, day: number): string | null => {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/** Parses one of the accepted birth-date formats to `YYYY-MM-DD`; two-digit years are refused. */
export const parseDob = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "") return null;
  let match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  if (match !== null) {
    return calendarDate(Number(match[3]), Number(match[2]), Number(match[1])) ?? "unparsed";
  }
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match !== null)
    return calendarDate(Number(match[1]), Number(match[2]), Number(match[3])) ?? "unparsed";
  match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
      text
    );
  if (match !== null) {
    const date = calendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (date === null) return "unparsed";
    // Without an offset the value is local: take the date as written.
    if (match[7] === undefined) return date;
    const instant = new Date(text);
    if (Number.isNaN(instant.getTime())) return "unparsed";
    return berlinDate.format(instant);
  }
  return "unparsed";
};

const ageAt = (dob: string, reference: string): number => {
  const [birthYear, birthMonth, birthDay] = dob.split("-").map(Number) as [number, number, number];
  const [year, month, day] = reference.slice(0, 10).split("-").map(Number) as [
    number,
    number,
    number
  ];
  let age = year - birthYear;
  if (month < birthMonth || (month === birthMonth && day < birthDay)) age -= 1;
  return age;
};

export const normDob = (value: unknown, options: DobOptions = {}): DobResult => {
  const parsed = parseDob(value);
  if (parsed === null) return { dob: null, flags: [] };
  if (parsed === "unparsed") return { dob: null, flags: ["dob_unparsed"] };
  const eventDate = options.eventStartDate?.slice(0, 10) ?? null;
  if (
    FIXED_DOB_SENTINELS.has(parsed) ||
    parsed === eventDate ||
    (options.importDate !== undefined && parsed === options.importDate.slice(0, 10))
  )
    return { dob: null, flags: ["dob_sentinel"] };
  const reference = eventDate ?? options.importDate?.slice(0, 10) ?? null;
  if (reference !== null) {
    const age = ageAt(parsed, reference);
    if (age < 14 || age > 99) return { dob: null, flags: ["dob_implausible"] };
    if (
      typeof options.ticketAge === "number" &&
      Number.isFinite(options.ticketAge) &&
      Math.abs(age - options.ticketAge) > 1
    )
      return { dob: null, flags: ["dob_suspect"] };
  }
  return { dob: parsed, flags: [] };
};

// ─── 2.6 phone ───────────────────────────────────────────────────────────────

export type PhoneType = "mobile" | "fixed_line" | "other";

export interface NormalizedPhone {
  readonly e164: string;
  readonly type: PhoneType;
}

export interface PhoneResult {
  readonly phone: NormalizedPhone | null;
  readonly flags: readonly QualityFlag[];
}

export interface PhoneOptions {
  /** Hotline and organizer numbers in E.164; they never identify a person. */
  readonly hotlines?: readonly string[];
}

const isPlaceholderNumber = (national: string): boolean =>
  national.length < 6 ||
  /^(\d)\1+$/.test(national) ||
  national.includes("123456789") ||
  "01234567890".includes(national);

export const normPhone = (
  value: unknown,
  countryIso2: string | null = null,
  options: PhoneOptions = {}
): PhoneResult => {
  if (typeof value !== "string" && typeof value !== "number") return { phone: null, flags: [] };
  let digits = String(value).replace(/[^0-9+]/g, "");
  if (digits.replace(/\+/g, "") === "") return { phone: null, flags: [] };
  digits = digits.replace(/(?!^)\+/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  // `+49(0)171…` and `+490171…` carry the national trunk prefix.
  digits = digits.replace(/^\+490/, "+49");
  if (!digits.startsWith("+") && !digits.startsWith("0") && /^49\d{10,11}$/.test(digits))
    digits = `+${digits}`;
  const region = (countryIso2 ?? "DE").toUpperCase();
  const parsed = parsePhoneNumberFromString(
    digits,
    digits.startsWith("+")
      ? undefined
      : (region as Parameters<typeof parsePhoneNumberFromString>[1])
  );
  if (parsed === undefined || !parsed.isValid()) return { phone: null, flags: ["phone_invalid"] };
  const e164 = parsed.number;
  if (isPlaceholderNumber(String(parsed.nationalNumber)) || (options.hotlines ?? []).includes(e164))
    return { phone: null, flags: [] };
  const numberType = parsed.getType();
  const type: PhoneType =
    numberType === "MOBILE" ? "mobile" : numberType === "FIXED_LINE" ? "fixed_line" : "other";
  return { phone: { e164, type }, flags: [] };
};

// ─── 2.7 country, postcode, address ──────────────────────────────────────────

const COUNTRY_ALIASES: Readonly<Record<string, string>> = {
  deutschland: "DE",
  germany: "DE",
  de: "DE",
  d: "DE",
  deu: "DE",
  brd: "DE",
  österreich: "AT",
  oesterreich: "AT",
  austria: "AT",
  at: "AT",
  aut: "AT",
  schweiz: "CH",
  switzerland: "CH",
  ch: "CH",
  che: "CH"
};

export const normCountry = (value: unknown, zip?: unknown): string | null => {
  const text = normText(value);
  if (text === null) {
    const zipText =
      typeof zip === "string" ? zip.trim() : typeof zip === "number" ? String(zip) : "";
    // A 5-digit postcode, or a German one that lost its leading zero (T5: `1067`), means DE.
    return /^\d{4,5}$/.test(zipText) ? "DE" : null;
  }
  const alias = COUNTRY_ALIASES[text];
  if (alias !== undefined) return alias;
  return /^[a-z]{2}$/.test(text) ? text.toUpperCase() : null;
};

export const normZip = (value: unknown, country: string | null): string | null => {
  const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value : null;
  if (raw === null || country === null) return null;
  if (country === "DE" || country === "AT" || country === "CH") {
    let digits = raw.replace(/\D/g, "");
    if (country === "DE") {
      if (digits.length === 4) digits = `0${digits}`;
      return /^\d{5}$/.test(digits) ? digits : null;
    }
    return /^\d{4}$/.test(digits) ? digits : null;
  }
  const other = raw.toUpperCase().replace(/\s+/g, "");
  return other.length === 0 ? null : other;
};

export interface NormalizedStreet {
  readonly street: string;
  readonly houseNo: string;
}

export const normStreet = (value: unknown): NormalizedStreet | null => {
  const text = normText(value);
  if (text === null) return null;
  const folded = foldGerman(text)
    .replace(/strasse|str\./g, "str")
    .replace(/platz|pl\./g, "pl");
  const house = /(\d+)\s*([a-z])?(?:\s*[-/]\s*\d+[a-z]?)?\s*$/.exec(folded);
  if (house === null) return null;
  const houseNo = `${house[1] ?? ""}${house[2] ?? ""}`;
  const street = folded.slice(0, house.index).replace(/[^a-z]/g, "");
  if (street.length === 0 || houseNo.length === 0) return null;
  return { street, houseNo };
};

/** `${country}|${zip}|${street}|${houseNo}` or `null` unless all four parts are valid. */
export const normAddress = (street: unknown, zip: unknown, country: unknown): string | null => {
  const countryCode = normCountry(country, zip);
  const zipCode = normZip(zip, countryCode);
  const streetParts = normStreet(street);
  if (countryCode === null || zipCode === null || streetParts === null) return null;
  return `${countryCode}|${zipCode}|${streetParts.street}|${streetParts.houseNo}`;
};

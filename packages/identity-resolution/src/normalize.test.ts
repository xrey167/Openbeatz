import { createPseudonymizer } from "@openbeatz/source-store-loader";
import { describe, expect, it } from "vitest";

import { createIdentityHasher } from "./keys.js";
import {
  foldGerman,
  koelnerPhonetik,
  normAddress,
  normCountry,
  normDob,
  normEmail,
  normName,
  normPhone,
  normStreet,
  normText,
  normZip
} from "./normalize.js";

const EVENT = "2026-07-02";

describe("§2.1 normText", () => {
  it("normalizes width, control characters, spacing and case", () => {
    expect(normText("  Ａnna​  Lena\t")).toBe("anna lena");
    expect(normText("ÄRGER")).toBe("ärger");
  });

  it("turns placeholders and non-strings into null", () => {
    for (const value of ["", " - ", "X", "n/a", "NULL", "Keine", "unbekannt", "Test", "asdf"])
      expect(normText(value)).toBeNull();
    expect(normText(42)).toBeNull();
    expect(normText(undefined)).toBeNull();
  });
});

describe("§2.2/2.3 names", () => {
  it("T1: Müller, Mueller, MÜLLER and a combining umlaut give the same family name", () => {
    for (const family of ["Müller", "Mueller", "MÜLLER", "Müller"])
      expect(normName("Anna", family).name?.familyStrict).toBe("mueller");
  });

  it("folds special letters and strips titles, digits and separators", () => {
    expect(foldGerman("łukasz ørsted æbelø straße")).toBe("lukasz orsted aebelo strasse");
    const name = normName("Dr. Anna-Lena", "von der Heide");
    expect(name.name).toMatchObject({
      givenStrict: "anna lena",
      givenPrimary: "anna",
      familyStrict: "von der heide",
      familyCore: "heide"
    });
    expect(normName("Prof. Dipl.-Ing. Jan2", "O'Brien").name).toMatchObject({
      givenPrimary: "jan",
      familyStrict: "o brien"
    });
  });

  it("returns no name when a part is missing or a placeholder", () => {
    expect(normName("Anna", "").name).toBeNull();
    expect(normName("Max", "Mustermann")).toEqual({ name: null, flags: ["name_placeholder"] });
    expect(normName("Anna", "B").flags).toEqual(["name_placeholder"]);
    expect(normName("Schmidt", "Schmidt").flags).toEqual(["name_placeholder"]);
  });

  it("computes the Kölner Phonetik for review keys", () => {
    expect(koelnerPhonetik("mueller")).toBe("657");
    expect(koelnerPhonetik("meier")).toBe(koelnerPhonetik("mayer"));
    expect(koelnerPhonetik("schmidt")).toBe(koelnerPhonetik("schmitt"));
    expect(koelnerPhonetik("wikipedia")).toBe("3412");
  });
});

describe("§2.4 e-mail", () => {
  it("T2: Gmail aliases collapse, other providers stay distinct", () => {
    expect(normEmail("Max.Mustermann+ob@GoogleMail.com").email?.canonical).toBe(
      normEmail("maxmustermann@gmail.com").email?.canonical
    );
    expect(normEmail("a.b@web.de").email?.canonical).not.toBe(
      normEmail("ab@web.de").email?.canonical
    );
    expect(normEmail("a@gmx.de").email?.canonical).not.toBe(
      normEmail("a@gmx.net").email?.canonical
    );
  });

  it("cleans wrappers, lists and punycode", () => {
    expect(normEmail("mailto:<Anna@Example.DE>;").email?.exact).toBe("anna@example.de");
    expect(normEmail("anna@x.de, bob@y.de").email?.exact).toBe("anna@x.de");
    expect(normEmail("jörg@müller.de").email?.exact).toBe("jörg@xn--mller-kva.de");
    expect(normEmail("anna+ob@outlook.de").email?.canonical).toBe("anna@outlook.de");
    expect(normEmail("anna+ob@web.de").email?.canonical).toBe("anna+ob@web.de");
    expect(normEmail("x@me.com").email?.canonical).toBe("x@icloud.com");
  });

  it("flags invalid, role and typo addresses", () => {
    expect(normEmail("keine mail")).toEqual({ email: null, flags: ["email_invalid"] });
    expect(normEmail("a@b..de").flags).toEqual(["email_invalid"]);
    expect(normEmail("info@stadtwerke.de").flags).toEqual(["email_role"]);
    expect(normEmail("anna@openbeatz.de", { festivalDomains: ["openbeatz.de"] }).flags).toEqual([
      "email_role"
    ]);
    const typo = normEmail("anna@gmial.com").email;
    expect(typo?.canonical).toBe("anna@gmial.com");
    expect(typo?.typoCorrected).toBe("anna@gmail.com");
  });
});

describe("§2.5 birth date", () => {
  it("T3: accepted formats give one date; two-digit years and sentinels give null", () => {
    for (const value of ["05.12.1999", "5.12.1999", "1999-12-05", "1999-12-04T23:00:00Z"])
      expect(normDob(value, { eventStartDate: EVENT })).toEqual({ dob: "1999-12-05", flags: [] });
    expect(normDob("5.12.99", { eventStartDate: EVENT })).toEqual({
      dob: null,
      flags: ["dob_unparsed"]
    });
    expect(normDob("01.01.1900", { eventStartDate: EVENT })).toEqual({
      dob: null,
      flags: ["dob_sentinel"]
    });
  });

  it("checks the calendar, plausibility, event and import dates and the ticket age", () => {
    expect(normDob("31.02.2000").flags).toEqual(["dob_unparsed"]);
    expect(normDob("05/12/1999").dob).toBe("1999-12-05");
    expect(normDob("05-12-1999").dob).toBe("1999-12-05");
    expect(normDob("2015-01-01", { eventStartDate: EVENT }).flags).toEqual(["dob_implausible"]);
    expect(normDob(EVENT, { eventStartDate: EVENT }).flags).toEqual(["dob_sentinel"]);
    expect(normDob("2026-09-28", { importDate: "2026-09-28" }).flags).toEqual(["dob_sentinel"]);
    expect(normDob("1999-12-05", { eventStartDate: EVENT, ticketAge: 26 }).dob).toBe("1999-12-05");
    expect(normDob("1999-12-05", { eventStartDate: EVENT, ticketAge: 30 }).flags).toEqual([
      "dob_suspect"
    ]);
    expect(normDob("1999-12-05T00:00:00").dob).toBe("1999-12-05");
  });
});

describe("§2.6 phone", () => {
  it("T4: national, +49(0) and 0049 spellings are one mobile; a landline is fixed line", () => {
    for (const value of ["0171 1234567", "+49 (0)171-1234567", "0049171 1234567"])
      expect(normPhone(value)).toEqual({
        phone: { e164: "+491711234567", type: "mobile" },
        flags: []
      });
    expect(normPhone("030 1234567").phone?.type).toBe("fixed_line");
  });

  it("drops placeholders and hotlines, flags invalid numbers, uses the country as region", () => {
    expect(normPhone("0000000").phone).toBeNull();
    expect(normPhone("0123456789").phone).toBeNull();
    expect(normPhone("12").flags).toEqual(["phone_invalid"]);
    expect(normPhone("0171 1234567", "DE", { hotlines: ["+491711234567"] }).phone).toBeNull();
    expect(normPhone("0664 1234567", "AT").phone?.e164).toBe("+436641234567");
    expect(normPhone("491711234567").phone?.e164).toBe("+491711234567");
  });
});

describe("§2.7 country, postcode and address", () => {
  it("T5: a four-digit postcode without country is padded to a German one", () => {
    const country = normCountry("", "1067");
    expect(`${country}|${normZip("1067", country)}`).toBe("DE|01067");
    expect(normCountry("", "01067")).toBe("DE");
    expect(normCountry("", "")).toBeNull();
  });

  it("maps country names, validates postcodes and normalizes streets", () => {
    expect(normCountry("Österreich")).toBe("AT");
    expect(normCountry("switzerland")).toBe("CH");
    expect(normCountry("fr")).toBe("FR");
    expect(normCountry("Atlantis")).toBeNull();
    expect(normZip("1010", "AT")).toBe("1010");
    expect(normZip("123", "DE")).toBeNull();
    expect(normZip("sw1a 1aa", "GB")).toBe("SW1A1AA");
    expect(normStreet("Hauptstraße 12a")).toEqual({ street: "hauptstr", houseNo: "12a" });
    expect(normStreet("Hauptstr. 12 A")).toEqual({ street: "hauptstr", houseNo: "12a" });
    expect(normStreet("Marktplatz 3-5")).toEqual({ street: "marktpl", houseNo: "3" });
    expect(normStreet("Ohne Nummer")).toBeNull();
    expect(normAddress("Hauptstraße 12a", "91074", "DE")).toBe("DE|91074|hauptstr|12a");
    expect(normAddress("Hauptstraße 12a", "", "DE")).toBeNull();
  });
});

describe("§2.10 HMAC", () => {
  it("T6: domains and secrets separate the hashes", () => {
    const identity = createIdentityHasher("openbeatz", "i".repeat(40));
    const otherSecret = createIdentityHasher("openbeatz", "j".repeat(40));
    const source = createPseudonymizer("openbeatz", "i".repeat(40));
    const parts = ["anna@x.de"];
    const hashes = new Set([
      identity("person-email:v1", parts),
      identity("person-email-name:v1", parts),
      otherSecret("person-email:v1", parts),
      source.hmac("source:ticketpay:shop_orders", "anna@x.de")
    ]);
    expect(hashes.size).toBe(4);
    expect(identity("person-email:v1", parts)).toMatch(/^[a-f0-9]{64}$/);
    expect(createIdentityHasher("other-tenant", "i".repeat(40))("person-email:v1", parts)).not.toBe(
      identity("person-email:v1", parts)
    );
    expect(() => createIdentityHasher("openbeatz", "short")).toThrow(TypeError);
  });
});

import { describe, expect, it } from "vitest";

import {
  buildDatabaseUrl,
  databaseNames,
  formatDuration,
  generateSecret,
  missingCredentials,
  parseArguments,
  parseEnvironmentFile,
  parseIdentifierList,
  planSteps,
  stepNames,
  updateEnvironmentFile
} from "./library.mjs";

describe("environment file", () => {
  it("reads values, ignores comments and removes quotes", () => {
    const values = parseEnvironmentFile(
      ["# Kommentar", "", "A=eins", 'B="zwei"', "C='drei'", 'D=["1","2"]', "=ohne Name"].join("\n")
    );
    expect(values.get("A")).toBe("eins");
    expect(values.get("B")).toBe("zwei");
    expect(values.get("C")).toBe("drei");
    expect(values.get("D")).toBe('["1","2"]');
    expect(values.size).toBe(4);
  });

  it("replaces existing variables, appends new ones and keeps the rest", () => {
    const updated = updateEnvironmentFile("# Kopf\nA=alt\nB=bleibt\n", { A: "neu", C: "dazu" });
    expect(updated).toBe("# Kopf\nA=neu\nB=bleibt\nC=dazu\n");
    expect(updateEnvironmentFile("", { A: "1" })).toBe("A=1\n");
  });

  it("does not touch a commented variable of the same name", () => {
    expect(updateEnvironmentFile("# A=alt\n", { A: "neu" })).toBe("# A=alt\nA=neu\n");
  });
});

describe("secrets and database names", () => {
  it("generates 64 hexadecimal characters, different every time", () => {
    const first = generateSecret();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSecret()).not.toBe(first);
  });

  it("puts the database name into the URL and keeps credentials and query", () => {
    expect(
      buildDatabaseUrl("postgresql://postgres:geheim@127.0.0.1:55432", "openbeatz_store")
    ).toBe("postgresql://postgres:geheim@127.0.0.1:55432/openbeatz_store");
    expect(buildDatabaseUrl("postgresql://postgres@localhost:55432?host=/tmp", "x")).toBe(
      "postgresql://postgres@localhost:55432/x?host=/tmp"
    );
  });

  it("names the three stores with the prefix", () => {
    expect(databaseNames("t_")).toEqual({
      ticketpayStore: "t_ticketpay_store",
      getStore: "t_get_store",
      openbeatzStore: "t_store"
    });
  });
});

describe("lists and durations", () => {
  it("reads identifier lists and rejects everything else", () => {
    expect(parseIdentifierList('["33962", 79556, " "]')).toEqual(["33962", "79556"]);
    expect(parseIdentifierList("[]")).toBeUndefined();
    expect(parseIdentifierList("kein json")).toBeUndefined();
    expect(parseIdentifierList('{"a":1}')).toBeUndefined();
    expect(parseIdentifierList(undefined)).toBeUndefined();
  });

  it("formats durations", () => {
    expect(formatDuration(9)).toBe("9 s");
    expect(formatDuration(125)).toBe("2 min 05 s");
    expect(formatDuration(3909)).toBe("1 h 05 min 09 s");
  });
});

describe("step plan", () => {
  it("runs every step except the optional analytics step by default", () => {
    expect(planSteps()).toEqual(stepNames.filter((name) => name !== "analytics"));
  });

  it("adds optional steps only on request and keeps the fixed order", () => {
    expect(planSteps({ include: ["analytics"] })).toEqual(stepNames);
    expect(planSteps({ only: ["load", "database"] })).toEqual(["database", "load"]);
    expect(planSteps({ skip: ["identity", "verify"] })).not.toContain("identity");
  });

  it("rejects unknown steps", () => {
    expect(() => planSteps({ only: ["laden"] })).toThrow("Unbekannter Schritt: laden");
  });
});

describe("credentials and arguments", () => {
  it("reports missing and empty credentials", () => {
    const environment = new Map([
      ["TICKETPAY_API_KEY", "  "],
      ["OPENBEATZ_GET_BEARER_TOKEN", "abc"]
    ]);
    expect(missingCredentials(environment)).toEqual(["TICKETPAY_API_KEY"]);
  });

  it("checks only the credentials of the selected sources", () => {
    const environment = new Map([["OPENBEATZ_GET_BEARER_TOKEN", "abc"]]);
    expect(missingCredentials(environment, ["get"])).toEqual([]);
    expect(missingCredentials(environment, ["ticketpay"])).toEqual(["TICKETPAY_API_KEY"]);
    expect(missingCredentials(environment)).toEqual(["TICKETPAY_API_KEY"]);
  });

  it("parses the source selection", () => {
    expect(parseArguments([]).sources).toEqual(["ticketpay", "get"]);
    expect(parseArguments(["--sources", "ticketpay"]).sources).toEqual(["ticketpay"]);
    expect(() => parseArguments(["--sources", "odoo"])).toThrow("--sources erlaubt");
  });

  it("parses command and options", () => {
    const options = parseArguments([
      "setup",
      "--only",
      "database,migrate",
      "--events",
      "108756",
      "--postgres-url",
      "postgresql://u@h:1",
      "--database-prefix",
      "t_",
      "--dry-run"
    ]);
    expect(options).toMatchObject({
      command: "setup",
      only: ["database", "migrate"],
      events: ["108756"],
      postgresUrl: "postgresql://u@h:1",
      databasePrefix: "t_",
      dryRun: true
    });
  });

  it("uses setup as the default command and rejects unknown options and missing values", () => {
    expect(parseArguments([]).command).toBe("setup");
    expect(() => parseArguments(["--unbekannt"])).toThrow("Unbekannte Option");
    expect(() => parseArguments(["--only"])).toThrow("braucht einen Wert");
    expect(() => parseArguments(["--only", "--dry-run"])).toThrow("braucht einen Wert");
  });
});

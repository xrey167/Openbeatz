#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { formatJourneyReport } from "./format.js";
import { listJourneySources, runCustomerJourney } from "./run.js";

const USAGE = `Verwendung:
  openbeatz-customer-journey report [--json <datei>] [--customer <sso-id|e-mail>] [--unmasked]
                                    [--get-transactions chip-session|project] [--env-file <pfad>]
  openbeatz-customer-journey sources [--env-file <pfad>]

Benötigte Umgebungsvariablen (oder .env im aktuellen Verzeichnis):
  TICKETPAY_API_KEY            TicketPAY-API-Key
  OPENBEATZ_GET_BEARER_TOKEN   GET-Bearer-Token
  TICKETPAY_EVENT_IDS_JSON     z. B. ["118605"]        (nur für report)
  OPENBEATZ_GET_PROJECT_ID     GET-Projekt-UUID        (nur für report)
  OPENBEATZ_JOURNEY_PAGE_SIZE  optional, 1–500, Standard 100
  OPENBEATZ_JOURNEY_GET_TRANSACTIONS  optional, chip-session (Standard) oder project

--get-transactions project lädt alle GET-Transaktionen des Projekts einmal und ordnet
sie über ihre tagSession zu. Das ist für ganze Events schneller als je Chip eine Anfrage.`;

interface CliArguments {
  readonly command: "report" | "sources";
  readonly json?: string;
  readonly customer?: string;
  readonly unmasked: boolean;
  readonly envFile?: string;
  readonly getTransactions?: "chip-session" | "project";
}

const parseArguments = (args: readonly string[]): CliArguments => {
  const [command = "report", ...rest] = args;
  if (command !== "report" && command !== "sources") throw new TypeError(USAGE);
  let json: string | undefined;
  let customer: string | undefined;
  let envFile: string | undefined;
  let unmasked = false;
  let getTransactions: "chip-session" | "project" | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    const next = (): string => {
      const value = rest[index + 1];
      if (value === undefined || value.startsWith("--"))
        throw new TypeError(`${flag} braucht einen Wert\n\n${USAGE}`);
      index += 1;
      return value;
    };
    if (flag === "--json" && command === "report") json = next();
    else if (flag === "--customer" && command === "report") customer = next();
    else if (flag === "--unmasked" && command === "report") unmasked = true;
    else if (flag === "--env-file") envFile = next();
    else if (flag === "--get-transactions" && command === "report") {
      const mode = next();
      if (mode !== "chip-session" && mode !== "project") {
        throw new TypeError(`--get-transactions erwartet chip-session oder project\n\n${USAGE}`);
      }
      getTransactions = mode;
    } else throw new TypeError(`Unbekannte Option ${flag}\n\n${USAGE}`);
  }
  return {
    command,
    unmasked,
    ...(json === undefined ? {} : { json }),
    ...(customer === undefined ? {} : { customer }),
    ...(envFile === undefined ? {} : { envFile }),
    ...(getTransactions === undefined ? {} : { getTransactions })
  };
};

const loadEnvironmentFile = (path: string | undefined): void => {
  const file = resolve(path ?? ".env");
  if (!existsSync(file)) {
    if (path !== undefined) throw new TypeError(`Env-Datei ${file} nicht gefunden`);
    return;
  }
  // Values already present in the process environment win over the file.
  process.loadEnvFile(file);
};

const run = async (): Promise<void> => {
  const args = parseArguments(process.argv.slice(2));
  loadEnvironmentFile(args.envFile);
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  const onProgress = (message: string): void => {
    process.stderr.write(`… ${message}\n`);
  };

  if (args.command === "sources") {
    const overview = await listJourneySources({ signal: controller.signal });
    process.stdout.write("TicketPAY-Events (für TICKETPAY_EVENT_IDS_JSON):\n");
    for (const event of overview.ticketpayEvents) {
      process.stdout.write(`  ${event.id}  ${event.name ?? "–"}  ${event.startsAt ?? ""}\n`);
    }
    process.stdout.write("GET-Projekte (für OPENBEATZ_GET_PROJECT_ID):\n");
    for (const project of overview.getProjects) {
      process.stdout.write(`  ${project.id}  ${project.name ?? "–"}  ${project.beginDate ?? ""}\n`);
    }
    return;
  }

  const report = await runCustomerJourney({
    signal: controller.signal,
    mask: !args.unmasked,
    onProgress,
    ...(args.getTransactions === undefined ? {} : { getTransactionSource: args.getTransactions }),
    ...(args.customer === undefined ? {} : { customer: args.customer })
  });
  process.stdout.write(formatJourneyReport(report));
  if (args.json !== undefined) {
    writeFileSync(args.json, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600
    });
    process.stderr.write(`Bericht als JSON gespeichert: ${resolve(args.json)}\n`);
  }
};

run().catch((error: unknown) => {
  // Never print the error cause: provider responses may contain personal data.
  process.stderr.write(`${error instanceof Error ? error.message : "Unbekannter Fehler"}\n`);
  process.exitCode = 1;
});

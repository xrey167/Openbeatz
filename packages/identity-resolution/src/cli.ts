#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createGetClient } from "@openbeatz/get-client";
import { createTicketpayClient } from "@openbeatz/ticketpay-client";
import pg from "pg";

import { parseIdentityConfig } from "./config.js";
import { formatMetrics } from "./metrics.js";
import { collectIdentityInput, resolveIdentities } from "./run.js";

const argument = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

/**
 * Usage: openbeatz-identity-resolution [--env-file .env] [--dry-run] [--partial]
 * `--partial` keeps stored observations the input no longer yields (narrower
 * export window); without it every run is a full rebuild that supersedes them.
 * Prints aggregates only (§7.3); never a name, e-mail, phone, date of birth,
 * source id or key HMAC. Exits with 2 when a conflict counter is not 0.
 */
const run = async (): Promise<void> => {
  const envFile = resolve(argument("--env-file") ?? ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = parseIdentityConfig(process.env);
  const dryRun = process.argv.includes("--dry-run");
  const partial = process.argv.includes("--partial");
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  const input = await collectIdentityInput(
    {
      ticketpay: createTicketpayClient({ apiKey: config.ticketpay.apiKey }),
      ...(config.get === undefined
        ? {}
        : { get: createGetClient({ bearerToken: config.get.bearerToken }) })
    },
    config,
    { signal: controller.signal, onProgress: (message) => process.stderr.write(`… ${message}\n`) }
  );
  const pool = dryRun ? null : new pg.Pool({ connectionString: config.databaseUrl, max: 2 });
  try {
    const outcome = await resolveIdentities(input, config, pool, { dryRun, partial });
    process.stdout.write(formatMetrics(outcome.metrics));
    if (outcome.persisted !== null) {
      const summary = outcome.persisted;
      process.stdout.write(
        `\nGespeichert: Beobachtungen neu ${summary.observationsInserted}, unverändert ${summary.observationsReused}, ` +
          `Schlüssel ${summary.keysInserted}, Kanten neu ${summary.edgesInserted}, ersetzt ${summary.edgesSuperseded}, ` +
          `Kunden neu ${summary.customersCreated}, zusammengeführt ${summary.customersMerged}, ` +
          `Cluster neu ${summary.clustersCreated}, stillgelegt ${summary.clustersRetired}, Generation ${summary.generation}\n` +
          `Beobachtungen nicht mehr geliefert: stillgelegt ${summary.observationsRetired}, behalten (--partial) ${summary.observationsMissing}; ` +
          `Verknüpfungen: manuell/fremd behalten ${summary.linksKeptForeign}, abgelehnt respektiert ${summary.linksKeptRejected}\n`
      );
    }
    if (outcome.metrics.conflicts.total > 0) process.exitCode = 2;
  } finally {
    await pool?.end();
  }
};

run().catch((error: unknown) => {
  // Provider and database errors are summarised; record data is never printed.
  process.stderr.write(
    `${error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : "Unbekannter Fehler"}\n`
  );
  process.exitCode = 1;
});

#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { parseProjectorConfig } from "./config.js";
import { formatReport } from "./report.js";
import { closeProjectorPools, createProjectorPools, runProjector } from "./run.js";

const argument = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

/**
 * Usage: openbeatz-projector [--env-file .env] [--jobs source_projection,bridge,…]
 *   [--batch-size 5000] [--article-mapping data/article-mapping/ob26-ticketpay-products.csv]
 *   [--ignore-running-sync]
 * Prints counts and rates only; never a key, HMAC, name or source id.
 */
const run = async (): Promise<void> => {
  const envFile = resolve(argument("--env-file") ?? ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const jobs = argument("--jobs");
  const batchSize = argument("--batch-size");
  const articleMapping = argument("--article-mapping");
  const config = parseProjectorConfig(process.env, {
    ...(jobs === undefined ? {} : { jobs: jobs.split(",").map((job) => job.trim()) }),
    ...(batchSize === undefined ? {} : { batchSize: Number.parseInt(batchSize, 10) }),
    ...(articleMapping === undefined ? {} : { articleMappingPath: articleMapping }),
    ignoreRunningSync: process.argv.includes("--ignore-running-sync")
  });
  const pools = createProjectorPools(config);
  const started = Date.now();
  try {
    const result = await runProjector(config, pools, (message) =>
      process.stderr.write(`… ${message}\n`)
    );
    process.stdout.write(
      `Fences: ${result.fences.map((fence) => `${fence.system} ${fence.finishedRuns} Läufe`).join(", ")}; ` +
        `Importläufe: ${result.runs.map((entry) => `${entry.system} ${entry.fresh ? "neu" : "unverändert"}`).join(", ")}\n`
    );
    if (result.bridge !== undefined)
      process.stdout.write(
        `Brücke: Kandidaten ${result.bridge.candidatePairs}, neu ${result.bridge.inserted}, ` +
          `abgelöst ${result.bridge.superseded}, mehrdeutige Schlüssel ${result.bridge.ambiguousKeys}, ` +
          `Event-Abweichungen ${result.bridge.eventMismatches}, Widersprüche ${result.bridge.contradictions}, ` +
          `External-ID verfügbar ${result.bridge.externalIdAvailable ? "ja" : "nein"}\n`
      );
    if (result.eventMaster !== undefined)
      process.stdout.write(
        `Events: neu ${result.eventMaster.events.inserted}, GET-Projekte zugeordnet ${result.eventMaster.getProjects.mapped}, ` +
          `ohne Nachweis ${result.eventMaster.getProjects.unmapped}, fehlende Seed-Events ${result.eventMaster.missingTicketpayEvents.length}, ` +
          `Konflikte ${result.eventMaster.references.conflicts + result.eventMaster.sourceLinks.conflicts}\n`
      );
    if (result.itemCatalog !== undefined)
      process.stdout.write(
        `Katalog: Artikel neu ${result.itemCatalog.articles.items}, Varianten neu ${result.itemCatalog.articles.variants}, ` +
          `Regeln freigegeben ${result.itemCatalog.rules.approved}/Entwurf ${result.itemCatalog.rules.draft}, ` +
          `OB26-Referenzen neu ${result.itemCatalog.ob26.references.inserted}, Prüfliste neu ${result.itemCatalog.review.inserted}\n`
      );
    process.stdout.write(formatReport(result.report));
    process.stdout.write(`Dauer: ${Math.round((Date.now() - started) / 1000)} s\n`);
  } finally {
    await closeProjectorPools(pools);
  }
};

run().catch((error: unknown) => {
  // Database and validation errors are summarised; record data is never printed.
  process.stderr.write(
    `${error instanceof Error ? `${error.name}: ${error.message}` : "Unbekannter Fehler"}\n`
  );
  process.exitCode = 1;
});

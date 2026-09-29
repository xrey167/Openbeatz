#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { parseAnalyticsConfig } from "./config.js";
import { closeAnalyticsPools, createAnalyticsPools, runAnalytics } from "./run.js";

const argument = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

/**
 * Usage: openbeatz-analytics [--env-file .env] [--calc-version KPI-2026.1]
 *   [--as-of 2026-09-29T00:00:00Z] [--retention-years 3] [--dry-run]
 * Prints counts only; never an id, name, HMAC or address.
 */
const run = async (): Promise<void> => {
  const envFile = resolve(argument("--env-file") ?? ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const calcVersion = argument("--calc-version");
  const asOf = argument("--as-of");
  const retention = argument("--retention-years");
  const config = parseAnalyticsConfig(process.env, {
    ...(calcVersion === undefined ? {} : { calcVersionCode: calcVersion }),
    ...(asOf === undefined ? {} : { asOf: new Date(asOf) }),
    ...(retention === undefined ? {} : { retentionYears: Number.parseInt(retention, 10) }),
    dryRun: process.argv.includes("--dry-run")
  });
  const pools = createAnalyticsPools(config);
  const started = Date.now();
  try {
    const result = await runAnalytics(config, pools, (message) =>
      process.stderr.write(`… ${message}\n`)
    );
    const { counts } = result;
    process.stdout.write(
      `Lauf: ${result.status}, Version ${result.calcVersionCode}` +
        `${result.fence === null ? "" : `, Fence ${result.fence}`}\n` +
        `Fakten: Bestellungen ${counts.salesOrders}, Ticketzeilen ${counts.ticketLines}; ` +
        `Kunden ${counts.customers}, Editionsstatistiken ${counts.customerEditionStats}, ` +
        `Kohortenzellen ${counts.cohortCells}, Segmente ${counts.segmentsEvaluated}, ` +
        `Lebensgeschichten-Einträge ${counts.timelineEntries}, Partitionen ${counts.partitions}\n` +
        `Prüfungen: ${Object.entries(result.gates)
          .map(([outcome, count]) => `${outcome} ${count}`)
          .join(", ")}` +
        `${result.failedChecks.length === 0 ? "" : `; fehlgeschlagen: ${result.failedChecks.join(", ")}`}\n`
    );
    for (const summary of result.summaries)
      process.stdout.write(`OB${summary.editionNo}: verkaufte Tickets ${summary.ticketsSold}\n`);
    process.stdout.write(`Dauer: ${Math.round((Date.now() - started) / 1000)} s\n`);
    if (result.status === "gates_failed") process.exitCode = 2;
  } finally {
    await closeAnalyticsPools(pools);
  }
};

run().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? `${error.name}: ${error.message}` : "Unbekannter Fehler"}\n`
  );
  process.exitCode = 1;
});

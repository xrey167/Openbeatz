#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createGetClient } from "@openbeatz/get-client";
import { createTicketpayClient } from "@openbeatz/ticketpay-client";
import pg from "pg";

import { parseLoaderConfig } from "./config.js";
import {
  createLoadContext,
  deriveGetStore,
  emptySourceFacts,
  loadGetStore,
  loadTicketpayStore,
  type ResourceLoadResult
} from "./load.js";
import { formatVerification, verifyStores } from "./verify.js";

const envFileArgument = (): string | undefined => {
  const index = process.argv.indexOf("--env-file");
  return index === -1 ? undefined : process.argv[index + 1];
};

const run = async (): Promise<void> => {
  const envFile = resolve(envFileArgument() ?? ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const only = process.argv.includes("--only-ticketpay")
    ? "ticketpay"
    : process.argv.includes("--only-get")
      ? "get"
      : undefined;
  const config = parseLoaderConfig(process.env, only);
  // --derive-get only rebuilds GET master data from the movements already in the store.
  const deriveOnly = process.argv.includes("--derive-get");
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  const context = createLoadContext(config.tenantKey, config.hmacSecret, {
    signal: controller.signal,
    onProgress: (message) => process.stderr.write(`… ${message}\n`)
  });
  const facts = emptySourceFacts();
  const results: ResourceLoadResult[] = [];
  const ticketpayPool =
    config.ticketpay === undefined
      ? undefined
      : new pg.Pool({ connectionString: config.ticketpay.databaseUrl, max: 2 });
  const getPool =
    config.get === undefined
      ? undefined
      : new pg.Pool({ connectionString: config.get.databaseUrl, max: 2 });
  try {
    if (!deriveOnly && config.ticketpay !== undefined && ticketpayPool !== undefined) {
      results.push(
        ...(await loadTicketpayStore(
          {
            pool: ticketpayPool,
            client: createTicketpayClient({ apiKey: config.ticketpay.apiKey }),
            eventIds: config.ticketpay.eventIds,
            ...(config.ticketpay.from === undefined ? {} : { from: config.ticketpay.from })
          },
          context,
          facts
        ))
      );
    }
    if (deriveOnly && config.get !== undefined && getPool !== undefined) {
      results.push(...(await deriveGetStore(getPool, context, config.get.projectIds)));
    } else if (config.get !== undefined && getPool !== undefined) {
      results.push(
        ...(await loadGetStore(
          {
            pool: getPool,
            client: createGetClient({ bearerToken: config.get.bearerToken }),
            projectIds: config.get.projectIds
          },
          context,
          facts
        ))
      );
    }
    const report = await verifyStores({
      tenantKey: config.tenantKey,
      ticketpayPool,
      getPool,
      results,
      facts,
      factsFromProviders: !deriveOnly,
      ...(config.ticketpay === undefined ? {} : { ticketpayEventIds: config.ticketpay.eventIds }),
      ...(config.get === undefined ? {} : { getProjectIds: config.get.projectIds })
    });
    process.stdout.write(formatVerification(report, results));
    if (report.checks.some((check) => !check.ok)) process.exitCode = 2;
  } finally {
    await ticketpayPool?.end();
    await getPool?.end();
  }
};

run().catch((error: unknown) => {
  // Provider and database errors are summarised; record data is never printed.
  process.stderr.write(
    `${error instanceof Error ? `${error.name}: ${error.message}` : "Unbekannter Fehler"}\n`
  );
  process.exitCode = 1;
});

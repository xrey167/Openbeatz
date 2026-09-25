#!/usr/bin/env node
import { createOdooJson2Transport } from "@openbeatz/odoo-client";
import {
  classifyOdooSaasJson2LivePreflightFailure,
  parseOdooSaasJson2LivePreflightConfig,
  runOdooSaasJson2LivePreflight
} from "./live-preflight.js";

void Promise.resolve()
  .then(() => {
    const config = parseOdooSaasJson2LivePreflightConfig();
    return runOdooSaasJson2LivePreflight({
      transport: createOdooJson2Transport({
        url: config.odooUrl,
        apiKey: config.odooBotApiKey,
        ...(config.odooDatabase === undefined ? {} : { database: config.odooDatabase }),
        requestTimeoutMs: 15_000
      }),
      policy: config.policy,
      odooUrl: config.odooUrl,
      databaseConfigured: config.odooDatabase !== undefined
    });
  })
  .then((report) => {
    process.stdout.write("OpenBeatz Odoo Online AI Control Plane — JSON-2 live preflight\n");
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `${JSON.stringify({
        event: "odoo_saas_control_plane.json2_live_preflight_failed",
        failureCode: classifyOdooSaasJson2LivePreflightFailure(error)
      })}\n`
    );
    process.exitCode = 1;
  });

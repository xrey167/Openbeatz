#!/usr/bin/env node
import { createOdooMcpClient } from "@openbeatz/odoo-mcp";
import {
  classifyOdooSaasNativeMcpLivePreflightFailure,
  parseOdooSaasNativeMcpLivePreflightConfig,
  runOdooSaasNativeMcpLivePreflight
} from "./native-mcp-live-preflight.js";
import { OdooSaasNativeMcpTransport } from "./odoo-native-mcp-transport.js";

void Promise.resolve()
  .then(() => {
    const config = parseOdooSaasNativeMcpLivePreflightConfig();
    const transport = new OdooSaasNativeMcpTransport({
      client: createOdooMcpClient({
        url: config.odooUrl,
        bearerToken: config.odooMcpToken,
        ...(config.odooDatabase === undefined ? {} : { database: config.odooDatabase }),
        requestTimeoutMs: 15_000
      }),
      policy: config.policy
    });
    return runOdooSaasNativeMcpLivePreflight({
      transport,
      odooUrl: config.odooUrl,
      databaseConfigured: config.odooDatabase !== undefined
    });
  })
  .then((report) => {
    process.stdout.write("OpenBeatz Odoo Online AI Control Plane — native MCP live preflight\n");
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `${JSON.stringify({
        event: "odoo_saas_control_plane.native_mcp_live_preflight_failed",
        failureCode: classifyOdooSaasNativeMcpLivePreflightFailure(error)
      })}\n`
    );
    process.exitCode = 1;
  });

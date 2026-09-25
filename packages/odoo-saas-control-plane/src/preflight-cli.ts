#!/usr/bin/env node
import { createOdooSaasControlPlanePreflightReport } from "./preflight.js";
import { parseOdooSaasControlPlaneRuntimeConfig } from "./runtime.js";

try {
  const report = createOdooSaasControlPlanePreflightReport(
    parseOdooSaasControlPlaneRuntimeConfig()
  );
  process.stdout.write("OpenBeatz Odoo Online AI Control Plane — offline preflight\n");
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({
      event: "odoo_saas_control_plane.preflight_failed",
      errorKind: error instanceof Error ? error.name : "unknown"
    })}\n`
  );
  process.exitCode = 1;
}

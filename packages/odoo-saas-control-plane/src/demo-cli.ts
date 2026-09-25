#!/usr/bin/env node
import { runOdooSaasControlPlaneDemo } from "./demo.js";

void runOdooSaasControlPlaneDemo()
  .then((report) => {
    process.stdout.write("OpenBeatz Odoo Online AI Control Plane — local demo\n");
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `${JSON.stringify({
        event: "odoo_saas_control_plane.demo_failed",
        errorKind: error instanceof Error ? error.name : "unknown"
      })}\n`
    );
    process.exitCode = 1;
  });

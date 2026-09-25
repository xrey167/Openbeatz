#!/usr/bin/env node
import { inspectOdooSaasControlPlaneConfiguration } from "./configuration-status.js";

const report = inspectOdooSaasControlPlaneConfiguration();
process.stdout.write("OpenBeatz Odoo Online AI Control Plane — configuration status\n");
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exitCode = report.status === "ready_for_preflight" ? 0 : 2;

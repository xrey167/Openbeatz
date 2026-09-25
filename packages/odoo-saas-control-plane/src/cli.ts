#!/usr/bin/env node
import {
  createOdooSaasControlPlaneRuntime,
  parseOdooSaasControlPlaneRuntimeConfig
} from "./runtime.js";

const runtime = createOdooSaasControlPlaneRuntime(parseOdooSaasControlPlaneRuntimeConfig());
let stopping = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const schedule = (): void => {
  timer = setTimeout(() => {
    void runtime.worker
      .runOnce()
      .catch((error: unknown) => {
        process.stderr.write(
          `${JSON.stringify({
            event: "odoo_saas_control_plane.worker_failed",
            errorKind: error instanceof Error ? error.name : "unknown"
          })}\n`
        );
      })
      .finally(() => {
        if (!stopping) schedule();
      });
  }, runtime.config.workerPollMs);
};

void runtime
  .listen()
  .then(() => {
    process.stdout.write(
      `${JSON.stringify({
        event: "odoo_saas_control_plane.listening",
        port: runtime.config.port,
        ...(runtime.config.bindHost === undefined ? {} : { bindHost: runtime.config.bindHost })
      })}\n`
    );
    schedule();
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `${JSON.stringify({
        event: "odoo_saas_control_plane.start_failed",
        errorKind: error instanceof Error ? error.name : "unknown"
      })}\n`
    );
    process.exitCode = 1;
  });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopping = true;
    if (timer !== undefined) clearTimeout(timer);
    void runtime.close().then(() => process.exit(0));
  });
}

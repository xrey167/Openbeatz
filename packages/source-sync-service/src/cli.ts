#!/usr/bin/env node
import { SourceSyncService } from "./service.js";
import { OdooMarketingAddonCompatibilityError } from "./odoo-marketing-versioned-gateway.js";

const write = (record: Readonly<Record<string, unknown>>): void => {
  process.stdout.write(`${JSON.stringify(record)}\n`);
};
const writeError = (event: string, error: unknown): void => {
  process.stderr.write(
    `${JSON.stringify({
      event,
      errorKind: error instanceof Error ? error.name : "unknown",
      ...(error instanceof OdooMarketingAddonCompatibilityError ? { diagnosis: error.message } : {})
    })}\n`
  );
};
const delay = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

const run = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const mode = args[0] ?? "doctor";
  if (
    (mode === "doctor" && args.length !== 1) ||
    (mode === "sync" && (args.length !== 2 || args[1] !== "--once")) ||
    (mode === "daemon" && args.length !== 1) ||
    !["doctor", "sync", "daemon"].includes(mode)
  ) {
    throw new TypeError("Use doctor, sync --once, or daemon");
  }

  const service = new SourceSyncService();
  if (mode === "doctor") {
    const result = await service.doctor();
    write({ event: "source_sync.doctor_succeeded", ...result });
    return;
  }

  if (mode === "sync") {
    const result = await service.runOnce();
    write({
      event: "source_sync.run_succeeded",
      get:
        result.get === undefined
          ? undefined
          : {
              status: result.get.status,
              processed: result.get.processed,
              created: result.get.created,
              updated: result.get.updated,
              skipped: result.get.skipped
            },
      ticketpay: result.ticketpay.map(
        ({ resource, status, processed, created, updated, skipped }) => ({
          resource,
          status,
          processed,
          created,
          updated,
          skipped
        })
      )
    });
    return;
  }

  const controller = new AbortController();
  const stop = (): void => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    let doctor;
    try {
      doctor = await service.doctor(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      throw error;
    }
    write({ event: "source_sync.doctor_succeeded", ...doctor });
    while (!controller.signal.aborted) {
      try {
        const result = await service.runOnce(controller.signal);
        write({
          event: "source_sync.run_succeeded",
          getProcessed: result.get?.processed ?? 0,
          ticketpayScopes: result.ticketpay.length,
          ticketpayProcessed: result.ticketpay.reduce((sum, item) => sum + item.processed, 0)
        });
      } catch (error) {
        if (!controller.signal.aborted) writeError("source_sync.run_failed", error);
      }
      await delay(service.config.pollIntervalMs, controller.signal);
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
};

void run().catch((error: unknown) => {
  writeError("source_sync.command_failed", error);
  process.exitCode = 1;
});

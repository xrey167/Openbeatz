#!/usr/bin/env node
import { parseAnalyticsAdminRuntimeConfig } from "./config.js";
import { createAnalyticsAdminRuntime } from "./runtime.js";

const write = (record: Readonly<Record<string, boolean | number | string>>): void => {
  process.stdout.write(`${JSON.stringify(record)}\n`);
};

const writeError = (event: string, error: unknown): void => {
  // Intentionally omit Error.message: driver and SMTP errors can contain connection or recipient data.
  process.stderr.write(
    `${JSON.stringify({ event, errorKind: error instanceof Error ? error.name : "unknown" })}\n`
  );
};

const run = async (): Promise<void> => {
  if (process.argv.length > 2)
    throw new TypeError(
      "This command accepts no arguments; configure it through deployment variables"
    );

  const config = parseAnalyticsAdminRuntimeConfig();
  const runtime = createAnalyticsAdminRuntime(config);
  let stopped = false;
  let resolveStopped: (() => void) | undefined;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    resolveStopped?.();
  };

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await runtime.api.listen();
    write({
      event: "analytics_admin.listening",
      bindHost: runtime.api.config.bindHost ?? "127.0.0.1",
      port: runtime.api.config.port,
      liveRawDetailsEnabled: runtime.api.config.liveRawDetailsEnabled
    });
    await new Promise<void>((resolve) => {
      resolveStopped = resolve;
      if (stopped) resolve();
    });
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await runtime.close();
  }
};

void run().catch((error: unknown) => {
  writeError("analytics_admin.start_failed", error);
  process.exitCode = 1;
});

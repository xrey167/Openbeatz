#!/usr/bin/env node

import { runAnalyticsSyncCli, writeAnalyticsSyncCliError } from "./runtime.js";

// Load the repository-root .env when invoked from the workspace root or this
// package. Variables supplied by the host/secret manager take precedence.
for (const path of [".env", "../../.env"]) {
  try {
    process.loadEnvFile(path);
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "ENOENT"
    )
      throw error;
  }
}

const controller = new AbortController();
const stop = (): void => controller.abort();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

void runAnalyticsSyncCli({ signal: controller.signal })
  .catch((error: unknown) => {
    writeAnalyticsSyncCliError(error);
    process.exitCode = 1;
  })
  .finally(() => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  });

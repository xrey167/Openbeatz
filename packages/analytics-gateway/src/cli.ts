#!/usr/bin/env node
import { createAnalyticsGateway, parseAnalyticsGatewayConfig } from "./host/index.js";

const gateway = createAnalyticsGateway({ config: parseAnalyticsGatewayConfig() });
void gateway.listen().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ event: "gateway.start_failed", errorKind: error instanceof Error ? error.name : "unknown" })}\n`
  );
  process.exitCode = 1;
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => gateway.server.close(() => process.exit(0)));
}

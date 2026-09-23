#!/usr/bin/env node
import { createOdooMcpBridge, parseOdooMcpBridgeConfig } from "./host/index.js";

const main = async (): Promise<void> => {
  const bridge = createOdooMcpBridge({ config: parseOdooMcpBridgeConfig() });
  await bridge.listen();
  const shutdown = async () => {
    await new Promise<void>((resolve, reject) =>
      bridge.server.close((error?: Error) => (error ? reject(error) : resolve()))
    );
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
};

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Bridge startup failed"}\n`);
  process.exitCode = 1;
});

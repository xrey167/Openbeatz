import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

const verifyLocalConfiguration = () => {
  const rawUrl = required("ODOO_URL");
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("ODOO_URL must be an absolute HTTPS URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("ODOO_URL must be a credential-free HTTPS URL without a query or fragment");
  required("ODOO_DATABASE");
  required("ODOO_LOGIN");
  required("ODOO_CREDENTIAL");
  const gatewayToken = required("MCP_GATEWAY_BEARER_TOKEN");
  if (gatewayToken.length < 32)
    throw new Error("MCP_GATEWAY_BEARER_TOKEN must contain at least 32 characters");
  required("ODOO_MCP_POLICY_JSON");
};

const run = async () => {
  verifyLocalConfiguration();
  const bridgeEntry = new URL("../packages/odoo-mcp/dist/bridge.js", import.meta.url);
  if (!existsSync(bridgeEntry))
    throw new Error(
      "Odoo MCP bridge is not built; run pnpm --filter @openbeatz/odoo-mcp build first"
    );
  const child = spawn(process.execPath, [bridgeEntry], {
    env: { ...process.env, BIND_HOST: process.env.BIND_HOST?.trim() || "127.0.0.1" },
    stdio: "inherit"
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal === null ? 1 : 128)));
  });
  process.exitCode = exitCode;
};

void run().catch((error) => {
  // Credentials are accepted only through process memory and must never be rendered by this launcher.
  process.stderr.write(`${error instanceof Error ? error.message : "Odoo demo bridge failed"}\n`);
  process.exitCode = 1;
});

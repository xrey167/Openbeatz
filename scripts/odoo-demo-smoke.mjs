import { pathToFileURL } from "node:url";

const required = (environment, name) => {
  const value = environment[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

const timeoutMs = (environment) => {
  const value = Number(environment.ODOO_REQUEST_TIMEOUT_MS ?? "10000");
  if (!Number.isInteger(value) || value < 1 || value > 300_000)
    throw new Error("ODOO_REQUEST_TIMEOUT_MS must be an integer between 1 and 300000");
  return value;
};

const endpointFor = (rawUrl) => {
  let baseUrl;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new Error("ODOO_URL must be an absolute HTTPS URL");
  }
  if (baseUrl.protocol !== "https:") throw new Error("ODOO_URL must use HTTPS");
  if (baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash)
    throw new Error("ODOO_URL must not contain credentials, a query string, or a fragment");
  return new URL("json/2/res.partner/search_read", `${baseUrl.href.replace(/\/$/, "")}/`);
};

export const parseOdooDemoSmokeConfig = (environment = process.env) => {
  const database = environment.ODOO_DATABASE?.trim();
  return {
    url: endpointFor(required(environment, "ODOO_URL")),
    ...(database ? { database } : {}),
    apiKey: required(environment, "ODOO_API_KEY_RPC"),
    timeoutMs: timeoutMs(environment)
  };
};

export const runOdooDemoSmoke = async (config, fetchImpl = fetch) => {
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchImpl(config.url, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
        ...(config.database ? { "x-odoo-database": config.database } : {})
      },
      body: JSON.stringify({ domain: [], fields: ["id"], limit: 1 })
    });
    if (!response.ok) throw new Error(`Odoo JSON-2 request failed with HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload))
      throw new Error("Odoo JSON-2 returned an unexpected response shape");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error("Odoo JSON-2 smoke check timed out");
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const run = async () => {
  await runOdooDemoSmoke(parseOdooDemoSmokeConfig());
  // Do not print records: even a demo database can contain personal data.
  process.stdout.write("Odoo JSON-2 smoke check passed.\n");
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void run().catch((error) => {
    // The command intentionally never prints API keys, request headers, or response bodies.
    process.stderr.write(
      `${error instanceof Error ? error.message : "Odoo JSON-2 smoke check failed"}\n`
    );
    process.exitCode = 1;
  });
}

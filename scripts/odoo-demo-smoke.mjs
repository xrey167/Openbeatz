const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

const timeoutMs = () => {
  const value = Number(process.env.ODOO_REQUEST_TIMEOUT_MS ?? "10000");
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

const run = async () => {
  const url = endpointFor(required("ODOO_URL"));
  const database = required("ODOO_DATABASE");
  const apiKey = required("ODOO_API_KEY_RPC");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "x-odoo-database": database
      },
      body: JSON.stringify({ domain: [], fields: ["id"], limit: 1 })
    });
    if (!response.ok) throw new Error(`Odoo JSON-2 request failed with HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload))
      throw new Error("Odoo JSON-2 returned an unexpected response shape");
    // Do not print records: even a demo database can contain personal data.
    process.stdout.write("Odoo JSON-2 smoke check passed.\n");
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Odoo JSON-2 smoke check timed out"
        : error instanceof Error
          ? error.message
          : "Odoo JSON-2 smoke check failed";
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
};

void run().catch((error) => {
  // The command intentionally never prints API keys, request headers, or response bodies.
  process.stderr.write(
    `${error instanceof Error ? error.message : "Odoo JSON-2 smoke check failed"}\n`
  );
  process.exitCode = 1;
});

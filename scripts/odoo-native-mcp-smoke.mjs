const requestTimeoutMs = () => {
  const raw = process.env.ODOO_REQUEST_TIMEOUT_MS?.trim();
  if (!raw) return 10_000;
  const timeoutMs = Number(raw);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000)
    throw new Error("ODOO_REQUEST_TIMEOUT_MS must be an integer between 1 and 60000");
  return timeoutMs;
};

const endpointFor = (rawUrl) => {
  let baseUrl;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new Error("ODOO_URL must be an absolute HTTPS URL");
  }
  if (
    baseUrl.protocol !== "https:" ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  )
    throw new Error("ODOO_URL must be a credential-free HTTPS URL without a query or fragment");
  return new URL("mcp", `${baseUrl.href.replace(/\/$/, "")}/`);
};

const post = async (endpoint, apiKey, database, payload, sessionId, protocolVersion) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs());
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        ...(database ? { "x-odoo-database": database } : {}),
        ...(sessionId ? { "mcp-session-id": sessionId } : {}),
        ...(protocolVersion ? { "mcp-protocol-version": protocolVersion } : {})
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok)
      throw new Error(`Native Odoo MCP request failed with HTTP ${response.status}`);
    return {
      response,
      finish: () => clearTimeout(timeout),
      timedOut: () => controller.signal.aborted
    };
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Native Odoo MCP request timed out");
    throw error;
  }
};

const responsePayload = async ({ response, finish, timedOut }) => {
  try {
    const type = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (type === "application/json") return response.json();
    if (type !== "text/event-stream")
      throw new Error("Native Odoo MCP returned an unexpected content type");
    const text = await response.text();
    const data = text
      .split(/\r?\n\r?\n/)
      .flatMap((event) => event.split(/\r?\n/))
      .find((line) => line.startsWith("data:"))
      ?.slice(5)
      .trim();
    if (!data) throw new Error("Native Odoo MCP returned an empty event stream");
    try {
      return JSON.parse(data);
    } catch {
      throw new Error("Native Odoo MCP returned invalid event JSON");
    }
  } catch (error) {
    if (timedOut()) throw new Error("Native Odoo MCP request timed out");
    throw error;
  } finally {
    finish();
  }
};

const resultFor = (payload, operation) => {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload))
    throw new Error(`Native Odoo MCP returned an invalid ${operation} response`);
  const result = payload.result;
  if (typeof result !== "object" || result === null || Array.isArray(result))
    throw new Error(`Native Odoo MCP did not return a ${operation} result`);
  return result;
};

const run = async () => {
  try {
    process.loadEnvFile(".env");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const endpoint = endpointFor(process.env.ODOO_URL?.trim() || "https://openbeatz.odoo.com");
  const apiKey =
    process.env.ODOO_API_KEY_MCP?.trim() || process.env.OpenBeatz_AI_Bot_API_KEY_MCP?.trim();
  if (!apiKey) throw new Error("ODOO_API_KEY_MCP is required");
  const database = process.env.ODOO_DATABASE?.trim();
  const initializeRequest = await post(endpoint, apiKey, database, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "openbeatz-local-smoke", version: "0.0.0" }
    }
  });
  const initialize = resultFor(await responsePayload(initializeRequest), "initialize");
  if (typeof initialize.protocolVersion !== "string")
    throw new Error("Native Odoo MCP did not negotiate a protocol version");
  const sessionId = initializeRequest.response.headers.get("mcp-session-id") ?? undefined;
  const initializedRequest = await post(
    endpoint,
    apiKey,
    database,
    { jsonrpc: "2.0", method: "notifications/initialized" },
    sessionId,
    initialize.protocolVersion
  );
  initializedRequest.finish();
  const toolsRequest = await post(
    endpoint,
    apiKey,
    database,
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    sessionId,
    initialize.protocolVersion
  );
  const tools = resultFor(await responsePayload(toolsRequest), "tools/list").tools;
  if (!Array.isArray(tools)) throw new Error("Native Odoo MCP did not return a tools array");
  // Tool definitions may describe business data. Report only their count.
  process.stdout.write(`Native Odoo MCP smoke check passed (${tools.length} tools available).\n`);
};

void run().catch((error) => {
  // The command intentionally never prints keys, request headers, response bodies, or tool definitions.
  process.stderr.write(
    `${error instanceof Error ? error.message : "Native Odoo MCP smoke check failed"}\n`
  );
  process.exitCode = 1;
});

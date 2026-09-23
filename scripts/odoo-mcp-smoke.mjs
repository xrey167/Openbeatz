const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};
const endpoint = (base) => {
  const normalized = base.trim().replace(/\/$/, "");
  return normalized.endsWith("/mcp") ? normalized : `${normalized}/mcp`;
};
const rpc = async (url, token, database, request, options = {}) => {
  const { timeoutMs = 10_000, sessionId, protocolVersion, notification = false } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint(url), {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        ...(database ? { "x-odoo-database": database } : {}),
        ...(sessionId ? { "mcp-session-id": sessionId } : {}),
        ...(protocolVersion ? { "mcp-protocol-version": protocolVersion } : {})
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...(notification ? {} : { id: request.id ?? 1 }), ...request }),
      signal: controller.signal
    });
    return { response, body: await response.text(), sessionId: response.headers.get("mcp-session-id") };
  } finally { clearTimeout(timer); }
};

const nativeUrl = required("ODOO_NATIVE_MCP_URL");
const nativeToken = required("ODOO_NATIVE_MCP_TOKEN");
const database = required("ODOO_SMOKE_DATABASE");
const initialize = await rpc(nativeUrl, nativeToken, database, { method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "openbeatz-smoke", version: "1" } } });
if (!initialize.response.ok || !initialize.body.includes("protocolVersion")) throw new Error("Native Odoo MCP initialization failed");
const initialized = JSON.parse(initialize.body);
const protocolVersion = initialized.result?.protocolVersion;
if (typeof protocolVersion !== "string") throw new Error("Native Odoo MCP did not negotiate a protocol version");
const nativeConnection = { sessionId: initialize.sessionId ?? undefined, protocolVersion };
await rpc(nativeUrl, nativeToken, database, { method: "notifications/initialized" }, { ...nativeConnection, notification: true });
const tools = await rpc(nativeUrl, nativeToken, database, { id: 2, method: "tools/list", params: {} }, nativeConnection);
if (!tools.response.ok || !tools.body.includes("tools")) throw new Error("Native Odoo MCP tools/list failed");
const rejected = await rpc(nativeUrl, "invalid-token", database, { id: 3, method: "tools/list", params: {} });
if (rejected.response.ok) throw new Error("Native Odoo MCP accepted an invalid token");

if (process.env.ODOO_MCP_BRIDGE_URL && process.env.MCP_GATEWAY_BEARER_TOKEN) {
  const bridge = await rpc(process.env.ODOO_MCP_BRIDGE_URL, process.env.MCP_GATEWAY_BEARER_TOKEN, undefined, { method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "openbeatz-smoke", version: "1" } } });
  if (!bridge.response.ok) throw new Error("Reference bridge initialization failed");
  const unauthorized = await rpc(process.env.ODOO_MCP_BRIDGE_URL, "invalid-token", undefined, { method: "tools/list", params: {} });
  if (unauthorized.response.status !== 401) throw new Error("Reference bridge did not reject invalid token");
}

if (process.env.ODOO_SMOKE_DELAY_PROXY_URL) {
  let timedOut = false;
  try { await rpc(process.env.ODOO_SMOKE_DELAY_PROXY_URL, nativeToken, database, { method: "tools/list", params: {} }, { ...nativeConnection, timeoutMs: 50 }); } catch (error) { timedOut = error?.name === "AbortError"; }
  if (!timedOut) throw new Error("Delay proxy did not produce deterministic timeout");
}
console.log("Odoo MCP staging smoke passed");

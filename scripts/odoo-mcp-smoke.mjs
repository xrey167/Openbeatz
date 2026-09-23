const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};
const endpoint = (base) => {
  const normalized = base.trim().replace(/\/$/, "");
  return normalized.endsWith("/mcp") ? normalized : `${normalized}/mcp`;
};
const serviceToken = async () => {
  const issuer = process.env.OIDC_ISSUER;
  const clientId = process.env.OIDC_SERVICE_CLIENT_ID;
  const clientSecret = process.env.OIDC_SERVICE_CLIENT_SECRET;
  if (!issuer || !clientId || !clientSecret) return undefined;
  const discoveryResponse = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, {
    headers: { accept: "application/json" }
  });
  if (!discoveryResponse.ok) throw new Error("OIDC discovery for bridge smoke failed");
  const discovery = await discoveryResponse.json();
  if (typeof discovery.token_endpoint !== "string")
    throw new Error("OIDC discovery did not provide a token endpoint");
  const response = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: {
      accept: "application/json",
      authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      ...(process.env.OIDC_SERVICE_SCOPES ? { scope: process.env.OIDC_SERVICE_SCOPES } : {})
    })
  });
  if (!response.ok) throw new Error("OIDC service-token request for bridge smoke failed");
  const payload = await response.json();
  if (typeof payload.access_token !== "string" || payload.access_token.length === 0)
    throw new Error("OIDC service-token response did not contain an access token");
  return payload.access_token;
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
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: request.id ?? 1 }),
        ...request
      }),
      signal: controller.signal
    });
    return {
      response,
      body: await response.text(),
      sessionId: response.headers.get("mcp-session-id")
    };
  } finally {
    clearTimeout(timer);
  }
};

const nativeUrl = required("ODOO_NATIVE_MCP_URL");
const nativeToken = required("ODOO_NATIVE_MCP_TOKEN");
const database = required("ODOO_SMOKE_DATABASE");
const initialize = await rpc(nativeUrl, nativeToken, database, {
  method: "initialize",
  params: {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "openbeatz-smoke", version: "1" }
  }
});
if (!initialize.response.ok || !initialize.body.includes("protocolVersion"))
  throw new Error("Native Odoo MCP initialization failed");
const initialized = JSON.parse(initialize.body);
const protocolVersion = initialized.result?.protocolVersion;
if (typeof protocolVersion !== "string")
  throw new Error("Native Odoo MCP did not negotiate a protocol version");
const nativeConnection = { sessionId: initialize.sessionId ?? undefined, protocolVersion };
await rpc(
  nativeUrl,
  nativeToken,
  database,
  { method: "notifications/initialized" },
  { ...nativeConnection, notification: true }
);
const tools = await rpc(
  nativeUrl,
  nativeToken,
  database,
  { id: 2, method: "tools/list", params: {} },
  nativeConnection
);
if (!tools.response.ok || !tools.body.includes("tools"))
  throw new Error("Native Odoo MCP tools/list failed");
const rejected = await rpc(nativeUrl, "invalid-token", database, {
  id: 3,
  method: "tools/list",
  params: {}
});
if (rejected.response.ok) throw new Error("Native Odoo MCP accepted an invalid token");

const bridgeToken = process.env.MCP_GATEWAY_BEARER_TOKEN ?? (await serviceToken());
if (process.env.ODOO_MCP_BRIDGE_URL && !bridgeToken)
  throw new Error("Bridge smoke requires OIDC service credentials or a transition gateway token");
if (process.env.ODOO_MCP_BRIDGE_URL && bridgeToken) {
  const bridge = await rpc(
    process.env.ODOO_MCP_BRIDGE_URL,
    bridgeToken,
    undefined,
    {
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "openbeatz-smoke", version: "1" }
      }
    }
  );
  if (!bridge.response.ok || !bridge.body.includes("protocolVersion"))
    throw new Error("Reference bridge initialization failed");
  const bridgeInitialized = JSON.parse(bridge.body);
  const bridgeProtocolVersion = bridgeInitialized.result?.protocolVersion;
  if (typeof bridgeProtocolVersion !== "string")
    throw new Error("Reference bridge did not negotiate a protocol version");
  const bridgeConnection = {
    sessionId: bridge.sessionId ?? undefined,
    protocolVersion: bridgeProtocolVersion
  };
  await rpc(
    process.env.ODOO_MCP_BRIDGE_URL,
    bridgeToken,
    undefined,
    { method: "notifications/initialized" },
    { ...bridgeConnection, notification: true }
  );
  const bridgeTools = await rpc(
    process.env.ODOO_MCP_BRIDGE_URL,
    bridgeToken,
    undefined,
    { id: 4, method: "tools/list", params: {} },
    bridgeConnection
  );
  if (
    !bridgeTools.response.ok ||
    !["odoo_get_current_context", "odoo_list_models", "odoo_aggregate_records"].every((name) =>
      bridgeTools.body.includes(name)
    )
  )
    throw new Error("Reference bridge did not expose the safe discovery and aggregation tools");
  const context = await rpc(
    process.env.ODOO_MCP_BRIDGE_URL,
    process.env.MCP_GATEWAY_BEARER_TOKEN,
    undefined,
    { id: 5, method: "tools/call", params: { name: "odoo_get_current_context", arguments: {} } },
    bridgeConnection
  );
  if (!context.response.ok || !context.body.includes("userId"))
    throw new Error("Reference bridge current-context call failed");
  if (process.env.ODOO_SMOKE_POLICY_MODEL) {
    const aggregate = await rpc(
      process.env.ODOO_MCP_BRIDGE_URL,
      process.env.MCP_GATEWAY_BEARER_TOKEN,
      undefined,
      {
        id: 6,
        method: "tools/call",
        params: {
          name: "odoo_aggregate_records",
          arguments: { model: process.env.ODOO_SMOKE_POLICY_MODEL, domain: [] }
        }
      },
      bridgeConnection
    );
    if (!aggregate.response.ok || !aggregate.body.includes("groups"))
      throw new Error("Reference bridge aggregate call failed");
  }
  const unauthorized = await rpc(process.env.ODOO_MCP_BRIDGE_URL, "invalid-token", undefined, {
    method: "tools/list",
    params: {}
  });
  if (unauthorized.response.status !== 401)
    throw new Error("Reference bridge did not reject invalid token");
}

if (process.env.ODOO_SMOKE_DELAY_PROXY_URL) {
  let timedOut = false;
  try {
    await rpc(
      process.env.ODOO_SMOKE_DELAY_PROXY_URL,
      nativeToken,
      database,
      { method: "tools/list", params: {} },
      { ...nativeConnection, timeoutMs: 50 }
    );
  } catch (error) {
    timedOut = error?.name === "AbortError";
  }
  if (!timedOut) throw new Error("Delay proxy did not produce deterministic timeout");
}
console.log("Odoo MCP staging smoke passed");

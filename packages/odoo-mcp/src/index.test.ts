import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { OdooClient, type OdooFetch } from "@openbeatz/odoo-client";
import {
  createOdooMcpServer,
  isBridgeAuthorized,
  isOdooMcpClientOptions,
  isOdooToolPolicy,
  OdooMcpClient,
  OdooToolService,
  parseOdooMcpBridgeConfig,
  parseOdooMcpClientOptions,
  type McpFetch,
  type OdooToolPolicy
} from "./index.js";

const odooFor = (fetch: OdooFetch) =>
  new OdooClient({
    url: "https://odoo.example.test",
    database: "openbeatz",
    login: "integration@example.test",
    credential: "api-key",
    fetch
  });

const odooResponse = (request: Record<string, unknown>, result: unknown) =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ jsonrpc: "2.0", id: request.id, result })
  });

describe("OdooMcpClient", () => {
  it("exports matching runtime parser and type guard for client configuration", () => {
    const options = {
      url: "https://odoo.example.test",
      bearerToken: "native-token",
      database: "openbeatz",
      requestTimeoutMs: 1_000
    };
    expect(isOdooMcpClientOptions(options)).toBe(true);
    expect(parseOdooMcpClientOptions(options)).toEqual(options);
    expect(isOdooMcpClientOptions({ url: "not-a-url" })).toBe(false);
    expect(() => parseOdooMcpClientOptions({ url: "not-a-url" })).toThrow("validation");
  });
  it("uses Odoo's native MCP endpoint, authentication, database routing, and session", async () => {
    const requests: Array<{
      url: string;
      headers: Readonly<Record<string, string>>;
      body: string;
    }> = [];
    const fetch: McpFetch = (url, init) => {
      requests.push({ url, headers: init.headers, body: init.body });
      const request = JSON.parse(init.body) as { method: string };
      if (request.method === "initialize")
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: (name: string) => (name === "mcp-session-id" ? "session-42" : null) },
          json: () =>
            Promise.resolve({
              jsonrpc: "2.0",
              result: {
                protocolVersion: "2025-11-25",
                capabilities: { tools: {} },
                serverInfo: { name: "odoo", version: "19.0" }
              }
            })
        });
      if (request.method === "notifications/initialized")
        return Promise.resolve({ ok: true, status: 202 });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            jsonrpc: "2.0",
            result: { tools: [{ name: "search_records", inputSchema: { type: "object" } }] }
          })
      });
    };
    const client = new OdooMcpClient({
      url: "https://odoo.example.test/",
      bearerToken: "mcp-key",
      database: "openbeatz",
      fetch
    });

    await expect(client.initialize({ name: "openbeatz", version: "0.1.0" })).resolves.toMatchObject(
      {
        serverInfo: { name: "odoo" }
      }
    );
    await expect(client.listTools()).resolves.toEqual([
      { name: "search_records", inputSchema: { type: "object" } }
    ]);

    expect(requests[0]).toMatchObject({
      url: "https://odoo.example.test/mcp",
      headers: { authorization: "Bearer mcp-key", "x-odoo-database": "openbeatz" }
    });
    expect(JSON.parse(requests[1]?.body ?? "")).toEqual({
      jsonrpc: "2.0",
      method: "notifications/initialized"
    });
    expect(requests[1]?.headers).toMatchObject({
      "mcp-session-id": "session-42",
      "mcp-protocol-version": "2025-11-25"
    });
    expect(requests[2]?.headers).toMatchObject({
      "mcp-session-id": "session-42",
      "mcp-protocol-version": "2025-11-25"
    });
  });

  it("decodes MCP responses sent as Server-Sent Events", async () => {
    const fetch: McpFetch = (_url, init) => {
      const request = JSON.parse(init.body) as { method: string };
      if (request.method === "initialize")
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: {
            get: (name: string) =>
              name === "content-type"
                ? "application/json"
                : name === "mcp-session-id"
                  ? "session-42"
                  : null
          },
          json: () =>
            Promise.resolve({
              jsonrpc: "2.0",
              result: { protocolVersion: "2025-11-25", capabilities: {} }
            })
        });
      if (request.method === "notifications/initialized")
        return Promise.resolve({ ok: true, status: 202 });
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: (name: string) => (name === "content-type" ? "text/event-stream" : null) },
        text: () =>
          Promise.resolve(
            'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"search_records","inputSchema":{"type":"object"}}]}}\n\n'
          )
      });
    };
    const client = new OdooMcpClient({ url: "https://odoo.example.test", fetch });

    await client.initialize({ name: "openbeatz", version: "0.1.0" });
    await expect(client.listTools()).resolves.toEqual([
      { name: "search_records", inputSchema: { type: "object" } }
    ]);
  });
});

describe("OdooToolService", () => {
  const policy: OdooToolPolicy = {
    models: ["res.partner"],
    allowCreate: true,
    allowWrite: true
  };

  it("exposes policy-enabled MCP operations and can invoke them directly", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = odooFor((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      calls.push(request);
      const params = request.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return odooResponse(request, 42);
      return odooResponse(request, [{ id: 7, name: "Ada" }]);
    });
    const tools = new OdooToolService(client, policy);

    await expect(
      tools.callTool("odoo_search_records", {
        model: "res.partner",
        domain: [["email", "=", "ada@example.test"]],
        fields: ["name"],
        limit: 10
      })
    ).resolves.toEqual([{ id: 7, name: "Ada" }]);

    expect(tools.listTools().map((tool) => tool.name)).toEqual([
      "odoo_search_records",
      "odoo_read_records",
      "odoo_create_record",
      "odoo_update_records",
      "odoo_get_model_fields"
    ]);
    expect((calls[1]?.params as { args: unknown[] }).args.slice(3, 7)).toEqual([
      "res.partner",
      "search_read",
      [[["email", "=", "ada@example.test"]]],
      { fields: ["name"], limit: 10 }
    ]);
  });

  it("refuses models and arbitrary method calls that are not in policy", async () => {
    const tools = new OdooToolService(
      odooFor(() => Promise.reject(new Error("must not call Odoo"))),
      policy
    );

    await expect(
      tools.callTool("odoo_read_records", { model: "res.users", ids: [1] })
    ).rejects.toThrow("not allowed");
    await expect(
      tools.callTool("odoo_call_model_method", { model: "res.partner", method: "action_archive" })
    ).rejects.toThrow("not enabled");
  });

  it("registers the policy-enabled tools with a real MCP SDK server", async () => {
    const server = createOdooMcpServer(
      odooFor(() => Promise.reject(new Error("tool calls are not part of this listing test"))),
      { policy }
    );
    const client = new Client({ name: "test-client", version: "0.1.0" });
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual([
        "odoo_search_records",
        "odoo_read_records",
        "odoo_create_record",
        "odoo_update_records",
        "odoo_get_model_fields"
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("Odoo MCP bridge configuration", () => {
  const environment = {
    ODOO_URL: "https://odoo.example.test",
    ODOO_DATABASE: "openbeatz",
    ODOO_LOGIN: "integration@example.test",
    ODOO_CREDENTIAL: "odoo-api-key",
    ODOO_REQUEST_TIMEOUT_MS: "1000",
    MCP_GATEWAY_BEARER_TOKEN: "0123456789abcdef0123456789abcdef",
    ODOO_MCP_POLICY_JSON: '{"models":["res.partner"]}'
  };

  it("validates bridge environment and supports overlapping gateway-token rotation", () => {
    const config = parseOdooMcpBridgeConfig({
      ...environment,
      MCP_GATEWAY_PREVIOUS_BEARER_TOKEN: "abcdef0123456789abcdef0123456789"
    });
    expect(isOdooToolPolicy(config.policy)).toBe(true);
    expect(isBridgeAuthorized("Bearer 0123456789abcdef0123456789abcdef", config)).toBe(true);
    expect(isBridgeAuthorized("Bearer abcdef0123456789abcdef0123456789", config)).toBe(true);
    expect(isBridgeAuthorized("Bearer invalid", config)).toBe(false);
  });

  it("rejects invalid policy documents before a bridge can start", () => {
    expect(() =>
      parseOdooMcpBridgeConfig({
        ...environment,
        ODOO_MCP_POLICY_JSON: '{"models":[]}'
      })
    ).toThrow("validation");
  });
});

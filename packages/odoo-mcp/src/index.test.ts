import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { OdooClient, type OdooFetch } from "@openbeatz/odoo-client";
import {
  authorizeBridgeRequest,
  createOdooMcpServer,
  isBridgeAuthorized,
  isOdooModelPolicy,
  isOdooMcpClientOptions,
  isOdooToolPolicy,
  OdooMcpClient,
  OdooToolService,
  parseOdooMcpBridgeConfig,
  parseOdooModelPolicy,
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
    ).resolves.toEqual({ records: [{ id: 7, name: "Ada" }], truncated: false });

    expect(tools.listTools().map((tool) => tool.name)).toEqual([
      "odoo_search_records",
      "odoo_read_records",
      "odoo_create_record",
      "odoo_update_records",
      "odoo_get_model_fields",
      "odoo_get_current_context",
      "odoo_list_models",
      "odoo_list_resource_templates",
      "odoo_aggregate_records"
    ]);
    expect((calls[1]?.params as { args: unknown[] }).args.slice(3, 7)).toEqual([
      "res.partner",
      "search_read",
      [[["email", "=", "ada@example.test"]]],
      { fields: ["name"], limit: 11 }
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
        "odoo_get_model_fields",
        "odoo_get_current_context",
        "odoo_list_models",
        "odoo_list_resource_templates",
        "odoo_aggregate_records"
      ]);
      const { resourceTemplates } = await client.listResourceTemplates();
      expect(resourceTemplates.map((template) => template.uriTemplate)).toEqual([
        "odoo://models/{model}/records/{id}",
        "odoo://models/{model}/search{?domain,limit,offset}",
        "odoo://models/{model}/count{?domain}",
        "odoo://models/{model}/fields"
      ]);
      const result = await client.callTool({ name: "odoo_list_models", arguments: {} });
      expect(result.structuredContent).toEqual({
        result: [
          {
            model: "res.partner",
            operations: ["read", "search", "metadata", "aggregate", "create", "write"]
          }
        ],
        metadata: { itemCount: 1 }
      });
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("enforces model-specific fields and method restrictions while exposing safe discovery", async () => {
    const strictPolicy: OdooToolPolicy = {
      models: ["res.partner"],
      allowModelMethods: true,
      modelPolicies: [
        {
          model: "res.partner",
          operations: ["read", "search", "metadata", "aggregate", "method"],
          readFields: ["id", "name"],
          allowedMethods: ["action_archive"],
          maxRecords: 1
        }
      ]
    };
    const client = odooFor((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const params = request.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return odooResponse(request, 42);
      if (params.method === "version") return odooResponse(request, { server_version: "19.0" });
      if (params.args[4] === "formatted_read_group") return odooResponse(request, [{ __count: 2 }]);
      return odooResponse(request, [{ id: 7, name: "Ada", api_key: "must-not-leak" }]);
    });
    const tools = new OdooToolService(client, strictPolicy);

    await expect(
      tools.callTool("odoo_search_records", { model: "res.partner", fields: ["name"] })
    ).resolves.toEqual({ records: [{ id: 7, name: "Ada" }], truncated: false });
    await expect(
      tools.callTool("odoo_search_records", { model: "res.partner", fields: ["api_key"] })
    ).rejects.toThrow("read-field policy");
    await expect(
      tools.callTool("odoo_call_model_method", { model: "res.partner", method: "unlink" })
    ).rejects.toThrow("blocked");
    await expect(
      tools.callTool("odoo_aggregate_records", { model: "res.partner" })
    ).resolves.toMatchObject({
      groups: [{ values: {}, count: 2 }],
      hasMore: false
    });
    await expect(tools.callTool("odoo_list_models", {})).resolves.toEqual([
      {
        model: "res.partner",
        operations: ["read", "search", "metadata", "aggregate", "method"],
        readableFields: ["id", "name"]
      }
    ]);
  });

  it("bounds omitted search limits and reports deterministic continuation metadata", async () => {
    const calls: Record<string, unknown>[] = [];
    const tools = new OdooToolService(
      odooFor((_url, init) => {
        const request = JSON.parse(init.body) as Record<string, unknown>;
        calls.push(request);
        const params = request.params as { method: string; args: unknown[] };
        if (params.method === "authenticate") return odooResponse(request, 42);
        if (params.args[4] === "fields_get") return odooResponse(request, { id: {}, name: {} });
        return odooResponse(request, [
          { id: 1, name: "Ada" },
          { id: 2, name: "Bea" }
        ]);
      }),
      {
        models: ["res.partner"],
        modelPolicies: [{ model: "res.partner", maxRecords: 1, maxResponseBytes: 20_000 }]
      }
    );

    await expect(tools.callTool("odoo_search_records", { model: "res.partner" })).resolves.toEqual({
      records: [{ id: 1, name: "Ada" }],
      truncated: true,
      nextOffset: 1,
      truncationReason: "record_limit"
    });
    const search = calls.find(
      (call) => (call.params as { args: unknown[] }).args[4] === "search_read"
    );
    expect((search?.params as { args: unknown[] }).args.at(-1)).toEqual({
      fields: ["id", "name"],
      limit: 2
    });
    await expect(
      tools.readResource(new URL("odoo://models/res.partner/search"))
    ).resolves.toMatchObject({
      mimeType: "application/json"
    });
    const resourceSearch = calls
      .filter((call) => (call.params as { args: unknown[] }).args[4] === "search_read")
      .at(-1);
    expect((resourceSearch?.params as { args: unknown[] }).args.at(-1)).toEqual({
      fields: ["id", "name"],
      limit: 2
    });
  });

  it("marks byte-limited reads as truncated without offering an unsafe continuation", async () => {
    const tools = new OdooToolService(
      odooFor((_url, init) => {
        const request = JSON.parse(init.body) as Record<string, unknown>;
        const params = request.params as { method: string };
        if (params.method === "authenticate") return odooResponse(request, 42);
        return odooResponse(request, [{ id: 1, name: "A response too large for the policy" }]);
      }),
      {
        models: ["res.partner"],
        modelPolicies: [{ model: "res.partner", maxResponseBytes: 1 }]
      }
    );

    await expect(
      tools.callTool("odoo_read_records", {
        model: "res.partner",
        ids: [1],
        fields: ["id", "name"]
      })
    ).resolves.toEqual({ records: [], truncated: true, truncationReason: "response_bytes" });
  });

  it("blocks protected fields in domains, ordering, and aggregate expressions before Odoo", async () => {
    const tools = new OdooToolService(
      odooFor(() => Promise.reject(new Error("must not call Odoo"))),
      {
        models: ["res.partner"],
        modelPolicies: [
          {
            model: "res.partner",
            operations: ["search", "aggregate"],
            readFields: ["id", "name"]
          }
        ]
      }
    );

    await expect(
      tools.callTool("odoo_search_records", {
        model: "res.partner",
        domain: [["api_key", "!=", false]]
      })
    ).rejects.toThrow("read-field policy");
    await expect(
      tools.callTool("odoo_search_records", { model: "res.partner", order: "api_key desc" })
    ).rejects.toThrow("read-field policy");
    await expect(
      tools.callTool("odoo_aggregate_records", {
        model: "res.partner",
        aggregates: ["api_key:count"]
      })
    ).rejects.toThrow("read-field policy");
  });

  it("rejects oversized mutation batches without applying a partial write", async () => {
    const tools = new OdooToolService(
      odooFor(() => Promise.reject(new Error("must not call Odoo"))),
      {
        models: ["res.partner"],
        allowWrite: true,
        allowDelete: true,
        modelPolicies: [{ model: "res.partner", operations: ["write", "delete"], maxRecords: 1 }]
      }
    );

    await expect(
      tools.callTool("odoo_update_records", { model: "res.partner", ids: [1, 2], values: {} })
    ).rejects.toThrow("exceeding the 1-record policy limit");
    await expect(
      tools.callTool("odoo_delete_records", { model: "res.partner", ids: [1, 2] })
    ).rejects.toThrow("exceeding the 1-record policy limit");
  });

  it("does not advertise legacy writes excluded by every per-model rule", async () => {
    const server = createOdooMcpServer(
      odooFor(() => Promise.reject(new Error("tool calls are not part of this listing test"))),
      {
        policy: {
          models: ["res.partner"],
          allowWrite: true,
          modelPolicies: [{ model: "res.partner", operations: ["read"] }]
        }
      }
    );
    const client = new Client({ name: "test-client", version: "0.1.0" });
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).not.toContain("odoo_update_records");
      expect(tools.map((tool) => tool.name)).toContain("odoo_read_records");
      const { resourceTemplates } = await client.listResourceTemplates();
      expect(resourceTemplates.map((template) => template.uriTemplate)).toEqual([
        "odoo://models/{model}/records/{id}"
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("validates resource URIs and keeps binary data behind an explicit policy", async () => {
    const client = odooFor((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const params = request.params as { method: string };
      if (params.method === "authenticate") return odooResponse(request, 42);
      return odooResponse(request, [{ id: 7, name: "Ada" }]);
    });
    const tools = new OdooToolService(client, { models: ["res.partner", "ir.attachment"] });
    await expect(
      tools.readResource(new URL("odoo://models/res.partner/records/7?fields=name"))
    ).resolves.toMatchObject({
      mimeType: "application/json"
    });
    await expect(tools.readResource(new URL("odoo://attachments/7"))).rejects.toThrow(
      "not allowed"
    );
    await expect(
      tools.readResource(new URL("odoo://models/res.partner/records/not-a-number"))
    ).rejects.toThrow("positive integer");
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
      BIND_HOST: "127.0.0.1",
      MCP_GATEWAY_PREVIOUS_BEARER_TOKEN: "abcdef0123456789abcdef0123456789"
    });
    expect(isOdooToolPolicy(config.policy)).toBe(true);
    expect(config.bindHost).toBe("127.0.0.1");
    expect(isBridgeAuthorized("Bearer 0123456789abcdef0123456789abcdef", config)).toBe(true);
    expect(isBridgeAuthorized("Bearer abcdef0123456789abcdef0123456789", config)).toBe(true);
    expect(isBridgeAuthorized("Bearer invalid", config)).toBe(false);
  });

  it("accepts a verified OIDC service caller only when it has every required bridge scope", async () => {
    const config = parseOdooMcpBridgeConfig({
      ...environment,
      MCP_GATEWAY_BEARER_TOKEN: undefined,
      OIDC_ISSUER: "https://identity.example.test/realms/openbeatz",
      OIDC_AUDIENCE: "odoo-mcp",
      OIDC_REQUIRED_SCOPES: "odoo-mcp.invoke odoo-api.read"
    });
    const identity = {
      subject: "service-account-gateway",
      issuer: "https://identity.example.test/realms/openbeatz",
      audience: ["odoo-mcp"],
      expiresAt: 2_000_000_000,
      issuedAt: 1_999_999_000,
      authorizedParty: "mcp-gateway",
      scopes: ["odoo-mcp.invoke", "odoo-api.read"],
      realmRoles: [],
      resourceRoles: {},
      claims: {}
    };
    await expect(
      authorizeBridgeRequest("Bearer signed-token", config, {
        verify: () => Promise.resolve(identity)
      })
    ).resolves.toEqual({ callerId: "mcp-gateway", mechanism: "oidc" });
    await expect(
      authorizeBridgeRequest("Bearer signed-token", config, {
        verify: () => Promise.resolve({ ...identity, scopes: ["odoo-mcp.invoke"] })
      })
    ).rejects.toMatchObject({ kind: "insufficient_scope" });
  });

  it("rejects invalid policy documents before a bridge can start", () => {
    expect(() =>
      parseOdooMcpBridgeConfig({
        ...environment,
        ODOO_MCP_POLICY_JSON: '{"models":[]}'
      })
    ).toThrow("validation");
  });

  it("validates additive per-model policies without allowing undeclared method calls", () => {
    const rule = {
      model: "res.partner",
      operations: ["read", "search"],
      readFields: ["id", "name"]
    };
    expect(isOdooModelPolicy(rule)).toBe(true);
    expect(parseOdooModelPolicy(rule)).toEqual(rule);
    expect(isOdooModelPolicy({ ...rule, allowedMethods: ["action_archive"] })).toBe(false);
    expect(() => parseOdooModelPolicy({ ...rule, allowedMethods: ["action_archive"] })).toThrow(
      "validation"
    );
  });
});

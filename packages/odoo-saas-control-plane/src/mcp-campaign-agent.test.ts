import { describe, expect, it } from "vitest";
import { McpCampaignAgent } from "./mcp-campaign-agent.js";

const provider = {
  code: "example",
  authorizationUrl: "https://provider.example.test/authorize",
  tokenUrl: "https://provider.example.test/token",
  userinfoUrl: "https://provider.example.test/userinfo",
  issuer: "https://provider.example.test",
  jwksUrl: "https://provider.example.test/jwks",
  clientId: "control-plane",
  redirectUri: "https://ai.openbeatz.example.test/v1/oauth/callback/example",
  scopes: ["openid"],
  capabilities: ["campaign_assistance"],
  priority: 1,
  health: "healthy" as const
};

const parseBody = (body: BodyInit | null | undefined): unknown => {
  if (typeof body !== "string") throw new Error("MCP request body was not serialized");
  return JSON.parse(body) as unknown;
};

describe("McpCampaignAgent", () => {
  it("performs a token-isolated MCP handshake before it calls only the fixed tool", async () => {
    const calls: Array<{ readonly url: string; readonly init: RequestInit }> = [];
    const agent = new McpCampaignAgent({
      endpoint: "https://agent.example.test/mcp",
      allowedHosts: ["agent.example.test"],
      fetch: (url, init) => {
        calls.push({ url: String(url), init });
        const request = parseBody(init?.body) as { readonly id?: string; readonly method: string };
        if (request.method === "initialize")
          return Promise.resolve(
            new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                id: request.id,
                result: { protocolVersion: "2025-06-18", capabilities: {} }
              }),
              {
                status: 200,
                headers: { "content-type": "application/json", "mcp-session-id": "session-1" }
              }
            )
          );
        if (request.method === "notifications/initialized")
          return Promise.resolve(new Response(null, { status: 202 }));
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: request.id,
              result: {
                structuredContent: {
                  text: "Review the draft",
                  evidence: [
                    { title: "Campaign policy", url: "https://evidence.example.test/policy" }
                  ],
                  suggestedActions: [
                    { title: "Review", description: "Review this proposal in Odoo." }
                  ]
                }
              }
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      }
    });
    await expect(
      agent.respond({
        provider,
        accessToken: "provider-oauth-token",
        capability: "campaign_assistance",
        correlationId: "corr-1",
        context: { audienceCount: 42 }
      })
    ).resolves.toMatchObject({ text: "Review the draft", suggestedActions: [{ title: "Review" }] });
    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.url)).toEqual([
      "https://agent.example.test/mcp",
      "https://agent.example.test/mcp",
      "https://agent.example.test/mcp"
    ]);
    expect(calls[0]?.init.headers).toMatchObject({ authorization: "Bearer provider-oauth-token" });
    expect(parseBody(calls[0]?.init.body)).toMatchObject({ method: "initialize" });
    expect(parseBody(calls[1]?.init.body)).toMatchObject({
      method: "notifications/initialized"
    });
    expect(calls[2]?.init.headers).toMatchObject({
      authorization: "Bearer provider-oauth-token",
      "mcp-protocol-version": "2025-06-18",
      "mcp-session-id": "session-1"
    });
    const requestBody = calls[2]?.init.body;
    if (typeof requestBody !== "string") throw new Error("MCP request body was not serialized");
    expect(JSON.parse(requestBody)).toMatchObject({
      method: "tools/call",
      params: { name: "openbeatz.agent.respond", arguments: { version: "v1", requestId: "corr-1" } }
    });
  });

  it("rejects a non-allow-listed or malformed agent result", async () => {
    expect(
      () =>
        new McpCampaignAgent({
          endpoint: "https://other.example.test/mcp",
          allowedHosts: ["agent.example.test"]
        })
    ).toThrow("allow-listed");
    const agent = new McpCampaignAgent({
      endpoint: "https://agent.example.test/mcp",
      allowedHosts: ["agent.example.test"],
      fetch: () =>
        Promise.resolve(
          new Response(JSON.stringify({ jsonrpc: "2.0", id: "wrong", result: {} }), {
            status: 200
          })
        )
    });
    await expect(
      agent.respond({
        provider,
        accessToken: "token",
        capability: "campaign_assistance",
        correlationId: "corr-2",
        context: {}
      })
    ).rejects.toThrow("correlation");
  });
});

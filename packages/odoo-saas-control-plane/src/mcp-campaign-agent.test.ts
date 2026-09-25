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

describe("McpCampaignAgent", () => {
  it("uses only the fixed tool and a correlated structured response", async () => {
    let call: { url: string; init: RequestInit } | undefined;
    const agent = new McpCampaignAgent({
      endpoint: "https://agent.example.test/mcp",
      allowedHosts: ["agent.example.test"],
      fetch: (url, init) => {
        call = { url: String(url), init };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: "corr-1",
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
    expect(call?.url).toBe("https://agent.example.test/mcp");
    expect(call?.init.headers).toMatchObject({ authorization: "Bearer provider-oauth-token" });
    const requestBody = call?.init.body;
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

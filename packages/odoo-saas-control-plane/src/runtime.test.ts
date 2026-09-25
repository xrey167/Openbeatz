import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  createOdooSaasControlPlaneRuntime,
  parseOdooSaasControlPlaneRuntimeConfig
} from "./runtime.js";

const environment = {
  PORT: "3020",
  OPENBEATZ_ODOO_URL: "https://openbeatz.odoo.com",
  OPENBEATZ_ODOO_BOT_API_KEY: "odoo-transport-key",
  OPENBEATZ_OIDC_ISSUER: "https://identity.example.test",
  OPENBEATZ_OIDC_AUDIENCE: "openbeatz-ai-portal",
  OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET: "a".repeat(32),
  OPENBEATZ_AI_STORAGE_PATH: ":memory:",
  OPENBEATZ_AI_DATA_KEY_ID: "test-v1",
  OPENBEATZ_AI_DATA_KEY_BASE64: Buffer.alloc(32, 4).toString("base64url"),
  OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON: JSON.stringify([
    { oidcSubject: "corp-admin-1", odooUserId: 9, odooLogin: "admin@openbeatz.test" }
  ]),
  OPENBEATZ_AI_PROVIDERS_JSON: JSON.stringify([
    {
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
      health: "healthy"
    }
  ]),
  OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON: JSON.stringify({ example: "oauth-client-secret" }),
  OPENBEATZ_AI_ODOO_POLICY_JSON: JSON.stringify({
    requestCapabilityField: "x_studio_capability",
    requestCampaignField: "x_studio_mailing",
    requestStatusField: "x_studio_status",
    requestApprovalField: "x_studio_approval_status",
    requestProposalField: "x_studio_proposal",
    requestEvidenceField: "x_studio_evidence",
    requestSuggestedActionsField: "x_studio_suggested_actions",
    requestProviderField: "x_studio_provider",
    requestCorrelationField: "x_studio_correlation_id",
    campaignFields: [
      "state",
      "mailing_type",
      "total",
      "sent",
      "delivered",
      "opened",
      "clicked",
      "bounced"
    ],
    maximumContextBytes: 16384
  }),
  OPENBEATZ_AI_AGENT_ENDPOINT: "https://agent.example.test/mcp",
  OPENBEATZ_AI_AGENT_ALLOWED_HOSTS: "agent.example.test"
};

describe("parseOdooSaasControlPlaneRuntimeConfig", () => {
  it("keeps the documented live Odoo policy aligned with the tested Studio fields", () => {
    const template = readFileSync(
      new URL("../../../docs/odoo-online-ai-control-plane.env.example", import.meta.url),
      "utf8"
    );
    const line = template
      .split(/\r?\n/)
      .find((candidate) => candidate.startsWith("OPENBEATZ_AI_ODOO_POLICY_JSON="));
    expect(line).toBeDefined();
    const documentedPolicy = line!.slice("OPENBEATZ_AI_ODOO_POLICY_JSON=".length);

    expect(documentedPolicy).toBe(environment.OPENBEATZ_AI_ODOO_POLICY_JSON);
    expect(
      parseOdooSaasControlPlaneRuntimeConfig({
        ...environment,
        OPENBEATZ_AI_ODOO_POLICY_JSON: documentedPolicy
      }).policy
    ).toMatchObject({
      requestCapabilityField: "x_studio_capability",
      requestCampaignField: "x_studio_mailing",
      requestStatusField: "x_studio_status",
      requestApprovalField: "x_studio_approval_status",
      campaignFields: [
        "state",
        "mailing_type",
        "total",
        "sent",
        "delivered",
        "opened",
        "clicked",
        "bounced"
      ]
    });
  });

  it("accepts only deployment configuration with a complete secret and policy mapping", () => {
    expect(parseOdooSaasControlPlaneRuntimeConfig(environment)).toMatchObject({
      port: 3020,
      odooUrl: "https://openbeatz.odoo.com",
      identityMappings: [{ oidcSubject: "corp-admin-1", odooUserId: 9 }],
      policy: {
        requestCapabilityField: "x_studio_capability",
        requestCampaignField: "x_studio_mailing",
        campaignFields: [
          "state",
          "mailing_type",
          "total",
          "sent",
          "delivered",
          "opened",
          "clicked",
          "bounced"
        ]
      },
      providers: [{ code: "example" }]
    });
  });

  it("accepts the MCP-only bot credential without requiring JSON-2", () => {
    expect(
      parseOdooSaasControlPlaneRuntimeConfig({
        ...environment,
        OPENBEATZ_ODOO_BOT_API_KEY: undefined,
        OPENBEATZ_ODOO_TRANSPORT: "native-mcp",
        OPENBEATZ_ODOO_MCP_TOKEN: "mcp-only-transport-key"
      })
    ).toMatchObject({ odooTransport: "native-mcp", odooMcpToken: "mcp-only-transport-key" });
  });

  it("composes the native MCP runtime without opening an Odoo connection during initialization", async () => {
    const nativeMcp = parseOdooSaasControlPlaneRuntimeConfig({
      ...environment,
      OPENBEATZ_ODOO_BOT_API_KEY: undefined,
      OPENBEATZ_ODOO_TRANSPORT: "native-mcp",
      OPENBEATZ_ODOO_MCP_TOKEN: "mcp-only-transport-key"
    });
    const runtime = createOdooSaasControlPlaneRuntime(nativeMcp);

    expect(runtime.config.odooTransport).toBe("native-mcp");
    await expect(runtime.initialize()).resolves.toBeUndefined();
    await expect(runtime.close()).resolves.toBeUndefined();
  });

  it("fails closed for an unmapped provider secret or non-32-byte encryption key", () => {
    const missingSecret = { ...environment, OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON: "{}" };
    expect(() => parseOdooSaasControlPlaneRuntimeConfig(missingSecret)).toThrow(
      "secret is missing"
    );
    const badKey = {
      ...environment,
      OPENBEATZ_AI_DATA_KEY_BASE64: Buffer.alloc(31, 4).toString("base64url")
    };
    expect(() => parseOdooSaasControlPlaneRuntimeConfig(badKey)).toThrow("data key");
  });

  it("requires an explicit mapping to the technical Studio field names", () => {
    const missingStudioFields = {
      ...environment,
      OPENBEATZ_AI_ODOO_POLICY_JSON: JSON.stringify({ campaignFields: ["name", "state"] })
    };
    expect(() => parseOdooSaasControlPlaneRuntimeConfig(missingStudioFields)).toThrow(
      "Odoo SaaS policy failed validation"
    );
  });

  it("revalidates cross-field secret invariants when callers bypass the environment parser", () => {
    const parsed = parseOdooSaasControlPlaneRuntimeConfig(environment);
    const missingSecret = {
      ...parsed,
      providerClientSecrets: {}
    } as unknown as typeof parsed;
    expect(() => createOdooSaasControlPlaneRuntime(missingSecret)).toThrow("secret is missing");
  });

  it("loads only administrator-controlled OIDC mappings during initialization", async () => {
    const runtime = createOdooSaasControlPlaneRuntime(
      parseOdooSaasControlPlaneRuntimeConfig(environment)
    );
    await runtime.initialize();
    await expect(runtime.store.identities.findByOdooUserId(9)).resolves.toMatchObject({
      oidcSubject: "corp-admin-1"
    });
    runtime.store.close();
  });

  it("closes an initialized runtime safely before its listener has opened", async () => {
    const runtime = createOdooSaasControlPlaneRuntime(
      parseOdooSaasControlPlaneRuntimeConfig(environment)
    );
    await runtime.initialize();

    await expect(runtime.close()).resolves.toBeUndefined();
    await expect(runtime.close()).resolves.toBeUndefined();
  });

  it("rejects an agent endpoint outside its configured allow-list during offline configuration parsing", () => {
    expect(() =>
      parseOdooSaasControlPlaneRuntimeConfig({
        ...environment,
        OPENBEATZ_AI_AGENT_ENDPOINT: "https://untrusted.example.test/mcp",
        OPENBEATZ_AI_AGENT_ALLOWED_HOSTS: "agent.example.test"
      })
    ).toThrow("allow-listed");
  });
});

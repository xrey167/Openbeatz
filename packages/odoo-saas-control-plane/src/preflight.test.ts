import { describe, expect, it } from "vitest";
import {
  createOdooSaasControlPlanePreflightReport,
  isOdooSaasControlPlanePreflightReport
} from "./preflight.js";
import { parseOdooSaasControlPlaneRuntimeConfig } from "./runtime.js";

const environment = {
  OPENBEATZ_ODOO_URL: "https://openbeatz.odoo.com",
  OPENBEATZ_ODOO_BOT_API_KEY: "odoo-transport-key-must-not-appear",
  OPENBEATZ_OIDC_ISSUER: "https://identity.example.test/realms/openbeatz",
  OPENBEATZ_OIDC_AUDIENCE: "openbeatz-ai-portal",
  OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET: "s".repeat(32),
  OPENBEATZ_AI_STORAGE_PATH: ":memory:",
  OPENBEATZ_AI_DATA_KEY_ID: "test-key-v1",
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
  OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON: JSON.stringify({
    example: "oauth-client-secret-must-not-appear"
  }),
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
    campaignFields: ["state", "total"],
    maximumContextBytes: 16_384
  }),
  OPENBEATZ_AI_AGENT_ENDPOINT: "https://agent.example.test/mcp",
  OPENBEATZ_AI_AGENT_ALLOWED_HOSTS: "agent.example.test"
};

describe("createOdooSaasControlPlanePreflightReport", () => {
  it("reports a fully validated configuration without serializing secrets or identities", () => {
    const report = createOdooSaasControlPlanePreflightReport(
      parseOdooSaasControlPlaneRuntimeConfig(environment)
    );

    expect(report).toMatchObject({
      status: "ready",
      odoo: {
        origin: "https://openbeatz.odoo.com",
        databaseConfigured: false,
        transport: "json2",
        transportCredentialConfigured: true
      },
      connectPortal: { oidcIssuer: "https://identity.example.test", identityMappingCount: 1 },
      providers: [{ code: "example", health: "healthy", capabilities: ["campaign_assistance"] }],
      agent: { endpointOrigin: "https://agent.example.test", allowedHostCount: 1 },
      webhook: { secretConfigured: true },
      storage: { encryptionKeyConfigured: true },
      policy: { campaignFields: ["state", "total"] }
    });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(environment.OPENBEATZ_ODOO_BOT_API_KEY);
    expect(serialized).not.toContain("oauth-client-secret-must-not-appear");
    expect(serialized).not.toContain("corp-admin-1");
    expect(isOdooSaasControlPlanePreflightReport(report)).toBe(true);
  });

  it("rejects malformed reports at the public runtime-validation boundary", () => {
    expect(isOdooSaasControlPlanePreflightReport({ status: "ready" })).toBe(false);
  });

  it("reports native MCP selection without exposing its MCP-only credential", () => {
    const nativeMcpEnvironment = {
      ...environment,
      OPENBEATZ_ODOO_BOT_API_KEY: undefined,
      OPENBEATZ_ODOO_TRANSPORT: "native-mcp",
      OPENBEATZ_ODOO_MCP_TOKEN: "mcp-only-key-must-not-appear"
    };
    const report = createOdooSaasControlPlanePreflightReport(
      parseOdooSaasControlPlaneRuntimeConfig(nativeMcpEnvironment)
    );

    expect(report.odoo).toMatchObject({
      transport: "native-mcp",
      transportCredentialConfigured: true
    });
    expect(JSON.stringify(report)).not.toContain("mcp-only-key-must-not-appear");
  });
});

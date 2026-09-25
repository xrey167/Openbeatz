import { describe, expect, it } from "vitest";
import {
  inspectOdooSaasControlPlaneConfiguration,
  isOdooSaasControlPlaneConfigurationStatus
} from "./configuration-status.js";

const configuredEnvironment = {
  OPENBEATZ_ODOO_URL: "https://openbeatz.odoo.com",
  OPENBEATZ_ODOO_TRANSPORT: "native-mcp",
  OPENBEATZ_ODOO_MCP_TOKEN: "secret-value-must-not-appear",
  OPENBEATZ_OIDC_ISSUER: "https://identity.example.test/realms/openbeatz",
  OPENBEATZ_OIDC_AUDIENCE: "openbeatz-ai",
  OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET: "secret-webhook-value-must-not-appear",
  OPENBEATZ_AI_STORAGE_PATH: "/var/lib/openbeatz-ai/control-plane.sqlite",
  OPENBEATZ_AI_DATA_KEY_ID: "key-v1",
  OPENBEATZ_AI_DATA_KEY_BASE64: "secret-data-key-must-not-appear",
  OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON: "[]",
  OPENBEATZ_AI_PROVIDERS_JSON: "[]",
  OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON: "{}",
  OPENBEATZ_AI_ODOO_POLICY_JSON: "{}",
  OPENBEATZ_AI_AGENT_ENDPOINT: "https://agent.example.test/mcp",
  OPENBEATZ_AI_AGENT_ALLOWED_HOSTS: "agent.example.test"
};

describe("Odoo SaaS control-plane configuration status", () => {
  it("reports only missing names and transport mode, never a configuration value", () => {
    const report = inspectOdooSaasControlPlaneConfiguration({
      OpenBeatz_AI_Bot_API_KEY_MCP: "legacy-mcp-key-must-not-appear"
    });

    expect(report).toMatchObject({ status: "incomplete", transport: "json2" });
    expect(report.sections.odoo.missing).toEqual([
      "OPENBEATZ_ODOO_URL",
      "OPENBEATZ_ODOO_BOT_API_KEY"
    ]);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("legacy-mcp-key-must-not-appear");
    expect(isOdooSaasControlPlaneConfigurationStatus(report)).toBe(true);
  });

  it("accepts the existing native MCP variable alias and detects malformed JSON without reading it", () => {
    const report = inspectOdooSaasControlPlaneConfiguration({
      ...configuredEnvironment,
      OPENBEATZ_ODOO_MCP_TOKEN: undefined,
      OpenBeatz_AI_Bot_API_KEY_MCP: "legacy-mcp-key-must-not-appear",
      OPENBEATZ_AI_PROVIDERS_JSON: "{"
    });

    expect(report).toMatchObject({ status: "incomplete", transport: "native-mcp" });
    expect(report.sections.odoo).toMatchObject({ configured: true });
    expect(report.sections.providers.invalid).toEqual(["OPENBEATZ_AI_PROVIDERS_JSON"]);
    expect(JSON.stringify(report)).not.toContain("legacy-mcp-key-must-not-appear");
  });

  it("reports a complete variable shape when every required deployment input is present", () => {
    expect(inspectOdooSaasControlPlaneConfiguration(configuredEnvironment)).toMatchObject({
      status: "ready_for_preflight",
      transport: "native-mcp"
    });
  });
});

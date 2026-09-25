import { describe, expect, it } from "vitest";
import { OdooMcpError } from "@openbeatz/odoo-mcp";
import {
  classifyOdooSaasNativeMcpLivePreflightFailure,
  parseOdooSaasNativeMcpLivePreflightConfig,
  runOdooSaasNativeMcpLivePreflight
} from "./native-mcp-live-preflight.js";

const policy = {
  requestCapabilityField: "x_studio_capability",
  requestCampaignField: "x_studio_mailing",
  requestStatusField: "x_studio_status",
  requestApprovalField: "x_studio_approval_status",
  requestProposalField: "x_studio_proposal",
  requestEvidenceField: "x_studio_evidence",
  requestSuggestedActionsField: "x_studio_suggested_actions",
  requestProviderField: "x_studio_provider",
  requestCorrelationField: "x_studio_correlation_id",
  campaignFields: ["state", "total"]
};

describe("Odoo SaaS native MCP live preflight", () => {
  it("accepts the MCP-only bot environment without provider, webhook, or OIDC credentials", () => {
    expect(
      parseOdooSaasNativeMcpLivePreflightConfig({
        OPENBEATZ_ODOO_URL: "https://openbeatz.odoo.com",
        OPENBEATZ_ODOO_MCP_TOKEN: "mcp-key-not-in-report",
        OPENBEATZ_AI_ODOO_POLICY_JSON: JSON.stringify(policy)
      })
    ).toMatchObject({
      odooUrl: "https://openbeatz.odoo.com",
      odooDatabase: undefined,
      policy: { requestModel: "x_openbeatz_ai_request" }
    });
  });

  it("runs only the fixed data-free reads and produces a redacted report", async () => {
    const calls: string[] = [];
    await expect(
      runOdooSaasNativeMcpLivePreflight({
        transport: {
          preflightRead: () => {
            calls.push("preflightRead");
            return Promise.resolve();
          }
        },
        odooUrl: "https://openbeatz.odoo.com/mcp",
        databaseConfigured: false
      })
    ).resolves.toEqual({
      status: "ready",
      transport: "native-mcp",
      odoo: { origin: "https://openbeatz.odoo.com", databaseConfigured: false },
      checks: { requiredToolsAvailable: true, emptyRequestRead: true, emptyCampaignRead: true }
    });
    expect(calls).toEqual(["preflightRead"]);
  });

  it("classifies a rejected MCP credential without serializing the response", () => {
    expect(
      classifyOdooSaasNativeMcpLivePreflightFailure(
        new OdooMcpError("Odoo MCP request failed with HTTP 401", "transport", 401)
      )
    ).toBe("odoo_mcp_unauthorized");
  });
});

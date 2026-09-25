import { describe, expect, it } from "vitest";
import { OdooMcpError } from "./client/odoo-mcp-client.js";
import {
  classifyOdooMcpLiveProbeFailure,
  parseOdooMcpLiveProbeConfig,
  runOdooMcpLiveProbe,
  type OdooMcpLiveProbeClient
} from "./mcp-live-probe.js";

describe("Odoo MCP live probe", () => {
  it("accepts the scoped MCP-key variable already used by the Odoo bot", () => {
    expect(
      parseOdooMcpLiveProbeConfig({
        OPENBEATZ_ODOO_MCP_URL: "https://openbeatz.odoo.com",
        OpenBeatz_AI_Bot_API_KEY_MCP: "mcp-key-not-in-report"
      })
    ).toMatchObject({ odooUrl: "https://openbeatz.odoo.com" });
  });

  it("performs only initialization and a tool inventory, returning no tool descriptions or data", async () => {
    const calls: unknown[] = [];
    const client: OdooMcpLiveProbeClient = {
      initialize: (clientInfo) => {
        calls.push({ method: "initialize", clientInfo });
        return Promise.resolve({
          protocolVersion: "2025-11-25",
          capabilities: {},
          serverInfo: { name: "Odoo", version: "1.0.0" }
        });
      },
      listTools: () => {
        calls.push({ method: "tools/list" });
        return Promise.resolve([
          { name: "ai_tool_search", description: "not included", inputSchema: {} },
          { name: "ai_tool_read_group", description: "not included", inputSchema: {} }
        ]);
      }
    };

    await expect(
      runOdooMcpLiveProbe({
        client,
        odooUrl: "https://openbeatz.odoo.com/mcp"
      })
    ).resolves.toEqual({
      status: "ready",
      odoo: { origin: "https://openbeatz.odoo.com" },
      protocolVersion: "2025-11-25",
      server: { name: "Odoo", version: "1.0.0" },
      toolCount: 2,
      toolNames: ["ai_tool_read_group", "ai_tool_search"]
    });
    expect(calls).toEqual([
      {
        method: "initialize",
        clientInfo: { name: "openbeatz-odoo-mcp-live-probe", version: "0.1.0" }
      },
      { method: "tools/list" }
    ]);
  });

  it("classifies a rejected credential without serializing the remote response", () => {
    expect(
      classifyOdooMcpLiveProbeFailure(
        new OdooMcpError("Odoo MCP request failed with HTTP 401", "transport", 401)
      )
    ).toBe("odoo_mcp_unauthorized");
  });
});

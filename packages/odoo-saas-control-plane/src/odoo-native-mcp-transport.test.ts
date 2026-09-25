import { describe, expect, it } from "vitest";
import { OdooSaasNativeMcpTransport } from "./odoo-native-mcp-transport.js";
import { parseOdooSaasPolicy } from "./contracts.js";

const policy = parseOdooSaasPolicy({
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
});

describe("OdooSaasNativeMcpTransport", () => {
  it("maps only the fixed request, aggregate-context, and proposal-write contract to native MCP", async () => {
    const calls: unknown[] = [];
    const client = {
      initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
      listTools: () =>
        Promise.resolve([
          { name: "ai_tool_search", inputSchema: {} },
          { name: "ai_tool_update_records", inputSchema: {} }
        ]),
      callTool: (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        if (name === "ai_tool_search" && args.model_name === "x_openbeatz_ai_request")
          return Promise.resolve({
            content: [
              {
                type: "text",
                text: JSON.stringify([
                  {
                    x_studio_capability: "campaign_assistance",
                    x_studio_mailing: [42, "Campaign"],
                    x_studio_status: "queued",
                    create_uid: [9, "Admin"]
                  }
                ])
              }
            ]
          });
        if (name === "ai_tool_search")
          return Promise.resolve({
            content: [{ type: "text", text: JSON.stringify([{ state: "draft", total: 4 }]) }]
          });
        return Promise.resolve({ content: [{ type: "text", text: "updated" }] });
      }
    };
    const transport = new OdooSaasNativeMcpTransport({ client, policy });

    await expect(
      transport.execute({
        model: "x_openbeatz_ai_request",
        method: "read",
        kwargs: {
          ids: [11],
          fields: ["x_studio_capability", "x_studio_mailing", "x_studio_status", "create_uid"]
        }
      })
    ).resolves.toEqual([
      {
        x_studio_capability: "campaign_assistance",
        x_studio_mailing: [42, "Campaign"],
        x_studio_status: "queued",
        create_uid: [9, "Admin"]
      }
    ]);
    await expect(
      transport.execute({
        model: "mailing.mailing",
        method: "read",
        kwargs: { ids: [42], fields: ["state", "total"] }
      })
    ).resolves.toEqual([{ state: "draft", total: 4 }]);
    await expect(
      transport.execute({
        model: "x_openbeatz_ai_request",
        method: "write",
        kwargs: {
          ids: [11],
          values: {
            x_studio_status: "proposed",
            x_studio_approval_status: "pending",
            x_studio_proposal: "Review this campaign",
            x_studio_evidence: "[]",
            x_studio_suggested_actions: "[]",
            x_studio_provider: "example",
            x_studio_correlation_id: "correlation"
          }
        }
      })
    ).resolves.toBe(true);

    expect(calls).toEqual([
      {
        name: "ai_tool_search",
        args: {
          model_name: "x_openbeatz_ai_request",
          domain: '[["id","=",11]]',
          fields: ["x_studio_capability", "x_studio_mailing", "x_studio_status", "create_uid"],
          limit: 1
        }
      },
      {
        name: "ai_tool_search",
        args: {
          model_name: "mailing.mailing",
          domain: '[["id","=",42]]',
          fields: ["state", "total"],
          limit: 1
        }
      },
      {
        name: "ai_tool_update_records",
        args: {
          explanation: "OpenBeatz Control Plane writes a reviewable proposal only.",
          preview_menus: [],
          updates: [
            {
              model_name: "x_openbeatz_ai_request",
              domain: '[["id","=",11]]',
              changes: [
                { field: "x_studio_status", value: "proposed" },
                { field: "x_studio_approval_status", value: "pending" },
                { field: "x_studio_proposal", value: "Review this campaign" },
                { field: "x_studio_evidence", value: "[]" },
                { field: "x_studio_suggested_actions", value: "[]" },
                { field: "x_studio_provider", value: "example" },
                { field: "x_studio_correlation_id", value: "correlation" }
              ]
            }
          ]
        }
      }
    ]);
  });

  it("fails closed before MCP for generic models, fields, and methods", async () => {
    let calls = 0;
    const transport = new OdooSaasNativeMcpTransport({
      client: {
        initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
        listTools: () =>
          Promise.resolve([
            { name: "ai_tool_search", inputSchema: {} },
            { name: "ai_tool_update_records", inputSchema: {} }
          ]),
        callTool: () => {
          calls += 1;
          return Promise.resolve({ content: [] });
        }
      },
      policy
    });

    await expect(
      transport.execute({
        model: "res.partner",
        method: "search_read",
        kwargs: { fields: ["email"] }
      })
    ).rejects.toThrow("not allowed");
    expect(calls).toBe(0);
  });

  it("rejects server responses that contain fields outside the exact requested allow-list", async () => {
    const transport = new OdooSaasNativeMcpTransport({
      client: {
        initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
        listTools: () =>
          Promise.resolve([
            { name: "ai_tool_search", inputSchema: {} },
            { name: "ai_tool_update_records", inputSchema: {} }
          ]),
        callTool: () =>
          Promise.resolve({
            content: [
              {
                type: "text",
                text: JSON.stringify([{ state: "draft", total: 4, recipient_ids: [1, 2] }])
              }
            ]
          })
      },
      policy
    });

    await expect(
      transport.execute({
        model: "mailing.mailing",
        method: "read",
        kwargs: { ids: [42], fields: ["state", "total"] }
      })
    ).rejects.toThrow("unexpected field");
  });

  it("maps Odoo's verified empty-search response to an empty result without accepting other text", async () => {
    const transport = new OdooSaasNativeMcpTransport({
      client: {
        initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
        listTools: () =>
          Promise.resolve([
            { name: "ai_tool_search", inputSchema: {} },
            { name: "ai_tool_update_records", inputSchema: {} }
          ]),
        callTool: () =>
          Promise.resolve({
            content: [{ type: "text", text: JSON.stringify("No records found") }]
          })
      },
      policy
    });

    await expect(
      transport.execute({
        model: "x_openbeatz_ai_request",
        method: "read",
        kwargs: {
          ids: [999_999_999],
          fields: ["x_studio_capability", "x_studio_mailing", "x_studio_status", "create_uid"]
        }
      })
    ).resolves.toEqual([]);
  });

  it("performs data-free request and aggregate-context readiness reads using only id zero", async () => {
    const calls: unknown[] = [];
    const transport = new OdooSaasNativeMcpTransport({
      client: {
        initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
        listTools: () =>
          Promise.resolve([
            { name: "ai_tool_search", inputSchema: {} },
            { name: "ai_tool_update_records", inputSchema: {} }
          ]),
        callTool: (name, args) => {
          calls.push({ name, args });
          return Promise.resolve({
            content: [{ type: "text", text: JSON.stringify("No records found") }]
          });
        }
      },
      policy
    });

    await expect(transport.preflightRead()).resolves.toBeUndefined();
    expect(calls).toEqual([
      {
        name: "ai_tool_search",
        args: {
          model_name: "x_openbeatz_ai_request",
          domain: '[["id","=",0]]',
          fields: ["x_studio_capability", "x_studio_mailing", "x_studio_status", "create_uid"],
          limit: 1
        }
      },
      {
        name: "ai_tool_search",
        args: {
          model_name: "mailing.mailing",
          domain: '[["id","=",0]]',
          fields: ["state", "total"],
          limit: 1
        }
      }
    ]);
  });

  it("fails closed before the data-free read when a required native tool is unavailable", async () => {
    let calls = 0;
    const transport = new OdooSaasNativeMcpTransport({
      client: {
        initialize: () => Promise.resolve({ protocolVersion: "2025-11-25", capabilities: {} }),
        listTools: () => Promise.resolve([{ name: "ai_tool_search", inputSchema: {} }]),
        callTool: () => {
          calls += 1;
          return Promise.resolve({ content: [] });
        }
      },
      policy
    });

    await expect(transport.preflightRead()).rejects.toThrow("required tool");
    expect(calls).toBe(0);
  });
});

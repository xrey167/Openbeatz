import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createGetAnalyticsTools, createGetMcpServer } from "./index.js";

const client = {
  projects: {
    transactions: {
      list: () =>
        Promise.resolve({
          items: [
            {
              id: "transaction-1",
              totalCreditsGross: "5",
              currencyValueGross: "12.50",
              realCreditsGross: "5",
              giftCreditsGross: "0",
              status: "completed",
              updateDate: "2026-09-01T10:00:00+00:00",
              serverReceiveDate: "2026-09-01T10:00:00+00:00"
            }
          ]
        })
    },
    tickets: {
      list: () =>
        Promise.resolve({
          items: [
            {
              id: "ticket-1",
              cancelled: false,
              updateDate: "2026-09-01T10:00:00+00:00",
              email: "private@example.test"
            }
          ]
        }),
      getById: () =>
        Promise.resolve({
          id: "ticket-1",
          cancelled: false,
          updateDate: "2026-09-01T10:00:00+00:00",
          email: "private@example.test"
        })
    }
  }
};

describe("GET analytics MCP tools", () => {
  it("enforces the project policy and omits PII from list responses", async () => {
    const tools = createGetAnalyticsTools(client, {
      tenantId: "openbeatz",
      allowedProjectIds: ["project-1"],
      maxRecords: 10
    });

    await expect(
      tools.callTool("get_transaction_metrics", { projectId: "project-2" })
    ).rejects.toThrow("not allowed");
    await expect(
      tools.callTool("get_list_tickets", { projectId: "project-1", limit: 10 })
    ).resolves.toEqual({
      records: [{ id: "ticket-1", cancelled: false, updateDate: "2026-09-01T10:00:00+00:00" }]
    });
    await expect(
      tools.callTool("get_transaction_metrics", { projectId: "project-1", limit: 10 })
    ).resolves.toMatchObject({ metrics: { transactionsCount: 1, currencyValueGross: 12.5 } });
  });

  it("requires an OIDC caller for every MCP SDK tool invocation", async () => {
    const server = createGetMcpServer(client, {
      policy: { tenantId: "openbeatz", allowedProjectIds: ["project-1"] },
      getCaller: () =>
        Promise.resolve({
          subject: "admin-42",
          issuer: "https://identity.example.test",
          audience: ["analytics"],
          expiresAt: 2_000_000_000,
          issuedAt: 1_999_999_000,
          scopes: ["analytics.read"],
          realmRoles: [],
          resourceRoles: {},
          claims: { tenant_id: "openbeatz" }
        })
    });
    const mcp = new Client({ name: "analytics-test", version: "0.1.0" });
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await mcp.connect(clientTransport);
    try {
      expect((await mcp.listTools()).tools).toHaveLength(3);
      await expect(
        mcp.callTool({ name: "get_transaction_metrics", arguments: { projectId: "project-1" } })
      ).resolves.toMatchObject({
        structuredContent: { result: { metrics: { transactionsCount: 1 } } }
      });
    } finally {
      await mcp.close();
      await server.close();
    }
  });

  it("requires the PII scope before exposing a direct ticket record", async () => {
    const server = createGetMcpServer(client, {
      policy: { tenantId: "openbeatz", allowedProjectIds: ["project-1"] },
      getCaller: () =>
        Promise.resolve({
          subject: "reader-42",
          issuer: "https://identity.example.test",
          audience: ["analytics"],
          expiresAt: 2_000_000_000,
          issuedAt: 1_999_999_000,
          scopes: ["analytics.read"],
          realmRoles: [],
          resourceRoles: {},
          claims: { tenant_id: "openbeatz" }
        })
    });
    const mcp = new Client({ name: "analytics-test", version: "0.1.0" });
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await mcp.connect(clientTransport);
    try {
      const result = await mcp.callTool({
        name: "get_ticket_detail",
        arguments: { projectId: "project-1", ticketId: "ticket-1" }
      });
      expect(result.isError).toBe(true);
    } finally {
      await mcp.close();
      await server.close();
    }
  });
});

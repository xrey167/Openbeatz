import { describe, expect, it } from "vitest";
import { OdooClient } from "./odoo-client.js";
import type { OdooFetch } from "../transport/odoo-json-rpc-transport.js";

const clientFor = (serverVersion: string, objectResult: unknown, calls: string[]) => {
  const fetch: OdooFetch = (_url, init) => {
    const request = JSON.parse(init.body) as {
      id: number;
      params: { method: string; args: unknown[] };
    };
    const { method, args } = request.params;
    if (method === "authenticate")
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ jsonrpc: "2.0", id: request.id, result: 7 })
      });
    if (method === "version")
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            jsonrpc: "2.0",
            id: request.id,
            result: { server_version: serverVersion }
          })
      });
    if (method === "execute_kw") calls.push(String(args[4]));
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ jsonrpc: "2.0", id: request.id, result: objectResult })
    });
  };
  return new OdooClient({
    url: "https://odoo.example.test",
    database: "test",
    login: "agent",
    credential: "secret",
    fetch
  });
};

describe("OdooClient AI-facing helpers", () => {
  it("normalizes Odoo 15–18 and Odoo 19 aggregate key layouts", async () => {
    const olderCalls: string[] = [];
    const newerCalls: string[] = [];
    const older = clientFor(
      "18.0",
      [{ partner_id: [7, "Ada"], amount_total: 42, partner_id_count: 2 }],
      olderCalls
    );
    const newer = clientFor(
      "19.0",
      [{ partner_id: [7, "Ada"], "amount_total:sum": 42, __count: 2 }],
      newerCalls
    );

    await expect(
      older.aggregate({
        model: "sale.order",
        groupBy: ["partner_id"],
        aggregates: ["amount_total:sum"]
      })
    ).resolves.toEqual({
      groups: [{ values: { partner_id: [7, "Ada"], "amount_total:sum": 42 }, count: 2 }],
      hasMore: false
    });
    await expect(
      newer.aggregate({
        model: "sale.order",
        groupBy: ["partner_id"],
        aggregates: ["amount_total:sum"]
      })
    ).resolves.toEqual({
      groups: [{ values: { partner_id: [7, "Ada"], "amount_total:sum": 42 }, count: 2 }],
      hasMore: false
    });
    expect(olderCalls).toEqual(["read_group"]);
    expect(newerCalls).toEqual(["formatted_read_group"]);
  });

  it("returns the authenticated context and rejects binary content above its explicit budget", async () => {
    const calls: string[] = [];
    const contextClient = clientFor(
      "19.0",
      [
        {
          name: "Agent",
          lang: "en_US",
          tz: "UTC",
          company_id: [3, "OpenBeatz"],
          company_ids: [3, 4]
        }
      ],
      calls
    );
    await expect(contextClient.currentContext()).resolves.toEqual({
      userId: 7,
      name: "Agent",
      language: "en_US",
      timeZone: "UTC",
      companyId: 3,
      companyIds: [3, 4]
    });

    const binaryClient = clientFor("19.0", [{ datas: "YWJjZA==", mimetype: "text/plain" }], []);
    await expect(binaryClient.readAttachment(1, 3)).rejects.toThrow("exceeds the 3-byte limit");
  });
});

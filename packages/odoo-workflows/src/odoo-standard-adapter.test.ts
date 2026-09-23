import { InMemoryExternalIdentityRegistry } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";
import { OdooClient, type OdooFetch } from "@openbeatz/odoo-client";
import { OdooStandardAdapter } from "./odoo-standard-adapter.js";

const clientFor = (fetch: OdooFetch) =>
  new OdooClient({
    url: "https://odoo.example.test/",
    database: "openbeatz",
    login: "integration@example.test",
    credential: "api-key",
    fetch,
    retryPolicy: { maxAttempts: 2, baseDelayMs: 0 }
  });
const response = (payload: Record<string, unknown>, result: unknown) =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ jsonrpc: "2.0", id: payload.id, result })
  });
const requestPayload = (body: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  throw new TypeError("Expected an Odoo JSON-RPC request object");
};
const adapterFor = (client: OdooClient, identities = new InMemoryExternalIdentityRegistry()) =>
  new OdooStandardAdapter(client, { identities });

describe("OdooClient", () => {
  it("authenticates once and invokes execute_kw for scoped models", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      calls.push(payload);
      const params = payload.params as { method: string };
      return response(payload, params.method === "authenticate" ? 42 : [{ id: 7, name: "Ada" }]);
    });
    await expect(
      client.partners.searchRead([["email", "=", "ada@example.test"]], ["name"])
    ).resolves.toEqual([{ id: 7, name: "Ada" }]);
    await client.partners.searchRead([], ["name"]);
    expect(calls).toHaveLength(3);
    expect(calls[0]?.params).toMatchObject({ service: "common", method: "authenticate" });
    expect((calls[1]?.params as { args: unknown[] }).args.slice(0, 6)).toEqual([
      "openbeatz",
      42,
      "api-key",
      "res.partner",
      "search_read",
      [[["email", "=", "ada@example.test"]]]
    ]);
  });

  it("does not retry a mutating create after a network failure", async () => {
    const client = clientFor(() => Promise.reject(new Error("network")));
    await expect(client.partners.create({ name: "No duplicate" })).rejects.toMatchObject({
      kind: "network"
    });
  });

  it("retries a safe authentication request", async () => {
    let calls = 0;
    const client = clientFor((_url, init) => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error("temporary"));
      const payload = requestPayload(init.body);
      return response(payload, 42);
    });
    await expect(client.authenticate()).resolves.toBe(42);
    expect(calls).toBe(2);
  });

  it("uses the identity registry for idempotent product upserts without querying ref", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      calls.push(payload);
      const params = payload.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return response(payload, 42);
      const method = params.args[4];
      return response(payload, method === "create" ? 7 : method === "write" ? true : 0);
    });
    const adapter = adapterFor(client);
    await expect(
      adapter.products.upsertTemplate({
        source: "get",
        externalReference: "product-42",
        name: "Camping"
      })
    ).resolves.toBe(7);
    await expect(
      adapter.products.upsertTemplate({
        source: "get",
        externalReference: "product-42",
        name: "Camping Plus"
      })
    ).resolves.toBe(7);
    const callsToOdoo = calls
      .map((item) => item.params as { args: unknown[] })
      .filter((params) => params.args[4] !== undefined);
    expect(callsToOdoo.map((params) => params.args[4])).toEqual(["create", "write"]);
    expect(callsToOdoo[0]?.args[5]).toEqual([{ name: "Camping" }]);
    expect(callsToOdoo[1]?.args[5]).toEqual([[7], { name: "Camping Plus" }]);
  });

  it("reports an optional missing budget module while core capabilities remain usable", async () => {
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      const params = payload.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return response(payload, 42);
      const model = params.args[3];
      const method = params.args[4];
      if (method === "fields_get" && model === "crossovered.budget")
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              jsonrpc: "2.0",
              id: payload.id,
              error: {
                message: "Object crossovered.budget does not exist",
                data: { message: "Object crossovered.budget does not exist" }
              }
            })
        });
      if (method === "fields_get")
        return response(payload, {
          name: {},
          sale_ok: {},
          purchase_ok: {},
          date_from: {},
          date_to: {},
          crossovered_budget_id: {},
          analytic_account_id: {},
          planned_amount: {}
        });
      if (method === "check_access_rights") return response(payload, true);
      return response(payload, true);
    });
    const report = await adapterFor(client).verifyCapabilities();
    expect(report.ready).toBe(true);
    expect(report.capabilities.budgets).toMatchObject({
      available: false,
      reason: "model_missing"
    });
    expect(report.capabilities.contacts).toMatchObject({ available: true });
  });
});

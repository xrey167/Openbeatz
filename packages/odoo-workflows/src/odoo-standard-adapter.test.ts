import { InMemoryExternalIdentityRegistry } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";
import { OdooClient, type OdooFetch } from "@openbeatz/odoo-client";
import {
  isBudgetInput,
  isBudgetLineInput,
  OdooStandardAdapter,
  odooStandardModelNames
} from "./odoo-standard-adapter.js";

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
  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
    return parsed as Record<string, unknown>;
  throw new TypeError("Expected an Odoo JSON-RPC request object");
};
const adapterFor = (client: OdooClient, identities = new InMemoryExternalIdentityRegistry()) =>
  new OdooStandardAdapter(client, { identities });

describe("OdooStandardAdapter", () => {
  it("defaults budget access to the current analytic budget models and dimensions", () => {
    expect(odooStandardModelNames).toMatchObject({
      budgets: "budget.analytic",
      budgetLines: "budget.line"
    });
    expect(odooStandardModelNames).not.toHaveProperty("budgetCostAreaField");
    expect(odooStandardModelNames).not.toHaveProperty("budgetCostPositionField");
  });

  it("runtime-checks budget periods and three-dimensional budget lines", () => {
    expect(isBudgetInput({ name: "OB26 2026", dateFrom: "2026-01-01", dateTo: "2026-12-31" })).toBe(
      true
    );
    expect(isBudgetInput({ name: "OB26 2026", dateFrom: "2026-12-31", dateTo: "2026-01-01" })).toBe(
      false
    );
    expect(
      isBudgetLineInput({
        budgetId: 1,
        projectAccountId: 2,
        costAreaAccountId: 3,
        costPositionAccountId: 4,
        budgetAmount: 1200.5
      })
    ).toBe(true);
    expect(
      isBudgetLineInput({
        budgetId: 1,
        projectAccountId: 2,
        costAreaAccountId: 3,
        costPositionAccountId: 4,
        budgetAmount: Number.NaN
      })
    ).toBe(false);
  });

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

  it("creates analytic budget lines with the project, area, position and amount fields", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      calls.push(payload);
      const params = payload.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return response(payload, 42);
      const model = params.args[3];
      const method = params.args[4];
      if (model === "account.analytic.account" && method === "read") {
        return response(payload, [
          { id: 12, root_plan_id: [41, "Kostenbereiche OB26 2026"] },
          { id: 13, root_plan_id: [42, "Kostenpositionen OB26 2026"] }
        ]);
      }
      if (model === "budget.line" && method === "fields_get") {
        return response(payload, { x_plan41_id: {}, x_plan42_id: {} });
      }
      return response(payload, 91);
    });
    const adapter = adapterFor(client);
    await expect(
      adapter.budgeting.createBudget({
        name: "OB26 2026",
        dateFrom: "2026-01-01",
        dateTo: "2026-12-31",
        values: { name: "must not override the budget name" }
      })
    ).resolves.toBe(91);
    await expect(
      adapter.budgeting.createBudgetLine({
        budgetId: 7,
        projectAccountId: 11,
        costAreaAccountId: 12,
        costPositionAccountId: 13,
        budgetAmount: 1400
      })
    ).resolves.toBe(91);
    const creates = calls
      .map((item) => item.params as { args: unknown[] })
      .filter(
        (params) =>
          (params.args[3] === "budget.analytic" || params.args[3] === "budget.line") &&
          params.args[4] === "create"
      );
    expect(creates[0]?.args[5]).toEqual([
      { name: "OB26 2026", date_from: "2026-01-01", date_to: "2026-12-31" }
    ]);
    expect(creates[1]?.args[5]).toEqual([
      {
        budget_analytic_id: 7,
        account_id: 11,
        x_plan41_id: 12,
        x_plan42_id: 13,
        budget_amount: 1400
      }
    ]);
  });

  it("rejects analytic budget lines whose cost dimensions use the same plan", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      calls.push(payload);
      const params = payload.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return response(payload, 42);
      if (params.args[3] === "account.analytic.account" && params.args[4] === "read") {
        return response(payload, [
          { id: 12, root_plan_id: [41, "Kostenstellen"] },
          { id: 13, root_plan_id: [41, "Kostenstellen"] }
        ]);
      }
      return response(payload, 91);
    });
    await expect(
      adapterFor(client).budgeting.createBudgetLine({
        budgetId: 7,
        projectAccountId: 11,
        costAreaAccountId: 12,
        costPositionAccountId: 13,
        budgetAmount: 1400
      })
    ).rejects.toThrow(/different analytic plans/);
    expect(
      calls.some((item) => {
        const params = item.params as { args: unknown[] };
        return params.args[3] === "budget.line" && params.args[4] === "create";
      })
    ).toBe(false);
  });

  it("reports an optional missing budget module while core capabilities remain usable", async () => {
    const client = clientFor((_url, init) => {
      const payload = requestPayload(init.body);
      const params = payload.params as { method: string; args: unknown[] };
      if (params.method === "authenticate") return response(payload, 42);
      const model = params.args[3];
      const method = params.args[4];
      if (method === "fields_get" && model === "budget.analytic")
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              jsonrpc: "2.0",
              id: payload.id,
              error: {
                message: "Object budget.analytic does not exist",
                data: { message: "Object budget.analytic does not exist" }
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
          budget_analytic_id: {},
          account_id: {},
          budget_amount: {}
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
    expect(report.capabilities.budgetLines).toMatchObject({
      available: true,
      model: "budget.line",
      requiredFields: ["budget_analytic_id", "account_id", "budget_amount"]
    });
    expect(report.capabilities.contacts).toMatchObject({ available: true });
  });
});

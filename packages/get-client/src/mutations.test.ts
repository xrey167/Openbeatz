import { describe, expect, it } from "vitest";

import { createCursor } from "@openbeatz/integration-core";
import { createGetMutationClient, parseGetSiteUpsertInput, type GetFetch } from "./index.js";
import { createGetClient } from "./index.js";

const projectId = "123e4567-e89b-12d3-a456-426614174000";

describe("GET mutation client", () => {
  const siteUpsertInput = {
    unitId: projectId,
    type: "Pos" as const,
    enablePosTargets: true,
    enablePayout: false,
    ticketsUseCart: true,
    ticketsAllowBarcodeByKeyboard: true,
    ticketsSwapToChip: false,
    ticketsAllowSearch: true,
    ticketsEmitAccessCheck: false,
    acCheckSellProduct: false,
    acCheckUseTurnstyle: false,
    enableMasterBarcodes: false,
    menuId: "123e4567-e89b-12d3-a456-426614174001",
    tipConfigId: "123e4567-e89b-12d3-a456-426614174002"
  };

  it("accepts documented site-upsert-only fields and requires provider fields", async () => {
    const requests: Array<{ readonly url: string; readonly body: string | undefined }> = [];
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: (url, init) => {
        requests.push({ url, body: init.body });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }
    });

    await client.sites.upsert(projectId, "site-1", siteUpsertInput);

    expect(requests[0]?.url).toBe(`https://example.test/projects/${projectId}/sites/site-1`);
    expect(JSON.parse(requests[0]?.body ?? "")).toEqual(siteUpsertInput);
    expect(() =>
      parseGetSiteUpsertInput({ ...siteUpsertInput, enablePayout: undefined })
    ).toThrow();
    expect(() => parseGetSiteUpsertInput({ ...siteUpsertInput, unknown: true })).toThrow();
  });

  it("calls every documented mutation with its documented method and path", async () => {
    const requests: Array<{ readonly url: string; readonly method: string }> = [];
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: (url, init) => {
        requests.push({ url, method: init.method });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }
    });
    const tagChangeItem = {
      reference: "receipt-42",
      name: "Credit adjustment",
      accountingCategoryKey: "adjustments",
      taxRate: "19.00",
      currencyValue: "10.00",
      changes: [{ field: "credit" }]
    };
    const tagChange = {
      referenceDate: "2026-01-01T00:00:00+00:00",
      tagSession: "42-1",
      siteId: projectId,
      reference: { title: "Correction" },
      items: [tagChangeItem]
    };

    await client.tickets.upsert(projectId, {
      barcode: "ticket-42",
      externalId: "order-42",
      allowedVisits: 1,
      sourceName: "TicketPAY",
      ticketTypeAlias: "Weekend"
    });
    await client.sites.upsert(projectId, "site-1", siteUpsertInput);
    await client.areas.upsert(projectId, "area-1", { name: "Main stage" });
    await client.areas.remove(projectId, "area-1");
    await client.fields.create(projectId, "field-1", { key: "is_staff" });
    await client.fields.update(projectId, "field-1", { name: "Is staff" });
    await client.products.upsert(projectId, "list-1", "product-1", { name: "Weekend" });
    await client.products.remove(projectId, "list-1", "product-1");
    await client.products.variants.upsert(projectId, "list-1", "product-1", "variant-1", {
      name: "Standard"
    });
    await client.products.variants.remove(projectId, "list-1", "product-1", "variant-1");
    await client.products.variants.setDefault(projectId, "list-1", "product-1", "variant-1");
    await client.tagBlacklists.update(projectId, "42", "1", { reason: "Lost tag" });
    await client.tags.payout(projectId, "42", "1", { givenName: "Ada" });
    await client.transactions.refund(projectId, "transaction-1", {
      newTransactionId: projectId,
      itemRefunds: [{ itemId: projectId, refundCount: 1 }]
    });
    await client.tagChanges.create(projectId, "reference-1", tagChange);
    await client.tagChanges.cancel(projectId, "reference-1");
    await client.tagChangesViaTicket.create(projectId, "reference-1", {
      barcode: "ticket-42",
      siteId: projectId,
      reference: { title: "Correction" },
      items: [tagChangeItem]
    });

    expect(requests).toEqual([
      { url: `https://example.test/projects/${projectId}/tickets`, method: "POST" },
      { url: `https://example.test/projects/${projectId}/sites/site-1`, method: "PUT" },
      { url: `https://example.test/projects/${projectId}/areas/area-1`, method: "PUT" },
      { url: `https://example.test/projects/${projectId}/areas/area-1`, method: "DELETE" },
      { url: `https://example.test/projects/${projectId}/fields/field-1`, method: "POST" },
      { url: `https://example.test/projects/${projectId}/fields/field-1`, method: "PUT" },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1`,
        method: "DELETE"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1/variants/variant-1`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1/variants/variant-1`,
        method: "DELETE"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1/set-default-variant`,
        method: "POST"
      },
      { url: `https://example.test/projects/${projectId}/tag-blacklists/42/1`, method: "PUT" },
      {
        url: `https://example.test/projects/${projectId}/tags/42/sessions/1/payout`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/transactions/transaction-1/refund`,
        method: "POST"
      },
      { url: `https://example.test/projects/${projectId}/tag-changes/reference-1`, method: "POST" },
      {
        url: `https://example.test/projects/${projectId}/tag-changes/reference-1/cancel`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/tag-changes-via-ticket/reference-1`,
        method: "POST"
      }
    ]);
  });

  it("keeps ticket upserts explicitly opt-in and never retries them", async () => {
    let attempts = 0;
    const fetch: GetFetch = (url, init) => {
      attempts += 1;
      expect(new URL(url).pathname).toBe(`/projects/${projectId}/tickets`);
      expect(init.method).toBe("POST");
      expect(init.headers).toMatchObject({
        authorization: "Bearer token",
        "content-type": "application/json"
      });
      return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) });
    };
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch,
      retry: { maxAttempts: 4, baseDelayMs: 0, maxDelayMs: 0 }
    });

    await expect(
      client.tickets.upsert(projectId, {
        barcode: "barcode-42",
        externalId: "order-42",
        sourceName: "TicketPAY",
        ticketTypeAlias: "Weekend",
        allowedVisits: 1
      })
    ).rejects.toMatchObject({ status: 503, retryable: true });
    expect(attempts).toBe(1);
  });

  it("exposes documented configuration mutations as named operations", async () => {
    const requests: Array<{ readonly url: string; readonly method: string }> = [];
    const fetch: GetFetch = (url, init) => {
      requests.push({ url, method: init.method });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error("empty"))
      });
    };
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch
    });

    await client.areas.upsert(projectId, "area-1", { name: "Main stage" });
    await client.areas.remove(projectId, "area-1");
    await client.products.upsert(projectId, "list-1", "product-1", { name: "Weekend" });
    await client.products.variants.upsert(projectId, "list-1", "product-1", "variant-1", {
      enableFieldQuery: false
    });
    await client.products.variants.setDefault(projectId, "list-1", "product-1", "variant-1");
    await client.tagBlacklists.update(projectId, "42", "1", { reason: "Lost tag" });

    expect(requests).toEqual([
      { url: `https://example.test/projects/${projectId}/areas/area-1`, method: "PUT" },
      { url: `https://example.test/projects/${projectId}/areas/area-1`, method: "DELETE" },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1/variants/variant-1`,
        method: "PUT"
      },
      {
        url: `https://example.test/projects/${projectId}/product-lists/list-1/products/product-1/set-default-variant`,
        method: "POST"
      },
      {
        url: `https://example.test/projects/${projectId}/tag-blacklists/42/1`,
        method: "PUT"
      }
    ]);
  });

  it("accepts an empty JSON object from a successful documented mutation", async () => {
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
    });

    await expect(client.areas.remove(projectId, "area-1")).resolves.toBeUndefined();
  });

  it("rejects malformed configuration mutations before sending a write request", () => {
    let requests = 0;
    const client = createGetMutationClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: () => {
        requests += 1;
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }
    });

    expect(() => client.areas.upsert(projectId, "area-1", {})).toThrow();
    expect(requests).toBe(0);
  });

  it("does not retry a caller-aborted GET read", async () => {
    const controller = new AbortController();
    controller.abort();
    let attempts = 0;
    const fetch: GetFetch = (_url, init) => {
      attempts += 1;
      expect(init.signal?.aborted).toBe(true);
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    };
    const client = createGetClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch,
      retry: { maxAttempts: 4, baseDelayMs: 0, maxDelayMs: 0 }
    });

    await expect(
      client.projects.list({ limit: 1, signal: controller.signal })
    ).rejects.toMatchObject({
      retryable: false
    });
    expect(attempts).toBe(1);
  });

  it("resumes project iteration from the caller cursor", async () => {
    const cursors: Array<string | undefined> = [];
    const client = createGetClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: (url) => {
        cursors.push(new URL(url).searchParams.get("next") ?? undefined);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              data: [{ id: projectId, updateDate: "2026-01-01T00:00:00+00:00" }],
              nextAvailable: false
            })
        });
      }
    });
    const ids: string[] = [];
    for await (const project of client.projects.iterate({
      limit: 1,
      cursor: createCursor("resume-42")
    })) {
      ids.push(project.id);
    }

    expect(cursors).toEqual(["resume-42"]);
    expect(ids).toEqual([projectId]);
  });

  it("turns every page-based GET list into a resumable item iterator", async () => {
    const client = createGetClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ data: [], nextAvailable: false })
        })
    });

    const values: number[] = [];
    for await (const value of client.iteratePages(
      (request) =>
        request.cursor === undefined
          ? Promise.resolve({ items: [1], nextCursor: createCursor("next") })
          : Promise.resolve({ items: [2] }),
      { limit: 1 }
    )) {
      values.push(value);
    }

    expect(values).toEqual([1, 2]);
  });
});

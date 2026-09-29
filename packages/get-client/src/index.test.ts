import { describe, expect, it, vi } from "vitest";

import type { HttpRequest, HttpTransport } from "@openbeatz/integration-core";
import { createGetClient, GetClient } from "./api/index.js";
import { GetFetchTransport, type GetFetch } from "./transport/index.js";
import {
  companySchema,
  genderSchema,
  parseGetTicket,
  isGetTagAssignment,
  isGetTagOverview,
  parseGetWorkTimeStamp,
  parseGetTagOverview,
  projectSchema,
  tagOverviewSchema
} from "./models/index.js";
import { GetClient as ApiGetClient } from "./api/index.js";
import { projectSchema as ModelProjectSchema } from "./models/index.js";

const projectId = "123e4567-e89b-12d3-a456-426614174000";

describe("GetClient", () => {
  it("exposes separate API and model package surfaces", () => {
    expect(ApiGetClient).toBe(GetClient);
    expect(ModelProjectSchema).toBe(projectSchema);
  });

  it("uses GET cursor pagination and exposes the following cursor", async () => {
    const requests: HttpRequest[] = [];
    const transport: HttpTransport = {
      request: (request, schema) => {
        requests.push(request);
        return Promise.resolve(
          schema.parse({
            data: [{ id: projectId, name: "Open Beatz", updateDate: "2026-01-01T00:00:00+00:00" }],
            next: "cursor-2",
            nextAvailable: true
          })
        );
      }
    };
    const client = new GetClient(transport);

    const page = await client.projects.list({ limit: 25 });

    expect(requests[0]).toEqual({
      method: "GET",
      path: "/projects",
      query: { limit: 25, next: undefined }
    });
    expect(page.items[0]?.id).toBe(projectId);
    expect(page.nextCursor).toBe("cursor-2");
  });

  it("iterates every cursor page without repeating the first page", async () => {
    const cursors: Array<string | undefined> = [];
    const transport: HttpTransport = {
      request: (request, schema) => {
        const cursor = request.query?.next;
        cursors.push(typeof cursor === "string" ? cursor : undefined);
        const payload =
          cursor === "cursor-2"
            ? {
                data: [
                  {
                    id: "123e4567-e89b-12d3-a456-426614174001",
                    updateDate: "2026-01-02T00:00:00+00:00"
                  }
                ],
                nextAvailable: false
              }
            : {
                data: [{ id: projectId, updateDate: "2026-01-01T00:00:00+00:00" }],
                next: "cursor-2",
                nextAvailable: true
              };
        return Promise.resolve(schema.parse(payload));
      }
    };
    const client = new GetClient(transport);
    const projects = [];
    for await (const project of client.projects.iterate({ limit: 10 })) projects.push(project.id);

    expect(cursors).toEqual([undefined, "cursor-2"]);
    expect(projects).toEqual([projectId, "123e4567-e89b-12d3-a456-426614174001"]);
  });

  it("sends transaction array filters as repeated query values", async () => {
    const fetch: GetFetch = (url, init) => {
      expect(url).toContain("siteIds=a&siteIds=b");
      expect(url).toContain("transactionItemTypes=SellProduct");
      expect(init.headers).toMatchObject({ authorization: "Bearer token" });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: [], nextAvailable: false })
      });
    };
    const transport = new GetFetchTransport({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch
    });
    const client = new GetClient(transport);

    await client.projects.transactions.list(projectId, {
      limit: 10,
      siteIds: ["a", "b"],
      transactionItemTypes: ["SellProduct"]
    });
  });

  it("sends the documented tag-assignment ticket filter", async () => {
    const fetch: GetFetch = (url) => {
      expect(url).toContain("externalTicketId=order-42");
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: [], nextAvailable: false })
      });
    };
    const client = createGetClient({
      bearerToken: "token",
      baseUrl: "https://example.test",
      fetch
    });

    await client.projects.tagAssignments.list(projectId, {
      limit: 10,
      externalTicketId: "order-42"
    });
  });

  it("exposes complete runtime contracts for tag assignments and work time stamps", () => {
    expect(
      isGetTagAssignment({
        id: projectId,
        type: "Accredit",
        status: "Ok",
        updateDate: "2026-01-01T00:00:00+00:00",
        isIdentityProvider: true,
        isPrimaryIdentity: false
      })
    ).toBe(true);
    expect(isGetTagAssignment({ id: projectId })).toBe(false);
    expect(() =>
      parseGetWorkTimeStamp({ id: projectId, updateDate: "2026-01-01T00:00:00+00:00" })
    ).toThrow();
  });

  it("does not expose an undocumented site-by-id read", () => {
    const client = new GetClient({ request: vi.fn() });
    expect("get" in client.projects.sites).toBe(false);
  });

  it("calls every documented read operation with its documented path", async () => {
    const requests: HttpRequest[] = [];
    const client = new GetClient({
      request: <T>(request: HttpRequest) => {
        requests.push(request);
        return Promise.resolve({ data: [], nextAvailable: false } as T);
      }
    });
    const id = projectId;

    await client.projects.list();
    await client.projects.sites.list(id);
    await client.projects.areas.list(id);
    await client.projects.areas.get(id, "area");
    await client.projects.companies.list(id);
    await client.projects.companies.get(id, "company");
    await client.projects.units.list(id);
    await client.projects.units.get(id, "unit");
    await client.projects.fields.list(id);
    await client.projects.fields.get(id, "field");
    await client.projects.productLists.list(id);
    await client.projects.productLists.products.list(id, "list");
    await client.projects.productLists.products.getByExternalId(id, "list", "external");
    await client.projects.accountingCategories.list(id);
    await client.projects.accountingCategories.get(id, "category");
    await client.projects.tickets.list(id);
    await client.projects.tickets.getById(id, "ticket");
    await client.projects.tickets.getByBarcode(id, "barcode");
    await client.projects.transactions.list(id);
    await client.projects.transactions.get(id, "transaction");
    await client.projects.taxRates.list(id);
    await client.projects.tagAssignments.list(id);
    await client.projects.tagBlacklists.list(id);
    await client.projects.tagBlacklists.listBySession(id, "42", "1");
    await client.projects.tagChanges.list(id);
    await client.projects.tagChanges.get(id, "reference");
    await client.projects.tagChangesViaTicket.list(id);
    await client.projects.tagChangesViaTicket.get(id, "reference");
    await client.projects.workTimeStamps.list(id);
    await client.projects.workTimeStamps.get(id, "stamp");
    await client.projects.workTimes.list(id);
    await client.projects.workTimes.get(id, "time");
    await client.projects.ticketValidations.list(id);
    await client.projects.ticketValidations.listByTicketId(id, "ticket");
    await client.projects.ticketValidations.listByBarcode(id, "barcode");
    await client.projects.tagStates.list(id);
    await client.projects.tagStates.listByTagNr(id, "42");
    await client.projects.tagStates.getForTagSession(id, "42", "1");
    await client.projects.tags.getOverview(id, "42", "1");
    await client.projects.tags.transactions(id, "42", "1");

    expect(requests.every((request) => request.method === "GET")).toBe(true);
    expect(requests.map((request) => request.path)).toEqual([
      "/projects",
      `/projects/${id}/sites`,
      `/projects/${id}/areas`,
      `/projects/${id}/areas/area`,
      `/projects/${id}/companies`,
      `/projects/${id}/companies/company`,
      `/projects/${id}/units`,
      `/projects/${id}/units/unit`,
      `/projects/${id}/fields`,
      `/projects/${id}/fields/field`,
      `/projects/${id}/product-lists`,
      `/projects/${id}/product-lists/list/products`,
      `/projects/${id}/product-lists/list/products/external`,
      `/projects/${id}/accounting-categories`,
      `/projects/${id}/accounting-categories/category`,
      `/projects/${id}/tickets`,
      `/projects/${id}/tickets/byId/ticket`,
      `/projects/${id}/tickets/byBarcode/barcode`,
      `/projects/${id}/transactions`,
      `/projects/${id}/transactions/transaction`,
      `/projects/${id}/tax-rates`,
      `/projects/${id}/tag-assignments`,
      `/projects/${id}/tag-blacklists`,
      `/projects/${id}/tag-blacklists/42/1`,
      `/projects/${id}/tag-changes`,
      `/projects/${id}/tag-changes/reference`,
      `/projects/${id}/tag-changes-via-ticket`,
      `/projects/${id}/tag-changes-via-ticket/reference`,
      `/projects/${id}/work-time-stamps`,
      `/projects/${id}/work-time-stamps/stamp`,
      `/projects/${id}/work-times`,
      `/projects/${id}/work-times/time`,
      `/projects/${id}/ticket-validations`,
      `/projects/${id}/ticket-validations/byTicketId/ticket`,
      `/projects/${id}/ticket-validations/byBarcode/barcode`,
      `/projects/${id}/tag-states`,
      `/projects/${id}/tag-states/42`,
      `/projects/${id}/tag-states/42/1`,
      `/projects/${id}/tags/42/sessions/1`,
      `/projects/${id}/tags/42/sessions/1/transactions`
    ]);
  });

  it("honors Retry-After before retrying a rate-limited GET request", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      const transport = new GetFetchTransport({
        bearerToken: "token",
        baseUrl: "https://example.test",
        retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 },
        fetch: () => {
          attempts += 1;
          if (attempts === 1)
            return Promise.resolve({
              ok: false,
              status: 429,
              headers: { get: (name: string) => (name === "retry-after" ? "1" : null) },
              json: () => Promise.resolve({})
            });
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ id: projectId, updateDate: "2026-01-01T00:00:00+00:00" })
          });
        }
      });

      const request = transport.request({ method: "GET", path: "/projects" }, projectSchema);
      await vi.advanceTimersByTimeAsync(999);
      expect(attempts).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      const project = await request;
      expect(project.id).toBe(projectId);
      expect(attempts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops a retry delay when the caller aborts", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      let attempts = 0;
      const transport = new GetFetchTransport({
        bearerToken: "token",
        baseUrl: "https://example.test",
        retry: { maxAttempts: 2, baseDelayMs: 1_000, maxDelayMs: 1_000 },
        fetch: () => {
          attempts += 1;
          return Promise.resolve({
            ok: false,
            status: 503,
            headers: { get: () => null },
            json: () => Promise.resolve({})
          });
        }
      });

      const request = transport.request(
        { method: "GET", path: "/projects", signal: controller.signal },
        projectSchema
      );
      await vi.advanceTimersByTimeAsync(0);
      controller.abort();

      await expect(request).rejects.toMatchObject({ retryable: false });
      expect(attempts).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("validates required GET project fields", () => {
    expect(() => projectSchema.parse({ id: projectId, name: "Open Beatz" })).toThrow();
  });

  it("accepts contract-valid company strings that are not normalized email addresses", () => {
    expect(
      companySchema.parse({
        projectId,
        id: "123e4567-e89b-12d3-a456-426614174001",
        updateDate: "2026-01-01T00:00:00+00:00",
        contactEmail: "info [at] example.test"
      }).contactEmail
    ).toBe("info [at] example.test");
  });

  it("treats tag, blacklist, and validation lookup responses as paginated pages", async () => {
    const requests: HttpRequest[] = [];
    const transport: HttpTransport = {
      request: (request, schema) => {
        requests.push(request);
        const item = request.path.includes("tag-states")
          ? {
              isRootTag: true,
              isBlocked: false,
              updateDate: "2026-01-01T00:00:00+00:00"
            }
          : request.path.includes("tag-blacklists")
            ? {
                id: projectId,
                projectId,
                updateDate: "2026-01-01T00:00:00+00:00",
                createDate: "2026-01-01T00:00:00+00:00",
                tagSessionCounter: 1
              }
            : {
                id: projectId,
                ticketDeclaredValid: true,
                ticketValid: true,
                isReversal: false,
                visits: 1,
                updateDate: "2026-01-01T00:00:00+00:00"
              };
        return Promise.resolve(
          schema.parse({
            data: [item],
            nextAvailable: false
          })
        );
      }
    };
    const client = new GetClient(transport);

    const [states, blacklists, validations] = await Promise.all([
      client.projects.tagStates.listByTagNr(projectId, "42", { limit: 10 }),
      client.projects.tagBlacklists.listBySession(projectId, "42", "1", { limit: 10 }),
      client.projects.ticketValidations.listByTicketId(projectId, "ticket-1", { limit: 10 })
    ]);

    expect(states.items).toHaveLength(1);
    expect(blacklists.items).toHaveLength(1);
    expect(validations.items).toHaveLength(1);
    expect(requests.map((request) => request.path)).toEqual([
      `/projects/${projectId}/tag-states/42`,
      `/projects/${projectId}/tag-blacklists/42/1`,
      `/projects/${projectId}/ticket-validations/byTicketId/ticket-1`
    ]);
  });

  it("reads sites and a tag-session overview directly within an allowlisted project", async () => {
    const requests: HttpRequest[] = [];
    const siteId = "123e4567-e89b-12d3-a456-426614174001";
    const transport: HttpTransport = {
      request: (request, schema) => {
        requests.push(request);
        const body =
          request.path === `/projects/${projectId}/sites`
            ? {
                data: [
                  {
                    id: siteId,
                    projectId,
                    status: "Active",
                    updateDate: "2026-01-01T00:00:00+00:00"
                  }
                ],
                nextAvailable: false
              }
            : { tagNr: "42", availableCredits: "123.45", lockedCredits: "6.78" };
        return Promise.resolve(schema.parse(body));
      }
    };
    const client = new GetClient(transport);

    const sites = await client.projects.sites.list(projectId, { limit: 25 });
    const overview = await client.projects.tags.getOverview(projectId, "42", "3");

    expect(sites.items[0]?.id).toBe(siteId);
    expect(overview).toEqual({
      tagNr: "42",
      availableCredits: "123.45",
      lockedCredits: "6.78"
    });
    expect(requests.map(({ path }) => path)).toEqual([
      `/projects/${projectId}/sites`,
      `/projects/${projectId}/tags/42/sessions/3`
    ]);
  });

  it("rejects GET tag overviews that omit a required balance", () => {
    expect(() => tagOverviewSchema.parse({ availableCredits: "123.45" })).toThrow();
    expect(() => tagOverviewSchema.parse({ lockedCredits: "6.78" })).toThrow();
    expect(parseGetTagOverview({ availableCredits: "123.45", lockedCredits: "6.78" })).toEqual({
      availableCredits: "123.45",
      lockedCredits: "6.78"
    });
    expect(isGetTagOverview({ availableCredits: "123.45", lockedCredits: "6.78" })).toBe(true);
    expect(isGetTagOverview({ availableCredits: "123.45" })).toBe(false);
  });

  it("types ticket type alias, ticket credits and the live gender value Unspecified", () => {
    expect(
      parseGetTicket({
        id: "123e4567-e89b-12d3-a456-426614174001",
        cancelled: false,
        updateDate: "2026-07-24T12:00:00+00:00",
        ticketTypeAlias: "Festivalticket (Stufe 2)",
        realCredits: "10.00",
        giftCredits: 5
      })
    ).toMatchObject({ ticketTypeAlias: "Festivalticket (Stufe 2)", realCredits: "10.00" });
    expect(genderSchema.parse("Unspecified")).toBe("Unspecified");
  });
});

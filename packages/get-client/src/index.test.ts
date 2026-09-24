import { describe, expect, it, vi } from "vitest";

import type { HttpRequest, HttpTransport } from "@openbeatz/integration-core";
import { GetClient } from "./api/index.js";
import { GetFetchTransport, type GetFetch } from "./transport/index.js";
import { companySchema, projectSchema } from "./models/index.js";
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
        return Promise.resolve(
          schema.parse({
            data: [{ updateDate: "2026-01-01T00:00:00+00:00" }],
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
});

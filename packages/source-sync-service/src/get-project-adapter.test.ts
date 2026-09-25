import type { HttpRequest, HttpTransport } from "@openbeatz/integration-core";
import { GetClient } from "@openbeatz/get-client";
import { GetToOdooSync } from "@openbeatz/get-to-odoo";
import { describe, expect, it } from "vitest";
import { createGetProjectSyncAdapters } from "./get-project-adapter.js";

describe("GET project sync adapters", () => {
  it("preserves cursor paging and delegates a validated project to the existing mapper", async () => {
    const requests: HttpRequest[] = [];
    const transport: HttpTransport = {
      request: (request, schema) => {
        requests.push(request);
        return Promise.resolve(
          schema.parse({
            data: [
              {
                id: "123e4567-e89b-12d3-a456-426614174000",
                name: "OpenBeatz 2026",
                beginDate: "2026-07-01T00:00:00+00:00",
                endDate: "2026-07-03T00:00:00+00:00",
                updateDate: "2026-01-01T00:00:00+00:00"
              }
            ],
            next: "cursor-next",
            nextAvailable: true
          })
        );
      }
    };
    const client = new GetClient(transport);
    const ingested: unknown[] = [];
    const workflow = new GetToOdooSync({
      audit: { record: () => Promise.resolve() },
      marketingIngestion: {
        ingest: (event) => {
          ingested.push(event);
          return Promise.resolve({ outcome: "accepted" });
        }
      }
    });
    const adapters = createGetProjectSyncAdapters(client, workflow);
    const page = await adapters.projects.list({ limit: 25 });
    const mapped = await adapters.mapper.syncProject(page.items[0]!, "test-correlation");

    expect(requests).toHaveLength(1);
    expect(requests[0]?.path).toBe("/projects");
    expect(page.nextCursor).toBe("cursor-next");
    expect(mapped).toEqual({ created: 1, updated: 0, skipped: 0 });
    expect(ingested).toEqual([
      expect.objectContaining({
        source: "get",
        entityType: "event",
        externalId: "123e4567-e89b-12d3-a456-426614174000",
        correlationId: "test-correlation",
        data: {
          name: "OpenBeatz 2026",
          startsAt: "2026-07-01T00:00:00+00:00",
          endsAt: "2026-07-03T00:00:00+00:00"
        }
      })
    ]);
  });
});

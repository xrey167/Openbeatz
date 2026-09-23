import type { AuditEvent } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  NormalizedMarketingEvent
} from "@openbeatz/marketing-ingestion";
import type { GetProject } from "@openbeatz/get-client";
import { describe, expect, it } from "vitest";
import { GetToOdooSync } from "./get-to-odoo-sync.js";

const project: GetProject = {
  id: "07a40fbb-a3f4-4a1a-8f24-0a821ec6a0c1",
  name: "OpenBeatz 2026",
  updateDate: "2026-09-23T12:00:00.000Z",
  beginDate: "2026-07-24T12:00:00.000Z",
  endDate: "2026-07-26T12:00:00.000Z"
};

describe("GET marketing ingestion workflow", () => {
  it("projects a dated GET project as an Odoo event rather than a partner", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const audit: AuditEvent[] = [];
    const marketingIngestion: MarketingIngestionPort = {
      ingest: (event) => {
        events.push(event);
        return Promise.resolve({
          outcome: "accepted",
          runId: 4,
          targetId: 5,
          targetModel: "event.event"
        });
      }
    };
    const workflow = new GetToOdooSync({
      marketingIngestion,
      audit: { record: (event) => Promise.resolve(void audit.push(event)) }
    });

    await expect(workflow.syncProject(project, "get-project-2026")).resolves.toEqual({
      created: 1,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "get",
        entityType: "event",
        externalId: project.id,
        data: {
          name: "OpenBeatz 2026",
          startsAt: "2026-07-24T12:00:00.000Z",
          endsAt: "2026-07-26T12:00:00.000Z"
        }
      })
    ]);
    expect(audit.map((event) => event.outcome)).toEqual(["started", "succeeded"]);
  });

  it("rejects an undated project before it can become an invented marketing event", async () => {
    const workflow = new GetToOdooSync({
      marketingIngestion: { ingest: () => Promise.resolve({ outcome: "accepted" }) },
      audit: { record: () => Promise.resolve() }
    });

    await expect(
      workflow.syncProject({ ...project, beginDate: null }, "get-project-undated")
    ).rejects.toThrow("requires beginDate and endDate");
  });
});

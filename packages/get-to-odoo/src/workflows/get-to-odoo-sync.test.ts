import type { AuditEvent } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  NormalizedMarketingEvent
} from "@openbeatz/marketing-ingestion";
import type { GetCompany, GetProduct, GetProject } from "@openbeatz/get-client";
import { describe, expect, it } from "vitest";
import { GetToOdooSync } from "./get-to-odoo-sync.js";

const project: GetProject = {
  id: "07a40fbb-a3f4-4a1a-8f24-0a821ec6a0c1",
  name: "OpenBeatz 2026",
  updateDate: "2026-09-23T12:00:00.000Z",
  beginDate: "2026-07-24T12:00:00.000Z",
  endDate: "2026-07-26T12:00:00.000Z"
};

const company: GetCompany = {
  id: "66a40fbb-a3f4-4a1a-8f24-0a821ec6a0c1",
  projectId: project.id,
  name: "OpenBeatz Veranstaltungs GmbH",
  contactEmail: "office@example.test",
  updateDate: "2026-09-23T12:00:00.000Z"
};

const product: GetProduct = {
  id: "77a40fbb-a3f4-4a1a-8f24-0a821ec6a0c1",
  projectId: project.id,
  updateDate: "2026-09-23T12:00:00.000Z",
  name: "Festival Pass",
  type: "ticket",
  ean: "1234567890123"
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

  it("reports a versioned Odoo upsert as an update instead of a create", async () => {
    const workflow = new GetToOdooSync({
      marketingIngestion: { ingest: () => Promise.resolve({ outcome: "updated", targetId: 5 }) },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncProject(project, "get-project-update")).resolves.toEqual({
      created: 0,
      updated: 1,
      skipped: 0
    });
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

  it("projects a GET company as an unverified organisation without creating a second contact master", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new GetToOdooSync({
      marketingIngestion: {
        ingest: (event) => {
          events.push(event);
          return Promise.resolve({ outcome: "accepted" });
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncCompany(company, "get-company-2026")).resolves.toEqual({
      created: 1,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "get",
        entityType: "organization",
        externalId: company.id,
        data: {
          name: "OpenBeatz Veranstaltungs GmbH",
          email: "office@example.test",
          emailVerified: false
        }
      })
    ]);
  });

  it("projects a GET product definition without inventing a price or purchase", async () => {
    const events: NormalizedMarketingEvent[] = [];
    const workflow = new GetToOdooSync({
      marketingIngestion: {
        ingest: (event) => {
          events.push(event);
          return Promise.resolve({ outcome: "accepted" });
        }
      },
      audit: { record: () => Promise.resolve() }
    });

    await expect(workflow.syncProduct(product, "get-product-2026")).resolves.toEqual({
      created: 1,
      updated: 0,
      skipped: 0
    });
    expect(events).toEqual([
      expect.objectContaining({
        source: "get",
        entityType: "product",
        externalId: product.id,
        data: {
          name: "Festival Pass",
          barcode: "1234567890123",
          productType: "ticket",
          eventIdentity: {
            source: "get",
            entityType: "event",
            externalId: project.id
          }
        }
      })
    ]);
  });
});

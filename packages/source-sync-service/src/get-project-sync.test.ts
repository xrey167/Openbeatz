import { describe, expect, it } from "vitest";
import type { Cursor } from "@openbeatz/integration-core";
import type { GetProject } from "@openbeatz/get-client";
import type {
  MarketingSyncCheckpoint,
  MarketingSyncCheckpointPort,
  MarketingSyncLeasePort,
  MarketingSyncScope
} from "@openbeatz/marketing-ingestion";
import { syncGetProjectsOnce } from "./get-project-sync.js";

const project = (id: string): GetProject => ({
  id,
  updateDate: "2026-09-24T10:00:00.000Z",
  beginDate: "2026-09-20T10:00:00.000Z",
  endDate: "2026-09-26T10:00:00.000Z",
  name: `Project ${id}`
});

const emptyCounts = { processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
const checkpoint = (cursor?: string): MarketingSyncCheckpoint => ({
  source: "get",
  resource: "projects",
  scopeKey: "catalog-current-v1",
  status: cursor ? "running" : "idle",
  ...(cursor ? { cursor } : {}),
  counts: emptyCounts
});

describe("GET project sync runner", () => {
  it("scans every catalog page but maps only current and upcoming projects", async () => {
    const events: string[] = [];
    const pages = [
      {
        items: [
          project("active-1"),
          { ...project("expired"), endDate: "2026-09-24T11:59:59.000Z" },
          { ...project("missing-dates"), beginDate: null, endDate: null },
          {
            ...project("invalid-window"),
            beginDate: "2026-09-27T10:00:00.000Z",
            endDate: "2026-09-26T10:00:00.000Z"
          }
        ],
        nextCursor: "page-2" as Cursor
      },
      { items: [{ ...project("upcoming"), beginDate: "2026-09-26T00:00:00.000Z" }] }
    ];
    const checkpoints: MarketingSyncCheckpoint[] = [];
    const syncResult = await syncGetProjectsOnce({
      projects: { list: () => Promise.resolve(pages.shift()!) },
      mapper: {
        syncProject: (item) => {
          events.push(`map:${item.id}`);
          return Promise.resolve({ created: 1, updated: 0, skipped: 0 });
        }
      },
      checkpoint: {
        load: () => Promise.resolve(checkpoint()),
        begin: () => Promise.resolve(checkpoint()),
        commitPage: (_scope, page) => {
          events.push(`commit:${page.cursor ?? "complete"}`);
          const saved = { ...checkpoint(page.cursor), counts: page.counts };
          checkpoints.push(saved);
          return Promise.resolve(saved);
        },
        fail: () => Promise.resolve(checkpoint())
      },
      lease: {
        acquire: () => Promise.resolve("lease-token-1234567890"),
        renew: () => Promise.resolve(true),
        release: () => Promise.resolve(true)
      },
      pageSize: 20,
      maxPagesPerRun: 5,
      asOf: new Date("2026-09-25T12:00:00.000Z")
    });

    expect(syncResult).toMatchObject({ status: "complete", processed: 5, created: 2, skipped: 3 });
    expect(events).toEqual(["map:active-1", "commit:page-2", "map:upcoming", "commit:complete"]);
    expect(checkpoints).toHaveLength(2);
  });

  it("does not advance the durable cursor when mapping a page fails", async () => {
    const calls: string[] = [];
    let requestedCursor: string | undefined;
    await expect(
      syncGetProjectsOnce({
        projects: {
          list: (request) => {
            requestedCursor = request.cursor;
            return Promise.resolve({
              items: [project("allowed-1")],
              nextCursor: "page-2" as Cursor
            });
          }
        },
        mapper: {
          syncProject: () => Promise.reject(new Error("provider detail must not be logged"))
        },
        checkpoint: {
          load: () => Promise.resolve(checkpoint("page-1")),
          begin: () => Promise.resolve(checkpoint("page-1")),
          commitPage: () => {
            calls.push("commit");
            return Promise.resolve(checkpoint("page-2"));
          },
          fail: (_scope: MarketingSyncScope, failureClass) => {
            calls.push(`fail:${failureClass}`);
            return Promise.resolve(checkpoint("page-1"));
          }
        },
        lease: {
          acquire: () => Promise.resolve("lease-token-1234567890"),
          renew: () => Promise.resolve(true),
          release: () => Promise.resolve(true)
        },
        pageSize: 20,
        maxPagesPerRun: 5,
        // Fixed evaluation time: the fixture projects end on 2026-09-26.
        asOf: new Date("2026-09-25T12:00:00.000Z")
      })
    ).rejects.toThrow("provider detail must not be logged");

    expect(calls).toEqual(["fail:sync_failed"]);
    expect(requestedCursor).toBe("page-1");
  });

  it("does not read provider data when another process owns the Odoo scope lease", async () => {
    let read = false;
    const lease: MarketingSyncLeasePort = {
      acquire: () => Promise.resolve(undefined),
      renew: () => Promise.resolve(false),
      release: () => Promise.resolve(false)
    };
    const unusedCheckpoint: MarketingSyncCheckpointPort = {
      load: () => Promise.resolve(checkpoint()),
      begin: () => Promise.resolve(checkpoint()),
      commitPage: () => Promise.resolve(checkpoint()),
      fail: () => Promise.resolve(checkpoint())
    };

    const result = await syncGetProjectsOnce({
      projects: {
        list: () => {
          read = true;
          return Promise.resolve({ items: [] });
        }
      },
      mapper: { syncProject: () => Promise.resolve({ created: 0, updated: 0, skipped: 0 }) },
      checkpoint: unusedCheckpoint,
      lease,
      pageSize: 20,
      maxPagesPerRun: 5
    });

    expect(result.status).toBe("already-running");
    expect(read).toBe(false);
  });

  it("does not commit or mark another worker's checkpoint failed after its lease expires", async () => {
    const calls: string[] = [];
    let renewals = 0;
    await expect(
      syncGetProjectsOnce({
        projects: { list: () => Promise.resolve({ items: [project("allowed-1")] }) },
        mapper: { syncProject: () => Promise.resolve({ created: 1, updated: 0, skipped: 0 }) },
        checkpoint: {
          load: () => Promise.resolve(checkpoint()),
          begin: () => Promise.resolve(checkpoint()),
          commitPage: () => {
            calls.push("commit");
            return Promise.resolve(checkpoint());
          },
          fail: () => {
            calls.push("fail");
            return Promise.resolve(checkpoint());
          }
        },
        lease: {
          acquire: () => Promise.resolve("lease-token-1234567890"),
          renew: () => {
            renewals += 1;
            return Promise.resolve(renewals === 1);
          },
          release: () => Promise.resolve(true)
        },
        pageSize: 20,
        maxPagesPerRun: 5,
        // Fixed evaluation time: the fixture projects end on 2026-09-26.
        asOf: new Date("2026-09-25T12:00:00.000Z")
      })
    ).rejects.toThrow("lease was lost");

    expect(calls).toEqual([]);
  });

  it("rejects an invalid mapper result before writing a page checkpoint", async () => {
    let committed = false;
    await expect(
      syncGetProjectsOnce({
        projects: { list: () => Promise.resolve({ items: [project("allowed-1")] }) },
        mapper: {
          syncProject: () => Promise.resolve({ created: Number.NaN, updated: 0, skipped: 0 })
        },
        checkpoint: {
          load: () => Promise.resolve(checkpoint()),
          begin: () => Promise.resolve(checkpoint()),
          commitPage: () => {
            committed = true;
            return Promise.resolve(checkpoint());
          },
          fail: () => Promise.resolve(checkpoint())
        },
        lease: {
          acquire: () => Promise.resolve("lease-token-1234567890"),
          renew: () => Promise.resolve(true),
          release: () => Promise.resolve(true)
        },
        pageSize: 20,
        maxPagesPerRun: 5,
        // Fixed evaluation time: the fixture projects end on 2026-09-26.
        asOf: new Date("2026-09-25T12:00:00.000Z")
      })
    ).rejects.toThrow("Sync result failed validation");

    expect(committed).toBe(false);
  });
});

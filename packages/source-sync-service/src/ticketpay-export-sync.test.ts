import type { TicketpayOrder } from "@openbeatz/ticketpay-client";
import type { MarketingSyncCheckpoint, MarketingSyncScope } from "@openbeatz/marketing-ingestion";
import { describe, expect, it } from "vitest";
import { syncTicketpayExportOnce } from "./ticketpay-export-sync.js";

const order = (id: string, eventId?: string): TicketpayOrder => ({
  id,
  ...(eventId === undefined ? {} : { event_id: eventId }),
  status: "paid",
  updated_iso: "2026-09-24T10:00:00.000Z"
});

const counts = { processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
const checkpoint = (scope: MarketingSyncScope, cursor?: string): MarketingSyncCheckpoint => ({
  ...scope,
  status: cursor ? "running" : "idle",
  ...(cursor === undefined ? {} : { cursor }),
  counts
});

describe("TicketPAY export sync runner", () => {
  it("syncs only records linked to the requested event and commits numeric page cursors", async () => {
    const pages = [
      {
        total: 3,
        page: 1,
        size: 2,
        nextPage: 2,
        items: [order("order-1", "event-2026"), order("other-event", "event-2027")]
      },
      { total: 3, page: 2, size: 1, items: [order("missing-event-link")] }
    ];
    const requests: { eventId: string | number; page: number; perPage: number }[] = [];
    const mapped: string[] = [];
    const correlations: string[] = [];
    const commits: {
      cursor?: string | undefined;
      complete: boolean;
      leaseToken: string;
      counts: typeof counts;
    }[] = [];
    let scope: MarketingSyncScope | undefined;

    const result = await syncTicketpayExportOnce({
      resource: "orders",
      eventId: "event-2026",
      pages: {
        list: (request) => {
          requests.push(request);
          return Promise.resolve(pages.shift()!);
        }
      },
      mapper: {
        sync: (item, correlationId) => {
          mapped.push(String(item.id));
          correlations.push(correlationId);
          return Promise.resolve({ created: 1, updated: 0, skipped: 0 });
        }
      },
      checkpoint: {
        load: (input) => {
          scope = input;
          return Promise.resolve(checkpoint(input));
        },
        begin: (input) => Promise.resolve(checkpoint(input)),
        commitPage: (_input, page) => {
          commits.push(page);
          return Promise.resolve(checkpoint(scope!, page.cursor));
        },
        fail: (input) => Promise.resolve(checkpoint(input))
      },
      lease: {
        acquire: (input) => {
          scope = input;
          return Promise.resolve("lease-token-1234567890");
        },
        renew: () => Promise.resolve(true),
        release: () => Promise.resolve(true)
      },
      pageSize: 2,
      maxPagesPerRun: 5
    });

    expect(result).toMatchObject({
      source: "ticketpay",
      resource: "orders",
      status: "complete",
      processed: 1,
      created: 1,
      skipped: 2
    });
    expect(requests).toEqual([
      { eventId: "event-2026", page: 1, perPage: 2 },
      { eventId: "event-2026", page: 2, perPage: 2 }
    ]);
    expect(mapped).toEqual(["order-1"]);
    expect(correlations).toHaveLength(1);
    expect(correlations[0]).not.toContain("order-1");
    expect(correlations[0]).toMatch(/^source-sync:[a-f0-9]{16}:orders:record-[a-f0-9]{16}$/);
    expect(commits).toEqual([
      {
        cursor: "2",
        complete: false,
        leaseToken: "lease-token-1234567890",
        counts: { processed: 1, created: 1, updated: 0, skipped: 2, failed: 0 }
      },
      {
        complete: true,
        leaseToken: "lease-token-1234567890",
        counts: { processed: 1, created: 1, updated: 0, skipped: 2, failed: 0 }
      }
    ]);
  });

  it("fails instead of completing a capped TicketPAY export", async () => {
    const commits: unknown[] = [];
    const mapped: string[] = [];
    let failed = false;
    const run = syncTicketpayExportOnce({
      resource: "orders",
      eventId: "event-2026",
      pages: {
        list: () =>
          Promise.resolve({
            total: 10_000,
            page: 1,
            size: 1,
            capped: true,
            nextPage: 2,
            items: [order("order-1", "event-2026")]
          })
      },
      mapper: {
        sync: (item) => {
          mapped.push(String(item.id));
          return Promise.resolve({ created: 1, updated: 0, skipped: 0 });
        }
      },
      checkpoint: {
        load: (input) => Promise.resolve(checkpoint(input)),
        begin: (input) => Promise.resolve(checkpoint(input)),
        commitPage: (input, page) => {
          commits.push(page);
          return Promise.resolve(checkpoint(input, page.cursor));
        },
        fail: (input) => {
          failed = true;
          return Promise.resolve(checkpoint(input));
        }
      },
      lease: {
        acquire: () => Promise.resolve("lease-token-1234567890"),
        renew: () => Promise.resolve(true),
        release: () => Promise.resolve(true)
      },
      pageSize: 1,
      maxPagesPerRun: 5
    });

    await expect(run).rejects.toThrow("capped at 10000 records");
    expect(mapped).toEqual([]);
    expect(commits).toEqual([]);
    expect(failed).toBe(true);
  });

  it("does not read TicketPAY while another worker owns the event scope", async () => {
    let read = false;
    const result = await syncTicketpayExportOnce({
      resource: "events",
      eventId: "event-2026",
      pages: {
        list: () => {
          read = true;
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        }
      },
      mapper: { sync: () => Promise.resolve({ created: 0, updated: 0, skipped: 0 }) },
      checkpoint: {
        load: () => Promise.reject(new Error("must not load a checkpoint")),
        begin: () => Promise.reject(new Error("must not begin a checkpoint")),
        commitPage: () => Promise.reject(new Error("must not commit a page")),
        fail: () => Promise.reject(new Error("must not fail a checkpoint"))
      },
      lease: {
        acquire: () => Promise.resolve(undefined),
        renew: () => Promise.resolve(false),
        release: () => Promise.resolve(false)
      },
      pageSize: 100,
      maxPagesPerRun: 2
    });

    expect(result.status).toBe("already-running");
    expect(read).toBe(false);
  });

  it("preserves the saved page cursor when a mapping fails", async () => {
    const scope: MarketingSyncScope = {
      source: "ticketpay",
      resource: "orders",
      scopeKey: "event-scope"
    };
    const committed: string[] = [];
    const failures: string[] = [];

    await expect(
      syncTicketpayExportOnce({
        resource: "orders",
        eventId: "event-2026",
        pages: {
          list: () =>
            Promise.resolve({ total: 1, page: 3, size: 1, items: [order("o1", "event-2026")] })
        },
        mapper: {
          sync: () => Promise.reject(new Error("provider details must not enter checkpoints"))
        },
        checkpoint: {
          load: () => Promise.resolve(checkpoint(scope, "3")),
          begin: () => Promise.resolve(checkpoint(scope, "3")),
          commitPage: () => {
            committed.push("advanced");
            return Promise.resolve(checkpoint(scope));
          },
          fail: (_input, failureClass) => {
            failures.push(failureClass);
            return Promise.resolve(checkpoint(scope, "3"));
          }
        },
        lease: {
          acquire: () => Promise.resolve("lease-token-1234567890"),
          renew: () => Promise.resolve(true),
          release: () => Promise.resolve(true)
        },
        pageSize: 100,
        maxPagesPerRun: 2
      })
    ).rejects.toThrow("provider details must not enter checkpoints");

    expect(committed).toEqual([]);
    expect(failures).toEqual(["sync_failed"]);
  });

  it("stops before a record write when the per-record lease heartbeat is lost", async () => {
    let renewals = 0;
    let mapped = false;
    let committed = false;
    await expect(
      syncTicketpayExportOnce({
        resource: "orders",
        eventId: "event-2026",
        pages: {
          list: () =>
            Promise.resolve({ total: 1, page: 1, size: 1, items: [order("order-1", "event-2026")] })
        },
        mapper: {
          sync: () => {
            mapped = true;
            return Promise.resolve({ created: 1, updated: 0, skipped: 0 });
          }
        },
        checkpoint: {
          load: (scope) => Promise.resolve(checkpoint(scope)),
          begin: (scope) => Promise.resolve(checkpoint(scope)),
          commitPage: (scope) => {
            committed = true;
            return Promise.resolve(checkpoint(scope));
          },
          fail: (scope) => Promise.resolve(checkpoint(scope))
        },
        lease: {
          acquire: () => Promise.resolve("lease-token-1234567890"),
          renew: () => {
            renewals += 1;
            return Promise.resolve(renewals < 2);
          },
          release: () => Promise.resolve(true)
        },
        pageSize: 100,
        maxPagesPerRun: 2
      })
    ).rejects.toThrow("lease was lost");

    expect(mapped).toBe(false);
    expect(committed).toBe(false);
  });
});

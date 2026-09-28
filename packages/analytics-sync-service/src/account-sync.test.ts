import { describe, expect, it } from "vitest";

import {
  createAnalyticsSourceLocatorCipher,
  type AnalyticsCycleStart,
  type AnalyticsPageWrite,
  type AnalyticsWriter,
  type SyncCycle
} from "@openbeatz/analytics-store";
import { createTicketpayAnalyticsMapper } from "@openbeatz/ticketpay-to-analytics";

import {
  syncTicketpayAnalyticsAccount,
  type TicketpayAnalyticsAccountSource
} from "./account-sync.js";

const cycle: SyncCycle = {
  cycleId: "1d3413c1-5f52-4e40-989b-55b6cee4760d",
  tenantKey: "openbeatz",
  sourceSystem: "ticketpay",
  scopeHash: "a".repeat(64),
  fence: 7,
  status: "running",
  startedAt: "2026-09-25T12:00:00.000Z"
};

const mapper = createTicketpayAnalyticsMapper({
  tenantKey: "openbeatz",
  hmacSecret: "0123456789abcdef0123456789abcdef",
  observedAt: "2026-09-25T12:00:00.000Z"
});

describe("account-wide TicketPAY analytics sync", () => {
  it("synchronizes every account-visible event without an allowlist", async () => {
    const detailEventIds: string[] = [];
    const eventWrites: AnalyticsPageWrite[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: () => Promise.resolve(cycle),
      writePage: (page) => {
        if (page.resource === "events") eventWrites.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) =>
        Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        }),
      failCycle: () => Promise.reject(new Error("must not fail a complete account discovery"))
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source: {
        list: ({ resource, eventId }) => {
          if (resource !== "events" && resource !== "shops" && eventId !== undefined)
            detailEventIds.push(eventId);
          if (resource === "events")
            return Promise.resolve({
              total: 2,
              page: 1,
              size: 2,
              items: [
                { id: "event-1", name_de: "OpenBeatz 2026" },
                { id: "event-2", name_de: "OpenBeatz 2027" }
              ]
            });
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        }
      }
    });

    expect(result.status).toBe("published");
    expect(new Set(detailEventIds)).toEqual(new Set(["event-1", "event-2"]));
    expect(eventWrites).toHaveLength(2);
  });

  it("stages only the post-fence event snapshot when discovery and lease acquisition interleave", async () => {
    const eventWrites: AnalyticsPageWrite[] = [];
    const callOrder: string[] = [];
    let eventReads = 0;
    const writer: AnalyticsWriter = {
      beginCycle: () => {
        callOrder.push("begin");
        return Promise.resolve(cycle);
      },
      writePage: (page) => {
        if (page.resource === "events") eventWrites.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) =>
        Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        }),
      failCycle: () => Promise.reject(new Error("must not fail a complete account discovery"))
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source: {
        list: ({ resource }) => {
          if (resource !== "events")
            return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
          eventReads += 1;
          callOrder.push(`events:${eventReads}`);
          return Promise.resolve({
            total: 1,
            page: 1,
            size: 1,
            items: [
              {
                id: "event-1",
                name_de: eventReads === 1 ? "stale before fence" : "fresh after fence"
              }
            ]
          });
        }
      }
    });

    expect(result.status).toBe("published");
    expect(callOrder.slice(0, 3)).toEqual(["events:1", "begin", "events:2"]);
    expect(eventWrites).toHaveLength(1);
    expect(eventWrites[0]?.projections[0]?.fields.nameDe).toBe("fresh after fence");
  });

  it("includes an event that becomes account-visible on the next cycle", async () => {
    let eventSnapshotReads = 0;
    const detailEventIds: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: () => Promise.resolve(cycle),
      writePage: () => Promise.resolve(),
      publishCycle: (input) =>
        Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        }),
      failCycle: () => Promise.reject(new Error("must not fail complete discovery"))
    };
    const source: TicketpayAnalyticsAccountSource = {
      list: ({ resource, eventId }) => {
        if (resource !== "events" && resource !== "shops" && eventId !== undefined)
          detailEventIds.push(eventId);
        if (resource !== "events")
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        eventSnapshotReads += 1;
        return Promise.resolve(
          eventSnapshotReads <= 2
            ? {
                total: 1,
                page: 1,
                size: 1,
                items: [{ id: "event-1", name_de: "OpenBeatz 2026" }]
              }
            : {
                total: 2,
                page: 1,
                size: 2,
                items: [
                  { id: "event-1", name_de: "OpenBeatz 2026" },
                  { id: "event-2", name_de: "OpenBeatz 2027" }
                ]
              }
        );
      }
    };
    const input = {
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source
    };

    await syncTicketpayAnalyticsAccount(input);
    await syncTicketpayAnalyticsAccount(input);

    expect(new Set(detailEventIds)).toEqual(new Set(["event-1", "event-2"]));
  });

  it("records an event discovery failure in a short terminal cycle", async () => {
    const starts: AnalyticsCycleStart[] = [];
    const failures: Array<{ readonly errorCode: string; readonly status?: string | undefined }> =
      [];
    const writes: AnalyticsPageWrite[] = [];
    const published: string[] = [];
    const callOrder: string[] = [];
    const discoveryError = new Error("TicketPAY discovery unavailable");
    const writer: AnalyticsWriter = {
      beginCycle: (input) => {
        callOrder.push("begin");
        starts.push(input);
        return Promise.resolve(cycle);
      },
      writePage: (page) => {
        writes.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) => {
        published.push(input.cycleId);
        return Promise.reject(new Error("must not publish a discovery failure"));
      },
      failCycle: (input) => {
        callOrder.push("fail");
        failures.push({
          errorCode: input.errorCode,
          ...(input.status === undefined ? {} : { status: input.status })
        });
        return Promise.resolve({
          ...cycle,
          status: "failed",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        });
      }
    };

    await expect(
      syncTicketpayAnalyticsAccount({
        tenantKey: "openbeatz",
        holderId: "test-worker",
        pageSize: 100,
        maxPagesPerResource: 5,
        mapper,
        writer,
        source: {
          list: () => {
            callOrder.push("discover");
            return Promise.reject(discoveryError);
          }
        }
      })
    ).rejects.toBe(discoveryError);

    expect(starts).toHaveLength(1);
    expect(callOrder).toEqual(["discover", "begin", "fail"]);
    expect(failures).toEqual([{ errorCode: "event_discovery_failed", status: "failed" }]);
    expect(writes).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it("discovers all events, stages only strict projections, then atomically publishes the account cycle", async () => {
    const locatorCipher = createAnalyticsSourceLocatorCipher({
      activeKey: { key: Buffer.alloc(32, 23).toString("base64"), keyVersion: 1 }
    });
    const writes: AnalyticsPageWrite[] = [];
    const cycleStarts: AnalyticsCycleStart[] = [];
    const published: string[] = [];
    const resources: string[] = [];
    const detailEventIds: string[] = [];
    const callOrder: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: (input) => {
        callOrder.push("begin");
        cycleStarts.push(input);
        return Promise.resolve(cycle);
      },
      writePage: (page) => {
        writes.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) => {
        published.push(input.cycleId);
        return Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        });
      },
      failCycle: (input) =>
        Promise.resolve({
          ...cycle,
          status: "partial",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        })
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      sourceLocatorCipher: locatorCipher,
      now: () => new Date("2026-09-25T12:00:00.000Z"),
      source: {
        list: ({ resource, eventId }) => {
          resources.push(resource);
          if (resource !== "events" && resource !== "shops" && eventId !== undefined)
            detailEventIds.push(eventId);
          if (resource === "events") {
            callOrder.push("discover");
            return Promise.resolve({
              total: 2,
              page: 1,
              size: 2,
              items: [
                { id: "event-1", name_de: "OpenBeatz 2026", shop_id: "shop-1" },
                { id: "event-2", name_de: "OpenBeatz 2025", shop_id: "shop-1" }
              ]
            });
          }
          if (resource === "shops")
            return Promise.resolve({
              total: 1,
              page: 1,
              size: 1,
              items: [{ id: "shop-1", name: "OpenBeatz e.V." }]
            });
          if (resource === "orders")
            return Promise.resolve({
              total: 2,
              page: 1,
              size: 2,
              items: [
                {
                  id: "order-1",
                  event_id: eventId,
                  shop_id: "shop-1",
                  email: "must-not-persist@example.test",
                  amount_cents: 3900,
                  currency: "EUR"
                },
                {
                  id: "wrong-event-order",
                  event_id: "event-2",
                  shop_id: "shop-1",
                  email: "must-not-persist@example.test",
                  amount_cents: 9900,
                  currency: "EUR"
                }
              ]
            });
          if (resource === "vouchers")
            return Promise.resolve({
              total: 1,
              page: 1,
              size: 1,
              items: [
                {
                  id: "voucher-1",
                  event_id: eventId,
                  voucher_code: "must-not-persist-voucher-code",
                  balance_cents: 500
                }
              ]
            });
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        }
      }
    });

    expect(result.status).toBe("published");
    expect(published).toEqual([cycle.cycleId]);
    expect(callOrder.slice(0, 2)).toEqual(["discover", "begin"]);
    expect(cycleStarts).toEqual([
      expect.objectContaining({ expectedEventCount: 2, discoveredEventCount: 2 })
    ]);
    expect(resources).toContain("events");
    expect(resources).toContain("orders");
    expect(detailEventIds.length).toBeGreaterThan(0);
    expect(new Set(detailEventIds)).toEqual(new Set(["event-1", "event-2"]));
    expect(resources).not.toContain("sold_articles");
    expect(resources).not.toContain("employees");
    expect(writes.some((write) => write.resource === "events")).toBe(true);
    const orderWrite = writes.find((write) => write.resource === "orders");
    expect(orderWrite).toBeDefined();
    if (orderWrite === undefined) throw new Error("Expected an order projection page");
    expect(orderWrite?.projections[0]?.fields).not.toHaveProperty("email");
    expect(orderWrite?.projections[0]?.sourceKey).toMatch(/^[a-f0-9]{64}$/);
    expect(orderWrite?.sourceLocators).toHaveLength(1);
    expect(JSON.stringify(orderWrite)).not.toContain("order-1");
    expect(JSON.stringify(orderWrite)).not.toContain("must-not-persist@example.test");
    const orderLocator = orderWrite.sourceLocators[0];
    expect(orderLocator).toBeDefined();
    if (orderLocator === undefined) throw new Error("Expected an encrypted order source locator");
    expect(locatorCipher.decrypt({ tenantKey: "openbeatz", locator: orderLocator })).toEqual({
      providerId: "order-1",
      eventSourceId: "event-1"
    });
    const voucherWrite = writes.find((write) => write.resource === "vouchers");
    expect(voucherWrite?.sourceLocators).toHaveLength(1);
    expect(JSON.stringify(voucherWrite)).not.toContain("voucher-1");
    expect(JSON.stringify(voucherWrite)).not.toContain("must-not-persist-voucher-code");
    expect(writes.every((write) => write.scope.eventScope === "all_visible_events")).toBe(true);
    expect(writes.filter((write) => write.resource === "events")).toHaveLength(2);
  });

  it("does not publish when TicketPAY signals an ambiguous export cap", async () => {
    const failures: string[] = [];
    const cycleStarts: AnalyticsCycleStart[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: (input) => {
        cycleStarts.push(input);
        return Promise.resolve(cycle);
      },
      writePage: () => Promise.resolve(),
      publishCycle: () => Promise.reject(new Error("must not publish capped scope")),
      failCycle: (input) => {
        failures.push(input.errorCode);
        return Promise.resolve({
          ...cycle,
          status: "cap_suspected",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        });
      }
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source: {
        list: () =>
          Promise.resolve({
            total: 10_000,
            page: 1,
            size: 1,
            items: [{ id: "event-1", name_de: "OpenBeatz" }]
          })
      }
    });

    expect(result.status).toBe("cap_suspected");
    expect(cycleStarts).toEqual([
      expect.objectContaining({ expectedEventCount: 10_000, discoveredEventCount: 1 })
    ]);
    expect(failures).toEqual(["provider_cap_suspected"]);
  });

  it("fails closed when account event discovery is inconsistent", async () => {
    const cycleStarts: AnalyticsCycleStart[] = [];
    const failures: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: (input) => {
        cycleStarts.push(input);
        return Promise.resolve(cycle);
      },
      writePage: () => Promise.reject(new Error("must not stage incomplete discovery")),
      publishCycle: () => Promise.reject(new Error("must not publish incomplete discovery")),
      failCycle: (input) => {
        failures.push(input.errorCode);
        return Promise.resolve({
          ...cycle,
          status: "partial",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        });
      }
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source: {
        list: () =>
          Promise.resolve({
            total: 2,
            page: 1,
            size: 1,
            items: [{ id: "event-1", name_de: "OpenBeatz" }]
          })
      }
    });

    expect(result.status).toBe("partial");
    expect(cycleStarts).toEqual([
      expect.objectContaining({ expectedEventCount: 2, discoveredEventCount: 1 })
    ]);
    expect(failures).toEqual(["event_discovery_count_mismatch"]);
  });

  it("fetches and stages event details for every discovered account event", async () => {
    const requested: Array<{ resource: string; eventId?: string }> = [];
    const writes: AnalyticsPageWrite[] = [];
    const failures: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: () => Promise.resolve(cycle),
      writePage: (page) => {
        writes.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) =>
        Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        }),
      failCycle: (input) => {
        failures.push(input.errorCode);
        return Promise.resolve({
          ...cycle,
          status: "partial",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        });
      }
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      source: {
        list: ({ resource, eventId }) => {
          requested.push({ resource, ...(eventId === undefined ? {} : { eventId }) });
          if (resource === "events")
            return Promise.resolve({
              total: 1,
              page: 1,
              size: 1,
              items: [{ id: "event-1", name_de: "OpenBeatz 2026" }]
            });
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        }
      }
    });

    expect(result.status).toBe("published");
    expect(failures).toEqual([]);
    expect(requested).toContainEqual({ resource: "events" });
    expect(requested).toContainEqual({ resource: "orders", eventId: "event-1" });
    expect(writes.some((write) => write.resource === "events")).toBe(true);
  });

  it("consumes the published watermark with a ten-minute overlap and relays concrete source cursors", async () => {
    const writes: AnalyticsPageWrite[] = [];
    const orderRequests: Array<Record<string, unknown>> = [];
    const published: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: () => Promise.resolve(cycle),
      writePage: (page) => {
        writes.push(page);
        return Promise.resolve();
      },
      publishCycle: (input) => {
        published.push(input.cycleId);
        return Promise.resolve({
          ...cycle,
          status: "published",
          finishedAt: input.publishedAt,
          publishedAt: input.publishedAt
        });
      },
      failCycle: () => Promise.reject(new Error("must not fail"))
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 1,
      maxPagesPerResource: 5,
      mapper,
      writer,
      cursorReader: {
        getPublishedCursor: (lookup) =>
          Promise.resolve(
            lookup.resource === "orders" && lookup.eventSourceId === "event-1"
              ? {
                  ...lookup,
                  sourceUpdatedAt: "2026-09-25T12:00:00.000Z",
                  publishedAt: "2026-09-25T12:01:00.000Z"
                }
              : undefined
          )
      },
      source: {
        supportsUpdatedAtFilter: true,
        supportsCursorPagination: true,
        list: (request) => {
          if (request.resource === "events")
            return Promise.resolve({
              total: 1,
              page: 1,
              size: 1,
              items: [{ id: "event-1", name_de: "OpenBeatz", shop_id: "shop-1" }]
            });
          if (request.resource === "orders") {
            orderRequests.push(request);
            if (request.page === 1)
              return Promise.resolve({
                total: 2,
                page: 1,
                size: 1,
                nextPage: 2,
                nextCursor: "2",
                sourceUpdatedAt: "2026-09-25T12:05:00.000Z",
                items: [
                  {
                    id: "order-1",
                    event_id: "event-1",
                    shop_id: "shop-1",
                    updated_iso: "2026-09-25T12:05:00.000Z",
                    amount_cents: 3900,
                    currency: "EUR"
                  }
                ]
              });
            return Promise.resolve({
              total: 2,
              page: 2,
              size: 1,
              sourceUpdatedAt: "2026-09-25T12:06:00.000Z",
              items: [
                {
                  id: "order-2",
                  event_id: "event-1",
                  shop_id: "shop-1",
                  updated_iso: "2026-09-25T12:06:00.000Z",
                  amount_cents: 4900,
                  currency: "EUR"
                }
              ]
            });
          }
          return Promise.resolve({ total: 0, page: 1, size: 0, items: [] });
        }
      }
    });

    expect(result.status).toBe("published");
    expect(published).toEqual([cycle.cycleId]);
    expect(orderRequests).toEqual([
      expect.objectContaining({
        resource: "orders",
        eventId: "event-1",
        page: 1,
        updatedAfter: "2026-09-25T11:50:00.000Z"
      }),
      expect.objectContaining({
        resource: "orders",
        eventId: "event-1",
        page: 2,
        cursor: "2",
        updatedAfter: "2026-09-25T11:50:00.000Z"
      })
    ]);
    const orderPages = writes.filter((page) => page.resource === "orders");
    expect(orderPages).toHaveLength(2);
    expect(orderPages[0]?.sourceUpdatedAt).toBe("2026-09-25T12:05:00.000Z");
    expect(orderPages[0]?.pageCursorHmac).toMatch(/^[a-f0-9]{64}$/);
    expect(orderPages[0]?.pageCursorHmac).not.toBe("2");
  });

  it("fails closed as partial when a published watermark cannot be applied to the source", async () => {
    const failures: string[] = [];
    const resources: string[] = [];
    const writer: AnalyticsWriter = {
      beginCycle: () => Promise.resolve(cycle),
      writePage: () => Promise.resolve(),
      publishCycle: () => Promise.reject(new Error("must not publish")),
      failCycle: (input) => {
        failures.push(input.errorCode);
        return Promise.resolve({
          ...cycle,
          status: "partial",
          finishedAt: input.failedAt,
          errorCode: input.errorCode
        });
      }
    };

    const result = await syncTicketpayAnalyticsAccount({
      tenantKey: "openbeatz",
      holderId: "test-worker",
      pageSize: 100,
      maxPagesPerResource: 5,
      mapper,
      writer,
      cursorReader: {
        getPublishedCursor: (lookup) =>
          Promise.resolve(
            lookup.resource === "shops"
              ? {
                  ...lookup,
                  sourceUpdatedAt: "2026-09-25T12:00:00.000Z",
                  publishedAt: "2026-09-25T12:01:00.000Z"
                }
              : undefined
          )
      },
      source: {
        supportsUpdatedAtFilter: false,
        list: ({ resource }) => {
          resources.push(resource);
          return Promise.resolve(
            resource === "events"
              ? { total: 1, page: 1, size: 1, items: [{ id: "event-1", name_de: "OpenBeatz" }] }
              : { total: 0, page: 1, size: 0, items: [] }
          );
        }
      }
    });

    expect(result.status).toBe("partial");
    expect(failures).toEqual(["source_cursor_unsupported"]);
    expect(resources).toEqual(["events", "events"]);
  });
});

import { describe, expect, it } from "vitest";
import { discoverTicketpayEventScopes, syncTicketpayAnalyticsScope } from "./service.js";

describe("TicketPAY analytics sync", () => {
  it("discovers every visible event and only publishes after the final durable page write", async () => {
    const requests: number[] = [];
    const writes: number[] = [];
    const published: string[] = [];
    const eventScopes = await discoverTicketpayEventScopes({
      listEvents: ({ page }) => {
        requests.push(page);
        return Promise.resolve(
          page === 1
            ? {
                total: 3,
                page: 1,
                size: 2,
                nextPage: 2,
                items: [{ id: "event-1" }, { id: "event-2" }]
              }
            : { total: 3, page: 2, size: 1, items: [{ id: "event-3" }] }
        );
      }
    });

    const result = await syncTicketpayAnalyticsScope({
      tenantKey: "openbeatz",
      resource: "orders",
      eventId: eventScopes[0]!,
      pageSize: 2,
      maxPagesPerRun: 5,
      pages: {
        list: ({ page }) =>
          Promise.resolve(
            page === 1
              ? {
                  total: 3,
                  page: 1,
                  size: 2,
                  nextPage: 2,
                  items: [
                    { id: "order-1", event_id: "event-1" },
                    { id: "wrong", event_id: "event-2" }
                  ]
                }
              : { total: 3, page: 2, size: 1, items: [{ id: "order-2", event_id: "event-1" }] }
          )
      },
      projector: {
        project: (item) => ({ resource: "orders", sourceId: String(item.id) })
      },
      writer: {
        beginCycle: () => Promise.resolve({ cycleId: "cycle-1", fenceToken: 4 }),
        writePage: ({ page, projections }) => {
          writes.push(page);
          expect(projections.map((projection) => projection.sourceId)).not.toContain("wrong");
          return Promise.resolve();
        },
        publishCycle: ({ cycleId }) => {
          published.push(cycleId);
          return Promise.resolve();
        },
        failCycle: () => Promise.resolve()
      }
    });

    expect(requests).toEqual([1, 2]);
    expect(eventScopes).toEqual(["event-1", "event-2", "event-3"]);
    expect(writes).toEqual([1, 2]);
    expect(published).toEqual(["cycle-1"]);
    expect(result).toMatchObject({ status: "complete", processed: 2, skipped: 1 });
  });
});

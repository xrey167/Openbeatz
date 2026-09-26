import { describe, expect, it } from "vitest";

import { createPostgresAnalyticsAdminPorts, type AnalyticsAdminPgPool } from "./postgres.js";

type Query = { readonly text: string; readonly values: readonly unknown[] | undefined };

class ReportingPool implements AnalyticsAdminPgPool {
  readonly queries: Query[] = [];

  async connect() {
    await Promise.resolve();
    return {
      query: async <Row extends Record<string, unknown>>(
        text: string,
        values?: unknown[]
      ): Promise<{ readonly rows: readonly Row[] }> => {
        await Promise.resolve();
        this.queries.push({ text, values });
        if (text.includes("analytics.v_ticketpay_event_overview"))
          return {
            rows: [
              {
                event_key: "1d3413c1-5f52-4e40-989b-55b6cee4760d",
                event_name: "Open Beatz",
                product_count: 2,
                order_count: 3,
                ticket_count: 5,
                checked_in_ticket_count: 4,
                cancellation_count: 1,
                visitor_total: 9,
                shop_display_name: "OpenBeatz e.V.",
                data_freshness_at: "2026-09-25T11:30:00.000Z",
                scope_status: "cap_suspected",
                latest_cycle_status: "cap_suspected"
              } as unknown as Row
            ]
          };
        if (text.includes("analytics.v_ticketpay_sync_health"))
          return {
            rows: [
              {
                status: "healthy",
                scope_status: "complete",
                observed_at: "2026-09-25T12:00:00.000Z",
                last_published_at: "2026-09-25T11:50:00.000Z",
                latest_cycle_status: "published"
              } as unknown as Row
            ]
          };
        return { rows: [] };
      },
      release: () => undefined
    };
  }
}

describe("PostgreSQL analytics reporting adapter", () => {
  it("uses the view's shop, check-in, published freshness, and cycle state instead of inventing them", async () => {
    const pool = new ReportingPool();
    const ports = createPostgresAnalyticsAdminPorts({
      pool,
      tenantKey: "openbeatz",
      syncStaleAfterSeconds: 60,
      now: () => new Date("2026-09-25T12:00:00.000Z")
    });

    const [event] = await ports.analytics.listEventOverviews();
    const health = await ports.analytics.getSyncHealth();

    expect(event).toMatchObject({
      shopName: "OpenBeatz e.V.",
      freshAt: "2026-09-25T11:30:00.000Z",
      cycleStatus: "cap_suspected",
      metrics: {
        productCount: 2,
        orderCount: 3,
        ticketCount: 5,
        checkedInTicketCount: 4,
        cancellationCount: 1,
        visitorTotal: 9
      }
    });
    expect(health).toMatchObject({
      status: "degraded",
      freshAt: "2026-09-25T11:50:00.000Z",
      cycleStatus: "complete"
    });

    const eventQuery = pool.queries.find((query) =>
      query.text.includes("analytics.v_ticketpay_event_overview")
    );
    expect(eventQuery?.text).toContain("checked_in_ticket_count");
    expect(eventQuery?.text).toContain("data_freshness_at");
    const healthQuery = pool.queries.find((query) =>
      query.text.includes("analytics.v_ticketpay_sync_health")
    );
    expect(healthQuery?.text).toContain("last_published_at");
    expect(healthQuery?.text).toContain("latest_cycle_status");
  });
});

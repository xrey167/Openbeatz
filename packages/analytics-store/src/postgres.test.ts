import { describe, expect, it } from "vitest";

import { createAnalyticsSourceLocatorCipher, type AnalyticsScope } from "./index.js";
import {
  AnalyticsFenceError,
  AnalyticsLeaseUnavailableError,
  AnalyticsPageConflictError,
  PostgresAnalyticsStore,
  type PgPoolLike,
  type PgQueryResult
} from "./postgres.js";

const scope: AnalyticsScope = {
  tenantKey: "openbeatz",
  sourceSystem: "ticketpay",
  eventScope: "all_visible_events",
  activeResources: ["shops", "events", "orders"],
  discoveredAt: "2026-09-25T12:00:00.000Z",
  scopeHash: "a".repeat(64),
  mappingVersion: 1
};

type QueryCall = { readonly text: string; readonly values: readonly unknown[] | undefined };

class FakePool implements PgPoolLike {
  readonly calls: QueryCall[] = [];
  leaseAvailable = true;
  fenceMatches = true;
  enforceTerminalLeaseConstraint = false;
  private leaseLifecycle: "unheld" | "active" | "released" = "unheld";
  private leaseFence = 0;
  private cycleSequence = 0;
  stagedRows: readonly Record<string, unknown>[] = [];
  readonly stagedDigests = new Map<string, string>();
  runningPageCount = 0;
  runningRecordCount = 0;
  eventRowId: string | undefined;
  publishedCursorRows: readonly Record<string, unknown>[] = [];
  readonly viewRows = new Map<string, readonly Record<string, unknown>[]>();

  async connect() {
    await Promise.resolve();
    return {
      query: async <Row extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values?: readonly unknown[]
      ): Promise<PgQueryResult<Row>> => {
        await Promise.resolve();
        this.calls.push({ text, values });
        if (text.includes("INSERT INTO analytics.tp_scope_policy"))
          return {
            rows: [{ row_id: "08a354de-821c-41c9-b6b2-44ed56bd7f0f" } as unknown as Row],
            rowCount: 1
          };
        if (text.includes("INSERT INTO analytics.tp_sync_lease")) {
          if (this.enforceTerminalLeaseConstraint) {
            const canAcquire =
              this.leaseLifecycle === "unheld" ||
              (this.leaseLifecycle === "released" && text.includes("released_at IS NOT NULL"));
            if (!this.leaseAvailable || !canAcquire) return { rows: [], rowCount: 0 };
            this.leaseLifecycle = "active";
            this.leaseFence += 1;
            return {
              rows: [{ fence: this.leaseFence } as unknown as Row],
              rowCount: 1
            };
          }
          return this.leaseAvailable
            ? { rows: [{ fence: 7 } as unknown as Row], rowCount: 1 }
            : { rows: [], rowCount: 0 };
        }
        if (text.includes("INSERT INTO analytics.tp_sync_cycle"))
          return {
            rows: [
              {
                cycle_id: `2d57b6fa-49dc-4a54-95ef-${String(++this.cycleSequence).padStart(12, "0")}`,
                tenant_key: "openbeatz",
                source_system: "ticketpay",
                scope_hash: "a".repeat(64),
                fence: this.enforceTerminalLeaseConstraint ? this.leaseFence : 7,
                status: "running",
                started_at: "2026-09-25T12:00:00.000Z",
                finished_at: null,
                published_at: null,
                error_code: null
              } as unknown as Row
            ],
            rowCount: 1
          };
        if (
          text.includes("FROM analytics.tp_sync_cycle cycle") &&
          text.includes("tp_sync_lease lease")
        )
          return (
            this.enforceTerminalLeaseConstraint
              ? this.leaseLifecycle === "active" && values?.[2] === this.leaseFence
              : this.fenceMatches
          )
            ? { rows: [{ ok: 1 } as unknown as Row], rowCount: 1 }
            : { rows: [], rowCount: 0 };
        if (text.includes("UPDATE analytics.tp_sync_lease")) {
          if (this.enforceTerminalLeaseConstraint && !text.includes("released_at"))
            throw new Error("tp_sync_lease_check requires an explicit terminal release state");
          if (this.enforceTerminalLeaseConstraint) this.leaseLifecycle = "released";
          return { rows: [], rowCount: 1 };
        }
        if (text.includes("SELECT row_id FROM analytics.tp_event_dim"))
          return this.eventRowId === undefined
            ? { rows: [], rowCount: 0 }
            : { rows: [{ row_id: this.eventRowId } as unknown as Row], rowCount: 1 };
        if (text.includes("FROM analytics.tp_sync_cursor cursor"))
          return {
            rows: this.publishedCursorRows as Row[],
            rowCount: this.publishedCursorRows.length
          };
        if (text.includes("INSERT INTO analytics.tp_ingest_projection")) {
          const key = [values?.[0], values?.[1], values?.[2], values?.[3]].join("\u0000");
          const pageDigest = values?.[4];
          if (typeof pageDigest !== "string") return { rows: [], rowCount: 0 };
          if (this.stagedDigests.has(key)) return { rows: [], rowCount: 0 };
          this.stagedDigests.set(key, pageDigest);
          return { rows: [{ page_digest: pageDigest } as unknown as Row], rowCount: 1 };
        }
        if (
          text.includes("SELECT page_digest") &&
          text.includes("FROM analytics.tp_ingest_projection")
        ) {
          const key = [values?.[0], values?.[1], values?.[2], values?.[3]].join("\u0000");
          const pageDigest = this.stagedDigests.get(key);
          return pageDigest === undefined
            ? { rows: [], rowCount: 0 }
            : { rows: [{ page_digest: pageDigest } as unknown as Row], rowCount: 1 };
        }
        if (text.includes("FROM analytics.tp_ingest_projection"))
          return { rows: this.stagedRows as Row[], rowCount: this.stagedRows.length };
        if (text.includes("SELECT row_id") && text.includes("FROM analytics.tp_sync_run"))
          return this.runningPageCount === 0
            ? { rows: [], rowCount: 0 }
            : {
                rows: [{ row_id: "a54b0c94-5922-4dce-89be-4fc98c35c9ba" } as unknown as Row],
                rowCount: 1
              };
        if (text.includes("INSERT INTO analytics.tp_sync_run")) {
          this.runningPageCount = 1;
          this.runningRecordCount = Number(values?.[4] ?? 0);
          return { rows: [], rowCount: 1 };
        }
        if (
          text.includes("UPDATE analytics.tp_sync_run") &&
          text.includes("page_count = page_count + 1")
        ) {
          this.runningPageCount += 1;
          this.runningRecordCount += Number(values?.[2] ?? 0);
          return { rows: [], rowCount: 1 };
        }
        if (text.includes("UPDATE analytics.tp_sync_cycle")) {
          const published = text.includes("'published'");
          const status = published
            ? "published"
            : typeof values?.[2] === "string"
              ? values[2]
              : "failed";
          return {
            rows: [
              {
                cycle_id:
                  typeof values?.[1] === "string"
                    ? values[1]
                    : "2d57b6fa-49dc-4a54-95ef-000000000000",
                tenant_key: "openbeatz",
                source_system: "ticketpay",
                scope_hash: "a".repeat(64),
                fence: this.enforceTerminalLeaseConstraint ? this.leaseFence : 7,
                status,
                started_at: "2026-09-25T12:00:00.000Z",
                finished_at: "2026-09-25T12:01:00.000Z",
                published_at: published ? "2026-09-25T12:01:00.000Z" : null,
                error_code: published ? null : "sync_failed"
              } as unknown as Row
            ],
            rowCount: 1
          };
        }
        if (text.includes("v_ticketpay_event_overview"))
          return { rows: (this.viewRows.get("events") ?? []) as Row[], rowCount: 1 };
        if (text.includes("v_ticketpay_finance_report"))
          return { rows: (this.viewRows.get("finance") ?? []) as Row[], rowCount: 0 };
        if (text.includes("v_ticketpay_sync_health"))
          return { rows: (this.viewRows.get("health") ?? []) as Row[], rowCount: 0 };
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined
    };
  }
}

const firstCallIndex = (calls: readonly QueryCall[], fragment: string): number =>
  calls.findIndex((call) => call.text.includes(fragment));

describe("PostgresAnalyticsStore", () => {
  it("sets the tenant locally, fences the lease, and stages redacted rows before publication", async () => {
    const pool = new FakePool();
    const store = new PostgresAnalyticsStore({ pool, leaseDurationMs: 60_000 });
    const locatorCipher = createAnalyticsSourceLocatorCipher({
      activeKey: { key: Buffer.alloc(32, 29).toString("base64"), keyVersion: 1 }
    });
    const cycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });

    await store.writePage({
      scope,
      cycle,
      resource: "orders",
      pageNumber: 1,
      pageDigest: "b".repeat(64),
      pageCursorHmac: "c".repeat(64),
      projections: [
        {
          sourceKey: "d".repeat(64),
          fields: {
            eventSourceId: "event-1",
            status: "paid",
            paid: true,
            amountCents: 2900,
            currency: "EUR",
            observedAt: "2026-09-25T12:00:00.000Z"
          }
        }
      ],
      sourceLocators: [
        locatorCipher.encrypt({
          tenantKey: "openbeatz",
          resource: "orders",
          subjectHmac: "d".repeat(64),
          plaintext: { providerId: "order-provider-99", eventSourceId: "event-1" }
        })
      ]
    });

    const setTenant = firstCallIndex(pool.calls, "set_config('app.tenant_key'");
    const lease = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_sync_lease");
    const stage = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_ingest_projection");
    const locator = firstCallIndex(pool.calls, "security.upsert_ticketpay_source_locator");
    const facts = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_order_fact");
    expect(setTenant).toBeGreaterThanOrEqual(0);
    expect(pool.calls[setTenant]?.values).toEqual(["openbeatz"]);
    expect(lease).toBeGreaterThan(setTenant);
    expect(stage).toBeGreaterThan(lease);
    expect(locator).toBe(-1);
    expect(facts).toBe(-1);
    expect(pool.calls[stage]?.values?.some((value) => String(value).includes("email"))).toBe(false);
    expect(
      pool.calls[stage]?.values?.some((value) => String(value).includes("order-provider-99"))
    ).toBe(false);
    expect(
      pool.calls.some((call) => call.text.includes("INSERT INTO security.secure_source_locator"))
    ).toBe(false);
  });

  it("does not replace a published locator when a later re-homed page cycle fails", async () => {
    const pool = new FakePool();
    const store = new PostgresAnalyticsStore({ pool });
    const locatorCipher = createAnalyticsSourceLocatorCipher({
      activeKey: { key: Buffer.alloc(32, 37).toString("base64"), keyVersion: 1 }
    });
    const publishedLocator = locatorCipher.encrypt({
      tenantKey: "openbeatz",
      resource: "orders",
      subjectHmac: "d".repeat(64),
      plaintext: { providerId: "order-provider-published", eventSourceId: "event-published" }
    });
    pool.stagedRows = [
      {
        resource: "orders",
        mapping_version: 1,
        source_locators: [publishedLocator],
        projected_rows: [
          {
            sourceKey: "d".repeat(64),
            fields: {
              eventSourceId: "event-published",
              amountCents: 2900,
              currency: "EUR"
            }
          }
        ]
      }
    ];
    const publishedCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    await store.publishCycle({
      scope,
      cycleId: publishedCycle.cycleId,
      fence: publishedCycle.fence,
      publishedAt: "2026-09-25T12:00:30.000Z"
    });
    const locatorCalls = () =>
      pool.calls.filter((call) => call.text.includes("security.upsert_ticketpay_source_locator"));
    expect(locatorCalls()).toHaveLength(1);
    expect(locatorCalls()[0]?.values?.[3]).toEqual(
      Buffer.from(publishedLocator.ciphertext, "base64url")
    );

    // The same subject has moved to a different provider event in a new page.
    // A failed cycle must leave the locator resolving the prior published fact.
    pool.stagedRows = [];
    const failedCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:01:00.000Z",
      holderId: "analytics-worker-a"
    });

    await store.writePage({
      scope,
      cycle: failedCycle,
      resource: "orders",
      pageNumber: 1,
      pageDigest: "b".repeat(64),
      projections: [
        {
          sourceKey: "d".repeat(64),
          fields: {
            eventSourceId: "event-rehomed",
            amountCents: 2900,
            currency: "EUR"
          }
        }
      ],
      sourceLocators: [
        locatorCipher.encrypt({
          tenantKey: "openbeatz",
          resource: "orders",
          subjectHmac: "d".repeat(64),
          plaintext: { providerId: "order-provider-rehomed", eventSourceId: "event-rehomed" }
        })
      ]
    });
    expect(locatorCalls()).toHaveLength(1);

    await store.failCycle({
      scope,
      cycleId: failedCycle.cycleId,
      fence: failedCycle.fence,
      failedAt: "2026-09-25T12:01:00.000Z",
      errorCode: "sync_failed"
    });
    expect(locatorCalls()).toHaveLength(1);
    expect(locatorCalls()[0]?.values?.[3]).toEqual(
      Buffer.from(publishedLocator.ciphertext, "base64url")
    );
    expect(pool.calls.some((call) => String(call.values).includes("order-provider-rehomed"))).toBe(
      false
    );
  });

  it("rejects a concurrent lease and a stale fence without leaking provider data", async () => {
    const unavailablePool = new FakePool();
    unavailablePool.leaseAvailable = false;
    const unavailableStore = new PostgresAnalyticsStore({ pool: unavailablePool });
    await expect(
      unavailableStore.beginCycle({
        scope,
        requestedAt: "2026-09-25T12:00:00.000Z",
        holderId: "analytics-worker-a"
      })
    ).rejects.toBeInstanceOf(AnalyticsLeaseUnavailableError);

    const fencedPool = new FakePool();
    fencedPool.fenceMatches = false;
    const fencedStore = new PostgresAnalyticsStore({ pool: fencedPool });
    const cycle = await new PostgresAnalyticsStore({ pool: new FakePool() }).beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    await expect(
      fencedStore.writePage({
        scope,
        cycle,
        resource: "shops",
        pageNumber: 1,
        pageDigest: "b".repeat(64),
        projections: [{ sourceKey: "shop-1", fields: { displayName: "OpenBeatz" } }],
        sourceLocators: []
      })
    ).rejects.toBeInstanceOf(AnalyticsFenceError);
    expect(fencedPool.calls.some((call) => call.text.includes("tp_ingest_projection"))).toBe(false);
  });

  it("releases a published fence explicitly so the next cycle acquires it without waiting for expiry", async () => {
    const pool = new FakePool();
    pool.enforceTerminalLeaseConstraint = true;
    const store = new PostgresAnalyticsStore({ pool });

    const firstCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    await store.publishCycle({
      scope,
      cycleId: firstCycle.cycleId,
      fence: firstCycle.fence,
      publishedAt: "2026-09-25T12:01:00.000Z"
    });
    const nextCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:01:00.000Z",
      holderId: "analytics-worker-b"
    });

    expect(nextCycle.fence).toBe(firstCycle.fence + 1);
    const leaseRelease = pool.calls.find((call) =>
      call.text.includes("UPDATE analytics.tp_sync_lease")
    );
    expect(leaseRelease?.text).toContain("released_at");
    const leaseAcquires = pool.calls.filter((call) =>
      call.text.includes("INSERT INTO analytics.tp_sync_lease")
    );
    expect(leaseAcquires).toHaveLength(2);
    expect(leaseAcquires[1]?.text).toContain("released_at IS NOT NULL");
  });

  it("releases a failed fence explicitly so a recovery cycle acquires it without waiting for expiry", async () => {
    const pool = new FakePool();
    pool.enforceTerminalLeaseConstraint = true;
    const store = new PostgresAnalyticsStore({ pool });

    const firstCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    await store.failCycle({
      scope,
      cycleId: firstCycle.cycleId,
      fence: firstCycle.fence,
      failedAt: "2026-09-25T12:01:00.000Z",
      errorCode: "sync_failed"
    });
    const nextCycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:01:00.000Z",
      holderId: "analytics-worker-b"
    });

    expect(nextCycle.fence).toBe(firstCycle.fence + 1);
    const leaseRelease = pool.calls.find((call) =>
      call.text.includes("UPDATE analytics.tp_sync_lease")
    );
    expect(leaseRelease?.text).toContain("released_at");
    const leaseAcquires = pool.calls.filter((call) =>
      call.text.includes("INSERT INTO analytics.tp_sync_lease")
    );
    expect(leaseAcquires).toHaveLength(2);
    expect(leaseAcquires[1]?.text).toContain("released_at IS NOT NULL");
  });

  it("fails closed to the writer role and terminalizes stale running work after a new fence", async () => {
    const pool = new FakePool();
    const store = new PostgresAnalyticsStore({ pool });

    await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-b"
    });

    const writerRole = firstCallIndex(pool.calls, "SET LOCAL ROLE analytics_writer");
    const tenantSetting = firstCallIndex(pool.calls, "set_config('app.tenant_key'");
    const lease = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_sync_lease");
    const supersede = firstCallIndex(pool.calls, "WITH superseded_cycles AS");
    const cycleInsert = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_sync_cycle");

    expect(writerRole).toBeGreaterThanOrEqual(0);
    expect(writerRole).toBeLessThan(tenantSetting);
    expect(supersede).toBeGreaterThan(lease);
    expect(supersede).toBeLessThan(cycleInsert);
    expect(pool.calls[supersede]?.text).toContain("SET status = 'superseded'");
    expect(pool.calls[supersede]?.text).toContain("UPDATE analytics.tp_sync_run");
    expect(pool.calls[supersede]?.text).toContain("lease_fence_superseded");
    expect(pool.calls[supersede]?.values).toEqual(["openbeatz", 7]);
  });

  it("publishes staged rows in parent-first order inside the same fenced transaction", async () => {
    const pool = new FakePool();
    const locatorCipher = createAnalyticsSourceLocatorCipher({
      activeKey: { key: Buffer.alloc(32, 41).toString("base64"), keyVersion: 1 }
    });
    pool.stagedRows = [
      {
        resource: "shops",
        mapping_version: 1,
        source_locators: [],
        projected_rows: [{ sourceKey: "shop-1", fields: { displayName: "OpenBeatz" } }]
      },
      {
        resource: "orders",
        mapping_version: 1,
        source_locators: [
          locatorCipher.encrypt({
            tenantKey: "openbeatz",
            resource: "orders",
            subjectHmac: "d".repeat(64),
            plaintext: { providerId: "order-provider-99", eventSourceId: "event-1" }
          })
        ],
        projected_rows: [
          {
            sourceKey: "d".repeat(64),
            fields: { eventSourceId: "event-1", amountCents: 2900, currency: "EUR" }
          }
        ]
      }
    ];
    const store = new PostgresAnalyticsStore({ pool });
    const cycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    const published = await store.publishCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      publishedAt: "2026-09-25T12:01:00.000Z"
    });
    expect(published.status).toBe("published");
    expect(firstCallIndex(pool.calls, "INSERT INTO analytics.tp_shop_dim")).toBeGreaterThanOrEqual(
      0
    );
    expect(firstCallIndex(pool.calls, "INSERT INTO analytics.tp_order_fact")).toBeGreaterThan(
      firstCallIndex(pool.calls, "INSERT INTO analytics.tp_shop_dim")
    );
    expect(firstCallIndex(pool.calls, "security.upsert_ticketpay_source_locator")).toBeGreaterThan(
      firstCallIndex(pool.calls, "INSERT INTO analytics.tp_order_fact")
    );
    expect(firstCallIndex(pool.calls, "SET status = 'published'")).toBeGreaterThan(
      firstCallIndex(pool.calls, "INSERT INTO analytics.tp_order_fact")
    );
  });

  it("keeps staged watermarks out of the durable cursor when a cycle fails", async () => {
    const pool = new FakePool();
    const store = new PostgresAnalyticsStore({ pool });
    const cycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });

    await store.writePage({
      scope,
      cycle,
      resource: "shops",
      pageNumber: 1,
      pageDigest: "b".repeat(64),
      sourceUpdatedAt: "2026-09-25T12:05:00.000Z",
      projections: [{ sourceKey: "shop-1", fields: { displayName: "OpenBeatz" } }],
      sourceLocators: []
    });
    expect(pool.calls.some((call) => call.text.includes("analytics.tp_sync_cursor"))).toBe(false);

    await store.failCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      failedAt: "2026-09-25T12:06:00.000Z",
      errorCode: "sync_failed"
    });
    expect(pool.calls.some((call) => call.text.includes("analytics.tp_sync_cursor"))).toBe(false);
  });

  it("promotes a staged watermark only after the cycle is marked published", async () => {
    const pool = new FakePool();
    pool.stagedRows = [
      {
        resource: "shops",
        mapping_version: 1,
        source_locators: [],
        source_updated_at: "2026-09-25T12:05:00.000Z",
        projected_rows: [
          {
            sourceKey: "shop-1",
            fields: {
              displayName: "OpenBeatz",
              sourceUpdatedAt: "2026-09-25T12:05:00.000Z"
            }
          }
        ]
      }
    ];
    const store = new PostgresAnalyticsStore({ pool });
    const cycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });

    await store.publishCycle({
      scope,
      cycleId: cycle.cycleId,
      fence: cycle.fence,
      publishedAt: "2026-09-25T12:06:00.000Z"
    });

    const cyclePublished = firstCallIndex(pool.calls, "SET status = 'published'");
    const cursorPromotion = firstCallIndex(pool.calls, "INSERT INTO analytics.tp_sync_cursor");
    expect(cyclePublished).toBeGreaterThanOrEqual(0);
    expect(cursorPromotion).toBeGreaterThan(cyclePublished);
    expect(pool.calls[cursorPromotion]?.values).toEqual(
      expect.arrayContaining(["openbeatz", "shops", null, "2026-09-25T12:05:00.000Z"])
    );
  });

  it("treats an exact duplicate page as a no-op and rejects a divergent duplicate", async () => {
    const pool = new FakePool();
    const store = new PostgresAnalyticsStore({ pool });
    const cycle = await store.beginCycle({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a"
    });
    const page = {
      scope,
      cycle,
      resource: "shops" as const,
      pageNumber: 1,
      pageDigest: "b".repeat(64),
      projections: [{ sourceKey: "shop-1", fields: { displayName: "OpenBeatz" } }],
      sourceLocators: []
    };

    await store.writePage(page);
    await store.writePage(page);
    expect(pool.runningPageCount).toBe(1);
    expect(pool.runningRecordCount).toBe(1);

    await expect(store.writePage({ ...page, pageDigest: "c".repeat(64) })).rejects.toBeInstanceOf(
      AnalyticsPageConflictError
    );
    expect(pool.runningPageCount).toBe(1);
    expect(pool.runningRecordCount).toBe(1);
  });

  it("returns only a published per-event watermark to the sync worker", async () => {
    const pool = new FakePool();
    pool.eventRowId = "c5e0503f-85d5-4558-91b7-6181a0467521";
    pool.publishedCursorRows = [
      {
        source_updated_at: "2026-09-25T12:00:00.000Z",
        published_at: "2026-09-25T12:01:00.000Z"
      }
    ];
    const store = new PostgresAnalyticsStore({ pool });

    await expect(
      store.getPublishedCursor({
        tenantKey: "openbeatz",
        sourceSystem: "ticketpay",
        resource: "orders",
        eventSourceId: "event-1"
      })
    ).resolves.toMatchObject({
      resource: "orders",
      eventSourceId: "event-1",
      sourceUpdatedAt: "2026-09-25T12:00:00.000Z"
    });
    const cursorRead = pool.calls.find((call) =>
      call.text.includes("FROM analytics.tp_sync_cursor cursor")
    );
    expect(cursorRead?.text).toContain("cycle.status = 'published'");
    expect(cursorRead?.values).toEqual(["openbeatz", "orders", pool.eventRowId]);
  });

  it("reads reporting contracts exclusively from guarded views after a tenant-scoped transaction", async () => {
    const pool = new FakePool();
    pool.viewRows.set("events", [
      {
        event_row_id: "2d57b6fa-49dc-4a54-95ef-34ddf5d6f9c9",
        tenant_key: "openbeatz",
        shop_row_id: "f3460a4d-045e-4ccc-925d-0cea67560a76",
        event_name: "OpenBeatz",
        event_status: "active",
        starts_at: "2026-10-01T12:00:00.000Z",
        ends_at: null,
        product_count: 1,
        order_count: 2,
        ticket_count: 3,
        cancellation_count: 0,
        visitor_total: null,
        observed_at: "2026-09-25T12:00:00.000Z",
        scope_status: "cap_suspected",
        shop_display_name: "OpenBeatz e.V.",
        checked_in_ticket_count: 2,
        data_freshness_at: "2026-09-25T11:59:00.000Z",
        latest_cycle_status: "cap_suspected"
      }
    ]);
    const store = new PostgresAnalyticsStore({ pool });
    const events = await store.getEventOverview({
      tenantKey: "openbeatz",
      sourceSystem: "ticketpay"
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("OpenBeatz");
    expect(events[0]?.shopDisplayName).toBe("OpenBeatz e.V.");
    expect(events[0]?.checkedInTicketCount).toBe(2);
    expect(events[0]?.dataFreshnessAt).toBe("2026-09-25T11:59:00.000Z");
    expect(events[0]?.scopeStatus).toBe("cap_suspected");
    const selectCalls = pool.calls.filter((call) => call.text.includes("SELECT"));
    expect(
      selectCalls.some((call) => call.text.includes("analytics.v_ticketpay_event_overview"))
    ).toBe(true);
    expect(selectCalls.some((call) => call.text.includes("analytics.tp_event_dim"))).toBe(false);
    expect(selectCalls.some((call) => call.text.includes("checked_in_ticket_count"))).toBe(true);
  });

  it("reports the latest cycle state and last published checkpoint without inventing completeness", async () => {
    const pool = new FakePool();
    pool.viewRows.set("health", [
      {
        tenant_key: "openbeatz",
        source_system: "ticketpay",
        status: "degraded",
        scope_status: "partial",
        observed_at: "2026-09-25T12:05:00.000Z",
        last_published_at: "2026-09-25T11:00:00.000Z",
        active_cycle_id: null,
        latest_cycle_status: "partial",
        expected_event_count: 4,
        discovered_event_count: 3,
        last_error_code: "event_discovery_count_mismatch"
      }
    ]);
    const health = await new PostgresAnalyticsStore({ pool }).getSyncHealth({
      tenantKey: "openbeatz",
      sourceSystem: "ticketpay"
    });

    expect(health).toMatchObject({
      status: "degraded",
      scopeStatus: "partial",
      latestCycleStatus: "partial",
      expectedEventCount: 4,
      discoveredEventCount: 3,
      lastPublishedAt: "2026-09-25T11:00:00.000Z"
    });
    const healthSelect = pool.calls.find((call) =>
      call.text.includes("analytics.v_ticketpay_sync_health")
    );
    expect(healthSelect?.text).toContain("latest_cycle_status");
    expect(healthSelect?.text).toContain("expected_event_count");
  });
});

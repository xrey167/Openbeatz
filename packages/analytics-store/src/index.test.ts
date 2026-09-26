import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  analyticsScopeSchema,
  eventOverviewSchema,
  financeReconciliationSchema,
  isAnalyticsCycleStart,
  isAnalyticsCursorReader,
  isAnalyticsScope,
  isAnalyticsWriter,
  parseAnalyticsCycleStart,
  parseAnalyticsPublishedCursor,
  parseAnalyticsScope,
  syncCycleSchema,
  syncHealthSchema
} from "./index.js";

const migrationPath = fileURLToPath(
  new URL("../migrations/0001_ticketpay_analytics_store.sql", import.meta.url)
);
const ingestProjectionPageIdentityMigrationPath = fileURLToPath(
  new URL("../migrations/0006_ingest_projection_page_identity.sql", import.meta.url)
);
const reportingHealthAndRetentionMigrationPath = fileURLToPath(
  new URL("../migrations/0007_reporting_health_and_retention.sql", import.meta.url)
);
const financePeriodObservedMigrationPath = fileURLToPath(
  new URL("../migrations/0008_finance_period_observed.sql", import.meta.url)
);
const allVisibleScopeRepairMigrationPath = fileURLToPath(
  new URL("../migrations/0013_restore_all_visible_event_scope.sql", import.meta.url)
);

describe("analytics store foundation", () => {
  it("validates a tenant-bound TicketPAY account scope", () => {
    const scope = parseAnalyticsScope({
      tenantKey: "openbeatz",
      sourceSystem: "ticketpay",
      eventScope: "all_visible_events",
      activeResources: ["events", "orders", "tickets"],
      discoveredAt: "2026-09-25T12:00:00.000Z",
      scopeHash: "a".repeat(64),
      mappingVersion: 1
    });

    expect(scope.eventScope).toBe("all_visible_events");
    expect(isAnalyticsScope({ ...scope, eventScope: "allowlisted_events" })).toBe(false);
    expect(isAnalyticsScope({ ...scope, sourceSystem: "get" })).toBe(false);
    expect(
      analyticsScopeSchema.safeParse({ ...scope, activeResources: ["events", "events"] }).success
    ).toBe(false);
    const cycleStart = parseAnalyticsCycleStart({
      scope,
      requestedAt: "2026-09-25T12:00:00.000Z",
      holderId: "analytics-worker-a",
      expectedEventCount: 4,
      discoveredEventCount: 4
    });
    expect(cycleStart.expectedEventCount).toBe(4);
    expect(isAnalyticsCycleStart({ ...cycleStart, discoveredEventCount: -1 })).toBe(false);
  });

  it("keeps public read contracts tenant-bound and finite", () => {
    expect(
      syncCycleSchema.safeParse({
        cycleId: "0d660bf0-ff56-47a3-bf81-8bdc695e2247",
        tenantKey: "openbeatz",
        sourceSystem: "ticketpay",
        fence: 4,
        status: "published",
        startedAt: "2026-09-25T12:00:00.000Z",
        finishedAt: "2026-09-25T12:01:00.000Z",
        publishedAt: "2026-09-25T12:01:00.000Z"
      }).success
    ).toBe(true);
    expect(
      syncCycleSchema.safeParse({
        cycleId: "0d660bf0-ff56-47a3-bf81-8bdc695e2247",
        tenantKey: "openbeatz",
        sourceSystem: "ticketpay",
        fence: 4,
        status: "published",
        startedAt: "2026-09-25T12:00:00.000Z"
      }).success
    ).toBe(false);
    expect(
      syncHealthSchema.safeParse({
        tenantKey: "openbeatz",
        sourceSystem: "ticketpay",
        status: "healthy",
        scopeStatus: "complete",
        observedAt: "2026-09-25T12:01:00.000Z",
        latestCycleStatus: "published",
        expectedEventCount: 2,
        discoveredEventCount: 2
      }).success
    ).toBe(true);
    expect(
      financeReconciliationSchema.safeParse({
        reconciliationId: "ccdb2285-7d90-464b-8b1a-6b34d65b0f91",
        tenantKey: "openbeatz",
        currencyCode: "EUR",
        periodStart: "2026-09-01",
        periodEnd: "2026-09-30",
        sourceAmountCents: 12345,
        reconciledAmountCents: 1,
        status: "reconciled",
        revision: 1,
        approvalStatus: "approved",
        approvedAt: "2026-09-25T12:01:00.000Z",
        evidenceReference: "document://finance/2026-09/payout",
        recordedAt: "2026-09-25T12:01:00.000Z"
      }).success
    ).toBe(false);
    expect(
      financeReconciliationSchema.safeParse({
        reconciliationId: "ccdb2285-7d90-464b-8b1a-6b34d65b0f91",
        tenantKey: "openbeatz",
        currencyCode: "EUR",
        periodStart: "2026-09-01",
        periodEnd: "2026-09-30",
        sourceAmountCents: 12345,
        reconciledAmountCents: 12345,
        status: "reconciled",
        revision: 1,
        approvalStatus: "approved",
        approvedAt: "2026-09-25T12:01:00.000Z",
        evidenceReference: "document://finance/2026-09/payout",
        recordedAt: "2026-09-25T12:01:00.000Z"
      }).success
    ).toBe(true);
    expect(
      financeReconciliationSchema.safeParse({
        reconciliationId: "ccdb2285-7d90-464b-8b1a-6b34d65b0f91",
        tenantKey: "openbeatz",
        currencyCode: "EUR",
        periodStart: "2026-09-01",
        periodEnd: "2026-09-30",
        sourceAmountCents: 12345,
        reconciledAmountCents: null,
        status: "source_observed",
        revision: 0,
        approvalStatus: "draft",
        recordedAt: "2026-09-25T12:01:00.000Z"
      }).success
    ).toBe(true);
    expect(
      isAnalyticsWriter({
        beginCycle: () => Promise.reject(new Error("not called")),
        writePage: () => Promise.resolve(),
        publishCycle: () => Promise.reject(new Error("not called")),
        failCycle: () => Promise.reject(new Error("not called"))
      })
    ).toBe(true);
    expect(
      parseAnalyticsPublishedCursor({
        tenantKey: "openbeatz",
        sourceSystem: "ticketpay",
        resource: "orders",
        eventSourceId: "event-1",
        sourceUpdatedAt: "2026-09-25T12:00:00.000Z",
        publishedAt: "2026-09-25T12:01:00.000Z"
      }).sourceUpdatedAt
    ).toBe("2026-09-25T12:00:00.000Z");
    expect(isAnalyticsCursorReader({ getPublishedCursor: () => Promise.resolve(undefined) })).toBe(
      true
    );
    expect(
      eventOverviewSchema.safeParse({
        eventRowId: "276c533a-f4b9-4e60-b8aa-552d35c1f467",
        tenantKey: "openbeatz",
        shopRowId: "f3460a4d-045e-4ccc-925d-0cea67560a76",
        shopDisplayName: "OpenBeatz e.V.",
        eventName: "OpenBeatz",
        productCount: 2,
        orderCount: 1,
        ticketCount: 3,
        checkedInTicketCount: 2,
        cancellationCount: 0,
        observedAt: "2026-09-25T12:01:00.000Z",
        dataFreshnessAt: "2026-09-25T12:01:00.000Z",
        scopeStatus: "cap_suspected",
        latestCycleStatus: "cap_suspected"
      }).success
    ).toBe(true);
  });

  it("defines all approved relations as tenant-safe Postgres tables and guarded views", () => {
    const migration = readFileSync(migrationPath, "utf8");
    const requiredTables = [
      "tp_shop_dim",
      "tp_event_dim",
      "tp_product_dim",
      "tp_campaign_dim",
      "tp_campaign_metric_snapshot",
      "tp_order_fact",
      "tp_transaction_fact",
      "tp_ticket_fact",
      "tp_sold_article_fact",
      "tp_cancellation_fact",
      "tp_visitor_snapshot",
      "tp_employee_summary",
      "tp_voucher_snapshot",
      "tp_donation_fact",
      "tp_fee_fact",
      "tp_sync_run",
      "tp_sync_cursor",
      "tp_sync_lease",
      "tp_sync_cycle",
      "tp_ingest_projection",
      "tp_scope_policy",
      "finance_reconciliation"
    ];

    for (const table of requiredTables) expect(migration).toContain(`analytics.${table}`);

    expect(migration).toContain("security.secure_source_locator");
    expect(migration).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migration).toContain("current_setting('app.tenant_key', true)");
    expect(migration).toContain("v_ticketpay_event_overview");
    expect(migration).toContain("v_ticketpay_finance_report");
    expect(migration).toContain("approval_status");
    expect(migration).toContain("leased_until");
    expect(migration).toContain("projected_rows JSONB");
    expect(migration).toContain("analytics_reader");
    expect(migration).toContain("analytics_live_proxy");
    expect(migration).not.toContain("DELETE ON ALL TABLES IN SCHEMA analytics TO analytics_writer");
    expect(migration).not.toMatch(/raw_payload|customer_email|ticket_barcode/i);
  });

  it("journals a real logical page conflict key after the immutable foundation", () => {
    const foundation = readFileSync(migrationPath, "utf8");
    const repair = readFileSync(ingestProjectionPageIdentityMigrationPath, "utf8");

    expect(foundation).toContain(
      "UNIQUE (tenant_key, sync_cycle_row_id, resource, page_number, page_digest)"
    );
    expect(repair).toContain("AND conkey = legacy_key");
    expect(repair).toContain("UNIQUE (tenant_key, sync_cycle_row_id, resource, page_number)");
    expect(repair).toContain("tp_ingest_projection_tenant_cycle_page_unique");
  });

  it("journals dynamic reporting metadata and an owner-only terminal staging retention path", () => {
    const migration = readFileSync(reportingHealthAndRetentionMigrationPath, "utf8");

    expect(migration).toContain("CREATE OR REPLACE VIEW analytics.v_ticketpay_event_overview");
    expect(migration).toContain("shop_display_name");
    expect(migration).toContain("checked_in_ticket_count");
    expect(migration).toContain("data_freshness_at");
    expect(migration).toContain("latest_cycle_status");
    expect(migration).toContain("expected_event_count");
    expect(migration).toContain("discovered_event_count");
    expect(migration).toContain("CREATE TABLE security.maintenance_audit");
    expect(migration).toContain(
      "CREATE OR REPLACE FUNCTION analytics.purge_terminal_ingest_projections"
    );
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION analytics.purge_terminal_ingest_projections(TEXT, TIMESTAMPTZ, TEXT, TEXT)"
    );
    expect(migration).not.toContain(
      "GRANT EXECUTE ON FUNCTION analytics.purge_terminal_ingest_projections"
    );
  });

  it("aggregates daily provider observations only through a tenant-scoped finance period function", () => {
    const migration = readFileSync(financePeriodObservedMigrationPath, "utf8");

    expect(migration).toContain("analytics.ticketpay_provider_observed_amount");
    expect(migration).toContain("provider.period_start >= p_period_start");
    expect(migration).toContain("provider.period_end <= p_period_end");
    expect(migration).toContain("SECURITY INVOKER");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION analytics.ticketpay_provider_observed_amount(UUID, TEXT, DATE, DATE)"
    );
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION analytics.ticketpay_provider_observed_amount(UUID, TEXT, DATE, DATE)"
    );
    expect(migration).toContain("TO analytics_admin_api");
  });

  it("journals the all-visible scope restoration without rewriting historical scope records", () => {
    const migration = readFileSync(allVisibleScopeRepairMigrationPath, "utf8");

    expect(migration).toContain("ALTER COLUMN event_scope SET DEFAULT 'all_visible_events';");
    expect(migration).toContain("GRANT USAGE ON SCHEMA security TO analytics_writer;");
    expect(migration).toContain("Existing policy rows retain their recorded event");
    expect(migration).not.toContain("UPDATE analytics.tp_scope_policy");
  });
});

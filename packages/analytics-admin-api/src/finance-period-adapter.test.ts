import { describe, expect, it } from "vitest";

import { createPostgresAnalyticsAdminPorts, type AnalyticsAdminPgPool } from "./postgres.js";

type Query = { readonly text: string; readonly values: readonly unknown[] | undefined };

const eventKey = "1d3413c1-5f52-4e40-989b-55b6cee4760d";

class FinancePeriodPool implements AnalyticsAdminPgPool {
  readonly queries: Query[] = [];

  constructor(private readonly sourceAmountCents: number | null = 3_000) {}

  async connect() {
    await Promise.resolve();
    return {
      query: async <Row extends Record<string, unknown>>(
        text: string,
        values?: unknown[]
      ): Promise<{ readonly rows: readonly Row[] }> => {
        await Promise.resolve();
        this.queries.push({ text, values });
        if (text.includes("FROM analytics.tp_event_dim"))
          return { rows: [{ row_id: eventKey } as unknown as Row] };
        if (text.includes("analytics.ticketpay_provider_observed_amount"))
          return {
            rows: [{ source_amount_cents: this.sourceAmountCents } as unknown as Row]
          };
        if (text.includes("INSERT INTO analytics.finance_reconciliation"))
          return { rows: [{ revision: 1 } as unknown as Row] };
        if (text.includes("FROM analytics.v_ticketpay_finance_report"))
          return {
            rows: [
              {
                event_key: eventKey,
                currency_code: "EUR",
                source_amount_cents: this.sourceAmountCents,
                reconciled_amount_cents: 3_000,
                variance_cents: this.sourceAmountCents === null ? null : 0,
                status: this.sourceAmountCents === null ? "awaiting_reconciliation" : "reconciled",
                period_start: "2026-09-01",
                period_end: "2026-09-30"
              } as unknown as Row
            ]
          };
        return { rows: [] };
      },
      release: () => undefined
    };
  }
}

describe("PostgreSQL finance-period adapter", () => {
  it("aggregates published provider observations across a reconciliation period and prefers a manual row for a shared end date", async () => {
    const pool = new FinancePeriodPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });

    await expect(
      ports.finance.record({
        eventKey,
        currency: "EUR",
        periodFrom: "2026-09-01",
        periodTo: "2026-09-30",
        reconciledCents: 3_000,
        status: "reconciled",
        approvalStatus: "approved",
        evidenceReference: "finance-evidence-september"
      })
    ).resolves.toMatchObject({
      sourceObservedCents: 3_000,
      reconciledCents: 3_000,
      status: "reconciled",
      periodFrom: "2026-09-01",
      periodTo: "2026-09-30"
    });

    await expect(ports.analytics.getFinanceReport({ eventKey })).resolves.toMatchObject({
      periodFrom: "2026-09-01",
      periodTo: "2026-09-30",
      status: "reconciled"
    });

    const providerQuery = pool.queries.find((query) =>
      query.text.includes("analytics.ticketpay_provider_observed_amount")
    );
    expect(providerQuery?.values).toEqual([eventKey, "EUR", "2026-09-01", "2026-09-30"]);

    const reportQuery = pool.queries.find(
      (query) =>
        query.text.includes("FROM analytics.v_ticketpay_finance_report") &&
        !query.text.includes("currency_code = $2")
    );
    expect(reportQuery?.text).toContain("CASE WHEN revision > 0 THEN 0 ELSE 1 END");
  });

  it("does not persist an impossible reconciled state when no published provider amount exists", async () => {
    const pool = new FinancePeriodPool(null);
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });

    await expect(
      ports.finance.record({
        eventKey,
        currency: "EUR",
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
        reconciledCents: 3_000,
        status: "reconciled",
        approvalStatus: "approved",
        evidenceReference: "finance-evidence-october"
      })
    ).resolves.toMatchObject({
      sourceObservedCents: null,
      reconciledCents: 3_000,
      status: "awaiting_reconciliation"
    });

    const insertQuery = pool.queries.find((query) =>
      query.text.includes("INSERT INTO analytics.finance_reconciliation")
    );
    expect(insertQuery?.values?.[5]).toBeNull();
    expect(insertQuery?.values?.[7]).toBe("awaiting_reconciliation");
  });
});

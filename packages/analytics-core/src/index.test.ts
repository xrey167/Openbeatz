import { describe, expect, it } from "vitest";
import { buildNarrativeContext, parseAnalyticsQuery, summarizeGetTransactions } from "./index.js";

describe("analytics core", () => {
  it("accepts a bounded source query and rejects model-facing PII", () => {
    expect(
      parseAnalyticsQuery({
        source: "get",
        mode: "live",
        metric: "transactions_count",
        period: { from: "2026-09-01", to: "2026-09-07" }
      })
    ).toMatchObject({ source: "get", metric: "transactions_count" });
    expect(() =>
      parseAnalyticsQuery({
        source: "get",
        mode: "live",
        metric: "transactions_count",
        period: { from: "2026-09-07", to: "2026-09-01" }
      })
    ).toThrow("validation");

    const metrics = summarizeGetTransactions([
      {
        id: "1",
        totalCreditsGross: "5",
        realCreditsGross: "4",
        giftCreditsGross: "1",
        currencyValueGross: "12.50",
        status: "completed",
        updateDate: "2026-09-01T10:00:00+00:00",
        serverReceiveDate: "2026-09-01T10:00:00+00:00",
        email: "must-not-leak@example.test"
      }
    ]);
    expect(metrics).toEqual({
      transactionsCount: 1,
      currencyValueGross: 12.5,
      creditsGross: 5
    });
    expect(
      buildNarrativeContext({
        source: "get",
        mode: "live",
        generatedAt: "2026-09-01T10:01:00+00:00",
        metrics,
        details: { email: "must-not-leak@example.test", ticketId: "secret-ticket" }
      })
    ).toEqual({
      source: "get",
      mode: "live",
      generatedAt: "2026-09-01T10:01:00+00:00",
      metrics
    });
  });
});

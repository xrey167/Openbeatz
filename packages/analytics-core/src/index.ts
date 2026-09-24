import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

export const analyticsSourceSchema = z.enum(["get", "ticketpay", "combined"]);
export type AnalyticsSource = z.infer<typeof analyticsSourceSchema>;

export const analyticsModeSchema = z.enum(["synced", "live"]);
export type AnalyticsMode = z.infer<typeof analyticsModeSchema>;

export const analyticsMetricSchema = z.enum([
  "transactions_count",
  "orders_count",
  "tickets_count",
  "cancellations_count",
  "currency_value_gross",
  "credits_gross"
]);
export type AnalyticsMetric = z.infer<typeof analyticsMetricSchema>;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
export const analyticsPeriodSchema = z
  .object({ from: dateSchema, to: dateSchema })
  .strict()
  .superRefine((value, context) => {
    if (value.from > value.to)
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "Period end must be on or after period start"
      });
  });
export type AnalyticsPeriod = z.infer<typeof analyticsPeriodSchema>;

export const analyticsQuerySchema = z
  .object({
    source: analyticsSourceSchema,
    mode: analyticsModeSchema,
    metric: analyticsMetricSchema,
    period: analyticsPeriodSchema,
    externalId: z.string().trim().min(1).max(500).optional(),
    dimension: z.enum(["day", "status", "site", "unit", "event", "product"]).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.source === "combined" && value.mode === "live")
      context.addIssue({
        code: "custom",
        path: ["mode"],
        message: "Combined analytics are available only from synchronized metrics"
      });
  });
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
export const parseAnalyticsQuery = (input: unknown): AnalyticsQuery =>
  parseWithSchema(analyticsQuerySchema, input, "Analytics query");
export const isAnalyticsQuery = isWithSchema<AnalyticsQuery>(analyticsQuerySchema);

export interface GetTransactionForAnalytics {
  readonly totalCreditsGross: string | number;
  readonly currencyValueGross: string | number;
  readonly [field: string]: unknown;
}

const numericValue = (value: string | number): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed))
    throw new TypeError("Analytics source supplied a non-finite numeric value");
  return parsed;
};

export interface GetTransactionSummary {
  readonly transactionsCount: number;
  readonly currencyValueGross: number;
  readonly creditsGross: number;
}

/** Aggregates source values only; callers retain record-level data at the direct-detail boundary. */
export const summarizeGetTransactions = (
  transactions: readonly GetTransactionForAnalytics[]
): GetTransactionSummary =>
  transactions.reduce<GetTransactionSummary>(
    (summary, transaction) => ({
      transactionsCount: summary.transactionsCount + 1,
      currencyValueGross: summary.currencyValueGross + numericValue(transaction.currencyValueGross),
      creditsGross: summary.creditsGross + numericValue(transaction.totalCreditsGross)
    }),
    { transactionsCount: 0, currencyValueGross: 0, creditsGross: 0 }
  );

export interface AnalyticsNarrativeInput {
  readonly source: Exclude<AnalyticsSource, "combined">;
  readonly mode: AnalyticsMode;
  readonly generatedAt: string;
  readonly metrics: Readonly<Record<string, number>> | GetTransactionSummary;
  /** Detail values are deliberately accepted but never forwarded to a model boundary. */
  readonly details?: Readonly<Record<string, unknown>>;
}

/** The only payload permitted to cross from analytics computation to a cloud-model adapter. */
export const buildNarrativeContext = (
  input: AnalyticsNarrativeInput
): Omit<AnalyticsNarrativeInput, "details"> => ({
  source: input.source,
  mode: input.mode,
  generatedAt: input.generatedAt,
  metrics: input.metrics
});

export const analyticsResultSchema = z
  .object({
    source: analyticsSourceSchema,
    mode: analyticsModeSchema,
    generatedAt: z.string().datetime({ offset: true }),
    freshAt: z.string().datetime({ offset: true }).optional(),
    metrics: z.record(z.string().min(1), z.number().finite()),
    warnings: z.array(z.string().min(1)).default([]),
    drillDown: z
      .object({ source: z.enum(["get", "ticketpay"]), externalId: z.string().min(1) })
      .strict()
      .optional()
  })
  .strict();
export type AnalyticsResult = z.infer<typeof analyticsResultSchema>;
export const parseAnalyticsResult = (input: unknown): AnalyticsResult =>
  parseWithSchema(analyticsResultSchema, input, "Analytics result");

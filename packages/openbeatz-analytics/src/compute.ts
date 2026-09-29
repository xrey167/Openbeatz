import { buildCohorts, type CohortCell } from "./cohorts.js";
import { sha256 } from "./hash.js";
import type { EditionInfo, Facts, KpiVersion, SourceData } from "./model.js";
import { buildFacts } from "./facts.js";
import {
  addYears,
  buildHistories,
  buildSnapshot,
  customerResolver,
  editionContexts,
  emptyHistory,
  type CustomerSnapshot,
  type EditionContext,
  type EditionStat
} from "./profile.js";
import { evaluateSegments, type SegmentResult } from "./segments.js";
import { buildTimeline, type TimelineEntry } from "./timeline.js";

export interface ComputeOptions {
  readonly asOf: Date;
  readonly retentionYears: number;
}

export interface EditionSummary {
  readonly editionNo: number;
  readonly eventRowId: string;
  readonly ticketsSold: number;
  readonly ticketsSoldByCategory: Readonly<Record<string, number>>;
  readonly additionalArticlesByItem: Readonly<Record<string, number>>;
}

export interface Computation {
  readonly facts: Facts;
  readonly contexts: readonly EditionContext[];
  readonly snapshots: readonly CustomerSnapshot[];
  readonly stats: readonly EditionStat[];
  readonly cohorts: readonly CohortCell[];
  readonly segments: readonly SegmentResult[];
  readonly timelines: ReadonlyMap<string, readonly TimelineEntry[]>;
  readonly summaries: readonly EditionSummary[];
  readonly lastClosed: number;
  readonly currentEditionNo: number;
  /** Edition event that carries the customer partitions (the current edition). */
  readonly customerEdition: EditionInfo | null;
}

/** Last closed edition N: the newest edition that ended on or before the as-of time. */
export const lastClosedEdition = (contexts: readonly EditionContext[], asOf: Date): number => {
  const closed = contexts
    .filter((context) => {
      const end = context.edition.endsAt ?? context.edition.startsAt;
      return end !== null && end.getTime() <= asOf.getTime();
    })
    .map((context) => context.editionNo);
  if (closed.length > 0) return Math.max(...closed);
  const first = contexts[0]?.editionNo;
  return first === undefined ? 0 : first - 1;
};

/** Tickets sold per edition, by category and additional articles by article (sold, not admission). */
export const summarize = (facts: Facts, contexts: readonly EditionContext[]): EditionSummary[] =>
  contexts.map((context) => {
    const byCategory: Record<string, number> = {};
    const byItem: Record<string, number> = {};
    let sold = 0;
    for (const line of facts.ticketLines) {
      if (
        line.isExcluded ||
        !line.isSold ||
        line.mapping.edition.eventRowId !== context.edition.eventRowId
      )
        continue;
      if (line.isAdmission) {
        sold += 1;
        const category = asText(line.row["item_category_row_id"]);
        byCategory[category] = (byCategory[category] ?? 0) + 1;
      } else {
        const item = asText(line.row["item_row_id"]);
        byItem[item] = (byItem[item] ?? 0) + 1;
      }
    }
    return {
      editionNo: context.editionNo,
      eventRowId: context.edition.eventRowId,
      ticketsSold: sold,
      ticketsSoldByCategory: byCategory,
      additionalArticlesByItem: byItem
    };
  });

/** Pure computation of all analytics objects from the assembled source data. */
export const compute = (
  data: SourceData,
  version: KpiVersion,
  options: ComputeOptions
): Computation => {
  const facts = buildFacts(data, version);
  const contexts = editionContexts(data, facts);
  const resolve = customerResolver(data.customers);
  const histories = buildHistories(data, facts, resolve, contexts);
  const lastClosed = lastClosedEdition(contexts, options.asOf);
  const editionByNo = new Map<number, EditionInfo>(
    contexts.map((context) => [context.editionNo, context.edition])
  );
  const currentEditionNo = editionByNo.has(lastClosed + 1) ? lastClosed + 1 : lastClosed;

  const chipCustomers = new Set<string>();
  for (const rowId of data.identity.chipUsers) {
    const customer = resolve(rowId);
    if (customer !== null) chipCustomers.add(customer.rowId);
  }
  for (const customer of data.customers.values()) {
    const survivor = resolve(customer.rowId);
    if (survivor === null || survivor.rowId !== customer.rowId || histories.has(customer.rowId))
      continue;
    histories.set(customer.rowId, emptyHistory(customer, chipCustomers.has(customer.rowId)));
  }

  const context = {
    version,
    asOf: options.asOf,
    lastClosed,
    currentEditionNo,
    editionByNo,
    retentionUntil: addYears(options.asOf, options.retentionYears),
    irRunRowId: data.identity.irRunRowId
  };
  const snapshots = [...histories.values()]
    .sort((left, right) => (left.customerRowId < right.customerRowId ? -1 : 1))
    .map((history) => buildSnapshot(history, context));
  const stats = snapshots.flatMap((snapshot) =>
    [...snapshot.history.stats.values()].sort((left, right) => left.editionNo - right.editionNo)
  );
  const timelines = new Map(
    snapshots.map((snapshot) => [snapshot.customerRowId, buildTimeline(snapshot)])
  );
  return {
    facts,
    contexts,
    snapshots,
    stats,
    cohorts: buildCohorts(snapshots, version.minCellSize),
    segments: evaluateSegments(snapshots, { version, asOf: options.asOf, lastClosed }),
    timelines,
    summaries: summarize(facts, contexts),
    lastClosed,
    currentEditionNo,
    customerEdition:
      editionByNo.get(currentEditionNo) ?? contexts[contexts.length - 1]?.edition ?? null
  };
};

/** Column values of an event statistic row (without tenant and run ids). */
export const statColumns = (
  stat: EditionStat,
  retentionUntil: string,
  irRunRowId: string | null
): Record<string, unknown> => ({
  customer_row_id: stat.customerRowId,
  edition_event_row_id: stat.editionEventRowId,
  ir_run_row_id: irRunRowId,
  edition_no: stat.editionNo,
  bought_flag: stat.boughtFlag,
  held_flag: stat.heldFlag,
  attended_flag: stat.attendedFlag === true,
  attendance_measurable: stat.attendanceMeasurable,
  orders_count: stat.ordersCount,
  tickets_bought_count: stat.ticketsBoughtCount,
  tickets_held_count: stat.ticketsHeldCount,
  ticket_net_cents: stat.ticketNetCents,
  cashless_spend_cents: 0,
  tickets_for_others: stat.ticketsForOthers,
  distinct_other_holders: stat.distinctOtherHolders,
  repersonalized_out_to_other: stat.repersonalizedOutToOther,
  retention_until: retentionUntil
});

const asText = (value: unknown): string => (typeof value === "string" ? value : "unresolved");

/** Stable hash of a stat row: without the retention date, which follows the as-of time. */
export const statHash = (columns: Record<string, unknown>): string => {
  const stable = { ...columns };
  delete stable["retention_until"];
  return sha256(stable);
};

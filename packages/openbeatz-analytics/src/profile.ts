import type { CustomerRow, EditionInfo, Facts, KpiVersion, SourceData } from "./model.js";
import { calendarDate, daysBetween } from "./rules.js";
import {
  inputUpTo,
  lifecycleStage,
  type LifecycleInput,
  type LifecycleStage
} from "./lifecycle.js";
import { clvBandOf, rfmSegmentOf, scoreAsc, scoreDesc } from "./scoring.js";

export interface EditionStat {
  readonly customerRowId: string;
  readonly editionEventRowId: string;
  readonly editionNo: number;
  boughtFlag: boolean;
  heldFlag: boolean;
  attendedFlag: boolean | null;
  attendanceMeasurable: boolean;
  ordersCount: number;
  ticketsBoughtCount: number;
  ticketsHeldCount: number;
  ticketNetCents: number;
  ticketsForOthers: number;
  distinctOtherHolders: number;
  repersonalizedOutToOther: number;
  heldInviteFree: number;
  /** Sold admission lines per order record, for the group size. */
  readonly orderSizes: Map<string, number>;
  readonly otherHolders: Set<string>;
  readonly orders: Set<string>;
  checkedInLines: number;
}

export interface CustomerHistory {
  readonly customerRowId: string;
  readonly accredited: boolean;
  readonly stats: Map<number, EditionStat>;
  hasChip: boolean;
  resaleSeller: boolean;
}

export interface EditionContext {
  readonly edition: EditionInfo;
  readonly editionNo: number;
  readonly attendanceMeasurable: boolean;
}

/** Follows merge chains to the surviving customer; `null` when it may not be profiled. */
export const customerResolver = (
  customers: ReadonlyMap<string, CustomerRow>
): ((rowId: string | null | undefined) => CustomerRow | null) => {
  const cache = new Map<string, CustomerRow | null>();
  const resolve = (rowId: string | null | undefined): CustomerRow | null => {
    if (rowId === null || rowId === undefined) return null;
    if (cache.has(rowId)) return cache.get(rowId) ?? null;
    let current: CustomerRow | undefined = customers.get(rowId);
    for (let hop = 0; current?.mergedIntoRowId != null && hop < 32; hop += 1)
      current = customers.get(current.mergedIntoRowId);
    const eligible =
      current !== undefined &&
      current.mergedIntoRowId === null &&
      !["merged", "erased", "restricted"].includes(current.status) &&
      !current.privacyBlocked &&
      !current.profilingBlocked &&
      !current.isTest &&
      !current.isInternal &&
      current.customerClass !== "test" &&
      current.customerClass !== "internal";
    const result = eligible && current !== undefined ? current : null;
    cache.set(rowId, result);
    return result;
  };
  return resolve;
};

export const editionContexts = (data: SourceData, facts: Facts): EditionContext[] => {
  const measurable = new Set<string>();
  for (const line of facts.ticketLines)
    if (!line.isExcluded && line.ticket.checkedIn) measurable.add(line.mapping.edition.eventRowId);
  return data.editions
    .filter((edition) => edition.eventKind === "festival_edition" && edition.editionNo !== null)
    .map((edition) => ({
      edition,
      editionNo: edition.editionNo as number,
      attendanceMeasurable: measurable.has(edition.eventRowId)
    }))
    .sort((left, right) => left.editionNo - right.editionNo);
};

/** Per customer and edition statistics from the ticket-line facts and the identity result. */
export const buildHistories = (
  data: SourceData,
  facts: Facts,
  resolve: (rowId: string | null | undefined) => CustomerRow | null,
  contexts: readonly EditionContext[]
): Map<string, CustomerHistory> => {
  const histories = new Map<string, CustomerHistory>();
  const contextByEvent = new Map(contexts.map((context) => [context.edition.eventRowId, context]));
  const mainOrders = new Set(
    facts.salesOrders
      .filter((row) => row["is_main_order"] === true)
      .map((row) => String(row["order_record_row_id"]))
  );

  const historyOf = (customer: CustomerRow): CustomerHistory => {
    let history = histories.get(customer.rowId);
    if (history === undefined) {
      history = {
        customerRowId: customer.rowId,
        accredited: customer.customerClass === "accredited",
        stats: new Map(),
        hasChip: false,
        resaleSeller: false
      };
      histories.set(customer.rowId, history);
    }
    return history;
  };
  const statOf = (customer: CustomerRow, context: EditionContext): EditionStat => {
    const history = historyOf(customer);
    let stat = history.stats.get(context.editionNo);
    if (stat === undefined) {
      stat = {
        customerRowId: customer.rowId,
        editionEventRowId: context.edition.eventRowId,
        editionNo: context.editionNo,
        boughtFlag: false,
        heldFlag: false,
        attendedFlag: null,
        attendanceMeasurable: context.attendanceMeasurable,
        ordersCount: 0,
        ticketsBoughtCount: 0,
        ticketsHeldCount: 0,
        ticketNetCents: 0,
        ticketsForOthers: 0,
        distinctOtherHolders: 0,
        repersonalizedOutToOther: 0,
        heldInviteFree: 0,
        orderSizes: new Map(),
        otherHolders: new Set(),
        orders: new Set(),
        checkedInLines: 0
      };
      history.stats.set(context.editionNo, stat);
    }
    return stat;
  };

  for (const line of facts.ticketLines) {
    if (line.isExcluded) continue;
    const context = contextByEvent.get(line.mapping.edition.eventRowId);
    if (context === undefined) continue;
    const buyer = resolve(
      line.buyerRecordRowId === null ? null : data.identity.buyerByRecord.get(line.buyerRecordRowId)
    );
    const holder = resolve(
      data.identity.holderByRecord.get(String(line.row["ticket_record_row_id"]))
    );

    if (buyer !== null && line.isSold) {
      const stat = statOf(buyer, context);
      stat.ticketNetCents += Number(line.row["ticket_revenue_cents"] ?? 0);
      if (line.ticket.status === "sold") historyOf(buyer).resaleSeller = true;
      if (line.isAdmission) {
        stat.boughtFlag = true;
        stat.ticketsBoughtCount += 1;
        if (line.buyerRecordRowId !== null) {
          if (mainOrders.has(line.buyerRecordRowId)) stat.orders.add(line.buyerRecordRowId);
          stat.orderSizes.set(
            line.buyerRecordRowId,
            (stat.orderSizes.get(line.buyerRecordRowId) ?? 0) + 1
          );
        }
        if (line.ticket.status === "repersonalized") stat.repersonalizedOutToOther += 1;
        if (holder !== null && holder.rowId !== buyer.rowId) {
          stat.ticketsForOthers += 1;
          stat.otherHolders.add(holder.rowId);
        }
      }
    }
    if (holder !== null && line.isValidAdmission) {
      const stat = statOf(holder, context);
      stat.heldFlag = true;
      stat.ticketsHeldCount += 1;
      if (line.saleKind === "INVITATION" || line.saleKind === "FREE") stat.heldInviteFree += 1;
      if (line.ticket.checkedIn) stat.checkedInLines += 1;
    }
  }

  for (const history of histories.values())
    for (const stat of history.stats.values()) {
      stat.ordersCount = stat.orders.size;
      stat.distinctOtherHolders = stat.otherHolders.size;
      stat.attendedFlag = stat.attendanceMeasurable ? stat.checkedInLines > 0 : null;
    }
  for (const chipUser of data.identity.chipUsers) {
    const customer = resolve(chipUser);
    if (customer !== null) historyOf(customer).hasChip = true;
  }
  return histories;
};

export interface SnapshotContext {
  readonly version: KpiVersion;
  readonly asOf: Date;
  readonly lastClosed: number;
  readonly currentEditionNo: number;
  readonly editionByNo: ReadonlyMap<number, EditionInfo>;
  readonly retentionUntil: string;
  readonly irRunRowId: string | null;
}

export interface CustomerSnapshot {
  readonly customerRowId: string;
  readonly history: CustomerHistory;
  readonly lifecycle: LifecycleStage;
  readonly purchaseEditions: readonly number[];
  readonly participatedEditions: readonly number[];
  readonly attendedEditions: readonly number[];
  readonly clvBand: string | null;
  readonly rfmSegment: string | null;
  readonly changedAt: string | null;
  readonly maxGroupSize: number;
  readonly ticketsForOthers: number;
  /** Column values of `ob_customer_kpi_snapshot` without tenant and run ids. */
  readonly columns: Record<string, unknown>;
  /** The columns that do not depend on the as-of time, for the partition hash. */
  readonly stable: Record<string, unknown>;
}

export const lifecycleInputOf = (history: CustomerHistory): LifecycleInput => {
  const stats = [...history.stats.values()];
  return {
    accredited: history.accredited,
    purchaseEditions: stats.filter((stat) => stat.boughtFlag).map((stat) => stat.editionNo),
    participation: stats
      .filter((stat) => stat.heldFlag || stat.boughtFlag)
      .map((stat) => ({
        edition: stat.editionNo,
        lines: stat.ticketsHeldCount > 0 ? stat.ticketsHeldCount : stat.ticketsBoughtCount,
        inviteFree: stat.heldInviteFree
      }))
  };
};

const isoDate = (instant: Date): string => instant.toISOString().slice(0, 10);

export const addYears = (instant: Date, years: number): string => {
  const shifted = new Date(instant.getTime());
  shifted.setUTCFullYear(shifted.getUTCFullYear() + years);
  return isoDate(shifted);
};

export const buildSnapshot = (
  history: CustomerHistory,
  context: SnapshotContext
): CustomerSnapshot => {
  const { version } = context;
  const stats = [...history.stats.values()].sort((left, right) => left.editionNo - right.editionNo);
  const input = lifecycleInputOf(history);
  const stage = lifecycleStage(input, context.lastClosed);
  const previous = lifecycleStage(inputUpTo(input, context.lastClosed - 1), context.lastClosed - 1);

  const purchases = stats.filter((stat) => stat.boughtFlag).map((stat) => stat.editionNo);
  const participated = stats
    .filter((stat) => stat.heldFlag || stat.boughtFlag)
    .map((stat) => stat.editionNo);
  const attended = stats.filter((stat) => stat.attendedFlag === true).map((stat) => stat.editionNo);
  // Active editions per the calculation version (spec 4.25): buyers only, or buyers and holders.
  const activeEditions = version.activeDefinition === "buyer_only" ? purchases : participated;
  const lastActive =
    activeEditions.length === 0 ? null : (activeEditions[activeEditions.length - 1] as number);
  const frequencyWindowEditions = 5;
  const frequency = activeEditions.filter(
    (edition) => edition > context.currentEditionNo - frequencyWindowEditions
  ).length;
  const windowStart = context.currentEditionNo - version.monetaryWindowEditions;
  const monetary = stats
    .filter((stat) => stat.editionNo > windowStart && stat.editionNo <= context.currentEditionNo)
    .reduce((sum, stat) => sum + stat.ticketNetCents, 0);
  const clv = stats.reduce((sum, stat) => sum + stat.ticketNetCents, 0);
  const recencyEditions =
    lastActive === null ? null : Math.max(context.currentEditionNo - lastActive, 0);
  const lastEdition = lastActive === null ? undefined : context.editionByNo.get(lastActive);
  const lastEnd = lastEdition?.endsAt ?? lastEdition?.startsAt ?? null;
  const recencyDays =
    lastEdition === undefined || lastEnd === null
      ? null
      : Math.max(
          daysBetween(
            calendarDate(lastEnd, lastEdition.timezone),
            calendarDate(context.asOf, lastEdition.timezone)
          ),
          0
        );
  const r = scoreAsc(recencyEditions, version.recencyThresholds);
  const f = lastActive === null ? null : scoreDesc(frequency, version.frequencyThresholds);
  const m = lastActive === null ? null : scoreDesc(monetary, version.monetaryThresholdsCents);
  const rfmCode = r === null || f === null || m === null ? null : `${r}${f}${m}`;
  const rfmSegment = rfmCode === null ? null : rfmSegmentOf(rfmCode, version.rfmMap);
  const clvBand = purchases.length === 0 ? null : clvBandOf(clv, version);
  const heldAny = stats.some((stat) => stat.heldFlag);
  const primaryRole =
    purchases.length > 0 ? "buyer" : heldAny ? "holder" : history.hasChip ? "chip_user" : null;
  const involved = [...new Set([...purchases, ...participated])].sort(
    (left, right) => left - right
  );
  const changedAt = previous === stage ? null : isoDate(context.asOf);

  const stable = {
    lifecycle_stage: stage,
    lifecycle_stage_prev: previous,
    is_prospect: stage === "PROSPECT",
    primary_role: primaryRole,
    first_edition_no: involved[0] ?? null,
    last_edition_no: involved[involved.length - 1] ?? null,
    editions_purchased_count: purchases.length,
    editions_participated_count: participated.length,
    editions_attended_count: attended.length,
    recency_editions: recencyEditions,
    frequency_value: frequency,
    monetary_cents: monetary,
    r_score: r,
    f_score: f,
    m_score: m,
    rfm_code: rfmCode,
    rfm_segment_code: rfmSegment,
    clv_realized_cents: clv,
    clv_band: clvBand,
    has_ticketpay: true,
    has_get_ticket: false,
    has_chip: history.hasChip
  };
  return {
    customerRowId: history.customerRowId,
    history,
    lifecycle: stage,
    purchaseEditions: purchases,
    participatedEditions: participated,
    attendedEditions: attended,
    clvBand,
    rfmSegment,
    changedAt,
    maxGroupSize: Math.max(0, ...stats.flatMap((stat) => [...stat.orderSizes.values()])),
    ticketsForOthers: stats.reduce((sum, stat) => sum + stat.ticketsForOthers, 0),
    columns: {
      ...stable,
      calc_version_code: version.code,
      as_of: context.asOf,
      lifecycle_changed_at: changedAt,
      recency_days: recencyDays,
      retention_until: context.retentionUntil
    },
    stable: { ...stable, customer_row_id: history.customerRowId }
  };
};

/** Customers with an identity but no ticket activity, as CONTACT_ONLY. */
export const emptyHistory = (customer: CustomerRow, hasChip: boolean): CustomerHistory => ({
  customerRowId: customer.rowId,
  accredited: customer.customerClass === "accredited",
  stats: new Map(),
  hasChip,
  resaleSeller: false
});

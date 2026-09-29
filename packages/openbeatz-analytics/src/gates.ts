import type { Computation } from "./compute.js";
import type { IdentityData, KpiVersion, SourceData } from "./model.js";
import { customerResolver } from "./profile.js";

export type GateOutcome = "pass" | "warn" | "fail" | "not_measurable";

export interface GateResult {
  readonly checkCode: string;
  readonly editionEventRowId: string | null;
  readonly dimensionKey: string;
  readonly left: number | null;
  readonly right: number | null;
  readonly unit: string | null;
  readonly result: GateOutcome;
  readonly reasonCode: string | null;
  readonly checked: number | null;
  readonly failed: number | null;
}

const EMAIL = /[^\s@"']+@[^\s@"']+\.[^\s@"']+/;
const PHONE = /\+?\d[\d\s()/-]{8,}\d/;
/** Technical values that legitimately contain long digit runs: ids, hashes, dates and timestamps. */
const TECHNICAL =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32,64}|\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?)$/;
const personalPattern = (text: string): boolean =>
  !TECHNICAL.test(text) && (EMAIL.test(text) || PHONE.test(text));

const measured = (
  checkCode: string,
  dimensionKey: string,
  editionEventRowId: string | null,
  left: number,
  right: number,
  unit: string,
  reasonCode: string
): GateResult => ({
  checkCode,
  editionEventRowId,
  dimensionKey,
  left,
  right,
  unit,
  result: left === right ? "pass" : "fail",
  reasonCode: left === right ? null : reasonCode,
  checked: 1,
  failed: left === right ? 0 : 1
});

const counted = (
  checkCode: string,
  dimensionKey: string,
  checked: number,
  failed: number,
  reasonCode: string,
  severity: "fail" | "warn" = "fail"
): GateResult => ({
  checkCode,
  editionEventRowId: null,
  dimensionKey,
  left: failed,
  right: 0,
  unit: "rows",
  result: failed === 0 ? "pass" : severity,
  reasonCode: failed === 0 ? null : reasonCode,
  checked,
  failed
});

const strings = (value: unknown, sink: string[]): void => {
  if (typeof value === "string") sink.push(value);
  else if (Array.isArray(value)) for (const entry of value) strings(entry, sink);
  else if (value !== null && typeof value === "object" && !(value instanceof Date))
    for (const entry of Object.values(value)) strings(entry, sink);
};

/** Result of computing the partitions a second time from the same input. */
export interface IdempotenceCheck {
  readonly partitions: number;
  /** Partitions whose content hash differs between the two computations. */
  readonly differing: number;
}

const notMeasurable = (
  checkCode: string,
  dimensionKey: string,
  reasonCode: string
): GateResult => ({
  checkCode,
  editionEventRowId: null,
  dimensionKey,
  left: null,
  right: null,
  unit: null,
  result: "not_measurable",
  reasonCode,
  checked: null,
  failed: null
});

/**
 * Q-20: the identity run over all editions is published and no cluster breaks
 * a protection rule (`v_openbeatz_identity_quality`, rules G1 and G5).
 */
export const identityRunGate = (identity: IdentityData): GateResult => {
  if (identity.irRunRowId === null)
    return notMeasurable("Q-20", "identity_run", "identity_run_missing");
  if (!identity.irRunPublished)
    return {
      ...notMeasurable("Q-20", "identity_run", "identity_run_not_published"),
      result: "fail",
      left: 0,
      right: 1,
      unit: "runs",
      checked: 1,
      failed: 1
    };
  if (identity.protectionBreaches === null)
    return notMeasurable("Q-20", "identity_quality", "identity_quality_unreadable");
  return counted(
    "Q-20",
    "identity_quality",
    1,
    identity.protectionBreaches,
    "identity_protection_rule_broken"
  );
};

/** Q-13: every partition of a second computation has the hash of the first. */
export const idempotenceGate = (check: IdempotenceCheck | null): GateResult =>
  check === null
    ? notMeasurable("Q-13", "partition_hashes", "idempotence_not_checked")
    : counted(
        "Q-13",
        "partition_hashes",
        check.partitions,
        check.differing,
        "partition_hash_differs"
      );

/**
 * Evaluates the implemented gates over the computed objects. Every other
 * catalogue check is reported as `not_measurable` (the data or the objects
 * it needs are not part of this job). A `fail` of a blocking check keeps the
 * run from being published.
 */
export const evaluateGates = (
  data: SourceData,
  version: KpiVersion,
  computation: Computation,
  catalogue: readonly string[],
  idempotence: IdempotenceCheck | null = null
): GateResult[] => {
  const { facts, snapshots, stats, cohorts, segments, contexts } = computation;
  const results: GateResult[] = [];
  const editions = new Map<string, string>();
  for (const line of facts.ticketLines) editions.set(line.mapping.edition.eventRowId, "");
  for (const row of facts.salesOrders) editions.set(row.edition_event_row_id, "");
  for (const eventRowId of facts.sourceRowCounts.keys()) editions.set(eventRowId, "");

  // Q-01 completeness per edition: source rows against fact rows
  for (const eventRowId of [...editions.keys()].sort()) {
    const source = facts.sourceRowCounts.get(eventRowId) ?? { tickets: 0, orders: 0 };
    const factRows =
      facts.ticketLines.filter((line) => line.mapping.edition.eventRowId === eventRowId).length +
      facts.salesOrders.filter((row) => row.edition_event_row_id === eventRowId).length;
    results.push(
      measured(
        "Q-01",
        "source_rows",
        eventRowId,
        source.tickets + source.orders,
        factRows,
        "rows",
        "row_count_mismatch"
      )
    );
  }

  // Q-02 unmapped references
  const unmapped = facts.skipped.unmappedEvent + facts.skipped.unmappedRecord;
  results.push(
    counted(
      "Q-02",
      "unmapped_references",
      data.tickets.length + data.orders.size,
      unmapped,
      "unmapped_reference"
    )
  );

  // Q-03 ticket lines against the sums of the order facts
  for (const eventRowId of [...editions.keys()].sort()) {
    const lines = facts.ticketLines.filter(
      (line) =>
        line.mapping.edition.eventRowId === eventRowId &&
        line.isSold &&
        line.ticket.orderSourceId !== null
    );
    const orders = facts.salesOrders.filter((row) => row.edition_event_row_id === eventRowId);
    results.push(
      measured(
        "Q-03",
        "sold_tickets",
        eventRowId,
        lines.length,
        orders.reduce((sum, row) => sum + Number(row["sold_ticket_count"]), 0),
        "tickets",
        "sold_count_mismatch"
      ),
      measured(
        "Q-03",
        "ticket_revenue_cents",
        eventRowId,
        lines.reduce((sum, line) => sum + Number(line.row["ticket_revenue_cents"]), 0),
        orders.reduce((sum, row) => sum + Number(row["ticket_revenue_cents"]), 0),
        "cents",
        "revenue_mismatch"
      )
    );
  }

  // Q-09 unclassified orders, sale kinds and statuses
  const unclassifiedLines = facts.ticketLines.filter((line) => line.saleKind === null).length;
  results.push(
    counted(
      "Q-09",
      "unclassified",
      facts.salesOrders.length + facts.ticketLines.length + facts.skipped.unclassifiedOrders,
      facts.skipped.unclassifiedOrders + unclassifiedLines,
      "unclassified_order_or_sale_kind"
    )
  );

  // Q-12 plain-text guard over all text values written
  const texts: string[] = [];
  for (const row of facts.salesOrders) strings(row, texts);
  for (const line of facts.ticketLines) strings(line.row, texts);
  for (const snapshot of snapshots) strings(snapshot.columns, texts);
  results.push(
    counted(
      "Q-12",
      "plain_text",
      texts.length,
      texts.filter(personalPattern).length,
      "personal_data_pattern"
    )
  );

  // Q-16 lifecycle balance: every snapshot has exactly one stage; buyers of the last closed edition are in a buying stage
  const buyingStages = new Set([
    "NEW",
    "REACTIVATED",
    "LOYAL",
    "RETURNING",
    "EXCLUDED",
    "GUEST_ONLY"
  ]);
  const lastBuyers = snapshots.filter((snapshot) =>
    snapshot.purchaseEditions.includes(computation.lastClosed)
  );
  results.push(
    counted(
      "Q-16",
      "lifecycle_balance",
      lastBuyers.length,
      lastBuyers.filter((snapshot) => !buyingStages.has(snapshot.lifecycle)).length,
      "lifecycle_mismatch"
    )
  );

  // Q-20 identity run published and without a break of a protection rule
  results.push(identityRunGate(data.identity));

  // Q-13 idempotence: a second computation of the same input yields the same partitions
  results.push(idempotenceGate(idempotence));

  // Q-21 customer conservation per edition: customer sums against attributable fact sums
  const resolve = customerResolver(data.customers);
  for (const context of contexts) {
    const eventRowId = context.edition.eventRowId;
    const customerSum = stats
      .filter((stat) => stat.editionEventRowId === eventRowId)
      .reduce((sum, stat) => sum + stat.ticketNetCents, 0);
    const factSum = facts.ticketLines
      .filter(
        (line) =>
          line.mapping.edition.eventRowId === eventRowId &&
          !line.isExcluded &&
          line.isSold &&
          resolve(
            line.buyerRecordRowId === null
              ? null
              : data.identity.buyerByRecord.get(line.buyerRecordRowId)
          ) !== null
      )
      .reduce((sum, line) => sum + Number(line.row["ticket_revenue_cents"]), 0);
    results.push(
      measured(
        "Q-21",
        "ticket_net_cents",
        eventRowId,
        customerSum,
        factSum,
        "cents",
        "customer_sum_mismatch"
      )
    );
  }

  // Q-22 no snapshot for merged, blocked or erased customers
  results.push(
    counted(
      "Q-22",
      "snapshot_eligibility",
      snapshots.length,
      snapshots.filter(
        (snapshot) => resolve(snapshot.customerRowId)?.rowId !== snapshot.customerRowId
      ).length,
      "ineligible_customer"
    )
  );

  // Q-25 minimum cell size in cohort cells and segments
  const cells = [
    ...cohorts.map((cell) => (cell.masked ? null : (cell.customers ?? 0))),
    ...segments.filter((segment) => segment.evaluated).map((segment) => segment.count)
  ].filter((count): count is number | null => count !== undefined);
  const smallCells = cells.filter((count) => count !== null && count < version.minCellSize).length;
  results.push(counted("Q-25", "min_cell_size", cells.length, smallCells, "cell_below_minimum"));

  // Q-27 test and reference events appear in no measure
  const excludedInMeasures = facts.ticketLines.filter(
    (line) =>
      line.isExcluded &&
      (line.isSold || line.isValidAdmission) &&
      stats.some((stat) => stat.editionEventRowId === line.mapping.edition.eventRowId)
  ).length;
  results.push(
    counted(
      "Q-27",
      "excluded_events",
      facts.ticketLines.length,
      excludedInMeasures,
      "excluded_event_in_measure"
    )
  );

  const done = new Set(results.map((result) => result.checkCode));
  for (const code of catalogue)
    if (!done.has(code))
      results.push({
        checkCode: code,
        editionEventRowId: null,
        dimensionKey: "all",
        left: null,
        right: null,
        unit: null,
        result: "not_measurable",
        reasonCode: "not_implemented_in_this_job",
        checked: null,
        failed: null
      });
  return results;
};

export const hasFailure = (
  results: readonly GateResult[],
  blocking: ReadonlySet<string>
): boolean => results.some((result) => result.result === "fail" && blocking.has(result.checkCode));

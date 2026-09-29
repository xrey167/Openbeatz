import type { KpiVersion } from "./model.js";
import { clvBandRank } from "./scoring.js";
import type { CustomerSnapshot } from "./profile.js";

export interface SegmentContext {
  readonly version: KpiVersion;
  readonly asOf: Date;
  /** Last closed edition N. */
  readonly lastClosed: number;
}

export interface SegmentResult {
  readonly code: string;
  readonly evaluated: boolean;
  /** Member count; `null` when masked (below the minimum cell size) or not evaluated. */
  readonly count: number | null;
  readonly masked: boolean;
  readonly reason: string | null;
}

/** Segments of the JUNE segmentations (spec 6.2) that need consent, contact or attribute data. */
export const NOT_EVALUATED_SEGMENTS: readonly string[] = [
  "NL_FAEHIG",
  "FRUEHBUCH",
  "KURZFRISTIG",
  "VIP",
  "CAMPER",
  "TAGESGAST",
  "NOSHOW",
  "CASHLESS-HI",
  "TOPUP",
  "PREPAID",
  "MERCH",
  "GUTSCHEIN",
  "KAUFABBRUCH",
  "CHURN_HIGH",
  "REGION",
  "AUSLAND",
  "SPRACHE-EN",
  "ALTER-18-24",
  "SSO",
  "GEWINNSPIEL",
  "UNENGAGED"
];

type Predicate = (snapshot: CustomerSnapshot) => boolean;

const CHANGED_WITHIN_DAYS = 30;

/** Segment predicates over the customer snapshots (JUNE parity, spec 6.2). */
export const segmentPredicates = (
  context: SegmentContext
): readonly (readonly [string, Predicate])[] => {
  const next = context.lastClosed + 1;
  const has = (editions: readonly number[], edition: number): boolean => editions.includes(edition);
  const changedRecently = (snapshot: CustomerSnapshot): boolean =>
    snapshot.changedAt !== null &&
    (context.asOf.getTime() - Date.parse(`${snapshot.changedAt}T00:00:00Z`)) / 86_400_000 <=
      CHANGED_WITHIN_DAYS;
  return [
    ["STAMMGAST", (s) => s.participatedEditions.length >= 3],
    [
      `RUECKGEW${next}`,
      (s) =>
        !has(s.purchaseEditions, next) &&
        (has(s.attendedEditions, context.lastClosed) ||
          (has(s.participatedEditions, context.lastClosed - 1) &&
            !has(s.purchaseEditions, context.lastClosed)))
    ],
    [
      `WIEDERKAEUFER${next}`,
      (s) => has(s.purchaseEditions, next) && s.purchaseEditions.some((edition) => edition < next)
    ],
    [
      `NEUKUNDE${context.lastClosed}`,
      (s) => s.lifecycle === "NEW" && s.purchaseEditions[0] === context.lastClosed
    ],
    ["LAPSED", (s) => s.lifecycle === "LAPSED"],
    ["LOST_WINBACK", (s) => s.lifecycle === "LOST" && clvBandRank(s.clvBand) >= 3],
    ["REAKTIVIERT", (s) => s.lifecycle === "REACTIVATED" && changedRecently(s)],
    ["PROSPECT", (s) => s.lifecycle === "PROSPECT"],
    ["GRUPPE", (s) => s.maxGroupSize >= context.version.groupMinTickets],
    ["GESCHENK", (s) => s.ticketsForOthers >= 1],
    ["WEITERVERKAUF", (s) => s.history.resaleSeller],
    ["RFM-CHAMP", (s) => s.rfmSegment === "CHAMPION"],
    ["RFM-RISK", (s) => s.rfmSegment === "AT_RISK" || s.rfmSegment === "HIBERNATING"]
  ];
};

/** Evaluates all implementable segments; counts below the minimum cell size are masked. */
export const evaluateSegments = (
  snapshots: readonly CustomerSnapshot[],
  context: SegmentContext
): SegmentResult[] => {
  const results: SegmentResult[] = [];
  const mask = (code: string, count: number): SegmentResult =>
    count < context.version.minCellSize
      ? { code, evaluated: true, count: null, masked: true, reason: "below_min_cell_size" }
      : { code, evaluated: true, count, masked: false, reason: null };
  for (const [code, predicate] of segmentPredicates(context))
    results.push(mask(code, snapshots.filter((snapshot) => predicate(snapshot)).length));
  const rfmCodes = [
    ...new Set(snapshots.map((snapshot) => snapshot.rfmSegment).filter((v) => v !== null))
  ]
    .sort()
    .map((value) => value);
  for (const code of rfmCodes)
    results.push(
      mask(`RFM-${code}`, snapshots.filter((snapshot) => snapshot.rfmSegment === code).length)
    );
  for (const code of NOT_EVALUATED_SEGMENTS)
    results.push({
      code,
      evaluated: false,
      count: null,
      masked: false,
      reason: "data_not_available"
    });
  return results;
};

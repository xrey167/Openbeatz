import type { CustomerSnapshot } from "./profile.js";

export type TimelineKind = "purchase" | "participation" | "attendance" | "gift_out";

export interface TimelineEntry {
  readonly editionNo: number;
  readonly kind: TimelineKind;
  readonly count: number;
  readonly amountCents: number | null;
}

/** Life story of a resolved customer: what happened in which edition, oldest first. */
export const buildTimeline = (snapshot: CustomerSnapshot): TimelineEntry[] => {
  const entries: TimelineEntry[] = [];
  const stats = [...snapshot.history.stats.values()].sort(
    (left, right) => left.editionNo - right.editionNo
  );
  for (const stat of stats) {
    if (stat.boughtFlag)
      entries.push({
        editionNo: stat.editionNo,
        kind: "purchase",
        count: stat.ticketsBoughtCount,
        amountCents: stat.ticketNetCents
      });
    if (stat.ticketsForOthers > 0)
      entries.push({
        editionNo: stat.editionNo,
        kind: "gift_out",
        count: stat.ticketsForOthers,
        amountCents: null
      });
    if (stat.heldFlag)
      entries.push({
        editionNo: stat.editionNo,
        kind: "participation",
        count: stat.ticketsHeldCount,
        amountCents: null
      });
    if (stat.attendedFlag === true)
      entries.push({ editionNo: stat.editionNo, kind: "attendance", count: 1, amountCents: null });
  }
  return entries;
};

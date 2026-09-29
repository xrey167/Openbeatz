import type { CustomerSnapshot } from "./profile.js";

export interface CohortCell {
  /** First purchase edition of the cohort. */
  readonly cohortEditionNo: number;
  readonly editionNo: number;
  /** `null` when the cell is below the minimum cell size (privacy). */
  readonly customers: number | null;
  readonly cohortSize: number | null;
  readonly retentionRate: number | null;
  readonly masked: boolean;
}

/**
 * Cohorts by first purchase edition with the number of customers who bought
 * again in each later edition. Cells below `minCellSize` are masked.
 */
export const buildCohorts = (
  snapshots: readonly CustomerSnapshot[],
  minCellSize: number
): CohortCell[] => {
  const sizes = new Map<number, number>();
  const cells = new Map<string, number>();
  for (const snapshot of snapshots) {
    const first = snapshot.purchaseEditions[0];
    if (first === undefined) continue;
    sizes.set(first, (sizes.get(first) ?? 0) + 1);
    for (const edition of snapshot.purchaseEditions) {
      const key = `${first}:${edition}`;
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
  }
  const result: CohortCell[] = [];
  for (const [key, count] of [...cells].sort(([left], [right]) => (left < right ? -1 : 1))) {
    const [cohort, edition] = key.split(":").map(Number) as [number, number];
    const size = sizes.get(cohort) ?? 0;
    const masked = count < minCellSize || size < minCellSize;
    result.push({
      cohortEditionNo: cohort,
      editionNo: edition,
      customers: masked ? null : count,
      cohortSize: size < minCellSize ? null : size,
      retentionRate: masked ? null : Math.round((count / size) * 10_000) / 10_000,
      masked
    });
  }
  return result.sort(
    (left, right) =>
      left.cohortEditionNo - right.cohortEditionNo || left.editionNo - right.editionNo
  );
};

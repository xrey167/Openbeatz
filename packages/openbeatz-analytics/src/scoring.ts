import type { KpiVersion } from "./model.js";

/** Like `openbeatz_analytics.ob_score_asc`: small values score high (recency). */
export const scoreAsc = (value: number | null, thresholds: readonly number[]): number | null => {
  if (value === null) return null;
  for (let index = 0; index < 4; index += 1) {
    const limit = thresholds[index];
    if (limit !== undefined && value <= limit) return 5 - index;
  }
  return 1;
};

/** Like `openbeatz_analytics.ob_score_desc`: large values score high (frequency, monetary). */
export const scoreDesc = (value: number | null, thresholds: readonly number[]): number | null => {
  if (value === null) return null;
  for (let index = 0; index < 4; index += 1) {
    const limit = thresholds[index];
    if (limit !== undefined && value >= limit) return 5 - index;
  }
  return 1;
};

/** RFM segment: the first map line (by line number) whose pattern matches the whole code. */
export const rfmSegmentOf = (rfmCode: string, map: KpiVersion["rfmMap"]): string | null => {
  for (const line of [...map].sort((left, right) => left.lineNo - right.lineNo))
    if (new RegExp(`^(?:${line.pattern})$`).test(rfmCode)) return line.segmentCode;
  return null;
};

/** CLV band `CLV1` to `CLV5` over the monetary thresholds. */
export const clvBandOf = (cents: number, version: KpiVersion): string =>
  `CLV${scoreDesc(cents, version.monetaryThresholdsCents) ?? 1}`;

export const clvBandRank = (band: string | null): number =>
  band === null ? 0 : Number.parseInt(band.replace(/^CLV/, ""), 10) || 0;

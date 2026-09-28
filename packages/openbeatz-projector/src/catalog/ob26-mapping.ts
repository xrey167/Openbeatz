import { OB26_ARTICLES } from "./articles.js";
import { parseCsv } from "./csv.js";
import { variantCode } from "./normalize.js";

/** Evidence of the checked OB26 product mapping (article plan §4.2). */
export const OB26_MAPPING_EVIDENCE = "doc:docs/openbeatz-article-structure-plan.md#4.2";
export const OB26_EDITION = "OB26";
export const OB26_TICKETPAY_EVENT = "118605";

export type SalesChannel = "presale_online" | "box_office" | "manager";

export interface Ob26ProductMapping {
  readonly sourceId: string;
  readonly ticketpayName: string;
  readonly article: string;
  readonly articleName: string;
  readonly category: string;
  readonly variant: string;
  /** Bezugsweg (`addon`, `pickup`) of the equipment articles; the reference qualifier. */
  readonly qualifier: string | null;
  readonly issueType: string;
  readonly channel: SalesChannel;
  readonly priceStage: { readonly no: number; readonly count: number } | "TK" | null;
  /** The raw stage/channel cell, e.g. "PS03/10" or "Vorverkauf (…)". */
  readonly stageLabel: string;
}

const ISSUE_TYPES = new Set(["VERKAUF", "FREI", "GEWINNSPIEL", "BARRIEREFREI", "GAESTELISTE"]);

/**
 * Parses the variant cell: "CHAIR (Bezugsweg addon)" → CHAIR / addon,
 * "PAVILLON (pickup)" → PAVILLON / pickup, "STANDARD (Merkmal …)" → STANDARD,
 * "OHNE-BEREICH (Prüfliste: …)" → OHNE-BEREICH.
 */
export const parseVariantCell = (cell: string): { variant: string; qualifier: string | null } => {
  const hit = /^(?<code>[^\s(]+)\s*(?:\((?<note>[^)]*)\))?\s*$/.exec(cell.trim());
  const code = variantCode(hit?.groups?.code ?? "");
  if (code === null) throw new SyntaxError("Invalid variant code in the article mapping");
  const note = hit?.groups?.note ?? "";
  const way = /\b(addon|pickup)\b/.exec(note)?.[1] ?? null;
  return { variant: code, qualifier: way };
};

/** Parses the stage/channel cell: "PS03/10", "TK", "Einladung", "Vorverkauf …". */
export const parseStageCell = (
  cell: string
): { channel: SalesChannel; priceStage: Ob26ProductMapping["priceStage"] } => {
  const value = cell.trim();
  const stage = /^PS(?<n>\d{2})\/(?<m>\d{2})\b/.exec(value);
  if (stage?.groups !== undefined)
    return {
      channel: "presale_online",
      priceStage: { no: Number(stage.groups.n), count: Number(stage.groups.m) }
    };
  if (/^TK\b/.test(value)) return { channel: "box_office", priceStage: "TK" };
  if (/^Einladung\b/.test(value)) return { channel: "manager", priceStage: null };
  if (/^Vorverkauf\b/.test(value)) return { channel: "presale_online", priceStage: null };
  throw new SyntaxError("Unknown stage or channel in the article mapping");
};

/**
 * Reads the checked OB26 mapping: every row names a known article and
 * category, a valid variant and issue type; source ids are unique.
 */
export const parseOb26Mapping = (content: string): Ob26ProductMapping[] => {
  const articles = new Map(OB26_ARTICLES.map((article) => [article.code, article]));
  const seen = new Set<string>();
  return parseCsv(content).map((row, index) => {
    const line = index + 2;
    const sourceId = (row.source_id ?? "").trim();
    if (!/^[0-9]{1,12}$/.test(sourceId)) throw new SyntaxError(`Line ${line}: invalid source_id`);
    if (seen.has(sourceId)) throw new SyntaxError(`Line ${line}: duplicate source_id`);
    seen.add(sourceId);
    const article = articles.get((row.article ?? "").trim());
    if (article === undefined) throw new SyntaxError(`Line ${line}: unknown article`);
    if ((row.category ?? "").trim() !== article.category)
      throw new SyntaxError(`Line ${line}: category does not match the article`);
    const issueType = (row.issue_type ?? "").trim();
    if (!ISSUE_TYPES.has(issueType)) throw new SyntaxError(`Line ${line}: unknown issue type`);
    const { variant, qualifier } = parseVariantCell(row.variant ?? "");
    const { channel, priceStage } = parseStageCell(row.stage_channel ?? "");
    return {
      sourceId,
      ticketpayName: (row.tp_name ?? "").trim(),
      article: article.code,
      articleName: (row.article_name ?? "").trim(),
      category: article.category,
      variant,
      qualifier,
      issueType,
      channel,
      priceStage,
      stageLabel: (row.stage_channel ?? "").trim()
    };
  });
};

/**
 * Price-stage schema of an article from its presale products (e.g. 10 or 8
 * stages); the box office (TK) is phase count + 1 of that schema.
 */
export const stageCountsByArticle = (
  mappings: readonly Ob26ProductMapping[]
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const mapping of mappings)
    if (mapping.priceStage !== null && mapping.priceStage !== "TK")
      counts.set(
        `${mapping.article}|${mapping.variant}`,
        Math.max(counts.get(`${mapping.article}|${mapping.variant}`) ?? 0, mapping.priceStage.count)
      );
  return counts;
};

import type { PoolClient } from "pg";

import type { RunResult } from "./engine.js";
import { RULE_IDS, RULE_VERSION, type RuleId } from "./model.js";

/**
 * Review tool back end. A wrong merge is corrected only by a cannot-link and
 * a rebuild, never by an ad-hoc UPDATE of clusters or links (§4.3).
 */
export interface ReviewDecision {
  readonly edgeRowId: string;
  readonly decision: "accepted" | "rejected";
  readonly reviewer: string;
  /** Ticket, audit or claim reference; required for every decision. */
  readonly evidenceReference: string;
}

const requireEvidence = (value: string, label: string): string => {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new TypeError(`${label} requires an evidence reference`);
  return trimmed;
};

/**
 * Takes one pending review decision. An accepted edge becomes a seed of the
 * next rebuild; a rejected one writes a `review_rejected` cannot-link.
 */
export const decideReview = async (
  client: PoolClient,
  tenantKey: string,
  decision: ReviewDecision
): Promise<void> => {
  const evidence = requireEvidence(decision.evidenceReference, "A review decision");
  const updated = await client.query<{
    a_observation_row_id: string;
    b_observation_row_id: string;
  }>(
    `UPDATE openbeatz_identity.ob_identity_edge
        SET review_status = $3, reviewed_by = $4, reviewed_at = clock_timestamp(), evidence_reference = $5
      WHERE tenant_key = $1 AND row_id = $2 AND status = 'active' AND review_status = 'pending'
      RETURNING a_observation_row_id, b_observation_row_id`,
    [tenantKey, decision.edgeRowId, decision.decision, decision.reviewer, evidence]
  );
  const edge = updated.rows[0];
  if (edge === undefined) throw new Error("The edge is not a pending review item of this tenant");
  if (decision.decision === "rejected")
    await client.query(
      `INSERT INTO openbeatz_identity.ob_identity_cannot_link
         (tenant_key, a_observation_row_id, b_observation_row_id, reason, evidence_reference, created_by)
       VALUES ($1, $2, $3, 'review_rejected', $4, $5)
       ON CONFLICT (tenant_key, a_observation_row_id, b_observation_row_id) DO NOTHING`,
      [tenantKey, edge.a_observation_row_id, edge.b_observation_row_id, evidence, decision.reviewer]
    );
};

export interface SsoClaim {
  readonly claimId: string;
  /** The `sso_account` observation of the logged-in account. */
  readonly accountObservationRowId: string;
  /** Any member observation of the claimed history. */
  readonly claimedObservationRowId: string;
  /** Proof of possession succeeded (one-time link to the historic mail, or order number + postcode). */
  readonly confirmed: boolean;
  readonly runRowId: string;
}

/**
 * §6.2 claim flow. A confirmed claim becomes an accepted `MANUAL` edge with
 * `sso-claim:<id>` evidence (its members are linked `manual_verified` on the
 * next rebuild); a denied claim writes a `customer_request` cannot-link.
 */
export const recordSsoClaim = async (
  client: PoolClient,
  tenantKey: string,
  claim: SsoClaim
): Promise<void> => {
  const evidence = `sso-claim:${requireEvidence(claim.claimId, "An SSO claim")}`;
  const [a, b] =
    claim.accountObservationRowId < claim.claimedObservationRowId
      ? [claim.accountObservationRowId, claim.claimedObservationRowId]
      : [claim.claimedObservationRowId, claim.accountObservationRowId];
  if (claim.confirmed) {
    await client.query(
      `INSERT INTO openbeatz_identity.ob_identity_edge
         (tenant_key, a_observation_row_id, b_observation_row_id, rule_id, rule_version, matched_key_domains,
          decision, review_status, review_priority, reviewed_by, reviewed_at, evidence_reference, created_in_run_row_id)
       VALUES ($1, $2, $3, 'MANUAL', $4, '{}', 'review', 'accepted', 1, 'sso-claim', clock_timestamp(), $5, $6)`,
      [tenantKey, a, b, RULE_VERSION, evidence, claim.runRowId]
    );
    return;
  }
  await client.query(
    `INSERT INTO openbeatz_identity.ob_identity_cannot_link
       (tenant_key, a_observation_row_id, b_observation_row_id, reason, evidence_reference, created_by)
     VALUES ($1, $2, $3, 'customer_request', $4, 'sso-claim')
     ON CONFLICT (tenant_key, a_observation_row_id, b_observation_row_id) DO NOTHING`,
    [tenantKey, a, b, evidence]
  );
};

export interface RuleCalibration {
  readonly rule: RuleId;
  readonly ruleVersion: number;
  readonly autoEdgesWithTruth: number;
  readonly falseLinks: number;
  readonly precision: number | null;
  readonly ssoPairs: number;
  readonly connectedByRule: number;
  readonly recall: number | null;
  /** Below 99.5 %: demote to review and bump `rule_version`. */
  readonly demote: boolean;
}

/**
 * §6.4 calibration on SSO ground truth: an observation's truth is the SSO id
 * of its own record (buyer with `sso_user_id`, SSO account). Precision counts
 * auto edges between observations of different SSO ids; recall counts
 * same-SSO pairs that a rule (other than R0) connects directly.
 */
export const calibrateRules = (result: RunResult): RuleCalibration[] => {
  const truth = new Map<string, string>();
  for (const observation of result.extraction.observations)
    if (observation.ssoSubject !== null && observation.role !== "sso_account")
      truth.set(observation.key, observation.ssoSubject);
  const perSubject = new Map<string, number>();
  for (const subject of truth.values()) perSubject.set(subject, (perSubject.get(subject) ?? 0) + 1);
  const ssoPairs = [...perSubject.values()].reduce(
    (sum, count) => sum + (count * (count - 1)) / 2,
    0
  );
  return RULE_IDS.filter((rule) => rule !== "R0_SSO" && rule !== "MANUAL").map((rule) => {
    let withTruth = 0;
    let falseLinks = 0;
    let connected = 0;
    for (const edge of result.edges) {
      if (edge.rule !== rule) continue;
      const left = truth.get(edge.a);
      const right = truth.get(edge.b);
      if (left === undefined || right === undefined) continue;
      const auto = edge.decision === "auto_link" || (rule === "R6_NAME_DOB_ZIP" && edge.shadowAuto);
      if (auto) {
        withTruth += 1;
        if (left !== right) falseLinks += 1;
      }
      if (left === right) connected += 1;
    }
    const precision = withTruth === 0 ? null : 1 - falseLinks / withTruth;
    return {
      rule,
      ruleVersion: RULE_VERSION,
      autoEdgesWithTruth: withTruth,
      falseLinks,
      precision,
      ssoPairs,
      connectedByRule: connected,
      recall: ssoPairs === 0 ? null : connected / ssoPairs,
      demote: precision !== null && precision < 0.995
    };
  });
};

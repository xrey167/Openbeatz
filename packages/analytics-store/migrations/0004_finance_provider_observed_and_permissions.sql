-- Provider-observed finance reporting and immutable reconciliation revisions.
--
-- A TicketPAY paid-order aggregate is deliberately labelled as a source
-- observation. It is neither a booking nor revenue recognition. Reconciliation
-- remains a separate, append-only finance workflow.
-- Transaction ownership belongs to Drizzle or the Compose bootstrap runner.

REVOKE ALL ON analytics.finance_reconciliation FROM analytics_writer;
REVOKE UPDATE ON analytics.finance_reconciliation FROM analytics_admin_api;
GRANT SELECT, INSERT ON analytics.finance_reconciliation TO analytics_admin_api;

-- Future sensitive security tables must opt in to access explicitly. Existing
-- authentication-table grants remain the explicit grants in migration 0001.
ALTER DEFAULT PRIVILEGES IN SCHEMA security
  REVOKE SELECT, INSERT, UPDATE ON TABLES FROM analytics_admin_api;

CREATE OR REPLACE FUNCTION analytics.reject_finance_reconciliation_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'finance_reconciliation rows are immutable; append a new revision instead'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS finance_reconciliation_immutable
  ON analytics.finance_reconciliation;
CREATE TRIGGER finance_reconciliation_immutable
  BEFORE UPDATE OR DELETE ON analytics.finance_reconciliation
  FOR EACH ROW
  EXECUTE FUNCTION analytics.reject_finance_reconciliation_mutation();

CREATE OR REPLACE VIEW analytics.v_ticketpay_finance_provider_observed
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
)
SELECT
  purchase.tenant_key,
  purchase.event_row_id,
  purchase.currency_code,
  (COALESCE(purchase.source_created_at, purchase.source_updated_at, purchase.observed_at)
    AT TIME ZONE 'UTC')::DATE AS period_start,
  (COALESCE(purchase.source_created_at, purchase.source_updated_at, purchase.observed_at)
    AT TIME ZONE 'UTC')::DATE AS period_end,
  SUM(purchase.amount_cents)::BIGINT AS source_amount_cents,
  MAX(purchase.observed_at) AS observed_at
FROM analytics.tp_order_fact purchase
JOIN published_cycles purchase_cycle
  ON purchase_cycle.tenant_key = purchase.tenant_key
 AND purchase_cycle.row_id = purchase.last_published_cycle_row_id
WHERE purchase.tenant_key = current_setting('app.tenant_key', true)
  AND purchase.event_row_id IS NOT NULL
  AND purchase.currency_code IS NOT NULL
  AND purchase.amount_cents IS NOT NULL
  AND purchase.paid IS TRUE
GROUP BY
  purchase.tenant_key,
  purchase.event_row_id,
  purchase.currency_code,
  (COALESCE(purchase.source_created_at, purchase.source_updated_at, purchase.observed_at)
    AT TIME ZONE 'UTC')::DATE;

DROP VIEW analytics.v_ticketpay_finance_report;
CREATE VIEW analytics.v_ticketpay_finance_report
WITH (security_barrier = true)
AS
WITH ranked_reconciliations AS (
  SELECT
    reconciliation.*,
    row_number() OVER (
      PARTITION BY reconciliation.tenant_key, reconciliation.event_row_id, reconciliation.currency_code,
        reconciliation.period_start, reconciliation.period_end
      ORDER BY reconciliation.revision DESC, reconciliation.recorded_at DESC
    ) AS revision_rank
  FROM analytics.finance_reconciliation reconciliation
  WHERE reconciliation.tenant_key = current_setting('app.tenant_key', true)
), latest_reconciliations AS (
  SELECT *
  FROM ranked_reconciliations
  WHERE revision_rank = 1
), report_keys AS (
  SELECT tenant_key, event_row_id, currency_code, period_start, period_end
  FROM analytics.v_ticketpay_finance_provider_observed
  UNION
  SELECT tenant_key, event_row_id, currency_code, period_start, period_end
  FROM latest_reconciliations
), report_values AS (
  SELECT
    key.tenant_key,
    key.event_row_id,
    key.currency_code,
    key.period_start,
    key.period_end,
    provider.source_amount_cents AS provider_source_amount_cents,
    provider.observed_at AS provider_observed_at,
    reconciliation.row_id AS reconciliation_id,
    reconciliation.source_amount_cents AS reconciliation_source_amount_cents,
    reconciliation.reconciled_amount_cents,
    reconciliation.status AS reconciliation_status,
    reconciliation.revision,
    reconciliation.approval_status,
    reconciliation.approved_at,
    reconciliation.evidence_reference,
    reconciliation.recorded_at
  FROM report_keys key
  LEFT JOIN analytics.v_ticketpay_finance_provider_observed provider
    ON provider.tenant_key = key.tenant_key
   AND provider.event_row_id = key.event_row_id
   AND provider.currency_code = key.currency_code
   AND provider.period_start = key.period_start
   AND provider.period_end = key.period_end
  LEFT JOIN latest_reconciliations reconciliation
    ON reconciliation.tenant_key = key.tenant_key
   AND reconciliation.event_row_id = key.event_row_id
   AND reconciliation.currency_code = key.currency_code
   AND reconciliation.period_start = key.period_start
   AND reconciliation.period_end = key.period_end
), effective_values AS (
  SELECT
    *,
    COALESCE(provider_source_amount_cents, reconciliation_source_amount_cents) AS source_amount_cents
  FROM report_values
)
SELECT
  COALESCE(
    reconciliation_id,
    md5(concat_ws(':', tenant_key, event_row_id::TEXT, currency_code, period_start::TEXT, period_end::TEXT))::UUID
  ) AS reconciliation_id,
  tenant_key,
  event_row_id,
  COALESCE(NULLIF(event.name_de, ''), NULLIF(event.name_en, ''), 'Unlinked TicketPAY event') AS event_name,
  currency_code,
  period_start,
  period_end,
  source_amount_cents,
  reconciled_amount_cents,
  CASE
    WHEN reconciliation_id IS NULL THEN 'source_observed'
    WHEN reconciled_amount_cents IS NULL THEN 'awaiting_reconciliation'
    WHEN source_amount_cents IS NULL THEN reconciliation_status
    WHEN source_amount_cents = reconciled_amount_cents THEN 'reconciled'
    ELSE 'variance'
  END AS status,
  CASE
    WHEN source_amount_cents IS NULL OR reconciled_amount_cents IS NULL THEN NULL
    ELSE reconciled_amount_cents - source_amount_cents
  END AS variance_cents,
  COALESCE(revision, 0) AS revision,
  COALESCE(approval_status, 'draft') AS approval_status,
  approved_at,
  evidence_reference,
  COALESCE(recorded_at, provider_observed_at) AS recorded_at
FROM effective_values
LEFT JOIN analytics.tp_event_dim event
  ON event.tenant_key = effective_values.tenant_key
 AND event.row_id = effective_values.event_row_id;

GRANT SELECT ON analytics.v_ticketpay_finance_provider_observed TO analytics_admin_api;
GRANT SELECT ON analytics.v_ticketpay_finance_report TO analytics_reader, analytics_admin_api;

-- PostgreSQL-only invariants for the independent GET Store. The generated
-- foundation migration owns table shape; this migration owns RLS, append-only
-- movements, restricted scope validation, and controlled reader views.

CREATE SEQUENCE IF NOT EXISTS get_ledger.get_posting_line_entry_no_seq AS BIGINT;
ALTER SEQUENCE get_ledger.get_posting_line_entry_no_seq
  OWNED BY get_ledger.get_posting_line.entry_no;
ALTER TABLE get_ledger.get_posting_line
  ALTER COLUMN entry_no SET DEFAULT nextval('get_ledger.get_posting_line_entry_no_seq'::regclass);
--> statement-breakpoint

ALTER TABLE get_sync.get_sync_scope
  ADD CONSTRAINT get_sync_scope_restricted_fetch_valid
  CHECK (discovery_mode = 'configured_project_allowlist' AND restricted_fetch_verified),
  ADD CONSTRAINT get_sync_scope_allowed_projects_present
  CHECK (cardinality(allowed_project_source_ids) > 0),
  ADD CONSTRAINT get_sync_scope_active_resources_present
  CHECK (cardinality(active_resources) > 0);

ALTER TABLE get_sync.get_sync_run
  ADD CONSTRAINT get_sync_run_status_valid
  CHECK (status IN ('running', 'published', 'failed', 'partial', 'cap_suspected', 'superseded')),
  ADD CONSTRAINT get_sync_run_terminal_timestamps_valid
  CHECK (
    (status = 'running' AND finished_at IS NULL AND published_at IS NULL)
    OR (status <> 'running' AND finished_at IS NOT NULL)
  ),
  ADD CONSTRAINT get_sync_run_published_timestamp_valid
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR (status <> 'published' AND published_at IS NULL));

ALTER TABLE get_sync.get_resource_capability
  ADD CONSTRAINT get_resource_capability_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews')),
  ADD CONSTRAINT get_resource_capability_state_valid
  CHECK (contract_state IN ('validated', 'unverified', 'disabled')),
  ADD CONSTRAINT get_resource_capability_import_valid
  CHECK (NOT import_enabled OR contract_state = 'validated');

ALTER TABLE get_sync.get_sync_cursor
  ADD CONSTRAINT get_sync_cursor_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews'));

ALTER TABLE get_history.get_source_record
  ADD CONSTRAINT get_source_record_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews')),
  ADD CONSTRAINT get_source_record_source_id_valid
  CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  ADD CONSTRAINT get_source_record_hmac_valid
  CHECK (source_hmac ~ '^[a-f0-9]{64}$');

ALTER TABLE get_ledger.get_posting_group
  ADD CONSTRAINT get_posting_group_operation_valid
  CHECK (operation_kind IN ('opening_balance', 'project_observed', 'site_activated', 'site_archived', 'company_observed', 'product_defined', 'product_variant_observed', 'ticket_observed', 'ticket_cancelled', 'transaction_observed', 'tag_accredited', 'tag_assignment_revoked', 'tag_blacklisted', 'tag_change_requested', 'tag_change_applied', 'ticket_change_requested', 'ticket_change_applied', 'ticket_validated', 'ticket_validation_reversed', 'work_started', 'work_ended', 'work_recorded', 'credit_balance_observed', 'correction', 'reversal')),
  ADD CONSTRAINT get_posting_group_opening_kind_valid
  CHECK ((is_opening_balance AND operation_kind = 'opening_balance') OR (NOT is_opening_balance AND operation_kind <> 'opening_balance'));

ALTER TABLE get_ledger.get_posting_line
  ADD CONSTRAINT get_posting_line_entry_positive CHECK (entry_no > 0),
  ADD CONSTRAINT get_posting_line_leg_positive CHECK (posting_leg > 0),
  ADD CONSTRAINT get_posting_line_kind_valid
  CHECK (posting_kind IN ('opening_balance', 'project_observed', 'site_activated', 'site_archived', 'company_observed', 'product_defined', 'product_variant_observed', 'ticket_observed', 'ticket_cancelled', 'transaction_observed', 'tag_accredited', 'tag_assignment_revoked', 'tag_blacklisted', 'tag_change_requested', 'tag_change_applied', 'ticket_change_requested', 'ticket_change_applied', 'ticket_validated', 'ticket_validation_reversed', 'work_started', 'work_ended', 'work_recorded', 'credit_balance_observed', 'correction', 'reversal')),
  ADD CONSTRAINT get_posting_line_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance'));

ALTER TABLE get_analytics.get_finance_daily_metric
  ADD CONSTRAINT get_finance_daily_metric_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance'));

ALTER TABLE get_analytics.get_finance_reconciliation
  ADD CONSTRAINT get_finance_reconciliation_period_valid CHECK (period_end >= period_start),
  ADD CONSTRAINT get_finance_reconciliation_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  ADD CONSTRAINT get_finance_reconciliation_approval_status_valid
  CHECK (approval_status IN ('draft', 'submitted', 'approved', 'rejected')),
  ADD CONSTRAINT get_finance_reconciliation_approved_at_valid
  CHECK ((approval_status = 'approved' AND approved_at IS NOT NULL) OR (approval_status <> 'approved' AND approved_at IS NULL)),
  ADD CONSTRAINT get_finance_reconciliation_evidence_valid
  CHECK ((approval_status IN ('submitted', 'approved') AND evidence_reference IS NOT NULL) OR approval_status IN ('draft', 'rejected'));
--> statement-breakpoint

-- Every base table is tenant-isolated. The service sets `app.tenant_key`
-- inside its transaction after it has resolved server-side authorization.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA get FROM PUBLIC;
REVOKE ALL ON SCHEMA get_history FROM PUBLIC;
REVOKE ALL ON SCHEMA get_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA get_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA get_sync FROM PUBLIC;

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('get', 'get_project'),
      ('get', 'get_site'),
      ('get', 'get_area'),
      ('get', 'get_company'),
      ('get', 'get_unit'),
      ('get', 'get_field'),
      ('get', 'get_product_list'),
      ('get', 'get_product'),
      ('get', 'get_product_variant'),
      ('get', 'get_accounting_category'),
      ('get', 'get_ticket'),
      ('get', 'get_transaction'),
      ('get', 'get_tax_rate'),
      ('get', 'get_tag_assignment'),
      ('get', 'get_tag_blacklist'),
      ('get', 'get_tag_change'),
      ('get', 'get_tag_change_item'),
      ('get', 'get_ticket_change'),
      ('get', 'get_ticket_change_item'),
      ('get', 'get_ticket_change_apply'),
      ('get', 'get_work_time_stamp'),
      ('get', 'get_work_time'),
      ('get', 'get_ticket_validation'),
      ('get', 'get_tag_state'),
      ('get', 'get_tag_overview'),
      ('get_history', 'get_source_record'),
      ('get_history', 'get_source_revision'),
      ('get_ledger', 'get_posting_group'),
      ('get_ledger', 'get_posting_line'),
      ('get_analytics', 'get_project_daily_metric'),
      ('get_analytics', 'get_site_daily_metric'),
      ('get_analytics', 'get_product_daily_metric'),
      ('get_analytics', 'get_finance_daily_metric'),
      ('get_analytics', 'get_finance_reconciliation'),
      ('get_sync', 'get_sync_scope'),
      ('get_sync', 'get_sync_run'),
      ('get_sync', 'get_resource_capability'),
      ('get_sync', 'get_sync_cursor')
    ) AS targets(schema_name, table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', target_schema, target_table);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', target_schema, target_table);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I.%I USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      target_schema,
      target_table
    );
  END LOOP;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION get_ledger.reject_posting_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'GET posting ledger is append-only';
END;
$$;

CREATE TRIGGER get_posting_group_immutable
  BEFORE UPDATE OR DELETE ON get_ledger.get_posting_group
  FOR EACH ROW EXECUTE FUNCTION get_ledger.reject_posting_mutation();

CREATE TRIGGER get_posting_line_immutable
  BEFORE UPDATE OR DELETE ON get_ledger.get_posting_line
  FOR EACH ROW EXECUTE FUNCTION get_ledger.reject_posting_mutation();
--> statement-breakpoint

-- Controlled virtual tables for readers. They are local SQL views over the
-- mirrored store, never foreign tables against GET's HTTP API.
CREATE VIEW get_analytics.v_get_project_overview
WITH (security_barrier = true, security_invoker = true)
AS
WITH daily AS (
  SELECT
    tenant_key,
    project_row_id,
    currency_symbol,
    SUM(transaction_count)::BIGINT AS transaction_count,
    SUM(ticket_observed_count)::BIGINT AS ticket_observed_count,
    SUM(ticket_cancelled_count)::BIGINT AS ticket_cancelled_count,
    SUM(validation_count)::BIGINT AS validation_count,
    SUM(validation_reversal_count)::BIGINT AS validation_reversal_count,
    SUM(credit_delta) AS credit_delta,
    SUM(currency_value_gross) AS currency_value_gross,
    SUM(work_seconds)::BIGINT AS work_seconds,
    MAX(calculated_at) AS calculated_at
  FROM get_analytics.get_project_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, project_row_id, currency_symbol
)
SELECT
  daily.tenant_key,
  daily.project_row_id,
  project.name AS project_name,
  project.short_id,
  project.begins_at,
  project.ends_at,
  daily.currency_symbol,
  daily.transaction_count,
  daily.ticket_observed_count,
  daily.ticket_cancelled_count,
  daily.validation_count,
  daily.validation_reversal_count,
  daily.credit_delta,
  daily.currency_value_gross,
  daily.work_seconds,
  daily.calculated_at
FROM daily
JOIN get.get_project AS project
  ON project.tenant_key = daily.tenant_key
 AND project.row_id = daily.project_row_id;

CREATE VIEW get_analytics.v_get_finance_daily
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  metric.tenant_key,
  metric.metric_date,
  metric.project_row_id,
  metric.currency_symbol,
  metric.source_currency_value_gross,
  metric.source_credit_value_gross,
  metric.reconciled_currency_value,
  metric.variance_currency_value,
  metric.financial_status,
  metric.calculated_at
FROM get_analytics.get_finance_daily_metric AS metric
WHERE metric.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW get_analytics.v_get_ticket_lifecycle_day
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE AS metric_date,
  line.project_row_id,
  line.site_row_id,
  line.ticket_row_id,
  line.currency_symbol,
  SUM(line.ticket_delta)::BIGINT AS ticket_delta,
  SUM(line.validation_delta)::BIGINT AS validation_delta,
  SUM(line.credit_delta) AS credit_delta,
  SUM(COALESCE(line.currency_value_gross, 0)) AS currency_value_gross,
  MAX(line.observed_at) AS observed_at
FROM get_ledger.get_posting_line AS line
WHERE line.tenant_key = current_setting('app.tenant_key', true)
GROUP BY
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE,
  line.project_row_id,
  line.site_row_id,
  line.ticket_row_id,
  line.currency_symbol;

CREATE VIEW get_analytics.v_get_workforce_day
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE AS metric_date,
  line.project_row_id,
  line.unit_row_id,
  line.site_row_id,
  SUM(line.work_seconds_delta)::BIGINT AS work_seconds_delta,
  MAX(line.observed_at) AS observed_at
FROM get_ledger.get_posting_line AS line
WHERE line.tenant_key = current_setting('app.tenant_key', true)
GROUP BY
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE,
  line.project_row_id,
  line.unit_row_id,
  line.site_row_id;

CREATE VIEW get_analytics.v_get_sync_health
WITH (security_barrier = true, security_invoker = true)
AS
SELECT DISTINCT ON (run.tenant_key)
  run.tenant_key,
  run.row_id AS sync_run_row_id,
  run.status,
  run.started_at,
  run.finished_at,
  run.published_at,
  run.error_code,
  scope.discovery_mode,
  scope.restricted_fetch_verified,
  scope.discovered_at,
  run.observed_at
FROM get_sync.get_sync_run AS run
JOIN get_sync.get_sync_scope AS scope
  ON scope.tenant_key = run.tenant_key
 AND scope.row_id = run.scope_row_id
WHERE run.tenant_key = current_setting('app.tenant_key', true)
ORDER BY run.tenant_key, run.started_at DESC;

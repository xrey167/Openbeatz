-- Operational invariants for the independent TicketPAY Store. The initial
-- Drizzle migration owns table shape; this migration owns PostgreSQL-only
-- guarantees: RLS, append-only postings, database checks, and safe views.
-- Transaction ownership stays with Drizzle/the deployment runner.

CREATE SEQUENCE ticketpay_ledger.tp_posting_line_entry_no_seq AS BIGINT;
ALTER SEQUENCE ticketpay_ledger.tp_posting_line_entry_no_seq
  OWNED BY ticketpay_ledger.tp_posting_line.entry_no;
ALTER TABLE ticketpay_ledger.tp_posting_line
  ALTER COLUMN entry_no SET DEFAULT nextval('ticketpay_ledger.tp_posting_line_entry_no_seq'::regclass);
--> statement-breakpoint

ALTER TABLE ticketpay_sync.tp_sync_run
  ADD CONSTRAINT tp_sync_run_status_valid
  CHECK (status IN ('running', 'published', 'failed', 'partial', 'cap_suspected', 'superseded')),
  ADD CONSTRAINT tp_sync_run_terminal_timestamps_valid
  CHECK (
    (status = 'running' AND finished_at IS NULL AND published_at IS NULL)
    OR (status <> 'running' AND finished_at IS NOT NULL)
  ),
  ADD CONSTRAINT tp_sync_run_published_timestamp_valid
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR (status <> 'published' AND published_at IS NULL));

ALTER TABLE ticketpay_sync.tp_resource_capability
  ADD CONSTRAINT tp_resource_capability_resource_valid
  CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'shop_orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'shop_visitors', 'employees', 'vouchers', 'paid_donations', 'fees')),
  ADD CONSTRAINT tp_resource_capability_state_valid
  CHECK (contract_state IN ('validated', 'unverified', 'disabled'));

ALTER TABLE ticketpay_sync.tp_sync_cursor
  ADD CONSTRAINT tp_sync_cursor_resource_valid
  CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'shop_orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'shop_visitors', 'employees', 'vouchers', 'paid_donations', 'fees'));

ALTER TABLE ticketpay_history.tp_source_record
  ADD CONSTRAINT tp_source_record_resource_valid
  CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'shop_orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'shop_visitors', 'employees', 'vouchers', 'paid_donations', 'fees')),
  ADD CONSTRAINT tp_source_record_source_id_valid
  CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  ADD CONSTRAINT tp_source_record_hmac_valid
  CHECK (source_hmac ~ '^[a-f0-9]{64}$');

ALTER TABLE ticketpay_ledger.tp_posting_group
  ADD CONSTRAINT tp_posting_group_operation_valid
  CHECK (operation_kind IN ('opening_balance', 'order_created', 'order_paid', 'order_cancelled', 'transaction_observed', 'ticket_issued', 'ticket_checked_in', 'ticket_checked_out', 'ticket_cancelled', 'ticket_transferred_out', 'ticket_transferred_in', 'sold_article', 'donation_paid', 'fee_observed', 'voucher_observed', 'correction', 'reversal')),
  ADD CONSTRAINT tp_posting_group_opening_kind_valid
  CHECK ((is_opening_balance AND operation_kind = 'opening_balance') OR (NOT is_opening_balance AND operation_kind <> 'opening_balance'));

ALTER TABLE ticketpay_ledger.tp_posting_line
  ADD CONSTRAINT tp_posting_line_entry_positive CHECK (entry_no > 0),
  ADD CONSTRAINT tp_posting_line_leg_positive CHECK (posting_leg > 0),
  ADD CONSTRAINT tp_posting_line_kind_valid
  CHECK (posting_kind IN ('opening_balance', 'order_created', 'order_paid', 'order_cancelled', 'transaction_observed', 'ticket_issued', 'ticket_checked_in', 'ticket_checked_out', 'ticket_cancelled', 'ticket_transferred_out', 'ticket_transferred_in', 'sold_article', 'donation_paid', 'fee_observed', 'voucher_observed', 'correction', 'reversal')),
  ADD CONSTRAINT tp_posting_line_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  ADD CONSTRAINT tp_posting_line_currency_valid
  CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$');

ALTER TABLE ticketpay_analytics.tp_finance_daily_metric
  ADD CONSTRAINT tp_finance_daily_metric_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  ADD CONSTRAINT tp_finance_daily_metric_currency_valid
  CHECK (currency_code ~ '^[A-Z]{3}$');
--> statement-breakpoint

-- The source tables and all derived tables have the same tenant boundary.
-- A service must execute `SET LOCAL app.tenant_key = '<tenant>'` inside every
-- transaction. With no tenant set, the policy exposes no rows.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_history FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_sync FROM PUBLIC;

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('ticketpay', 'tp_shop'),
      ('ticketpay', 'tp_event'),
      ('ticketpay', 'tp_product'),
      ('ticketpay', 'tp_campaign'),
      ('ticketpay', 'tp_shop_order'),
      ('ticketpay', 'tp_transaction'),
      ('ticketpay', 'tp_ticket'),
      ('ticketpay', 'tp_sold_article'),
      ('ticketpay', 'tp_cancellation'),
      ('ticketpay', 'tp_visitor_snapshot'),
      ('ticketpay', 'tp_employee'),
      ('ticketpay', 'tp_voucher'),
      ('ticketpay', 'tp_donation'),
      ('ticketpay', 'tp_fee'),
      ('ticketpay_history', 'tp_source_record'),
      ('ticketpay_history', 'tp_source_revision'),
      ('ticketpay_ledger', 'tp_posting_group'),
      ('ticketpay_ledger', 'tp_posting_line'),
      ('ticketpay_analytics', 'tp_event_daily_metric'),
      ('ticketpay_analytics', 'tp_product_daily_metric'),
      ('ticketpay_analytics', 'tp_campaign_daily_metric'),
      ('ticketpay_analytics', 'tp_finance_daily_metric'),
      ('ticketpay_sync', 'tp_sync_scope'),
      ('ticketpay_sync', 'tp_sync_run'),
      ('ticketpay_sync', 'tp_resource_capability'),
      ('ticketpay_sync', 'tp_sync_cursor')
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

CREATE OR REPLACE FUNCTION ticketpay_ledger.reject_posting_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'TicketPAY posting ledger is append-only';
END;
$$;

CREATE TRIGGER tp_posting_group_immutable
  BEFORE UPDATE OR DELETE ON ticketpay_ledger.tp_posting_group
  FOR EACH ROW EXECUTE FUNCTION ticketpay_ledger.reject_posting_mutation();

CREATE TRIGGER tp_posting_line_immutable
  BEFORE UPDATE OR DELETE ON ticketpay_ledger.tp_posting_line
  FOR EACH ROW EXECUTE FUNCTION ticketpay_ledger.reject_posting_mutation();
--> statement-breakpoint

-- Views are the controlled virtual tables for in-house readers. They are
-- aggregates over immutable/derived tables, not remote foreign tables against
-- the TicketPAY API. `security_invoker` preserves the caller's RLS boundary.
CREATE VIEW ticketpay_analytics.v_ticketpay_event_overview
WITH (security_barrier = true, security_invoker = true)
AS
WITH daily AS (
  SELECT
    tenant_key,
    event_row_id,
    currency_code,
    SUM(order_count)::BIGINT AS order_count,
    SUM(ticket_issued_count)::BIGINT AS ticket_issued_count,
    SUM(ticket_cancelled_count)::BIGINT AS ticket_cancelled_count,
    SUM(check_in_count)::BIGINT AS check_in_count,
    SUM(COALESCE(visitor_count, 0))::BIGINT AS visitor_count,
    SUM(gross_amount_cents)::BIGINT AS gross_amount_cents,
    SUM(fee_amount_cents)::BIGINT AS fee_amount_cents,
    SUM(donation_amount_cents)::BIGINT AS donation_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM ticketpay_analytics.tp_event_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id, currency_code
)
SELECT
  daily.tenant_key,
  daily.event_row_id,
  event.shop_row_id,
  COALESCE(NULLIF(event.name_de, ''), NULLIF(event.name_en, ''), event.source_id) AS event_name,
  event.status AS event_status,
  event.starts_at,
  event.ends_at,
  daily.currency_code,
  daily.order_count,
  daily.ticket_issued_count,
  daily.ticket_cancelled_count,
  daily.check_in_count,
  daily.visitor_count,
  daily.gross_amount_cents,
  daily.fee_amount_cents,
  daily.donation_amount_cents,
  daily.calculated_at
FROM daily
JOIN ticketpay.tp_event AS event
  ON event.tenant_key = daily.tenant_key
 AND event.row_id = daily.event_row_id;

CREATE VIEW ticketpay_analytics.v_ticketpay_finance_daily
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  metric.tenant_key,
  metric.metric_date,
  metric.event_row_id,
  metric.currency_code,
  metric.source_gross_amount_cents,
  metric.source_fee_amount_cents,
  metric.source_donation_amount_cents,
  metric.reconciled_amount_cents,
  metric.variance_amount_cents,
  metric.financial_status,
  metric.calculated_at
FROM ticketpay_analytics.tp_finance_daily_metric AS metric
WHERE metric.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW ticketpay_analytics.v_ticketpay_ticket_lifecycle_day
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE AS metric_date,
  line.event_row_id,
  line.product_row_id,
  line.currency_code,
  SUM(line.ticket_delta)::BIGINT AS ticket_delta,
  SUM(line.holder_delta)::BIGINT AS holder_delta,
  SUM(line.check_in_delta)::BIGINT AS check_in_delta,
  SUM(COALESCE(line.gross_amount_cents, 0))::BIGINT AS gross_amount_cents,
  MAX(line.observed_at) AS observed_at
FROM ticketpay_ledger.tp_posting_line AS line
WHERE line.tenant_key = current_setting('app.tenant_key', true)
GROUP BY
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE,
  line.event_row_id,
  line.product_row_id,
  line.currency_code;

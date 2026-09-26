-- PostgreSQL-only invariants for the independent canonical OpenBeatz Store.
-- Table shape comes from the generated foundation migration; this migration
-- owns sequences, RLS, source-link review rules, append-only postings, and
-- controlled virtual tables.

CREATE SEQUENCE IF NOT EXISTS openbeatz.ob_customer_no_seq AS BIGINT;
ALTER SEQUENCE openbeatz.ob_customer_no_seq OWNED BY openbeatz.ob_customer.customer_no;
ALTER TABLE openbeatz.ob_customer
  ALTER COLUMN customer_no SET DEFAULT nextval('openbeatz.ob_customer_no_seq'::regclass);

CREATE SEQUENCE IF NOT EXISTS openbeatz.ob_item_no_seq AS BIGINT;
ALTER SEQUENCE openbeatz.ob_item_no_seq OWNED BY openbeatz.ob_item.item_no;
ALTER TABLE openbeatz.ob_item
  ALTER COLUMN item_no SET DEFAULT nextval('openbeatz.ob_item_no_seq'::regclass);

CREATE SEQUENCE IF NOT EXISTS openbeatz.ob_event_no_seq AS BIGINT;
ALTER SEQUENCE openbeatz.ob_event_no_seq OWNED BY openbeatz.ob_event.event_no;
ALTER TABLE openbeatz.ob_event
  ALTER COLUMN event_no SET DEFAULT nextval('openbeatz.ob_event_no_seq'::regclass);

CREATE SEQUENCE IF NOT EXISTS openbeatz_ledger.ob_posting_line_entry_no_seq AS BIGINT;
ALTER SEQUENCE openbeatz_ledger.ob_posting_line_entry_no_seq
  OWNED BY openbeatz_ledger.ob_posting_line.entry_no;
ALTER TABLE openbeatz_ledger.ob_posting_line
  ALTER COLUMN entry_no SET DEFAULT nextval('openbeatz_ledger.ob_posting_line_entry_no_seq'::regclass);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION openbeatz_link.is_known_source_resource(
  system_value TEXT,
  resource_value TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT CASE system_value
    WHEN 'get' THEN resource_value = ANY (ARRAY[
      'get:projects', 'get:sites', 'get:areas', 'get:companies', 'get:units',
      'get:fields', 'get:product_lists', 'get:products', 'get:product_variants',
      'get:accounting_categories', 'get:tickets', 'get:transactions', 'get:tax_rates',
      'get:tag_assignments', 'get:tag_blacklists', 'get:tag_changes',
      'get:tag_change_items', 'get:ticket_changes', 'get:ticket_change_items',
      'get:ticket_change_applies', 'get:work_time_stamps', 'get:work_times',
      'get:ticket_validations', 'get:tag_states', 'get:tag_overviews'
    ]::TEXT[])
    WHEN 'ticketpay' THEN resource_value = ANY (ARRAY[
      'ticketpay:shops', 'ticketpay:events', 'ticketpay:products',
      'ticketpay:campaigns', 'ticketpay:shop_orders', 'ticketpay:transactions',
      'ticketpay:tickets', 'ticketpay:sold_articles', 'ticketpay:cancellations',
      'ticketpay:shop_visitors', 'ticketpay:employees', 'ticketpay:vouchers',
      'ticketpay:paid_donations', 'ticketpay:fees'
    ]::TEXT[])
    ELSE FALSE
  END;
$$;
--> statement-breakpoint

ALTER TABLE openbeatz.ob_customer
  ADD CONSTRAINT ob_customer_no_positive CHECK (customer_no > 0),
  ADD CONSTRAINT ob_customer_kind_valid CHECK (customer_kind IN ('organization', 'person', 'unknown')),
  ADD CONSTRAINT ob_customer_status_valid CHECK (status IN ('active', 'inactive', 'archived')),
  ADD CONSTRAINT ob_customer_country_valid CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT ob_customer_source_of_truth_valid CHECK (source_of_truth IN ('manual', 'get', 'ticketpay', 'mixed'));

ALTER TABLE openbeatz.ob_item
  ADD CONSTRAINT ob_item_no_positive CHECK (item_no > 0),
  ADD CONSTRAINT ob_item_kind_valid CHECK (item_kind IN ('product', 'admission', 'service', 'credit', 'unknown')),
  ADD CONSTRAINT ob_item_status_valid CHECK (status IN ('active', 'inactive', 'archived')),
  ADD CONSTRAINT ob_item_source_of_truth_valid CHECK (source_of_truth IN ('manual', 'get', 'ticketpay', 'mixed'));

ALTER TABLE openbeatz.ob_event
  ADD CONSTRAINT ob_event_no_positive CHECK (event_no > 0),
  ADD CONSTRAINT ob_event_status_valid CHECK (status IN ('planned', 'active', 'completed', 'cancelled', 'unknown')),
  ADD CONSTRAINT ob_event_time_valid CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at),
  ADD CONSTRAINT ob_event_source_of_truth_valid CHECK (source_of_truth IN ('manual', 'get', 'ticketpay', 'mixed'));

ALTER TABLE openbeatz_sync.ob_import_run
  ADD CONSTRAINT ob_import_run_system_valid CHECK (source_system IN ('get', 'ticketpay', 'combined')),
  ADD CONSTRAINT ob_import_run_status_valid CHECK (status IN ('running', 'published', 'failed', 'partial', 'superseded')),
  ADD CONSTRAINT ob_import_run_terminal_timestamps_valid
  CHECK ((status = 'running' AND finished_at IS NULL AND published_at IS NULL) OR (status <> 'running' AND finished_at IS NOT NULL)),
  ADD CONSTRAINT ob_import_run_published_timestamp_valid
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR (status <> 'published' AND published_at IS NULL)),
  ADD CONSTRAINT ob_import_run_scope_hash_valid CHECK (source_scope_hash ~ '^[a-f0-9]{64}$');

ALTER TABLE openbeatz_sync.ob_source_capability
  ADD CONSTRAINT ob_source_capability_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource)),
  ADD CONSTRAINT ob_source_capability_state_valid CHECK (contract_state IN ('validated', 'unverified', 'disabled'));

ALTER TABLE openbeatz_sync.ob_source_cursor
  ADD CONSTRAINT ob_source_cursor_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource));

ALTER TABLE openbeatz_link.ob_source_record
  ADD CONSTRAINT ob_source_record_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource)),
  ADD CONSTRAINT ob_source_record_hmac_valid CHECK (source_record_hmac ~ '^[a-f0-9]{64}$');

ALTER TABLE openbeatz_link.ob_source_observation
  ADD CONSTRAINT ob_source_observation_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource)),
  ADD CONSTRAINT ob_source_observation_revision_hash_valid CHECK (source_revision_hash ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_source_observation_projection_hash_valid CHECK (projection_hash ~ '^[a-f0-9]{64}$');

ALTER TABLE openbeatz_link.ob_customer_source_link
  ADD CONSTRAINT ob_customer_source_link_method_valid CHECK (link_method IN ('source_verified', 'manual_verified')),
  ADD CONSTRAINT ob_customer_source_link_status_valid CHECK (link_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_customer_source_link_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR evidence_reference IS NOT NULL),
  ADD CONSTRAINT ob_customer_source_link_supersession_valid
  CHECK ((link_status = 'superseded' AND superseded_at IS NOT NULL) OR (link_status <> 'superseded' AND superseded_at IS NULL));

ALTER TABLE openbeatz_link.ob_item_source_link
  ADD CONSTRAINT ob_item_source_link_method_valid CHECK (link_method IN ('source_verified', 'manual_verified')),
  ADD CONSTRAINT ob_item_source_link_status_valid CHECK (link_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_item_source_link_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR evidence_reference IS NOT NULL),
  ADD CONSTRAINT ob_item_source_link_supersession_valid
  CHECK ((link_status = 'superseded' AND superseded_at IS NOT NULL) OR (link_status <> 'superseded' AND superseded_at IS NULL));

ALTER TABLE openbeatz_link.ob_event_source_link
  ADD CONSTRAINT ob_event_source_link_method_valid CHECK (link_method IN ('source_verified', 'manual_verified')),
  ADD CONSTRAINT ob_event_source_link_status_valid CHECK (link_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_event_source_link_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR evidence_reference IS NOT NULL),
  ADD CONSTRAINT ob_event_source_link_supersession_valid
  CHECK ((link_status = 'superseded' AND superseded_at IS NOT NULL) OR (link_status <> 'superseded' AND superseded_at IS NULL));

CREATE UNIQUE INDEX ob_active_customer_source_link_unique
  ON openbeatz_link.ob_customer_source_link (tenant_key, source_record_row_id)
  WHERE link_status = 'active';
CREATE UNIQUE INDEX ob_active_item_source_link_unique
  ON openbeatz_link.ob_item_source_link (tenant_key, source_record_row_id)
  WHERE link_status = 'active';
CREATE UNIQUE INDEX ob_active_event_source_link_unique
  ON openbeatz_link.ob_event_source_link (tenant_key, source_record_row_id)
  WHERE link_status = 'active';

ALTER TABLE openbeatz_ledger.ob_posting_group
  ADD CONSTRAINT ob_posting_group_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource)),
  ADD CONSTRAINT ob_posting_group_operation_valid
  CHECK (operation_kind IN ('opening_balance', 'project_observed', 'company_observed', 'product_defined', 'product_variant_observed', 'ticket_observed', 'ticket_issued', 'ticket_cancelled', 'ticket_transferred_out', 'ticket_transferred_in', 'ticket_checked_in', 'ticket_checked_out', 'order_created', 'order_paid', 'order_cancelled', 'transaction_observed', 'tag_accredited', 'tag_assignment_revoked', 'tag_blacklisted', 'tag_change_requested', 'tag_change_applied', 'ticket_change_requested', 'ticket_change_applied', 'ticket_validated', 'ticket_validation_reversed', 'work_started', 'work_ended', 'work_recorded', 'credit_balance_observed', 'sold_article', 'donation_paid', 'fee_observed', 'voucher_observed', 'manual_correction', 'reversal')),
  ADD CONSTRAINT ob_posting_group_opening_kind_valid
  CHECK ((is_opening_balance AND operation_kind = 'opening_balance') OR (NOT is_opening_balance AND operation_kind <> 'opening_balance'));

ALTER TABLE openbeatz_ledger.ob_posting_line
  ADD CONSTRAINT ob_posting_line_entry_positive CHECK (entry_no > 0),
  ADD CONSTRAINT ob_posting_line_leg_positive CHECK (posting_leg > 0),
  ADD CONSTRAINT ob_posting_line_system_resource_valid
  CHECK (openbeatz_link.is_known_source_resource(source_system, source_resource)),
  ADD CONSTRAINT ob_posting_line_kind_valid
  CHECK (posting_kind IN ('opening_balance', 'project_observed', 'company_observed', 'product_defined', 'product_variant_observed', 'ticket_observed', 'ticket_issued', 'ticket_cancelled', 'ticket_transferred_out', 'ticket_transferred_in', 'ticket_checked_in', 'ticket_checked_out', 'order_created', 'order_paid', 'order_cancelled', 'transaction_observed', 'tag_accredited', 'tag_assignment_revoked', 'tag_blacklisted', 'tag_change_requested', 'tag_change_applied', 'ticket_change_requested', 'ticket_change_applied', 'ticket_validated', 'ticket_validation_reversed', 'work_started', 'work_ended', 'work_recorded', 'credit_balance_observed', 'sold_article', 'donation_paid', 'fee_observed', 'voucher_observed', 'manual_correction', 'reversal')),
  ADD CONSTRAINT ob_posting_line_resolution_valid
  CHECK (
    (relation_resolution = 'unresolved' AND customer_row_id IS NULL AND item_row_id IS NULL AND event_row_id IS NULL)
    OR (relation_resolution IN ('source_verified', 'manual_verified') AND (customer_row_id IS NOT NULL OR item_row_id IS NOT NULL OR event_row_id IS NOT NULL))
  ),
  ADD CONSTRAINT ob_posting_line_normalization_valid
  CHECK (
    (normalization_state = 'normalized_verified' AND normalized_amount_cents IS NOT NULL)
    OR (normalization_state IN ('not_applicable', 'source_only') AND normalized_amount_cents IS NULL)
  ),
  ADD CONSTRAINT ob_posting_line_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance'));

ALTER TABLE openbeatz_analytics.ob_finance_daily_metric
  ADD CONSTRAINT ob_finance_daily_metric_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance'));

ALTER TABLE openbeatz_analytics.ob_finance_reconciliation
  ADD CONSTRAINT ob_finance_reconciliation_period_valid CHECK (period_end >= period_start),
  ADD CONSTRAINT ob_finance_reconciliation_financial_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  ADD CONSTRAINT ob_finance_reconciliation_approval_status_valid
  CHECK (approval_status IN ('draft', 'submitted', 'approved', 'rejected')),
  ADD CONSTRAINT ob_finance_reconciliation_approved_at_valid
  CHECK ((approval_status = 'approved' AND approved_at IS NOT NULL) OR (approval_status <> 'approved' AND approved_at IS NULL)),
  ADD CONSTRAINT ob_finance_reconciliation_evidence_valid
  CHECK ((approval_status IN ('submitted', 'approved') AND evidence_reference IS NOT NULL) OR approval_status IN ('draft', 'rejected'));
--> statement-breakpoint

-- The stable source record determines whether source-proven links may be
-- created for the master kind. Manual evidence may still link a source fact
-- that has no direct source-model equivalent, but a source_verified link may
-- not claim unsupported source semantics.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_link_resource()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  resource_value TEXT;
BEGIN
  SELECT source_resource INTO resource_value
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;

  IF resource_value IS NULL THEN
    RAISE EXCEPTION 'Source record % is not visible for tenant', NEW.source_record_row_id;
  END IF;

  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_customer_source_link'
     AND resource_value NOT IN ('get:companies') THEN
    RAISE EXCEPTION 'Only get:companies may create a source-verified customer link';
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_item_source_link'
     AND resource_value NOT IN ('get:products', 'get:product_variants', 'ticketpay:products') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified item link';
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_event_source_link'
     AND resource_value NOT IN ('get:projects', 'ticketpay:events') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified event link';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_customer_source_link_resource_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_customer_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_link_resource();
CREATE TRIGGER ob_item_source_link_resource_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_item_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_link_resource();
CREATE TRIGGER ob_event_source_link_resource_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_event_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_link_resource();
--> statement-breakpoint

-- Keep the denormalized source system/resource columns exactly aligned with
-- their source record or observation. They make the ledger readable without
-- joins, but must never become an independent, conflicting claim.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_observation_origin()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  record_system TEXT;
  record_resource TEXT;
  run_system TEXT;
BEGIN
  SELECT source_system, source_resource INTO record_system, record_resource
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;
  SELECT source_system INTO run_system
  FROM openbeatz_sync.ob_import_run
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.import_run_row_id;

  IF record_system IS NULL OR run_system IS NULL THEN
    RAISE EXCEPTION 'Source observation parent is not visible for tenant';
  END IF;
  IF NEW.source_system <> record_system OR NEW.source_resource <> record_resource THEN
    RAISE EXCEPTION 'Source observation system/resource must match source record';
  END IF;
  IF NEW.source_system <> run_system THEN
    RAISE EXCEPTION 'Source observation import run must belong to its source system';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_source_observation_origin_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_source_observation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_observation_origin();

CREATE OR REPLACE FUNCTION openbeatz_link.reject_source_observation_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'OpenBeatz source observations are append-only';
END;
$$;

CREATE TRIGGER ob_source_observation_immutable
  BEFORE UPDATE OR DELETE ON openbeatz_link.ob_source_observation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.reject_source_observation_mutation();

CREATE OR REPLACE FUNCTION openbeatz_ledger.validate_posting_origin()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  origin_system TEXT;
  origin_resource TEXT;
  group_observation UUID;
  group_system TEXT;
  group_resource TEXT;
BEGIN
  IF TG_TABLE_NAME = 'ob_posting_group' THEN
    SELECT source_system, source_resource INTO origin_system, origin_resource
    FROM openbeatz_link.ob_source_observation
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_observation_row_id;

    IF origin_system IS NULL THEN
      RAISE EXCEPTION 'Posting group observation is not visible for tenant';
    END IF;
    IF NEW.source_system <> origin_system OR NEW.source_resource <> origin_resource THEN
      RAISE EXCEPTION 'Posting group system/resource must match source observation';
    END IF;
  ELSE
    SELECT source_observation_row_id, source_system, source_resource
      INTO group_observation, group_system, group_resource
    FROM openbeatz_ledger.ob_posting_group
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.posting_group_row_id;

    IF group_observation IS NULL THEN
      RAISE EXCEPTION 'Posting line group is not visible for tenant';
    END IF;
    IF NEW.source_observation_row_id <> group_observation
       OR NEW.source_system <> group_system
       OR NEW.source_resource <> group_resource THEN
      RAISE EXCEPTION 'Posting line origin must match posting group origin';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_posting_group_origin_valid
  BEFORE INSERT OR UPDATE ON openbeatz_ledger.ob_posting_group
  FOR EACH ROW EXECUTE FUNCTION openbeatz_ledger.validate_posting_origin();
CREATE TRIGGER ob_posting_line_origin_valid
  BEFORE INSERT OR UPDATE ON openbeatz_ledger.ob_posting_line
  FOR EACH ROW EXECUTE FUNCTION openbeatz_ledger.validate_posting_origin();
--> statement-breakpoint

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_link FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_sync FROM PUBLIC;

-- All base tables are forced through the server-resolved tenant context.
-- With no `app.tenant_key` inside a transaction, the policy exposes no rows.
DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_customer'),
      ('openbeatz', 'ob_item'),
      ('openbeatz', 'ob_event'),
      ('openbeatz_link', 'ob_source_record'),
      ('openbeatz_link', 'ob_source_observation'),
      ('openbeatz_link', 'ob_customer_source_link'),
      ('openbeatz_link', 'ob_item_source_link'),
      ('openbeatz_link', 'ob_event_source_link'),
      ('openbeatz_ledger', 'ob_posting_group'),
      ('openbeatz_ledger', 'ob_posting_line'),
      ('openbeatz_analytics', 'ob_customer_daily_metric'),
      ('openbeatz_analytics', 'ob_item_daily_metric'),
      ('openbeatz_analytics', 'ob_event_daily_metric'),
      ('openbeatz_analytics', 'ob_finance_daily_metric'),
      ('openbeatz_analytics', 'ob_finance_reconciliation'),
      ('openbeatz_sync', 'ob_import_run'),
      ('openbeatz_sync', 'ob_source_capability'),
      ('openbeatz_sync', 'ob_source_cursor')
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

CREATE OR REPLACE FUNCTION openbeatz_ledger.reject_posting_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'OpenBeatz posting ledger is append-only';
END;
$$;

CREATE TRIGGER ob_posting_group_immutable
  BEFORE UPDATE OR DELETE ON openbeatz_ledger.ob_posting_group
  FOR EACH ROW EXECUTE FUNCTION openbeatz_ledger.reject_posting_mutation();
CREATE TRIGGER ob_posting_line_immutable
  BEFORE UPDATE OR DELETE ON openbeatz_ledger.ob_posting_line
  FOR EACH ROW EXECUTE FUNCTION openbeatz_ledger.reject_posting_mutation();
--> statement-breakpoint

-- Reader-facing virtual tables. They calculate only across an already
-- published local store and never cross-query GET or TicketPAY databases.
CREATE VIEW openbeatz_analytics.v_openbeatz_customer_overview
WITH (security_barrier = true, security_invoker = true)
AS
WITH metrics AS (
  SELECT
    tenant_key,
    customer_row_id,
    currency_key,
    SUM(movement_count)::BIGINT AS movement_count,
    SUM(item_quantity_delta) AS item_quantity_delta,
    SUM(ticket_delta)::BIGINT AS ticket_delta,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_customer_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, customer_row_id, currency_key
), links AS (
  SELECT tenant_key, customer_row_id, COUNT(*) FILTER (WHERE link_status = 'active')::INTEGER AS active_source_count
  FROM openbeatz_link.ob_customer_source_link
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, customer_row_id
)
SELECT
  customer.tenant_key,
  customer.row_id AS customer_row_id,
  customer.customer_no,
  customer.display_name,
  customer.customer_kind,
  customer.status,
  customer.country_code,
  customer.source_of_truth,
  metrics.currency_key,
  COALESCE(metrics.movement_count, 0) AS movement_count,
  COALESCE(metrics.item_quantity_delta, 0) AS item_quantity_delta,
  COALESCE(metrics.ticket_delta, 0) AS ticket_delta,
  COALESCE(metrics.source_amount, 0) AS source_amount,
  metrics.normalized_amount_cents,
  COALESCE(links.active_source_count, 0) AS active_source_count,
  metrics.calculated_at
FROM openbeatz.ob_customer AS customer
LEFT JOIN metrics
  ON metrics.tenant_key = customer.tenant_key AND metrics.customer_row_id = customer.row_id
LEFT JOIN links
  ON links.tenant_key = customer.tenant_key AND links.customer_row_id = customer.row_id
WHERE customer.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_item_activity
WITH (security_barrier = true, security_invoker = true)
AS
WITH metrics AS (
  SELECT
    tenant_key,
    item_row_id,
    event_row_id,
    source_system,
    currency_key,
    SUM(movement_count)::BIGINT AS movement_count,
    SUM(item_quantity_delta) AS item_quantity_delta,
    SUM(ticket_delta)::BIGINT AS ticket_delta,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_item_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, item_row_id, event_row_id, source_system, currency_key
)
SELECT
  item.tenant_key,
  item.row_id AS item_row_id,
  item.item_no,
  item.display_name AS item_name,
  item.item_kind,
  item.status AS item_status,
  metrics.event_row_id,
  metrics.source_system,
  metrics.currency_key,
  COALESCE(metrics.movement_count, 0) AS movement_count,
  COALESCE(metrics.item_quantity_delta, 0) AS item_quantity_delta,
  COALESCE(metrics.ticket_delta, 0) AS ticket_delta,
  COALESCE(metrics.source_amount, 0) AS source_amount,
  metrics.normalized_amount_cents,
  metrics.calculated_at
FROM openbeatz.ob_item AS item
LEFT JOIN metrics
  ON metrics.tenant_key = item.tenant_key AND metrics.item_row_id = item.row_id
WHERE item.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_event_overview
WITH (security_barrier = true, security_invoker = true)
AS
WITH metrics AS (
  SELECT
    tenant_key,
    event_row_id,
    source_system,
    currency_key,
    SUM(movement_count)::BIGINT AS movement_count,
    SUM(ticket_delta)::BIGINT AS ticket_delta,
    SUM(validation_delta)::BIGINT AS validation_delta,
    SUM(item_quantity_delta) AS item_quantity_delta,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_event_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id, source_system, currency_key
), links AS (
  SELECT tenant_key, event_row_id, COUNT(*) FILTER (WHERE link_status = 'active')::INTEGER AS active_source_count
  FROM openbeatz_link.ob_event_source_link
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id
)
SELECT
  event.tenant_key,
  event.row_id AS event_row_id,
  event.event_no,
  event.display_name AS event_name,
  event.status AS event_status,
  event.starts_at,
  event.ends_at,
  metrics.source_system,
  metrics.currency_key,
  COALESCE(metrics.movement_count, 0) AS movement_count,
  COALESCE(metrics.ticket_delta, 0) AS ticket_delta,
  COALESCE(metrics.validation_delta, 0) AS validation_delta,
  COALESCE(metrics.item_quantity_delta, 0) AS item_quantity_delta,
  COALESCE(metrics.source_amount, 0) AS source_amount,
  metrics.normalized_amount_cents,
  COALESCE(links.active_source_count, 0) AS active_source_count,
  metrics.calculated_at
FROM openbeatz.ob_event AS event
LEFT JOIN metrics
  ON metrics.tenant_key = event.tenant_key AND metrics.event_row_id = event.row_id
LEFT JOIN links
  ON links.tenant_key = event.tenant_key AND links.event_row_id = event.row_id
WHERE event.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_finance_report
WITH (security_barrier = true, security_invoker = true)
AS
WITH daily AS (
  SELECT
    tenant_key,
    event_row_id,
    source_system,
    currency_key,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_finance_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id, source_system, currency_key
), latest_reconciliation AS (
  SELECT DISTINCT ON (tenant_key, event_row_id, source_system, currency_key, period_start, period_end)
    tenant_key,
    event_row_id,
    source_system,
    currency_key,
    period_start,
    period_end,
    reconciled_amount,
    variance_amount,
    financial_status,
    approval_status,
    evidence_reference,
    revision,
    recorded_at
  FROM openbeatz_analytics.ob_finance_reconciliation
  WHERE tenant_key = current_setting('app.tenant_key', true)
  ORDER BY tenant_key, event_row_id, source_system, currency_key, period_start, period_end, revision DESC
)
SELECT
  daily.tenant_key,
  daily.event_row_id,
  daily.source_system,
  daily.currency_key,
  daily.source_amount,
  daily.normalized_amount_cents,
  reconciliation.period_start,
  reconciliation.period_end,
  reconciliation.reconciled_amount,
  reconciliation.variance_amount,
  COALESCE(reconciliation.financial_status, 'awaiting_reconciliation') AS financial_status,
  reconciliation.approval_status,
  reconciliation.evidence_reference,
  reconciliation.revision,
  daily.calculated_at,
  reconciliation.recorded_at
FROM daily
LEFT JOIN latest_reconciliation AS reconciliation
  ON reconciliation.tenant_key = daily.tenant_key
 AND reconciliation.event_row_id IS NOT DISTINCT FROM daily.event_row_id
 AND reconciliation.source_system = daily.source_system
 AND reconciliation.currency_key = daily.currency_key;

CREATE VIEW openbeatz_analytics.v_openbeatz_movement_day
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE AS metric_date,
  line.source_system,
  line.source_resource,
  line.customer_row_id,
  line.item_row_id,
  line.event_row_id,
  line.relation_resolution,
  line.currency_key,
  SUM(line.customer_delta)::BIGINT AS customer_delta,
  SUM(line.item_quantity_delta) AS item_quantity_delta,
  SUM(line.ticket_delta)::BIGINT AS ticket_delta,
  SUM(line.validation_delta)::BIGINT AS validation_delta,
  SUM(line.credit_delta) AS credit_delta,
  SUM(COALESCE(line.source_amount, 0)) AS source_amount,
  SUM(line.normalized_amount_cents)::BIGINT AS normalized_amount_cents,
  MAX(line.observed_at) AS observed_at
FROM openbeatz_ledger.ob_posting_line AS line
WHERE line.tenant_key = current_setting('app.tenant_key', true)
GROUP BY
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE,
  line.source_system,
  line.source_resource,
  line.customer_row_id,
  line.item_row_id,
  line.event_row_id,
  line.relation_resolution,
  line.currency_key;

CREATE VIEW openbeatz_analytics.v_openbeatz_sync_health
WITH (security_barrier = true, security_invoker = true)
AS
SELECT DISTINCT ON (run.tenant_key, run.source_system)
  run.tenant_key,
  run.source_system,
  run.row_id AS import_run_row_id,
  run.status,
  run.source_scope_hash,
  run.started_at,
  run.finished_at,
  run.published_at,
  run.error_code,
  run.observed_at
FROM openbeatz_sync.ob_import_run AS run
WHERE run.tenant_key = current_setting('app.tenant_key', true)
ORDER BY run.tenant_key, run.source_system, run.started_at DESC;

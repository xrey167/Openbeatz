-- TicketPAY analytics foundation for PostgreSQL 16.
--
-- Prerequisite: infra/analytics/bootstrap-roles.sql must run as a database
-- administrator before this migration. The migration contains no provider
-- response bodies and grants the reporting role access to views only.
--
-- Transaction ownership belongs to Drizzle or to the Compose bootstrap runner.
-- Do not add BEGIN/COMMIT here: both runners already execute this whole file
-- atomically and also record its exact journal hash.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS analytics;
CREATE SCHEMA IF NOT EXISTS security;
CREATE SCHEMA IF NOT EXISTS drizzle;

REVOKE ALL ON SCHEMA analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA security FROM PUBLIC;
REVOKE ALL ON SCHEMA drizzle FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA drizzle FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE TABLE analytics.tp_scope_policy (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  event_scope TEXT NOT NULL CHECK (event_scope = 'all_visible_events'),
  scope_hash TEXT NOT NULL CHECK (scope_hash ~ '^[a-f0-9]{64}$'),
  active_resources TEXT[] NOT NULL CHECK (cardinality(active_resources) > 0),
  discovered_at TIMESTAMPTZ NOT NULL,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, scope_hash)
);

CREATE TABLE analytics.tp_sync_cycle (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  scope_policy_row_id UUID,
  scope_hash TEXT NOT NULL CHECK (scope_hash ~ '^[a-f0-9]{64}$'),
  fence BIGINT NOT NULL CHECK (fence >= 0),
  holder_id TEXT NOT NULL CHECK (length(trim(holder_id)) BETWEEN 1 AND 256),
  status TEXT NOT NULL CHECK (status IN ('running', 'published', 'failed', 'partial', 'cap_suspected', 'superseded')),
  expected_event_count INTEGER CHECK (expected_event_count >= 0),
  discovered_event_count INTEGER CHECK (discovered_event_count >= 0),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  error_code TEXT CHECK (error_code IS NULL OR length(trim(error_code)) BETWEEN 1 AND 100),
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  CHECK (
    (status = 'running' AND finished_at IS NULL AND published_at IS NULL)
    OR (status <> 'running' AND finished_at IS NOT NULL)
  ),
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR (status <> 'published' AND published_at IS NULL)),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, scope_hash, fence),
  FOREIGN KEY (tenant_key, scope_policy_row_id)
    REFERENCES analytics.tp_scope_policy (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

-- A single mutable lease row per tenant/source supplies durable ownership and
-- a monotonically increasing fence. A writer releases by expiring the lease;
-- deletion is deliberately not granted to the runtime role.
CREATE TABLE analytics.tp_sync_lease (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  holder_id TEXT NOT NULL CHECK (length(trim(holder_id)) BETWEEN 1 AND 256),
  fence BIGINT NOT NULL CHECK (fence >= 0),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  renewed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  leased_until TIMESTAMPTZ NOT NULL,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  CHECK (leased_until > renewed_at),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system)
);

CREATE TABLE analytics.tp_shop_dim (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 500),
  title_de TEXT,
  title_en TEXT,
  city TEXT,
  country_code TEXT CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  postal_code TEXT,
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id),
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_event_dim (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  shop_row_id UUID,
  name_de TEXT,
  name_en TEXT,
  status TEXT,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  venue_name TEXT,
  venue_address TEXT,
  homepage_url TEXT CHECK (homepage_url IS NULL OR homepage_url ~ '^https://'),
  logo_url TEXT CHECK (logo_url IS NULL OR logo_url ~ '^https://'),
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id),
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_product_dim (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  event_row_id UUID,
  shop_row_id UUID,
  name_de TEXT,
  name_en TEXT,
  product_type TEXT,
  status TEXT,
  article_group_source_id TEXT,
  article_group_name TEXT,
  article_variant_source_id TEXT,
  article_variant_name TEXT,
  list_amount_cents BIGINT,
  pos_amount_cents BIGINT,
  customer_fee_cents BIGINT,
  webmaster_fee_cents BIGINT,
  vat_basis_points INTEGER CHECK (vat_basis_points IS NULL OR vat_basis_points BETWEEN 0 AND 10000),
  sales_start_at TIMESTAMPTZ,
  sales_end_at TIMESTAMPTZ,
  valid_from_at TIMESTAMPTZ,
  valid_until_at TIMESTAMPTZ,
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  CHECK (sales_end_at IS NULL OR sales_start_at IS NULL OR sales_end_at >= sales_start_at),
  CHECK (valid_until_at IS NULL OR valid_from_at IS NULL OR valid_until_at >= valid_from_at),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_campaign_dim (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  event_row_id UUID,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 500),
  description TEXT,
  campaign_link TEXT CHECK (campaign_link IS NULL OR campaign_link ~ '^https://'),
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_campaign_metric_snapshot (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  campaign_row_id UUID,
  clicks INTEGER CHECK (clicks IS NULL OR clicks >= 0),
  sales INTEGER CHECK (sales IS NULL OR sales >= 0),
  conversion_rate NUMERIC(12, 8) CHECK (conversion_rate IS NULL OR conversion_rate >= 0),
  average_cart_cents BIGINT,
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id, observed_at),
  FOREIGN KEY (tenant_key, campaign_row_id)
    REFERENCES analytics.tp_campaign_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_order_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  shop_row_id UUID,
  status TEXT,
  paid BOOLEAN,
  channel TEXT,
  amount_cents BIGINT,
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_transaction_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  shop_row_id UUID,
  order_row_id UUID,
  amount_source NUMERIC(20, 6),
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  payment_handle_category TEXT,
  channel TEXT,
  transaction_type TEXT,
  payout_state TEXT,
  payout_flag BOOLEAN,
  country_code TEXT CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, order_row_id)
    REFERENCES analytics.tp_order_fact (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_ticket_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  order_row_id UUID,
  product_source_ref TEXT,
  status TEXT,
  paid BOOLEAN,
  valid_from_at TIMESTAMPTZ,
  valid_until_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  checked_out_at TIMESTAMPTZ,
  ticket_type TEXT,
  source_item_type TEXT,
  price_cents BIGINT,
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  CHECK (valid_until_at IS NULL OR valid_from_at IS NULL OR valid_until_at >= valid_from_at),
  CHECK (checked_out_at IS NULL OR checked_in_at IS NULL OR checked_out_at >= checked_in_at),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, order_row_id)
    REFERENCES analytics.tp_order_fact (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_sold_article_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  import_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_cancellation_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  related_source_hmac TEXT CHECK (related_source_hmac IS NULL OR related_source_hmac ~ '^[a-f0-9]{64}$'),
  related_type TEXT,
  action TEXT,
  cancellation_type TEXT,
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_visitor_snapshot (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  event_row_id UUID,
  today_count INTEGER CHECK (today_count IS NULL OR today_count >= 0),
  yesterday_count INTEGER CHECK (yesterday_count IS NULL OR yesterday_count >= 0),
  trailing_7_day_count INTEGER CHECK (trailing_7_day_count IS NULL OR trailing_7_day_count >= 0),
  trailing_30_day_count INTEGER CHECK (trailing_30_day_count IS NULL OR trailing_30_day_count >= 0),
  trailing_90_day_count INTEGER CHECK (trailing_90_day_count IS NULL OR trailing_90_day_count >= 0),
  total_count INTEGER CHECK (total_count IS NULL OR total_count >= 0),
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id, observed_at),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_employee_summary (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_id TEXT NOT NULL CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  shop_row_id UUID,
  employee_count INTEGER CHECK (employee_count IS NULL OR employee_count >= 0),
  import_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_id, observed_at),
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_voucher_snapshot (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  snapshot_key TEXT NOT NULL CHECK (length(trim(snapshot_key)) BETWEEN 1 AND 500),
  event_row_id UUID,
  shop_row_id UUID,
  voucher_status TEXT,
  validity_day DATE,
  voucher_count INTEGER NOT NULL CHECK (voucher_count >= 0),
  balance_cents BIGINT,
  refunded_cents BIGINT,
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, snapshot_key, observed_at),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_donation_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  shop_row_id UUID,
  order_row_id UUID,
  status TEXT,
  amount_source NUMERIC(20, 6),
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, order_row_id)
    REFERENCES analytics.tp_order_fact (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_fee_fact (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  source_hmac TEXT NOT NULL CHECK (source_hmac ~ '^[a-f0-9]{64}$'),
  event_row_id UUID,
  shop_row_id UUID,
  order_row_id UUID,
  fee_name TEXT,
  fee_type TEXT,
  amount_source NUMERIC(20, 6),
  rate NUMERIC(14, 8),
  quantity NUMERIC(20, 6),
  volume_amount_source NUMERIC(20, 6),
  currency_code TEXT CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  payout_flag BOOLEAN,
  payout_state TEXT,
  source_created_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, source_hmac),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, shop_row_id)
    REFERENCES analytics.tp_shop_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, order_row_id)
    REFERENCES analytics.tp_order_fact (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_sync_run (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  sync_cycle_row_id UUID,
  event_row_id UUID,
  resource TEXT NOT NULL CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'campaign_metrics', 'orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'visitors', 'employees', 'vouchers', 'donations', 'fees')),
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'partial', 'cap_suspected', 'skipped')),
  page_count INTEGER NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  error_code TEXT CHECK (error_code IS NULL OR length(trim(error_code)) BETWEEN 1 AND 100),
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  UNIQUE (tenant_key, row_id),
  FOREIGN KEY (tenant_key, sync_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_sync_cursor (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  resource TEXT NOT NULL CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'campaign_metrics', 'orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'visitors', 'employees', 'vouchers', 'donations', 'fees')),
  event_row_id UUID,
  -- Reserved for a future encrypted opaque provider cursor. V1 deliberately
  -- resumes from source_updated_at watermarks and never reads this value.
  cursor_value TEXT,
  cursor_updated_at TIMESTAMPTZ,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  last_published_cycle_row_id UUID,
  UNIQUE NULLS NOT DISTINCT (tenant_key, source_system, resource, event_row_id),
  UNIQUE (tenant_key, row_id),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_key, last_published_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.tp_ingest_projection (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  sync_cycle_row_id UUID NOT NULL,
  resource TEXT NOT NULL CHECK (resource IN ('shops', 'events', 'products', 'campaigns', 'campaign_metrics', 'orders', 'transactions', 'tickets', 'sold_articles', 'cancellations', 'visitors', 'employees', 'vouchers', 'donations', 'fees')),
  page_number INTEGER NOT NULL CHECK (page_number > 0),
  page_digest TEXT NOT NULL CHECK (page_digest ~ '^[a-f0-9]{64}$'),
  page_cursor_hmac TEXT CHECK (page_cursor_hmac IS NULL OR page_cursor_hmac ~ '^[a-f0-9]{64}$'),
  projection_count INTEGER NOT NULL CHECK (projection_count >= 0),
  projected_rows JSONB NOT NULL DEFAULT '[]'::JSONB,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  CHECK (
    CASE
      WHEN jsonb_typeof(projected_rows) = 'array' THEN jsonb_array_length(projected_rows) = projection_count
      ELSE FALSE
    END
  ),
  CHECK (projected_rows::TEXT !~* '"(email|phone|barcode|qr|pin|iban|password|customer_id|street|birthday|ticket_url)"[[:space:]]*:'),
  UNIQUE (tenant_key, row_id),
  -- This baseline allows separate digests for the same logical page. Migration
  -- 0006_ingest_projection_page_identity replaces it with the stricter
  -- cycle/resource/page key used by the writer's conflict target.
  UNIQUE (tenant_key, sync_cycle_row_id, resource, page_number, page_digest),
  FOREIGN KEY (tenant_key, sync_cycle_row_id)
    REFERENCES analytics.tp_sync_cycle (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE analytics.finance_reconciliation (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  event_row_id UUID,
  currency_code TEXT NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  source_amount_cents BIGINT,
  reconciled_amount_cents BIGINT,
  status TEXT NOT NULL CHECK (status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'submitted', 'approved', 'rejected')),
  approved_at TIMESTAMPTZ,
  evidence_reference TEXT,
  source_updated_at TIMESTAMPTZ,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  mapping_version INTEGER NOT NULL DEFAULT 1 CHECK (mapping_version > 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK (period_end >= period_start),
  CHECK (
    status <> 'reconciled'
    OR (source_amount_cents IS NOT NULL AND reconciled_amount_cents IS NOT NULL AND source_amount_cents = reconciled_amount_cents)
  ),
  CHECK ((approval_status = 'approved' AND approved_at IS NOT NULL) OR (approval_status <> 'approved' AND approved_at IS NULL)),
  CHECK (approval_status NOT IN ('submitted', 'approved') OR evidence_reference IS NOT NULL),
  UNIQUE (tenant_key, row_id),
  UNIQUE NULLS NOT DISTINCT (tenant_key, event_row_id, currency_code, period_start, period_end, revision),
  FOREIGN KEY (tenant_key, event_row_id)
    REFERENCES analytics.tp_event_dim (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

-- Security data is separate from the analytics schema. It holds application
-- credentials and encrypted provider locators, never TicketPAY response bodies.
CREATE TABLE security.account (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  email_canonical TEXT NOT NULL CHECK (length(trim(email_canonical)) BETWEEN 3 AND 320),
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'active', 'locked', 'disabled')),
  email_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, email_canonical)
);

CREATE TABLE security.password_credential (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  account_row_id UUID NOT NULL,
  password_hash TEXT NOT NULL CHECK (length(password_hash) BETWEEN 20 AND 500),
  algorithm TEXT NOT NULL DEFAULT 'argon2id' CHECK (algorithm = 'argon2id'),
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, account_row_id),
  FOREIGN KEY (tenant_key, account_row_id)
    REFERENCES security.account (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE security.session (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  account_row_id UUID NOT NULL,
  token_hmac TEXT NOT NULL CHECK (token_hmac ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, token_hmac),
  FOREIGN KEY (tenant_key, account_row_id)
    REFERENCES security.account (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED,
  CHECK (expires_at > created_at)
);

CREATE TABLE security.secure_source_locator (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  resource TEXT NOT NULL CHECK (resource IN ('orders', 'transactions', 'tickets', 'cancellations', 'vouchers', 'donations', 'fees')),
  subject_hmac TEXT NOT NULL CHECK (subject_hmac ~ '^[a-f0-9]{64}$'),
  ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) > 0),
  nonce BYTEA NOT NULL CHECK (octet_length(nonce) = 12),
  auth_tag BYTEA NOT NULL CHECK (octet_length(auth_tag) = 16),
  key_version SMALLINT NOT NULL CHECK (key_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ,
  UNIQUE (tenant_key, row_id),
  UNIQUE (tenant_key, source_system, resource, subject_hmac)
);

CREATE TABLE security.auth_audit (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  account_row_id UUID,
  action TEXT NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 100),
  outcome TEXT NOT NULL CHECK (outcome IN ('started', 'succeeded', 'failed', 'skipped')),
  correlation_id TEXT NOT NULL CHECK (length(trim(correlation_id)) BETWEEN 1 AND 128),
  network_fingerprint_hmac TEXT CHECK (network_fingerprint_hmac IS NULL OR network_fingerprint_hmac ~ '^[a-f0-9]{64}$'),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_key, row_id),
  FOREIGN KEY (tenant_key, account_row_id)
    REFERENCES security.account (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE security.live_access_audit (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  account_row_id UUID NOT NULL,
  source_system TEXT NOT NULL DEFAULT 'ticketpay' CHECK (source_system = 'ticketpay'),
  resource TEXT NOT NULL CHECK (resource IN ('orders', 'transactions', 'tickets', 'cancellations', 'vouchers', 'donations', 'fees')),
  subject_hmac TEXT NOT NULL CHECK (subject_hmac ~ '^[a-f0-9]{64}$'),
  correlation_id TEXT NOT NULL CHECK (length(trim(correlation_id)) BETWEEN 1 AND 128),
  outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'failed', 'blocked')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_key, row_id),
  FOREIGN KEY (tenant_key, account_row_id)
    REFERENCES security.account (tenant_key, row_id)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX tp_event_dim_tenant_shop_idx ON analytics.tp_event_dim (tenant_key, shop_row_id);
CREATE INDEX tp_product_dim_tenant_event_idx ON analytics.tp_product_dim (tenant_key, event_row_id);
CREATE INDEX tp_campaign_dim_tenant_event_idx ON analytics.tp_campaign_dim (tenant_key, event_row_id);
CREATE INDEX tp_order_fact_tenant_event_idx ON analytics.tp_order_fact (tenant_key, event_row_id);
CREATE INDEX tp_transaction_fact_tenant_order_idx ON analytics.tp_transaction_fact (tenant_key, order_row_id);
CREATE INDEX tp_ticket_fact_tenant_order_idx ON analytics.tp_ticket_fact (tenant_key, order_row_id);
CREATE INDEX tp_cancellation_fact_tenant_event_idx ON analytics.tp_cancellation_fact (tenant_key, event_row_id);
CREATE INDEX tp_visitor_snapshot_tenant_event_observed_idx ON analytics.tp_visitor_snapshot (tenant_key, event_row_id, observed_at DESC);
CREATE INDEX tp_voucher_snapshot_tenant_event_observed_idx ON analytics.tp_voucher_snapshot (tenant_key, event_row_id, observed_at DESC);
CREATE INDEX tp_sync_cycle_tenant_status_started_idx ON analytics.tp_sync_cycle (tenant_key, status, started_at DESC);
CREATE INDEX tp_sync_lease_tenant_expiry_idx ON analytics.tp_sync_lease (tenant_key, source_system, leased_until);
CREATE INDEX tp_sync_run_tenant_cycle_resource_idx ON analytics.tp_sync_run (tenant_key, sync_cycle_row_id, resource);
CREATE INDEX tp_sync_cursor_tenant_resource_idx ON analytics.tp_sync_cursor (tenant_key, resource);
CREATE INDEX finance_reconciliation_tenant_period_idx ON analytics.finance_reconciliation (tenant_key, period_start, period_end);
CREATE INDEX secure_source_locator_tenant_subject_idx ON security.secure_source_locator (tenant_key, resource, subject_hmac);
CREATE INDEX security_session_active_idx ON security.session (tenant_key, token_hmac) WHERE revoked_at IS NULL;

-- All direct table access is tenant-scoped. Application services must set
-- `SET LOCAL app.tenant_key = ...` inside the same transaction as each action.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'tp_scope_policy',
    'tp_sync_cycle',
    'tp_sync_lease',
    'tp_shop_dim',
    'tp_event_dim',
    'tp_product_dim',
    'tp_campaign_dim',
    'tp_campaign_metric_snapshot',
    'tp_order_fact',
    'tp_transaction_fact',
    'tp_ticket_fact',
    'tp_sold_article_fact',
    'tp_cancellation_fact',
    'tp_visitor_snapshot',
    'tp_employee_summary',
    'tp_voucher_snapshot',
    'tp_donation_fact',
    'tp_fee_fact',
    'tp_sync_run',
    'tp_sync_cursor',
    'tp_ingest_projection',
    'finance_reconciliation'
  ]
  LOOP
    EXECUTE format('ALTER TABLE analytics.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE analytics.%I FORCE ROW LEVEL SECURITY', table_name);
    -- Views run as their owner. This policy still requires a per-transaction
    -- tenant setting while allowing a reader to use a view without base-table grants.
    EXECUTE format(
      'CREATE POLICY tenant_isolation_view_owner ON analytics.%I FOR ALL TO PUBLIC USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY tenant_isolation_writer ON analytics.%I FOR ALL TO analytics_writer USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY tenant_isolation_admin_api ON analytics.%I FOR ALL TO analytics_admin_api USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      table_name
    );
  END LOOP;
END $$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'account',
    'password_credential',
    'session',
    'secure_source_locator',
    'auth_audit',
    'live_access_audit'
  ]
  LOOP
    EXECUTE format('ALTER TABLE security.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE security.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_admin_api ON security.%I FOR ALL TO analytics_admin_api USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY tenant_isolation_live_proxy ON security.%I FOR ALL TO analytics_live_proxy USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      table_name
    );
  END LOOP;
END $$;

-- Reporting is exposed only through tenant-filtered, security-barrier views.
CREATE VIEW analytics.v_ticketpay_event_overview
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
)
SELECT
  event.row_id AS event_row_id,
  event.tenant_key,
  event.shop_row_id,
  COALESCE(NULLIF(event.name_de, ''), NULLIF(event.name_en, ''), 'TicketPAY event ' || event.source_id) AS event_name,
  event.status AS event_status,
  event.starts_at,
  event.ends_at,
  (
    SELECT count(*)::INTEGER
    FROM analytics.tp_product_dim product
    JOIN published_cycles product_cycle
      ON product_cycle.tenant_key = product.tenant_key
     AND product_cycle.row_id = product.last_published_cycle_row_id
    WHERE product.tenant_key = event.tenant_key
      AND product.event_row_id = event.row_id
  ) AS product_count,
  (
    SELECT count(*)::INTEGER
    FROM analytics.tp_order_fact purchase
    JOIN published_cycles purchase_cycle
      ON purchase_cycle.tenant_key = purchase.tenant_key
     AND purchase_cycle.row_id = purchase.last_published_cycle_row_id
    WHERE purchase.tenant_key = event.tenant_key
      AND purchase.event_row_id = event.row_id
  ) AS order_count,
  (
    SELECT count(*)::INTEGER
    FROM analytics.tp_ticket_fact ticket
    JOIN published_cycles ticket_cycle
      ON ticket_cycle.tenant_key = ticket.tenant_key
     AND ticket_cycle.row_id = ticket.last_published_cycle_row_id
    WHERE ticket.tenant_key = event.tenant_key
      AND ticket.event_row_id = event.row_id
  ) AS ticket_count,
  (
    SELECT count(*)::INTEGER
    FROM analytics.tp_cancellation_fact cancellation
    JOIN published_cycles cancellation_cycle
      ON cancellation_cycle.tenant_key = cancellation.tenant_key
     AND cancellation_cycle.row_id = cancellation.last_published_cycle_row_id
    WHERE cancellation.tenant_key = event.tenant_key
      AND cancellation.event_row_id = event.row_id
  ) AS cancellation_count,
  (
    SELECT visitor.total_count
    FROM analytics.tp_visitor_snapshot visitor
    JOIN published_cycles visitor_cycle
      ON visitor_cycle.tenant_key = visitor.tenant_key
     AND visitor_cycle.row_id = visitor.last_published_cycle_row_id
    WHERE visitor.tenant_key = event.tenant_key
      AND visitor.event_row_id = event.row_id
    ORDER BY visitor.observed_at DESC
    LIMIT 1
  ) AS visitor_total,
  event.observed_at,
  'complete'::TEXT AS scope_status
FROM analytics.tp_event_dim event
JOIN published_cycles event_cycle
  ON event_cycle.tenant_key = event.tenant_key
 AND event_cycle.row_id = event.last_published_cycle_row_id
WHERE event.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW analytics.v_ticketpay_event_product_activity
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
)
SELECT
  product.row_id AS product_row_id,
  product.tenant_key,
  product.event_row_id,
  product.shop_row_id,
  product.source_id AS product_source_id,
  COALESCE(NULLIF(product.name_de, ''), NULLIF(product.name_en, ''), 'TicketPAY product ' || product.source_id) AS product_name,
  product.product_type,
  product.status AS product_status,
  product.list_amount_cents,
  product.pos_amount_cents,
  product.sales_start_at,
  product.sales_end_at,
  product.valid_from_at,
  product.valid_until_at,
  product.observed_at
FROM analytics.tp_product_dim product
JOIN published_cycles product_cycle
  ON product_cycle.tenant_key = product.tenant_key
 AND product_cycle.row_id = product.last_published_cycle_row_id
WHERE product.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW analytics.v_ticketpay_event_activity_day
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
  (COALESCE(purchase.source_created_at, purchase.source_updated_at, purchase.observed_at) AT TIME ZONE 'UTC')::DATE AS activity_day,
  purchase.status AS order_status,
  purchase.channel,
  count(*)::INTEGER AS order_count,
  count(*) FILTER (WHERE purchase.paid IS TRUE)::INTEGER AS paid_order_count,
  sum(purchase.amount_cents) AS source_amount_cents
FROM analytics.tp_order_fact purchase
JOIN published_cycles purchase_cycle
  ON purchase_cycle.tenant_key = purchase.tenant_key
 AND purchase_cycle.row_id = purchase.last_published_cycle_row_id
WHERE purchase.tenant_key = current_setting('app.tenant_key', true)
GROUP BY purchase.tenant_key, purchase.event_row_id, activity_day, purchase.status, purchase.channel;

CREATE VIEW analytics.v_ticketpay_campaign_latest
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
), ranked_snapshots AS (
  SELECT
    campaign.tenant_key,
    campaign.row_id AS campaign_row_id,
    campaign.event_row_id,
    campaign.name AS campaign_name,
    snapshot.clicks,
    snapshot.sales,
    snapshot.conversion_rate,
    snapshot.average_cart_cents,
    snapshot.currency_code,
    snapshot.observed_at,
    row_number() OVER (PARTITION BY campaign.tenant_key, campaign.row_id ORDER BY snapshot.observed_at DESC) AS snapshot_rank
  FROM analytics.tp_campaign_dim campaign
  JOIN published_cycles campaign_cycle
    ON campaign_cycle.tenant_key = campaign.tenant_key
   AND campaign_cycle.row_id = campaign.last_published_cycle_row_id
  JOIN analytics.tp_campaign_metric_snapshot snapshot
    ON snapshot.tenant_key = campaign.tenant_key
   AND snapshot.campaign_row_id = campaign.row_id
  JOIN published_cycles snapshot_cycle
    ON snapshot_cycle.tenant_key = snapshot.tenant_key
   AND snapshot_cycle.row_id = snapshot.last_published_cycle_row_id
  WHERE campaign.tenant_key = current_setting('app.tenant_key', true)
)
SELECT
  tenant_key,
  campaign_row_id,
  event_row_id,
  campaign_name,
  clicks,
  sales,
  conversion_rate,
  average_cart_cents,
  currency_code,
  observed_at
FROM ranked_snapshots
WHERE snapshot_rank = 1;

CREATE VIEW analytics.v_ticketpay_voucher_latest
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
), ranked_snapshots AS (
  SELECT
    voucher.tenant_key,
    voucher.event_row_id,
    voucher.shop_row_id,
    voucher.voucher_status,
    voucher.validity_day,
    voucher.voucher_count,
    voucher.balance_cents,
    voucher.refunded_cents,
    voucher.currency_code,
    voucher.observed_at,
    row_number() OVER (
      PARTITION BY voucher.tenant_key, voucher.event_row_id, voucher.shop_row_id, voucher.voucher_status, voucher.validity_day
      ORDER BY voucher.observed_at DESC
    ) AS snapshot_rank
  FROM analytics.tp_voucher_snapshot voucher
  JOIN published_cycles voucher_cycle
    ON voucher_cycle.tenant_key = voucher.tenant_key
   AND voucher_cycle.row_id = voucher.last_published_cycle_row_id
  WHERE voucher.tenant_key = current_setting('app.tenant_key', true)
)
SELECT
  tenant_key,
  event_row_id,
  shop_row_id,
  voucher_status,
  validity_day,
  voucher_count,
  balance_cents,
  refunded_cents,
  currency_code,
  observed_at
FROM ranked_snapshots
WHERE snapshot_rank = 1;

CREATE VIEW analytics.v_ticketpay_sync_health
WITH (security_barrier = true)
AS
WITH latest_cycle AS (
  SELECT DISTINCT ON (cycle.tenant_key)
    cycle.tenant_key,
    cycle.source_system,
    cycle.row_id,
    cycle.status,
    cycle.started_at,
    cycle.finished_at,
    cycle.published_at,
    cycle.error_code
  FROM analytics.tp_sync_cycle cycle
  WHERE cycle.tenant_key = current_setting('app.tenant_key', true)
  ORDER BY cycle.tenant_key, cycle.started_at DESC
)
SELECT
  tenant_key,
  source_system,
  CASE
    WHEN status = 'published' THEN 'healthy'
    WHEN status = 'failed' THEN 'failed'
    ELSE 'degraded'
  END AS status,
  CASE
    WHEN status = 'cap_suspected' THEN 'cap_suspected'
    WHEN status IN ('partial', 'failed') THEN 'partial'
    ELSE 'complete'
  END AS scope_status,
  COALESCE(finished_at, started_at) AS observed_at,
  published_at AS last_published_at,
  CASE WHEN status = 'running' THEN row_id ELSE NULL END AS active_cycle_id,
  error_code AS last_error_code
FROM latest_cycle;

CREATE VIEW analytics.v_ticketpay_finance_report
WITH (security_barrier = true)
AS
WITH ranked_reconciliations AS (
  SELECT
    reconciliation.*,
    row_number() OVER (
      PARTITION BY reconciliation.tenant_key, reconciliation.event_row_id, reconciliation.currency_code, reconciliation.period_start, reconciliation.period_end
      ORDER BY reconciliation.revision DESC, reconciliation.recorded_at DESC
    ) AS revision_rank
  FROM analytics.finance_reconciliation reconciliation
  WHERE reconciliation.tenant_key = current_setting('app.tenant_key', true)
)
SELECT
  reconciliation.row_id AS reconciliation_id,
  reconciliation.tenant_key,
  reconciliation.event_row_id,
  COALESCE(NULLIF(event.name_de, ''), NULLIF(event.name_en, ''), 'Unlinked TicketPAY event') AS event_name,
  reconciliation.currency_code,
  reconciliation.period_start,
  reconciliation.period_end,
  reconciliation.source_amount_cents,
  reconciliation.reconciled_amount_cents,
  CASE
    WHEN reconciliation.source_amount_cents IS NULL OR reconciliation.reconciled_amount_cents IS NULL THEN NULL
    ELSE reconciliation.reconciled_amount_cents - reconciliation.source_amount_cents
  END AS variance_cents,
  reconciliation.status,
  reconciliation.revision,
  reconciliation.approval_status,
  reconciliation.approved_at,
  reconciliation.evidence_reference,
  reconciliation.recorded_at
FROM ranked_reconciliations reconciliation
LEFT JOIN analytics.tp_event_dim event
  ON event.tenant_key = reconciliation.tenant_key
 AND event.row_id = reconciliation.event_row_id
WHERE reconciliation.revision_rank = 1;

GRANT USAGE ON SCHEMA analytics TO analytics_writer, analytics_reader, analytics_admin_api;
GRANT USAGE ON SCHEMA security TO analytics_admin_api, analytics_live_proxy;

GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA analytics TO analytics_writer;
GRANT SELECT, INSERT, UPDATE ON analytics.finance_reconciliation TO analytics_admin_api;
GRANT SELECT ON analytics.v_ticketpay_event_overview,
  analytics.v_ticketpay_event_product_activity,
  analytics.v_ticketpay_event_activity_day,
  analytics.v_ticketpay_campaign_latest,
  analytics.v_ticketpay_voucher_latest,
  analytics.v_ticketpay_sync_health,
  analytics.v_ticketpay_finance_report
TO analytics_reader, analytics_admin_api;

GRANT SELECT, INSERT, UPDATE ON security.account,
  security.password_credential,
  security.session
TO analytics_admin_api;
GRANT INSERT ON security.auth_audit, security.live_access_audit TO analytics_admin_api;
GRANT SELECT ON security.secure_source_locator TO analytics_live_proxy;
GRANT INSERT ON security.live_access_audit TO analytics_live_proxy;

ALTER DEFAULT PRIVILEGES IN SCHEMA analytics
  GRANT SELECT, INSERT, UPDATE ON TABLES TO analytics_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA security
  GRANT SELECT, INSERT, UPDATE ON TABLES TO analytics_admin_api;

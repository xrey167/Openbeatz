-- Range-safe TicketPAY provider observations for finance reconciliation.
--
-- The provider view remains daily to preserve its source evidence grain. This
-- tenant-scoped function is the only write-path source for a reconciliation
-- period, so a monthly/manual reconciliation receives the sum of every
-- published daily observation inside its inclusive date range. Transaction
-- ownership belongs to Drizzle or the Compose migration runner.

CREATE OR REPLACE FUNCTION analytics.ticketpay_provider_observed_amount(
  p_event_row_id UUID,
  p_currency_code TEXT,
  p_period_start DATE,
  p_period_end DATE
)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT SUM(provider.source_amount_cents)::BIGINT
  FROM analytics.v_ticketpay_finance_provider_observed provider
  WHERE provider.event_row_id = p_event_row_id
    AND provider.currency_code = p_currency_code
    AND provider.period_start >= p_period_start
    AND provider.period_end <= p_period_end;
$$;

REVOKE ALL ON FUNCTION analytics.ticketpay_provider_observed_amount(UUID, TEXT, DATE, DATE)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION analytics.ticketpay_provider_observed_amount(UUID, TEXT, DATE, DATE)
  TO analytics_admin_api;

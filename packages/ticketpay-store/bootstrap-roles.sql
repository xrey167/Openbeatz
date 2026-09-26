-- Run after all TicketPAY Store migrations as a PostgreSQL administrator with
-- CREATEROLE. The application connects through a controlled server process;
-- no browser or untrusted user receives database credentials.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ticketpay_store_writer') THEN
    CREATE ROLE ticketpay_store_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ticketpay_store_reader') THEN
    CREATE ROLE ticketpay_store_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END;
$$;

REVOKE ALL ON SCHEMA ticketpay FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_history FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA ticketpay_sync FROM PUBLIC;

GRANT USAGE ON SCHEMA ticketpay, ticketpay_history, ticketpay_ledger, ticketpay_analytics, ticketpay_sync
  TO ticketpay_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ticketpay TO ticketpay_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ticketpay_history TO ticketpay_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ticketpay_sync TO ticketpay_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ticketpay_analytics TO ticketpay_store_writer;
GRANT SELECT, INSERT ON ticketpay_ledger.tp_posting_group, ticketpay_ledger.tp_posting_line
  TO ticketpay_store_writer;
GRANT USAGE, SELECT ON SEQUENCE ticketpay_ledger.tp_posting_line_entry_no_seq
  TO ticketpay_store_writer;

GRANT USAGE ON SCHEMA ticketpay_analytics TO ticketpay_store_reader;
GRANT SELECT ON ticketpay_analytics.v_ticketpay_event_overview,
  ticketpay_analytics.v_ticketpay_finance_daily,
  ticketpay_analytics.v_ticketpay_finance_report,
  ticketpay_analytics.v_ticketpay_ticket_lifecycle_day
  TO ticketpay_store_reader;

-- The migration owner must execute these defaults. They apply only to future
-- tables/sequences created by this owner in the independent Store schemas.
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay
  GRANT SELECT, INSERT, UPDATE ON TABLES TO ticketpay_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay_history
  GRANT SELECT, INSERT, UPDATE ON TABLES TO ticketpay_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay_sync
  GRANT SELECT, INSERT, UPDATE ON TABLES TO ticketpay_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay_analytics
  GRANT SELECT, INSERT, UPDATE ON TABLES TO ticketpay_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay_ledger
  GRANT SELECT, INSERT ON TABLES TO ticketpay_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA ticketpay_ledger
  GRANT USAGE, SELECT ON SEQUENCES TO ticketpay_store_writer;

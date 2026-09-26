-- Run after all GET Store migrations as a PostgreSQL administrator with
-- CREATEROLE. Application database roles are server-side only.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'get_store_writer') THEN
    CREATE ROLE get_store_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'get_store_reader') THEN
    CREATE ROLE get_store_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END;
$$;

REVOKE ALL ON SCHEMA get FROM PUBLIC;
REVOKE ALL ON SCHEMA get_history FROM PUBLIC;
REVOKE ALL ON SCHEMA get_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA get_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA get_sync FROM PUBLIC;

GRANT USAGE ON SCHEMA get, get_history, get_ledger, get_analytics, get_sync
  TO get_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA get TO get_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA get_history TO get_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA get_sync TO get_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA get_analytics TO get_store_writer;
GRANT SELECT, INSERT ON get_ledger.get_posting_group, get_ledger.get_posting_line
  TO get_store_writer;
GRANT USAGE, SELECT ON SEQUENCE get_ledger.get_posting_line_entry_no_seq
  TO get_store_writer;

GRANT USAGE ON SCHEMA get_analytics TO get_store_reader;
GRANT SELECT ON get_analytics.v_get_project_overview,
  get_analytics.v_get_finance_daily,
  get_analytics.v_get_ticket_lifecycle_day,
  get_analytics.v_get_workforce_day,
  get_analytics.v_get_sync_health
  TO get_store_reader;

ALTER DEFAULT PRIVILEGES IN SCHEMA get
  GRANT SELECT, INSERT, UPDATE ON TABLES TO get_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA get_history
  GRANT SELECT, INSERT, UPDATE ON TABLES TO get_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA get_sync
  GRANT SELECT, INSERT, UPDATE ON TABLES TO get_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA get_analytics
  GRANT SELECT, INSERT, UPDATE ON TABLES TO get_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA get_ledger
  GRANT SELECT, INSERT ON TABLES TO get_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA get_ledger
  GRANT USAGE, SELECT ON SEQUENCES TO get_store_writer;

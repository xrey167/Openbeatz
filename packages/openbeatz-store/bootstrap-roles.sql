-- Run after all OpenBeatz Store migrations as a PostgreSQL administrator with
-- CREATEROLE. Roles are for server processes; never hand them to a browser.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_store_writer') THEN
    CREATE ROLE openbeatz_store_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_store_reader') THEN
    CREATE ROLE openbeatz_store_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END;
$$;

REVOKE ALL ON SCHEMA openbeatz FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_link FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_ledger FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_analytics FROM PUBLIC;
REVOKE ALL ON SCHEMA openbeatz_sync FROM PUBLIC;

GRANT USAGE ON SCHEMA openbeatz, openbeatz_link, openbeatz_ledger, openbeatz_analytics, openbeatz_sync
  TO openbeatz_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA openbeatz TO openbeatz_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA openbeatz_link TO openbeatz_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA openbeatz_sync TO openbeatz_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA openbeatz_analytics TO openbeatz_store_writer;
GRANT SELECT, INSERT ON openbeatz_ledger.ob_posting_group, openbeatz_ledger.ob_posting_line
  TO openbeatz_store_writer;
GRANT USAGE, SELECT ON SEQUENCE openbeatz.ob_customer_no_seq, openbeatz.ob_item_no_seq, openbeatz.ob_event_no_seq,
  openbeatz_ledger.ob_posting_line_entry_no_seq
  TO openbeatz_store_writer;

GRANT USAGE ON SCHEMA openbeatz_analytics TO openbeatz_store_reader;
GRANT SELECT ON openbeatz_analytics.v_openbeatz_customer_overview,
  openbeatz_analytics.v_openbeatz_item_activity,
  openbeatz_analytics.v_openbeatz_event_overview,
  openbeatz_analytics.v_openbeatz_finance_report,
  openbeatz_analytics.v_openbeatz_movement_day,
  openbeatz_analytics.v_openbeatz_sync_health
  TO openbeatz_store_reader;

-- Identity resolution (migration 0006): only the writer (matcher) reaches the
-- restricted schema; readers see nothing but the identity views below.
REVOKE ALL ON SCHEMA openbeatz_identity FROM PUBLIC;
GRANT USAGE ON SCHEMA openbeatz_identity TO openbeatz_store_writer;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA openbeatz_identity TO openbeatz_store_writer;
GRANT DELETE ON openbeatz_identity.ob_identity_key_stat TO openbeatz_store_writer;
-- GDPR erasure is the only way to remove identity keys (SECURITY DEFINER, tenant-scoped).
GRANT EXECUTE ON FUNCTION openbeatz_identity.erase_observation(UUID),
  openbeatz_identity.erase_customer(UUID)
  TO openbeatz_store_writer;
GRANT SELECT ON openbeatz_analytics.v_openbeatz_customer_resolved,
  openbeatz_analytics.v_openbeatz_identity_review_queue,
  openbeatz_analytics.v_openbeatz_customer_identity,
  openbeatz_analytics.v_openbeatz_customer_journey,
  openbeatz_analytics.v_openbeatz_identity_quality
  TO openbeatz_store_reader;

ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz
  GRANT SELECT, INSERT, UPDATE ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_identity
  GRANT SELECT, INSERT, UPDATE ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_link
  GRANT SELECT, INSERT, UPDATE ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_sync
  GRANT SELECT, INSERT, UPDATE ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_analytics
  GRANT SELECT, INSERT, UPDATE ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_ledger
  GRANT SELECT, INSERT ON TABLES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz
  GRANT USAGE, SELECT ON SEQUENCES TO openbeatz_store_writer;
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_ledger
  GRANT USAGE, SELECT ON SEQUENCES TO openbeatz_store_writer;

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
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_analytics_job') THEN
    CREATE ROLE openbeatz_analytics_job NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_analytics_reader') THEN
    CREATE ROLE openbeatz_analytics_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_report_reader') THEN
    CREATE ROLE openbeatz_report_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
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

-- Event master (migration 0007) and item catalog (migration 0008). Tables in
-- openbeatz, openbeatz_link and openbeatz_analytics are covered by the grants
-- above; the posting groups and matrices live in the append-only ledger schema
-- but are maintained (released) master data.
GRANT SELECT, INSERT, UPDATE ON openbeatz_ledger.ob_product_posting_group,
  openbeatz_ledger.ob_vat_product_posting_group,
  openbeatz_ledger.ob_business_posting_group,
  openbeatz_ledger.ob_vat_business_posting_group,
  openbeatz_ledger.ob_general_posting_setup,
  openbeatz_ledger.ob_vat_posting_setup
  TO openbeatz_store_writer;
GRANT USAGE, SELECT ON SEQUENCE openbeatz_link.ob_item_mapping_review_no_seq TO openbeatz_store_writer;
-- Assignment rows without a lifecycle of their own may be removed and re-written.
GRANT DELETE ON openbeatz.ob_item_variant_attribute,
  openbeatz.ob_item_package_component,
  openbeatz_link.ob_item_name_synonym
  TO openbeatz_store_writer;
GRANT SELECT ON openbeatz_analytics.v_openbeatz_event_reference,
  openbeatz_analytics.v_openbeatz_event_day,
  openbeatz_analytics.v_openbeatz_item_category_tree,
  openbeatz_analytics.v_openbeatz_item_catalog,
  openbeatz_analytics.v_openbeatz_item_variant,
  openbeatz_analytics.v_openbeatz_item_sales_price,
  openbeatz_analytics.v_openbeatz_item_mapping_review,
  openbeatz_analytics.v_openbeatz_posting_setup
  TO openbeatz_store_reader;

-- Multi-hop links (migration 0009): chip sessions (50111) are written by the
-- projector (covered by the openbeatz grants above); readers see the view only.
GRANT SELECT ON openbeatz_analytics.v_openbeatz_chip_session TO openbeatz_store_reader;

-- Analytics foundation (migration 0010). Facts, run state, publication pointers and
-- quality results are written only by the analytics job role; the store writer keeps
-- read access and maintains the master data (versions, definitions, dimensions).
REVOKE INSERT, UPDATE ON openbeatz_analytics.ob_fact_sales_order,
  openbeatz_analytics.ob_fact_ticket_line,
  openbeatz_analytics.ob_fact_fee_line,
  openbeatz_analytics.ob_fact_payment,
  openbeatz_analytics.ob_fact_pos_line,
  openbeatz_analytics.ob_fact_credit_movement,
  openbeatz_analytics.ob_fact_checkin_event,
  openbeatz_analytics.ob_fact_admission,
  openbeatz_analytics.ob_fact_chip_session,
  openbeatz_analytics.ob_calc_partition_current,
  openbeatz_analytics.ob_edition_data_coverage,
  openbeatz_analytics.ob_quality_check_result,
  openbeatz_analytics.ob_source_control_total,
  openbeatz_sync.ob_calc_run,
  openbeatz_sync.ob_calc_run_partition
  FROM openbeatz_store_writer;
GRANT EXECUTE ON FUNCTION openbeatz_analytics.seed_analytics_foundation(TEXT)
  TO openbeatz_store_writer;

GRANT USAGE ON SCHEMA openbeatz, openbeatz_link, openbeatz_sync, openbeatz_analytics
  TO openbeatz_analytics_job;
GRANT SELECT ON ALL TABLES IN SCHEMA openbeatz TO openbeatz_analytics_job;
GRANT SELECT ON ALL TABLES IN SCHEMA openbeatz_link TO openbeatz_analytics_job;
GRANT SELECT ON ALL TABLES IN SCHEMA openbeatz_sync TO openbeatz_analytics_job;
GRANT SELECT ON ALL TABLES IN SCHEMA openbeatz_analytics TO openbeatz_analytics_job;
GRANT INSERT ON openbeatz_analytics.ob_fact_sales_order,
  openbeatz_analytics.ob_fact_ticket_line,
  openbeatz_analytics.ob_fact_fee_line,
  openbeatz_analytics.ob_fact_payment,
  openbeatz_analytics.ob_fact_pos_line,
  openbeatz_analytics.ob_fact_credit_movement,
  openbeatz_analytics.ob_fact_checkin_event,
  openbeatz_analytics.ob_fact_admission,
  openbeatz_analytics.ob_fact_chip_session,
  openbeatz_analytics.ob_edition_data_coverage,
  openbeatz_analytics.ob_quality_check_result,
  openbeatz_analytics.ob_source_control_total,
  openbeatz_sync.ob_calc_run,
  openbeatz_sync.ob_calc_run_partition
  TO openbeatz_analytics_job;
GRANT UPDATE ON openbeatz_analytics.ob_edition_data_coverage,
  openbeatz_sync.ob_calc_run,
  openbeatz_sync.ob_calc_run_partition
  TO openbeatz_analytics_job;
-- Publication and purge are the only paths that touch the pointer table and delete facts.
GRANT EXECUTE ON FUNCTION openbeatz_analytics.publish_calc_run(UUID, BIGINT),
  openbeatz_analytics.purge_calc_run(UUID)
  TO openbeatz_analytics_job;

GRANT USAGE ON SCHEMA openbeatz_analytics TO openbeatz_analytics_reader, openbeatz_report_reader;
GRANT SELECT ON
  openbeatz_analytics.v_fact_sales_order,
  openbeatz_analytics.v_fact_sales_order_by_version,
  openbeatz_analytics.v_fact_ticket_line,
  openbeatz_analytics.v_fact_ticket_line_by_version,
  openbeatz_analytics.v_fact_fee_line,
  openbeatz_analytics.v_fact_fee_line_by_version,
  openbeatz_analytics.v_fact_payment,
  openbeatz_analytics.v_fact_payment_by_version,
  openbeatz_analytics.v_fact_pos_line,
  openbeatz_analytics.v_fact_pos_line_by_version,
  openbeatz_analytics.v_fact_credit_movement,
  openbeatz_analytics.v_fact_credit_movement_by_version,
  openbeatz_analytics.v_fact_checkin_event,
  openbeatz_analytics.v_fact_checkin_event_by_version,
  openbeatz_analytics.v_fact_admission,
  openbeatz_analytics.v_fact_admission_by_version,
  openbeatz_analytics.v_fact_chip_session,
  openbeatz_analytics.v_fact_chip_session_by_version
  TO openbeatz_analytics_reader;
GRANT SELECT ON
  openbeatz_analytics.v_fact_sales_order,
  openbeatz_analytics.v_fact_ticket_line,
  openbeatz_analytics.v_fact_fee_line,
  openbeatz_analytics.v_fact_payment,
  openbeatz_analytics.v_fact_pos_line,
  openbeatz_analytics.v_fact_credit_movement,
  openbeatz_analytics.v_fact_checkin_event,
  openbeatz_analytics.v_fact_admission,
  openbeatz_analytics.v_fact_chip_session
  TO openbeatz_report_reader;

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
ALTER DEFAULT PRIVILEGES IN SCHEMA openbeatz_link
  GRANT USAGE, SELECT ON SEQUENCES TO openbeatz_store_writer;

-- Honest reporting metadata and owner-only staging retention.
--
-- Reader views expose only published facts, but their freshness and scope
-- state must reflect the newest account-wide cycle instead of a literal
-- "complete" label. Terminal staging rows are redacted projections, not raw
-- TicketPAY payloads; they can be retained and purged only through the
-- audited owner routine below. Transaction ownership belongs to Drizzle or
-- the Compose migration runner.

CREATE OR REPLACE VIEW analytics.v_ticketpay_event_overview
WITH (security_barrier = true)
AS
WITH published_cycles AS (
  SELECT row_id, tenant_key, published_at
  FROM analytics.tp_sync_cycle
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status = 'published'
), latest_scope_cycle AS (
  SELECT DISTINCT ON (cycle.tenant_key)
    cycle.tenant_key,
    cycle.status,
    cycle.expected_event_count,
    cycle.discovered_event_count
  FROM analytics.tp_sync_cycle cycle
  WHERE cycle.tenant_key = current_setting('app.tenant_key', true)
    AND cycle.source_system = 'ticketpay'
  ORDER BY cycle.tenant_key, cycle.started_at DESC, cycle.fence DESC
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
  CASE
    WHEN latest_scope_cycle.status = 'cap_suspected' THEN 'cap_suspected'::TEXT
    WHEN latest_scope_cycle.status = 'published'
      AND (
        latest_scope_cycle.expected_event_count IS NULL
        OR latest_scope_cycle.discovered_event_count IS NULL
        OR latest_scope_cycle.expected_event_count = latest_scope_cycle.discovered_event_count
      ) THEN 'complete'::TEXT
    ELSE 'partial'::TEXT
  END AS scope_status,
  CASE WHEN shop_cycle.row_id IS NULL THEN NULL ELSE shop.display_name END AS shop_display_name,
  (
    SELECT count(*) FILTER (WHERE ticket.checked_in_at IS NOT NULL)::INTEGER
    FROM analytics.tp_ticket_fact ticket
    JOIN published_cycles ticket_cycle
      ON ticket_cycle.tenant_key = ticket.tenant_key
     AND ticket_cycle.row_id = ticket.last_published_cycle_row_id
    WHERE ticket.tenant_key = event.tenant_key
      AND ticket.event_row_id = event.row_id
  ) AS checked_in_ticket_count,
  event_cycle.published_at AS data_freshness_at,
  latest_scope_cycle.status AS latest_cycle_status
FROM analytics.tp_event_dim event
JOIN published_cycles event_cycle
  ON event_cycle.tenant_key = event.tenant_key
 AND event_cycle.row_id = event.last_published_cycle_row_id
LEFT JOIN analytics.tp_shop_dim shop
  ON shop.tenant_key = event.tenant_key
 AND shop.row_id = event.shop_row_id
LEFT JOIN published_cycles shop_cycle
  ON shop_cycle.tenant_key = shop.tenant_key
 AND shop_cycle.row_id = shop.last_published_cycle_row_id
LEFT JOIN latest_scope_cycle
  ON latest_scope_cycle.tenant_key = event.tenant_key
WHERE event.tenant_key = current_setting('app.tenant_key', true);

CREATE OR REPLACE VIEW analytics.v_ticketpay_sync_health
WITH (security_barrier = true)
AS
WITH latest_cycle AS (
  SELECT DISTINCT ON (cycle.tenant_key)
    cycle.tenant_key,
    cycle.source_system,
    cycle.row_id,
    cycle.status,
    cycle.expected_event_count,
    cycle.discovered_event_count,
    cycle.started_at,
    cycle.finished_at,
    cycle.published_at,
    cycle.error_code
  FROM analytics.tp_sync_cycle cycle
  WHERE cycle.tenant_key = current_setting('app.tenant_key', true)
    AND cycle.source_system = 'ticketpay'
  ORDER BY cycle.tenant_key, cycle.started_at DESC, cycle.fence DESC
), latest_published_cycle AS (
  SELECT DISTINCT ON (cycle.tenant_key)
    cycle.tenant_key,
    cycle.published_at
  FROM analytics.tp_sync_cycle cycle
  WHERE cycle.tenant_key = current_setting('app.tenant_key', true)
    AND cycle.source_system = 'ticketpay'
    AND cycle.status = 'published'
  ORDER BY cycle.tenant_key, cycle.published_at DESC, cycle.fence DESC
)
SELECT
  latest_cycle.tenant_key,
  latest_cycle.source_system,
  CASE
    WHEN latest_cycle.status = 'published'
      AND (
        latest_cycle.expected_event_count IS NULL
        OR latest_cycle.discovered_event_count IS NULL
        OR latest_cycle.expected_event_count = latest_cycle.discovered_event_count
      ) THEN 'healthy'::TEXT
    WHEN latest_cycle.status = 'failed' THEN 'failed'::TEXT
    ELSE 'degraded'::TEXT
  END AS status,
  CASE
    WHEN latest_cycle.status = 'cap_suspected' THEN 'cap_suspected'::TEXT
    WHEN latest_cycle.status = 'published'
      AND (
        latest_cycle.expected_event_count IS NULL
        OR latest_cycle.discovered_event_count IS NULL
        OR latest_cycle.expected_event_count = latest_cycle.discovered_event_count
      ) THEN 'complete'::TEXT
    ELSE 'partial'::TEXT
  END AS scope_status,
  COALESCE(latest_cycle.finished_at, latest_cycle.started_at) AS observed_at,
  latest_published_cycle.published_at AS last_published_at,
  CASE WHEN latest_cycle.status = 'running' THEN latest_cycle.row_id ELSE NULL END AS active_cycle_id,
  latest_cycle.error_code AS last_error_code,
  latest_cycle.status AS latest_cycle_status,
  latest_cycle.expected_event_count,
  latest_cycle.discovered_event_count
FROM latest_cycle
LEFT JOIN latest_published_cycle
  ON latest_published_cycle.tenant_key = latest_cycle.tenant_key;

-- Retention records contain only operators, ticket references and counts. They
-- deliberately never repeat staged projections, source IDs or raw payloads.
CREATE TABLE security.maintenance_audit (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key TEXT NOT NULL CHECK (length(trim(tenant_key)) BETWEEN 1 AND 128),
  operation TEXT NOT NULL CHECK (operation = 'purge_terminal_ingest_projection'),
  retention_before TIMESTAMPTZ NOT NULL,
  deleted_projection_count BIGINT NOT NULL CHECK (deleted_projection_count >= 0),
  ticket_reference TEXT NOT NULL CHECK (length(trim(ticket_reference)) BETWEEN 1 AND 500),
  script_sha256 TEXT NOT NULL CHECK (script_sha256 ~ '^[a-f0-9]{64}$'),
  invoked_by TEXT NOT NULL CHECK (length(trim(invoked_by)) BETWEEN 1 AND 128),
  routine_owner TEXT NOT NULL CHECK (length(trim(routine_owner)) BETWEEN 1 AND 128),
  executed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_key, row_id)
);

CREATE INDEX security_maintenance_audit_tenant_executed_idx
  ON security.maintenance_audit (tenant_key, executed_at DESC);
CREATE INDEX tp_ingest_projection_retention_cycle_idx
  ON analytics.tp_ingest_projection (tenant_key, sync_cycle_row_id, observed_at);
CREATE INDEX tp_sync_cycle_retention_terminal_idx
  ON analytics.tp_sync_cycle (tenant_key, status, finished_at)
  WHERE status IN ('published', 'failed', 'partial', 'cap_suspected', 'superseded');

ALTER TABLE security.maintenance_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.maintenance_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY maintenance_audit_tenant_owner
  ON security.maintenance_audit
  FOR ALL TO PUBLIC
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));

CREATE OR REPLACE FUNCTION security.reject_maintenance_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'maintenance audit rows are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER maintenance_audit_immutable
  BEFORE UPDATE OR DELETE ON security.maintenance_audit
  FOR EACH ROW
  EXECUTE FUNCTION security.reject_maintenance_audit_mutation();

-- This routine is intentionally not granted to any application role. The
-- migration owner retains its implicit owner privilege; all other callers are
-- denied through the explicit PUBLIC revoke below.
CREATE OR REPLACE FUNCTION analytics.purge_terminal_ingest_projections(
  p_tenant_key TEXT,
  p_retention_before TIMESTAMPTZ,
  p_ticket_reference TEXT,
  p_script_sha256 TEXT
)
RETURNS TABLE(audit_row_id UUID, deleted_projection_count BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_deleted_projection_count BIGINT;
  v_audit_row_id UUID;
BEGIN
  IF p_tenant_key IS NULL OR length(trim(p_tenant_key)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'A tenant key is required for retention';
  END IF;
  IF p_retention_before IS NULL OR p_retention_before >= clock_timestamp() THEN
    RAISE EXCEPTION 'Retention cutoff must be a timestamp in the past';
  END IF;
  IF p_ticket_reference IS NULL OR length(trim(p_ticket_reference)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'A ticket reference is required for retention';
  END IF;
  IF p_script_sha256 IS NULL OR p_script_sha256 !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'A lowercase SHA-256 maintenance script digest is required';
  END IF;

  -- FORCE RLS remains in effect for the function owner, so set a scoped tenant
  -- locally before touching either the staged rows or the audit table.
  PERFORM set_config('app.tenant_key', p_tenant_key, true);

  DELETE FROM analytics.tp_ingest_projection projection
  USING analytics.tp_sync_cycle cycle
  WHERE projection.tenant_key = p_tenant_key
    AND cycle.tenant_key = projection.tenant_key
    AND cycle.row_id = projection.sync_cycle_row_id
    AND cycle.status IN ('published', 'failed', 'partial', 'cap_suspected', 'superseded')
    AND cycle.finished_at < p_retention_before;
  GET DIAGNOSTICS v_deleted_projection_count = ROW_COUNT;

  INSERT INTO security.maintenance_audit (
    tenant_key,
    operation,
    retention_before,
    deleted_projection_count,
    ticket_reference,
    script_sha256,
    invoked_by,
    routine_owner
  ) VALUES (
    p_tenant_key,
    'purge_terminal_ingest_projection',
    p_retention_before,
    v_deleted_projection_count,
    trim(p_ticket_reference),
    p_script_sha256,
    session_user,
    current_user
  ) RETURNING row_id INTO v_audit_row_id;

  RETURN QUERY SELECT v_audit_row_id, v_deleted_projection_count;
END;
$$;

REVOKE ALL ON FUNCTION security.reject_maintenance_audit_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION analytics.purge_terminal_ingest_projections(TEXT, TIMESTAMPTZ, TEXT, TEXT)
  FROM PUBLIC;

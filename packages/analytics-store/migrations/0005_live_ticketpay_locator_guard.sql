-- High-risk TicketPAY live-detail support. This migration deliberately gives
-- runtime roles no direct plaintext or generic locator-table query path.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_locator_guard') THEN
    CREATE ROLE analytics_locator_guard NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA analytics, security TO analytics_locator_guard;
-- PostgreSQL requires a prospective function owner to hold CREATE on the
-- containing schema during ALTER FUNCTION ... OWNER. This is temporary: the
-- guard retains USAGE only once it owns the narrow SECURITY DEFINER functions.
GRANT CREATE ON SCHEMA security TO analytics_locator_guard;
GRANT SELECT ON analytics.tp_sync_cycle,
  analytics.tp_order_fact,
  analytics.tp_transaction_fact,
  analytics.tp_ticket_fact,
  analytics.tp_cancellation_fact,
  analytics.tp_voucher_snapshot,
  analytics.tp_donation_fact,
  analytics.tp_fee_fact
TO analytics_locator_guard;
GRANT SELECT, INSERT, UPDATE ON security.secure_source_locator TO analytics_locator_guard;

-- FORCE ROW LEVEL SECURITY applies to table owners too. The guard is allowed
-- to act only inside the tenant established by the calling process.
CREATE POLICY tenant_isolation_locator_guard ON security.secure_source_locator
  FOR ALL TO analytics_locator_guard
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));

-- The writer has no direct table grants. It can only upsert a validated
-- AES-GCM envelope, while caller membership and the transaction-local tenant
-- setting prevent a security-definer function from becoming a cross-tenant API.
CREATE FUNCTION security.upsert_ticketpay_source_locator(
  p_tenant_key TEXT,
  p_resource TEXT,
  p_subject_hmac TEXT,
  p_ciphertext BYTEA,
  p_nonce BYTEA,
  p_auth_tag BYTEA,
  p_key_version SMALLINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, security
AS $function$
BEGIN
  IF NOT pg_has_role(session_user, 'analytics_writer', 'member') THEN
    RAISE EXCEPTION 'ticketpay source locator writes require analytics_writer membership';
  END IF;
  IF current_setting('app.tenant_key', true) IS DISTINCT FROM p_tenant_key THEN
    RAISE EXCEPTION 'ticketpay source locator tenant is not established';
  END IF;
  IF p_resource NOT IN ('orders', 'transactions', 'tickets', 'cancellations', 'vouchers', 'donations', 'fees') THEN
    RAISE EXCEPTION 'ticketpay source locator resource is not allowed';
  END IF;
  IF p_subject_hmac !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'ticketpay source locator target is invalid';
  END IF;
  IF octet_length(p_ciphertext) = 0 OR octet_length(p_nonce) <> 12 OR octet_length(p_auth_tag) <> 16 OR p_key_version <= 0 THEN
    RAISE EXCEPTION 'ticketpay source locator envelope is invalid';
  END IF;

  INSERT INTO security.secure_source_locator (
    tenant_key, source_system, resource, subject_hmac, ciphertext, nonce, auth_tag, key_version
  ) VALUES (
    p_tenant_key, 'ticketpay', p_resource, p_subject_hmac, p_ciphertext, p_nonce, p_auth_tag, p_key_version
  )
  ON CONFLICT (tenant_key, source_system, resource, subject_hmac) DO UPDATE SET
    ciphertext = EXCLUDED.ciphertext,
    nonce = EXCLUDED.nonce,
    auth_tag = EXCLUDED.auth_tag,
    key_version = EXCLUDED.key_version,
    created_at = clock_timestamp(),
    expires_at = NULL;
END;
$function$;

-- Resolves an envelope only when the exact HMAC target is currently linked to
-- the requested event by a fully published analytics row. It intentionally
-- returns no raw provider identifiers and accepts no dynamic table/path input.
CREATE FUNCTION security.resolve_ticketpay_source_locator(
  p_resource TEXT,
  p_subject_hmac TEXT,
  p_event_row_id UUID
)
RETURNS TABLE (
  ciphertext BYTEA,
  nonce BYTEA,
  auth_tag BYTEA,
  key_version SMALLINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, security, analytics
AS $function$
  SELECT locator.ciphertext, locator.nonce, locator.auth_tag, locator.key_version
  FROM security.secure_source_locator AS locator
  WHERE locator.tenant_key = current_setting('app.tenant_key', true)
    AND locator.source_system = 'ticketpay'
    AND locator.resource = p_resource
    AND locator.subject_hmac = p_subject_hmac
    AND (locator.expires_at IS NULL OR locator.expires_at > clock_timestamp())
    AND (
      (p_resource = 'orders' AND EXISTS (
        SELECT 1
        FROM analytics.tp_order_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'transactions' AND EXISTS (
        SELECT 1
        FROM analytics.tp_transaction_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'tickets' AND EXISTS (
        SELECT 1
        FROM analytics.tp_ticket_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'cancellations' AND EXISTS (
        SELECT 1
        FROM analytics.tp_cancellation_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'vouchers' AND EXISTS (
        SELECT 1
        FROM analytics.tp_voucher_snapshot AS snapshot
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = snapshot.tenant_key
         AND cycle.row_id = snapshot.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE snapshot.tenant_key = locator.tenant_key
          AND snapshot.source_system = 'ticketpay'
          AND snapshot.snapshot_key = locator.subject_hmac
          AND snapshot.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'donations' AND EXISTS (
        SELECT 1
        FROM analytics.tp_donation_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
      OR (p_resource = 'fees' AND EXISTS (
        SELECT 1
        FROM analytics.tp_fee_fact AS fact
        JOIN analytics.tp_sync_cycle AS cycle
          ON cycle.tenant_key = fact.tenant_key
         AND cycle.row_id = fact.last_published_cycle_row_id
         AND cycle.status = 'published'
        WHERE fact.tenant_key = locator.tenant_key
          AND fact.source_system = 'ticketpay'
          AND fact.source_hmac = locator.subject_hmac
          AND fact.event_row_id = p_event_row_id
      ))
    )
  LIMIT 1;
$function$;

ALTER FUNCTION security.upsert_ticketpay_source_locator(TEXT, TEXT, TEXT, BYTEA, BYTEA, BYTEA, SMALLINT)
  OWNER TO analytics_locator_guard;
ALTER FUNCTION security.resolve_ticketpay_source_locator(TEXT, TEXT, UUID)
  OWNER TO analytics_locator_guard;

REVOKE CREATE ON SCHEMA security FROM analytics_locator_guard;

REVOKE ALL ON security.secure_source_locator FROM analytics_writer, analytics_admin_api, analytics_live_proxy;
REVOKE ALL ON FUNCTION security.upsert_ticketpay_source_locator(TEXT, TEXT, TEXT, BYTEA, BYTEA, BYTEA, SMALLINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION security.resolve_ticketpay_source_locator(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security.upsert_ticketpay_source_locator(TEXT, TEXT, TEXT, BYTEA, BYTEA, BYTEA, SMALLINT)
  TO analytics_writer;
GRANT EXECUTE ON FUNCTION security.resolve_ticketpay_source_locator(TEXT, TEXT, UUID)
  TO analytics_live_proxy;

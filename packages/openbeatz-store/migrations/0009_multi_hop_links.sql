CREATE TABLE "openbeatz"."ob_chip_session" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"tag_session_hmac" text NOT NULL,
	"project_source_record_row_id" uuid NOT NULL,
	"event_row_id" uuid,
	"session_kind" text NOT NULL,
	"primary_assignment_record_row_id" uuid,
	"primary_ticket_record_row_id" uuid,
	"bridged_ticket_record_row_id" uuid,
	"assignment_count" integer DEFAULT 0 NOT NULL,
	"ticket_count" integer DEFAULT 0 NOT NULL,
	"transaction_count" integer DEFAULT 0 NOT NULL,
	"first_transaction_at" timestamp with time zone,
	"last_transaction_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_chip_session_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_chip_session_tenant_project_session_unique" UNIQUE("tenant_key","project_source_record_row_id","tag_session_hmac")
);
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_chip_session" ADD CONSTRAINT "ob_chip_session_project_record_tenant_fk" FOREIGN KEY ("tenant_key","project_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_chip_session" ADD CONSTRAINT "ob_chip_session_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_chip_session" ADD CONSTRAINT "ob_chip_session_assignment_record_tenant_fk" FOREIGN KEY ("tenant_key","primary_assignment_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_chip_session" ADD CONSTRAINT "ob_chip_session_ticket_record_tenant_fk" FOREIGN KEY ("tenant_key","primary_ticket_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_chip_session" ADD CONSTRAINT "ob_chip_session_bridged_record_tenant_fk" FOREIGN KEY ("tenant_key","bridged_ticket_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_chip_session_tenant_event_idx" ON "openbeatz"."ob_chip_session" USING btree ("tenant_key","event_row_id");--> statement-breakpoint
CREATE INDEX "ob_chip_session_tenant_assignment_idx" ON "openbeatz"."ob_chip_session" USING btree ("tenant_key","primary_assignment_record_row_id");--> statement-breakpoint

-- ─── Multi-hop master links: handwritten invariants (audit B4, M1) ──────────
-- Table number: 50111 ob_chip_session. The relation kind `tag_session` leads
-- from a GET transaction to the primary tag assignment of its chip session.
-- `has_master_link` becomes a path check over a whitelist of source paths
-- (at most 4 hops, every hop active, the ticket bridge as an allowed hop);
-- bridged tickets must belong to the same canonical event.

ALTER TABLE openbeatz_link.ob_source_relation
  DROP CONSTRAINT ob_source_relation_kind_valid,
  ADD CONSTRAINT ob_source_relation_kind_valid
  CHECK (relation_kind IN ('customer', 'item', 'event', 'order', 'transaction', 'ticket', 'site', 'unit', 'tag_session'));

-- Reverse lookups (records relating to an event record, chip session joins).
CREATE INDEX ob_source_relation_tenant_to_kind_idx
  ON openbeatz_link.ob_source_relation (tenant_key, to_source_record_row_id, relation_kind);
--> statement-breakpoint

-- Same as migration 0008, plus: a tag_session relation leads from a GET
-- transaction to a GET tag assignment, nothing else.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_relation_origin()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  from_system TEXT;
  from_resource TEXT;
  to_system TEXT;
  to_resource TEXT;
BEGIN
  SELECT source_system, source_resource INTO from_system, from_resource
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.from_source_record_row_id;
  SELECT source_system, source_resource INTO to_system, to_resource
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.to_source_record_row_id;

  IF from_system IS NULL OR to_system IS NULL THEN
    RAISE EXCEPTION 'Source relation parent is not visible for tenant';
  END IF;
  IF from_system <> to_system THEN
    RAISE EXCEPTION 'A source relation may not cross source systems';
  END IF;
  IF NEW.relation_kind = 'tag_session'
     AND (from_resource <> 'get:transactions' OR to_resource <> 'get:tag_assignments') THEN
    RAISE EXCEPTION 'A tag_session relation must lead from get:transactions to get:tag_assignments';
  END IF;
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'customer'
     AND to_resource <> 'get:companies' THEN
    RAISE EXCEPTION 'Only get:companies may be a source-verified customer relation target';
  END IF;
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'item'
     AND to_resource NOT IN ('get:products', 'get:product_variants', 'ticketpay:products', 'get:position_keys') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified item relation target';
  END IF;
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'event'
     AND to_resource NOT IN ('get:projects', 'ticketpay:events') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified event relation target';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ─── 50111 OB Chip Session ───────────────────────────────────────────────────

ALTER TABLE openbeatz.ob_chip_session
  ADD CONSTRAINT ob_chip_session_hmac_valid CHECK (tag_session_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_chip_session_kind_valid CHECK (session_kind IN ('ticket', 'no_ticket', 'unassigned')),
  ADD CONSTRAINT ob_chip_session_kind_refs_valid
  CHECK (
    (session_kind = 'ticket' AND primary_assignment_record_row_id IS NOT NULL AND primary_ticket_record_row_id IS NOT NULL)
    OR (session_kind = 'no_ticket' AND primary_assignment_record_row_id IS NOT NULL AND primary_ticket_record_row_id IS NULL)
    OR (session_kind = 'unassigned' AND primary_assignment_record_row_id IS NULL AND primary_ticket_record_row_id IS NULL)
  ),
  ADD CONSTRAINT ob_chip_session_bridge_valid
  CHECK (bridged_ticket_record_row_id IS NULL OR primary_ticket_record_row_id IS NOT NULL),
  ADD CONSTRAINT ob_chip_session_counts_valid
  CHECK (assignment_count >= 0 AND ticket_count >= 0 AND transaction_count >= 0 AND ticket_count <= assignment_count),
  ADD CONSTRAINT ob_chip_session_window_valid
  CHECK (last_transaction_at IS NULL OR first_transaction_at IS NULL OR last_transaction_at >= first_transaction_at);

-- Every record named by a chip session is of its resource.
CREATE OR REPLACE FUNCTION openbeatz.validate_chip_session()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM openbeatz_link.ob_source_record
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.project_source_record_row_id
      AND source_resource = 'get:projects'
  ) THEN
    RAISE EXCEPTION 'A chip session belongs to a get:projects source record';
  END IF;
  IF NEW.primary_assignment_record_row_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM openbeatz_link.ob_source_record
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.primary_assignment_record_row_id
      AND source_resource = 'get:tag_assignments'
  ) THEN
    RAISE EXCEPTION 'The primary assignment of a chip session must be a get:tag_assignments record';
  END IF;
  IF NEW.primary_ticket_record_row_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM openbeatz_link.ob_source_record
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.primary_ticket_record_row_id
      AND source_resource = 'get:tickets'
  ) THEN
    RAISE EXCEPTION 'The primary ticket of a chip session must be a get:tickets record';
  END IF;
  IF NEW.bridged_ticket_record_row_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM openbeatz_link.ob_source_bridge
    WHERE tenant_key = NEW.tenant_key AND relation_status = 'active'
      AND from_source_record_row_id = NEW.bridged_ticket_record_row_id
      AND to_source_record_row_id = NEW.primary_ticket_record_row_id
  ) THEN
    RAISE EXCEPTION 'The bridged ticket of a chip session must be actively bridged to its primary ticket';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_chip_session_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_chip_session
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_chip_session();

ALTER TABLE openbeatz.ob_chip_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE openbeatz.ob_chip_session FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON openbeatz.ob_chip_session
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));
--> statement-breakpoint

-- ─── Whitelisted master-link paths (audit B4) ────────────────────────────────

-- One row per step. A path starts at the resource of its first step; every
-- record on the path may carry the proving master link. `hop` is a relation
-- of `relation_kind` or the ticket bridge (either direction). A NULL
-- from/to resource matches any resource, a NULL relation kind means "the
-- master kind itself" (the one-hop rule of migrations 0003 to 0008).
CREATE OR REPLACE FUNCTION openbeatz_link.master_link_path_steps()
RETURNS TABLE (
  path_code TEXT,
  step_no INTEGER,
  from_resource TEXT,
  hop TEXT,
  relation_kind TEXT,
  to_resource TEXT,
  master_kinds TEXT[]
)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT * FROM (VALUES
    -- Any record, one relation of the master kind (unchanged rule).
    ('SAME-KIND', 1, NULL::TEXT, 'relation', NULL::TEXT, NULL::TEXT, ARRAY['customer', 'item', 'event']),
    -- TicketPAY facts inherit the buyer of their order.
    ('TP-TICKET-ORDER', 1, 'ticketpay:tickets', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer']),
    ('TP-FEE-ORDER', 1, 'ticketpay:fees', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer']),
    ('TP-PAYMENT-ORDER', 1, 'ticketpay:transactions', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer']),
    -- GET positions reach their transaction and the transaction's project.
    ('GET-ITEM-EVENT', 1, 'get:transaction_items', 'relation', 'transaction', 'get:transactions', ARRAY['event']),
    ('GET-ITEM-EVENT', 2, 'get:transactions', 'relation', 'event', 'get:projects', ARRAY['event']),
    -- GET position → transaction → chip session → GET ticket → TicketPAY ticket.
    ('GET-ITEM-CHIP', 1, 'get:transaction_items', 'relation', 'transaction', 'get:transactions', ARRAY['customer']),
    ('GET-ITEM-CHIP', 2, 'get:transactions', 'relation', 'tag_session', 'get:tag_assignments', ARRAY['customer']),
    ('GET-ITEM-CHIP', 3, 'get:tag_assignments', 'relation', 'ticket', 'get:tickets', ARRAY['customer']),
    ('GET-ITEM-CHIP', 4, 'get:tickets', 'bridge', NULL, 'ticketpay:tickets', ARRAY['customer']),
    -- GET transaction → chip session → GET ticket → TicketPAY ticket → order.
    ('GET-TX-CHIP', 1, 'get:transactions', 'relation', 'tag_session', 'get:tag_assignments', ARRAY['customer']),
    ('GET-TX-CHIP', 2, 'get:tag_assignments', 'relation', 'ticket', 'get:tickets', ARRAY['customer']),
    ('GET-TX-CHIP', 3, 'get:tickets', 'bridge', NULL, 'ticketpay:tickets', ARRAY['customer']),
    ('GET-TX-CHIP', 4, 'ticketpay:tickets', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer']),
    -- GET tag assignment → GET ticket → TicketPAY ticket → order.
    ('GET-TAG-TICKET', 1, 'get:tag_assignments', 'relation', 'ticket', 'get:tickets', ARRAY['customer']),
    ('GET-TAG-TICKET', 2, 'get:tickets', 'bridge', NULL, 'ticketpay:tickets', ARRAY['customer']),
    ('GET-TAG-TICKET', 3, 'ticketpay:tickets', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer']),
    -- GET ticket → TicketPAY ticket → order.
    ('GET-TICKET-ORDER', 1, 'get:tickets', 'bridge', NULL, 'ticketpay:tickets', ARRAY['customer']),
    ('GET-TICKET-ORDER', 2, 'ticketpay:tickets', 'relation', 'order', 'ticketpay:shop_orders', ARRAY['customer'])
  ) AS steps(path_code, step_no, from_resource, hop, relation_kind, to_resource, master_kinds);
$$;

-- Method strictness per tier, over every hop of a path and the proving link:
-- source_verified needs only source-verified hops and link; manual_verified
-- needs source- or manually verified hops and link with at least one manual
-- element; rule_verified accepts any verified link (source, manual, rule)
-- over source- or manually verified hops. Relations and bridges are never
-- rule verified themselves.
CREATE OR REPLACE FUNCTION openbeatz_link.link_path_tier_ok(
  p_resolution TEXT,
  p_hop_methods TEXT[],
  p_link_method TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_resolution
    WHEN 'source_verified' THEN
      p_link_method = 'source_verified' AND 'source_verified' = ALL (p_hop_methods)
    WHEN 'manual_verified' THEN
      p_link_method IN ('source_verified', 'manual_verified')
      AND p_hop_methods <@ ARRAY['source_verified', 'manual_verified']::TEXT[]
      AND (p_link_method = 'manual_verified' OR 'manual_verified' = ANY (p_hop_methods))
    WHEN 'rule_verified' THEN
      p_link_method IN ('source_verified', 'manual_verified', 'rule_verified')
      AND p_hop_methods <@ ARRAY['source_verified', 'manual_verified']::TEXT[]
    ELSE FALSE
  END;
$$;

-- True when a source record reaches the canonical master through a direct
-- active link or along a whitelisted path of at most four active hops
-- (relations of the listed kinds, the ticket bridge in either direction),
-- ending at any record of the path that carries an active link of the master.
-- When a variant is given, the proving item link must name it.
CREATE OR REPLACE FUNCTION openbeatz_link.has_master_link(
  p_tenant TEXT,
  p_record UUID,
  p_resolution TEXT,
  p_kind TEXT,
  p_master UUID,
  p_variant UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  link_table TEXT;
  master_column TEXT;
  variant_condition TEXT := '';
  found BOOLEAN;
BEGIN
  CASE p_kind
    WHEN 'customer' THEN link_table := 'ob_customer_source_link'; master_column := 'customer_row_id';
    WHEN 'item' THEN
      link_table := 'ob_item_source_link'; master_column := 'item_row_id';
      variant_condition := ' AND ($6::uuid IS NULL OR link.item_variant_row_id = $6)';
    WHEN 'event' THEN link_table := 'ob_event_source_link'; master_column := 'event_row_id';
    ELSE RAISE EXCEPTION 'Unknown master kind %', p_kind;
  END CASE;
  IF p_resolution NOT IN ('source_verified', 'manual_verified', 'rule_verified') THEN
    RETURN FALSE;
  END IF;

  EXECUTE format(
    'WITH RECURSIVE walk (record_row_id, resource, path_code, step_no, hop_methods) AS (
       SELECT record.row_id, record.source_resource, NULL::TEXT, 0, ARRAY[]::TEXT[]
       FROM openbeatz_link.ob_source_record AS record
       WHERE record.tenant_key = $1 AND record.row_id = $2
       UNION ALL
       SELECT target.row_id, target.source_resource, step.path_code, step.step_no,
         walk.hop_methods || edge.method
       FROM walk
       JOIN openbeatz_link.master_link_path_steps() AS step
         ON step.step_no = walk.step_no + 1
        AND (walk.path_code IS NULL OR step.path_code = walk.path_code)
        AND (step.from_resource IS NULL OR step.from_resource = walk.resource)
        AND $4 = ANY (step.master_kinds)
       CROSS JOIN LATERAL (
         SELECT relation.to_source_record_row_id AS next_row_id, relation.relation_method AS method
         FROM openbeatz_link.ob_source_relation AS relation
         WHERE step.hop = ''relation''
           AND relation.tenant_key = $1
           AND relation.from_source_record_row_id = walk.record_row_id
           AND relation.relation_kind = COALESCE(step.relation_kind, $4)
           AND relation.relation_status = ''active''
         UNION ALL
         SELECT bridge.to_source_record_row_id, bridge.relation_method
         FROM openbeatz_link.ob_source_bridge AS bridge
         WHERE step.hop = ''bridge''
           AND bridge.tenant_key = $1
           AND bridge.from_source_record_row_id = walk.record_row_id
           AND bridge.relation_status = ''active''
         UNION ALL
         SELECT bridge.from_source_record_row_id, bridge.relation_method
         FROM openbeatz_link.ob_source_bridge AS bridge
         WHERE step.hop = ''bridge''
           AND bridge.tenant_key = $1
           AND bridge.to_source_record_row_id = walk.record_row_id
           AND bridge.relation_status = ''active''
       ) AS edge
       JOIN openbeatz_link.ob_source_record AS target
         ON target.tenant_key = $1 AND target.row_id = edge.next_row_id
        AND (step.to_resource IS NULL OR target.source_resource = step.to_resource)
       WHERE walk.step_no < 4
     )
     SELECT EXISTS (
       SELECT 1
       FROM walk
       JOIN openbeatz_link.%1$I AS link
         ON link.tenant_key = $1
        AND link.source_record_row_id = walk.record_row_id
        AND link.%2$I = $5
        AND link.link_status = ''active''%3$s
       WHERE openbeatz_link.link_path_tier_ok($3, walk.hop_methods, link.link_method)
     )',
    link_table,
    master_column,
    variant_condition
  )
  INTO found
  USING p_tenant, p_record, p_resolution, p_kind, p_master, p_variant;
  RETURN found;
END;
$$;
--> statement-breakpoint

-- ─── Bridged tickets belong to the same event (audit M1) ─────────────────────

-- Canonical events of a record: its own active event link or the link of an
-- active event relation target.
CREATE OR REPLACE FUNCTION openbeatz_link.record_event_ids(p_tenant TEXT, p_record UUID)
RETURNS UUID[]
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(array_agg(DISTINCT events.event_row_id), ARRAY[]::UUID[])
  FROM (
    SELECT link.event_row_id
    FROM openbeatz_link.ob_event_source_link AS link
    WHERE link.tenant_key = p_tenant AND link.source_record_row_id = p_record
      AND link.link_status = 'active'
    UNION ALL
    SELECT link.event_row_id
    FROM openbeatz_link.ob_source_relation AS relation
    JOIN openbeatz_link.ob_event_source_link AS link
      ON link.tenant_key = relation.tenant_key
     AND link.source_record_row_id = relation.to_source_record_row_id
     AND link.link_status = 'active'
    WHERE relation.tenant_key = p_tenant AND relation.from_source_record_row_id = p_record
      AND relation.relation_kind = 'event' AND relation.relation_status = 'active'
  ) AS events;
$$;

-- Raises when an active bridge of one of the records joins two tickets whose
-- known canonical events differ. A side without a known event is not checked.
CREATE OR REPLACE FUNCTION openbeatz_link.assert_bridged_events_consistent(p_tenant TEXT, p_records UUID[])
RETURNS VOID
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM openbeatz_link.ob_source_bridge AS bridge
    CROSS JOIN LATERAL (
      SELECT openbeatz_link.record_event_ids(p_tenant, bridge.from_source_record_row_id) AS from_events,
        openbeatz_link.record_event_ids(p_tenant, bridge.to_source_record_row_id) AS to_events
    ) AS events
    WHERE bridge.tenant_key = p_tenant
      AND bridge.relation_status = 'active'
      AND (bridge.from_source_record_row_id = ANY (p_records) OR bridge.to_source_record_row_id = ANY (p_records))
      AND cardinality(events.from_events) > 0
      AND cardinality(events.to_events) > 0
      AND NOT (events.from_events && events.to_events)
  ) THEN
    RAISE EXCEPTION 'Bridged tickets must belong to the same canonical event';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_bridge_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.relation_status = 'active' THEN
    PERFORM openbeatz_link.assert_bridged_events_consistent(
      NEW.tenant_key, ARRAY[NEW.from_source_record_row_id, NEW.to_source_record_row_id]
    );
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER ob_source_bridge_event_valid
  AFTER INSERT OR UPDATE ON openbeatz_link.ob_source_bridge
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_bridge_event();

-- A new event link or event relation must not put bridged tickets into two
-- different events either. For an event link only the bridges whose ends
-- relate to the linked record are checked (a project or event record has
-- many relations, but only tickets are bridged).
CREATE OR REPLACE FUNCTION openbeatz_link.validate_event_link_bridges()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'ob_source_relation' THEN
    IF NEW.relation_kind = 'event' AND NEW.relation_status = 'active' THEN
      PERFORM openbeatz_link.assert_bridged_events_consistent(
        NEW.tenant_key, ARRAY[NEW.from_source_record_row_id]
      );
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.link_status <> 'active' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    WITH affected AS MATERIALIZED (
      SELECT bridge.from_source_record_row_id, bridge.to_source_record_row_id
      FROM openbeatz_link.ob_source_bridge AS bridge
      WHERE bridge.tenant_key = NEW.tenant_key
        AND bridge.relation_status = 'active'
        AND (
          NEW.source_record_row_id IN (bridge.from_source_record_row_id, bridge.to_source_record_row_id)
          OR EXISTS (
            SELECT 1 FROM openbeatz_link.ob_source_relation AS relation
            WHERE relation.tenant_key = bridge.tenant_key
              AND relation.from_source_record_row_id IN (bridge.from_source_record_row_id, bridge.to_source_record_row_id)
              AND relation.to_source_record_row_id = NEW.source_record_row_id
              AND relation.relation_kind = 'event'
              AND relation.relation_status = 'active'
          )
        )
    )
    SELECT 1
    FROM affected
    CROSS JOIN LATERAL (
      SELECT openbeatz_link.record_event_ids(NEW.tenant_key, affected.from_source_record_row_id) AS from_events,
        openbeatz_link.record_event_ids(NEW.tenant_key, affected.to_source_record_row_id) AS to_events
    ) AS events
    WHERE cardinality(events.from_events) > 0
      AND cardinality(events.to_events) > 0
      AND NOT (events.from_events && events.to_events)
  ) THEN
    RAISE EXCEPTION 'Bridged tickets must belong to the same canonical event';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER ob_event_source_link_bridge_event_valid
  AFTER INSERT OR UPDATE ON openbeatz_link.ob_event_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_event_link_bridges();
CREATE TRIGGER ob_source_relation_bridge_event_valid
  AFTER INSERT OR UPDATE ON openbeatz_link.ob_source_relation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_event_link_bridges();
--> statement-breakpoint

-- ─── Reader view and grants ──────────────────────────────────────────────────

-- The journey view of migration 0006 follows the transaction → chip session
-- hop with the new relation kind.
CREATE OR REPLACE VIEW openbeatz_analytics.v_openbeatz_customer_journey
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  link.tenant_key,
  resolved.resolved_customer_row_id AS customer_row_id,
  resolved.resolved_customer_no AS customer_no,
  link.source_record_row_id AS order_source_record_row_id,
  link.link_method AS order_link_method,
  ticket_relation.from_source_record_row_id AS ticket_source_record_row_id,
  ticket_relation.relation_method AS ticket_relation_method,
  bridge.to_source_record_row_id AS get_ticket_source_record_row_id,
  bridge.relation_method AS bridge_method,
  chip_relation.from_source_record_row_id AS chip_source_record_row_id,
  chip_relation.relation_method AS chip_relation_method,
  transaction_relation.from_source_record_row_id AS transaction_source_record_row_id,
  transaction_relation.relation_method AS transaction_relation_method
FROM openbeatz_link.ob_customer_source_link AS link
JOIN openbeatz_link.ob_source_record AS order_record
  ON order_record.tenant_key = link.tenant_key AND order_record.row_id = link.source_record_row_id
 AND order_record.source_resource = 'ticketpay:shop_orders'
JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
  ON resolved.tenant_key = link.tenant_key AND resolved.customer_row_id = link.customer_row_id
LEFT JOIN openbeatz_link.ob_source_relation AS ticket_relation
  ON ticket_relation.tenant_key = link.tenant_key
 AND ticket_relation.to_source_record_row_id = link.source_record_row_id
 AND ticket_relation.relation_kind = 'order'
 AND ticket_relation.relation_status = 'active'
LEFT JOIN openbeatz_link.ob_source_bridge AS bridge
  ON bridge.tenant_key = link.tenant_key
 AND bridge.from_source_record_row_id = ticket_relation.from_source_record_row_id
 AND bridge.relation_status = 'active'
 AND bridge.bridge_key_type = 'barcode_hmac'
LEFT JOIN openbeatz_link.ob_source_relation AS chip_relation
  ON chip_relation.tenant_key = link.tenant_key
 AND chip_relation.to_source_record_row_id = bridge.to_source_record_row_id
 AND chip_relation.relation_kind = 'ticket'
 AND chip_relation.relation_status = 'active'
LEFT JOIN openbeatz_link.ob_source_relation AS transaction_relation
  ON transaction_relation.tenant_key = link.tenant_key
 AND transaction_relation.to_source_record_row_id = chip_relation.from_source_record_row_id
 AND transaction_relation.relation_kind = 'tag_session'
 AND transaction_relation.relation_status = 'active'
WHERE link.tenant_key = current_setting('app.tenant_key', true)
  AND link.link_status = 'active';

-- Chip sessions per event without any HMAC (no chip or session key leaves the store).
CREATE VIEW openbeatz_analytics.v_openbeatz_chip_session
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  session.tenant_key,
  session.row_id AS chip_session_row_id,
  session.event_row_id,
  event.edition_code,
  session.session_kind,
  session.primary_ticket_record_row_id IS NOT NULL AS has_ticket,
  session.bridged_ticket_record_row_id IS NOT NULL AS has_ticketpay_ticket,
  session.assignment_count,
  session.ticket_count,
  session.transaction_count,
  session.first_transaction_at,
  session.last_transaction_at
FROM openbeatz.ob_chip_session AS session
LEFT JOIN openbeatz.ob_event AS event
  ON event.tenant_key = session.tenant_key AND event.row_id = session.event_row_id
WHERE session.tenant_key = current_setting('app.tenant_key', true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_store_writer') THEN
    GRANT SELECT, INSERT, UPDATE ON openbeatz.ob_chip_session TO openbeatz_store_writer;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbeatz_store_reader') THEN
    GRANT SELECT ON openbeatz_analytics.v_openbeatz_chip_session TO openbeatz_store_reader;
  END IF;
END;
$$;

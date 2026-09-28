CREATE TABLE "openbeatz_link"."ob_source_bridge" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"from_source_record_row_id" uuid NOT NULL,
	"to_source_record_row_id" uuid NOT NULL,
	"bridge_key_type" text NOT NULL,
	"bridge_key_hmac" text NOT NULL,
	"relation_method" text DEFAULT 'source_verified' NOT NULL,
	"relation_status" text DEFAULT 'active' NOT NULL,
	"evidence_reference" text,
	"verified_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_bridge_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_bridge_tenant_from_to_type_unique" UNIQUE("tenant_key","from_source_record_row_id","to_source_record_row_id","bridge_key_type")
);
--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_bridge" ADD CONSTRAINT "ob_source_bridge_from_tenant_fk" FOREIGN KEY ("tenant_key","from_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_bridge" ADD CONSTRAINT "ob_source_bridge_to_tenant_fk" FOREIGN KEY ("tenant_key","to_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_source_bridge_tenant_to_idx" ON "openbeatz_link"."ob_source_bridge" USING btree ("tenant_key","to_source_record_row_id");--> statement-breakpoint
CREATE INDEX "ob_source_bridge_tenant_key_idx" ON "openbeatz_link"."ob_source_bridge" USING btree ("tenant_key","bridge_key_type","bridge_key_hmac");--> statement-breakpoint

-- GET transaction positions are a known source resource from now on.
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
      'get:accounting_categories', 'get:tickets', 'get:transactions',
      'get:transaction_items', 'get:tax_rates',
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

ALTER TABLE openbeatz_link.ob_source_bridge
  ADD CONSTRAINT ob_source_bridge_not_self_valid
  CHECK (from_source_record_row_id <> to_source_record_row_id),
  ADD CONSTRAINT ob_source_bridge_key_type_valid
  CHECK (bridge_key_type IN ('barcode_hmac', 'external_ticket_id_hmac')),
  ADD CONSTRAINT ob_source_bridge_key_hmac_valid
  CHECK (bridge_key_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_source_bridge_method_valid
  CHECK (relation_method IN ('source_verified', 'manual_verified')),
  ADD CONSTRAINT ob_source_bridge_status_valid
  CHECK (relation_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_source_bridge_manual_evidence_valid
  CHECK (relation_method <> 'manual_verified' OR NULLIF(trim(evidence_reference), '') IS NOT NULL),
  ADD CONSTRAINT ob_source_bridge_supersession_valid
  CHECK ((relation_status = 'superseded' AND superseded_at IS NOT NULL) OR (relation_status <> 'superseded' AND superseded_at IS NULL));

-- One active bridge per key type on each side; the trigger additionally keeps
-- every active bridge of a TicketPAY ticket pointing at the same GET ticket.
CREATE UNIQUE INDEX ob_active_source_bridge_from_unique
  ON openbeatz_link.ob_source_bridge (tenant_key, from_source_record_row_id, bridge_key_type)
  WHERE relation_status = 'active';
CREATE UNIQUE INDEX ob_active_source_bridge_to_unique
  ON openbeatz_link.ob_source_bridge (tenant_key, to_source_record_row_id, bridge_key_type)
  WHERE relation_status = 'active';
--> statement-breakpoint

-- The single, controlled exception to "no relation across source systems":
-- a TicketPAY ticket may be bridged to the GET ticket issued for it.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_bridge_origin()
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
    RAISE EXCEPTION 'Source bridge endpoint is not visible for tenant';
  END IF;
  IF from_resource <> 'ticketpay:tickets' OR to_resource <> 'get:tickets' THEN
    RAISE EXCEPTION 'A source bridge must lead from ticketpay:tickets to get:tickets';
  END IF;

  IF NEW.relation_status = 'active' AND EXISTS (
    SELECT 1 FROM openbeatz_link.ob_source_bridge AS other
    WHERE other.tenant_key = NEW.tenant_key
      AND other.row_id <> NEW.row_id
      AND other.relation_status = 'active'
      AND (
        (other.from_source_record_row_id = NEW.from_source_record_row_id
          AND other.to_source_record_row_id <> NEW.to_source_record_row_id)
        OR (other.to_source_record_row_id = NEW.to_source_record_row_id
          AND other.from_source_record_row_id <> NEW.from_source_record_row_id)
      )
  ) THEN
    RAISE EXCEPTION 'A ticket may be actively bridged to exactly one ticket of the other system';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_source_bridge_origin_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_source_bridge
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_bridge_origin();

ALTER TABLE openbeatz_link.ob_source_bridge ENABLE ROW LEVEL SECURITY;
ALTER TABLE openbeatz_link.ob_source_bridge FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON openbeatz_link.ob_source_bridge
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));
--> statement-breakpoint

-- True when a source record reaches the canonical master through a direct
-- active link or one active source-internal relation. The method rules are
-- the same as in the original posting trigger (migration 0003).
CREATE OR REPLACE FUNCTION openbeatz_link.has_master_link(
  p_tenant TEXT,
  p_record UUID,
  p_resolution TEXT,
  p_kind TEXT,
  p_master UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  link_table TEXT;
  master_column TEXT;
  found BOOLEAN;
BEGIN
  CASE p_kind
    WHEN 'customer' THEN link_table := 'ob_customer_source_link'; master_column := 'customer_row_id';
    WHEN 'item' THEN link_table := 'ob_item_source_link'; master_column := 'item_row_id';
    WHEN 'event' THEN link_table := 'ob_event_source_link'; master_column := 'event_row_id';
    ELSE RAISE EXCEPTION 'Unknown master kind %', p_kind;
  END CASE;

  EXECUTE format(
    'SELECT EXISTS (
       SELECT 1 FROM openbeatz_link.%1$I AS link
       WHERE link.tenant_key = $1 AND link.%2$I = $5 AND link.source_record_row_id = $2
         AND link.link_status = ''active'' AND link.link_method = $3
     ) OR EXISTS (
       SELECT 1
       FROM openbeatz_link.ob_source_relation AS relation
       JOIN openbeatz_link.%1$I AS link
         ON link.tenant_key = relation.tenant_key
        AND link.source_record_row_id = relation.to_source_record_row_id
        AND link.%2$I = $5
        AND link.link_status = ''active''
       WHERE relation.tenant_key = $1
         AND relation.from_source_record_row_id = $2
         AND relation.relation_kind = $4
         AND relation.relation_status = ''active''
         AND (
           ($3 = ''source_verified'' AND relation.relation_method = ''source_verified'' AND link.link_method = ''source_verified'')
           OR ($3 = ''manual_verified'' AND (relation.relation_method = ''manual_verified'' OR link.link_method = ''manual_verified''))
         )
     )',
    link_table,
    master_column
  )
  INTO found
  USING p_tenant, p_record, p_resolution, p_kind, p_master;
  RETURN found;
END;
$$;

-- The same check across an active ticket bridge: a GET fact may use the
-- customer, item or event that is proven on the bridged TicketPAY ticket.
CREATE OR REPLACE FUNCTION openbeatz_link.has_bridged_master_link(
  p_tenant TEXT,
  p_record UUID,
  p_resolution TEXT,
  p_kind TEXT,
  p_master UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  bridge RECORD;
  partner UUID;
BEGIN
  FOR bridge IN
    SELECT from_source_record_row_id, to_source_record_row_id, relation_method
    FROM openbeatz_link.ob_source_bridge
    WHERE tenant_key = p_tenant
      AND relation_status = 'active'
      AND (from_source_record_row_id = p_record OR to_source_record_row_id = p_record)
  LOOP
    partner := CASE WHEN bridge.from_source_record_row_id = p_record
      THEN bridge.to_source_record_row_id ELSE bridge.from_source_record_row_id END;
    IF p_resolution = 'source_verified' THEN
      IF bridge.relation_method = 'source_verified'
         AND openbeatz_link.has_master_link(p_tenant, partner, 'source_verified', p_kind, p_master) THEN
        RETURN TRUE;
      END IF;
    ELSIF openbeatz_link.has_master_link(p_tenant, partner, 'manual_verified', p_kind, p_master)
       OR (bridge.relation_method = 'manual_verified'
           AND openbeatz_link.has_master_link(p_tenant, partner, 'source_verified', p_kind, p_master)) THEN
      RETURN TRUE;
    END IF;
  END LOOP;
  RETURN FALSE;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION openbeatz_ledger.validate_canonical_posting_links()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  fact_source_record UUID;
BEGIN
  IF NEW.relation_resolution = 'unresolved' THEN
    RETURN NEW;
  END IF;

  SELECT source_record_row_id INTO fact_source_record
  FROM openbeatz_link.ob_source_observation
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_observation_row_id;
  IF fact_source_record IS NULL THEN
    RAISE EXCEPTION 'Posting source observation is not visible for tenant';
  END IF;

  IF NEW.customer_row_id IS NOT NULL AND NOT (
    openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'customer', NEW.customer_row_id)
    OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'customer', NEW.customer_row_id)
  ) THEN
    RAISE EXCEPTION 'Canonical customer lacks an active verified source link';
  END IF;

  IF NEW.item_row_id IS NOT NULL AND NOT (
    openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'item', NEW.item_row_id)
    OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'item', NEW.item_row_id)
  ) THEN
    RAISE EXCEPTION 'Canonical item lacks an active verified source link';
  END IF;

  IF NEW.event_row_id IS NOT NULL AND NOT (
    openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'event', NEW.event_row_id)
    OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'event', NEW.event_row_id)
  ) THEN
    RAISE EXCEPTION 'Canonical event lacks an active verified source link';
  END IF;

  RETURN NEW;
END;
$$;

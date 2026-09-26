CREATE TABLE "openbeatz_link"."ob_source_relation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"from_source_record_row_id" uuid NOT NULL,
	"to_source_record_row_id" uuid NOT NULL,
	"relation_kind" text NOT NULL,
	"relation_method" text DEFAULT 'source_verified' NOT NULL,
	"relation_status" text DEFAULT 'active' NOT NULL,
	"evidence_reference" text,
	"related_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_relation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_relation_tenant_from_to_kind_unique" UNIQUE("tenant_key","from_source_record_row_id","to_source_record_row_id","relation_kind")
);
--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_relation" ADD CONSTRAINT "ob_source_relation_from_tenant_fk" FOREIGN KEY ("tenant_key","from_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_relation" ADD CONSTRAINT "ob_source_relation_to_tenant_fk" FOREIGN KEY ("tenant_key","to_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_source_relation_tenant_from_kind_idx" ON "openbeatz_link"."ob_source_relation" USING btree ("tenant_key","from_source_record_row_id","relation_kind");
--> statement-breakpoint

ALTER TABLE openbeatz_sync.ob_source_capability
  ADD CONSTRAINT ob_source_capability_import_valid
  CHECK (NOT import_enabled OR contract_state = 'validated');

ALTER TABLE openbeatz_link.ob_source_relation
  ADD CONSTRAINT ob_source_relation_not_self_valid
  CHECK (from_source_record_row_id <> to_source_record_row_id),
  ADD CONSTRAINT ob_source_relation_kind_valid
  CHECK (relation_kind IN ('customer', 'item', 'event', 'order', 'transaction', 'ticket', 'site', 'unit')),
  ADD CONSTRAINT ob_source_relation_method_valid
  CHECK (relation_method IN ('source_verified', 'manual_verified')),
  ADD CONSTRAINT ob_source_relation_status_valid
  CHECK (relation_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_source_relation_manual_evidence_valid
  CHECK (relation_method <> 'manual_verified' OR evidence_reference IS NOT NULL),
  ADD CONSTRAINT ob_source_relation_supersession_valid
  CHECK ((relation_status = 'superseded' AND superseded_at IS NOT NULL) OR (relation_status <> 'superseded' AND superseded_at IS NULL));

CREATE UNIQUE INDEX ob_active_source_relation_unique
  ON openbeatz_link.ob_source_relation (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind)
  WHERE relation_status = 'active';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_relation_origin()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  from_system TEXT;
  to_system TEXT;
  to_resource TEXT;
BEGIN
  SELECT source_system INTO from_system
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
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'customer'
     AND to_resource <> 'get:companies' THEN
    RAISE EXCEPTION 'Only get:companies may be a source-verified customer relation target';
  END IF;
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'item'
     AND to_resource NOT IN ('get:products', 'get:product_variants', 'ticketpay:products') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified item relation target';
  END IF;
  IF NEW.relation_method = 'source_verified' AND NEW.relation_kind = 'event'
     AND to_resource NOT IN ('get:projects', 'ticketpay:events') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified event relation target';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_source_relation_origin_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_source_relation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_source_relation_origin();

ALTER TABLE openbeatz_link.ob_source_relation ENABLE ROW LEVEL SECURITY;
ALTER TABLE openbeatz_link.ob_source_relation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON openbeatz_link.ob_source_relation
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));
--> statement-breakpoint

-- A posting can reference a canonical master only if its source observation
-- has a direct active master link or an active, source-internal relation to a
-- source record with that link. This is the database backstop against guessed
-- customer/item/event joins.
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
    EXISTS (
      SELECT 1 FROM openbeatz_link.ob_customer_source_link AS link
      WHERE link.tenant_key = NEW.tenant_key
        AND link.customer_row_id = NEW.customer_row_id
        AND link.source_record_row_id = fact_source_record
        AND link.link_status = 'active'
        AND link.link_method = NEW.relation_resolution
    )
    OR EXISTS (
      SELECT 1
      FROM openbeatz_link.ob_source_relation AS relation
      JOIN openbeatz_link.ob_customer_source_link AS link
        ON link.tenant_key = relation.tenant_key
       AND link.source_record_row_id = relation.to_source_record_row_id
       AND link.customer_row_id = NEW.customer_row_id
       AND link.link_status = 'active'
      WHERE relation.tenant_key = NEW.tenant_key
        AND relation.from_source_record_row_id = fact_source_record
        AND relation.relation_kind = 'customer'
        AND relation.relation_status = 'active'
        AND (
          (NEW.relation_resolution = 'source_verified' AND relation.relation_method = 'source_verified' AND link.link_method = 'source_verified')
          OR (NEW.relation_resolution = 'manual_verified' AND (relation.relation_method = 'manual_verified' OR link.link_method = 'manual_verified'))
        )
    )
  ) THEN
    RAISE EXCEPTION 'Canonical customer lacks an active verified source link';
  END IF;

  IF NEW.item_row_id IS NOT NULL AND NOT (
    EXISTS (
      SELECT 1 FROM openbeatz_link.ob_item_source_link AS link
      WHERE link.tenant_key = NEW.tenant_key
        AND link.item_row_id = NEW.item_row_id
        AND link.source_record_row_id = fact_source_record
        AND link.link_status = 'active'
        AND link.link_method = NEW.relation_resolution
    )
    OR EXISTS (
      SELECT 1
      FROM openbeatz_link.ob_source_relation AS relation
      JOIN openbeatz_link.ob_item_source_link AS link
        ON link.tenant_key = relation.tenant_key
       AND link.source_record_row_id = relation.to_source_record_row_id
       AND link.item_row_id = NEW.item_row_id
       AND link.link_status = 'active'
      WHERE relation.tenant_key = NEW.tenant_key
        AND relation.from_source_record_row_id = fact_source_record
        AND relation.relation_kind = 'item'
        AND relation.relation_status = 'active'
        AND (
          (NEW.relation_resolution = 'source_verified' AND relation.relation_method = 'source_verified' AND link.link_method = 'source_verified')
          OR (NEW.relation_resolution = 'manual_verified' AND (relation.relation_method = 'manual_verified' OR link.link_method = 'manual_verified'))
        )
    )
  ) THEN
    RAISE EXCEPTION 'Canonical item lacks an active verified source link';
  END IF;

  IF NEW.event_row_id IS NOT NULL AND NOT (
    EXISTS (
      SELECT 1 FROM openbeatz_link.ob_event_source_link AS link
      WHERE link.tenant_key = NEW.tenant_key
        AND link.event_row_id = NEW.event_row_id
        AND link.source_record_row_id = fact_source_record
        AND link.link_status = 'active'
        AND link.link_method = NEW.relation_resolution
    )
    OR EXISTS (
      SELECT 1
      FROM openbeatz_link.ob_source_relation AS relation
      JOIN openbeatz_link.ob_event_source_link AS link
        ON link.tenant_key = relation.tenant_key
       AND link.source_record_row_id = relation.to_source_record_row_id
       AND link.event_row_id = NEW.event_row_id
       AND link.link_status = 'active'
      WHERE relation.tenant_key = NEW.tenant_key
        AND relation.from_source_record_row_id = fact_source_record
        AND relation.relation_kind = 'event'
        AND relation.relation_status = 'active'
        AND (
          (NEW.relation_resolution = 'source_verified' AND relation.relation_method = 'source_verified' AND link.link_method = 'source_verified')
          OR (NEW.relation_resolution = 'manual_verified' AND (relation.relation_method = 'manual_verified' OR link.link_method = 'manual_verified'))
        )
    )
  ) THEN
    RAISE EXCEPTION 'Canonical event lacks an active verified source link';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_posting_line_canonical_link_valid
  BEFORE INSERT OR UPDATE ON openbeatz_ledger.ob_posting_line
  FOR EACH ROW EXECUTE FUNCTION openbeatz_ledger.validate_canonical_posting_links();

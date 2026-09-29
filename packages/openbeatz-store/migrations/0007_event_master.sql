CREATE TABLE "openbeatz"."ob_event_day" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid NOT NULL,
	"day_date" date NOT NULL,
	"day_code" text NOT NULL,
	"day_no" smallint NOT NULL,
	"weekday" smallint NOT NULL,
	"is_festival_day" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_event_day_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_event_day_tenant_event_date_unique" UNIQUE("tenant_key","event_row_id","day_date"),
	CONSTRAINT "ob_event_day_tenant_event_day_no_unique" UNIQUE("tenant_key","event_row_id","day_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_event_reference" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid NOT NULL,
	"reference_system" text NOT NULL,
	"reference_no" text NOT NULL,
	"reference_label" text,
	"role" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_to" timestamp with time zone,
	"source_record_row_id" uuid,
	"link_method" text NOT NULL,
	"evidence_reference" text,
	"link_status" text DEFAULT 'active' NOT NULL,
	"linked_by" text,
	"linked_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_event_reference_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_festival" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"festival_code" text NOT NULL,
	"description" text NOT NULL,
	"default_venue_code" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_festival_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_festival_tenant_code_unique" UNIQUE("tenant_key","festival_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_venue" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"venue_code" text NOT NULL,
	"description" text NOT NULL,
	"address_line" text,
	"postal_code" text,
	"city" text,
	"country_code" text,
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"source_reference" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_venue_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_venue_tenant_code_unique" UNIQUE("tenant_key","venue_code")
);
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "festival_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "edition_year" smallint;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "edition_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "event_kind" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "venue_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "timezone" text DEFAULT 'Europe/Berlin' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "presale_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "presale_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event_day" ADD CONSTRAINT "ob_event_day_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_event_reference" ADD CONSTRAINT "ob_event_reference_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_event_reference" ADD CONSTRAINT "ob_event_reference_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_festival" ADD CONSTRAINT "ob_festival_default_venue_tenant_fk" FOREIGN KEY ("tenant_key","default_venue_code") REFERENCES "openbeatz"."ob_venue"("tenant_key","venue_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_event_reference_tenant_event_idx" ON "openbeatz_link"."ob_event_reference" USING btree ("tenant_key","event_row_id");--> statement-breakpoint
CREATE INDEX "ob_event_reference_tenant_system_no_idx" ON "openbeatz_link"."ob_event_reference" USING btree ("tenant_key","reference_system","reference_no");--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD CONSTRAINT "ob_event_festival_tenant_fk" FOREIGN KEY ("tenant_key","festival_code") REFERENCES "openbeatz"."ob_festival"("tenant_key","festival_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD CONSTRAINT "ob_event_venue_tenant_fk" FOREIGN KEY ("tenant_key","venue_code") REFERENCES "openbeatz"."ob_venue"("tenant_key","venue_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- ─── Event master: handwritten invariants ───────────────────────────────────
-- Table numbers: 50020 ob_event (extension), 50021 ob_festival, 50022 ob_venue,
-- 50023 ob_event_day, 50024 ob_event_reference
-- (docs/openbeatz-customer-segment-event-item-plan.md §3,
--  docs/openbeatz-article-structure-plan.md §3.2, audit H4/M18/N4).

-- The exclusion constraint of 50024 compares text and a time range in one GiST index.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

-- Keeps `updated_at` of the catalog tables current on every change.
CREATE OR REPLACE FUNCTION openbeatz.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_venue_touch_updated_at
  BEFORE UPDATE ON openbeatz.ob_venue
  FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_updated_at();
CREATE TRIGGER ob_festival_touch_updated_at
  BEFORE UPDATE ON openbeatz.ob_festival
  FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_updated_at();
CREATE TRIGGER ob_event_day_touch_updated_at
  BEFORE UPDATE ON openbeatz.ob_event_day
  FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_updated_at();
--> statement-breakpoint

ALTER TABLE openbeatz.ob_venue
  ADD CONSTRAINT ob_venue_code_valid CHECK (venue_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_venue_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_venue_country_valid CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT ob_venue_latitude_valid CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT ob_venue_longitude_valid CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT ob_venue_coordinates_valid CHECK ((latitude IS NULL) = (longitude IS NULL));

ALTER TABLE openbeatz.ob_festival
  ADD CONSTRAINT ob_festival_code_valid CHECK (festival_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_festival_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_festival_status_valid CHECK (status IN ('active', 'inactive'));

-- A festival edition names its festival, year and edition code; every other
-- event kind stays outside the festival (and out of edition comparisons).
ALTER TABLE openbeatz.ob_event
  ADD CONSTRAINT ob_event_kind_valid
  CHECK (event_kind IN ('festival_edition', 'test', 'side_event', 'other')),
  ADD CONSTRAINT ob_event_festival_edition_valid
  CHECK (
    (event_kind = 'festival_edition' AND festival_code IS NOT NULL AND edition_year IS NOT NULL AND edition_code IS NOT NULL)
    OR (event_kind <> 'festival_edition' AND festival_code IS NULL)
  ),
  ADD CONSTRAINT ob_event_edition_year_valid CHECK (edition_year IS NULL OR edition_year BETWEEN 2000 AND 2100),
  ADD CONSTRAINT ob_event_edition_code_valid CHECK (edition_code IS NULL OR edition_code ~ '^[A-Z0-9][A-Z0-9-]{1,9}$'),
  ADD CONSTRAINT ob_event_timezone_valid
  CHECK (timezone = 'UTC' OR timezone ~ '^[A-Z][A-Za-z_]+(/[A-Z][A-Za-z0-9_+-]+){1,2}$'),
  ADD CONSTRAINT ob_event_presale_valid
  CHECK (presale_ends_at IS NULL OR presale_starts_at IS NULL OR presale_ends_at >= presale_starts_at);

CREATE UNIQUE INDEX ob_event_festival_edition_year_unique
  ON openbeatz.ob_event (tenant_key, festival_code, edition_year)
  WHERE event_kind = 'festival_edition';
CREATE UNIQUE INDEX ob_event_edition_code_unique
  ON openbeatz.ob_event (tenant_key, edition_code)
  WHERE edition_code IS NOT NULL;

-- Weekday codes are festival days on exactly that ISO weekday; arrival and
-- departure are not festival days and lie before or after the festival.
ALTER TABLE openbeatz.ob_event_day
  ADD CONSTRAINT ob_event_day_code_valid
  CHECK (day_code IN ('DO', 'FR', 'SA', 'SO', 'ANREISE', 'ABREISE')),
  ADD CONSTRAINT ob_event_day_weekday_valid CHECK (weekday = EXTRACT(ISODOW FROM day_date)),
  ADD CONSTRAINT ob_event_day_code_weekday_valid
  CHECK (
    (day_code = 'DO' AND weekday = 4) OR (day_code = 'FR' AND weekday = 5)
    OR (day_code = 'SA' AND weekday = 6) OR (day_code = 'SO' AND weekday = 7)
    OR day_code IN ('ANREISE', 'ABREISE')
  ),
  ADD CONSTRAINT ob_event_day_festival_flag_valid
  CHECK (is_festival_day = (day_code IN ('DO', 'FR', 'SA', 'SO'))),
  ADD CONSTRAINT ob_event_day_no_valid
  CHECK (
    day_no BETWEEN -14 AND 30
    AND (day_code <> 'ANREISE' OR day_no < 0)
    AND (day_code <> 'ABREISE' OR day_no > 0)
    AND (NOT is_festival_day OR day_no >= 0)
  );

-- `day_no` counts from one anchor date per event: day_date - day_no is equal
-- for all days of an event, so relative day masks resolve to real dates.
CREATE OR REPLACE FUNCTION openbeatz.validate_event_day()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM openbeatz.ob_event_day AS other
    WHERE other.tenant_key = NEW.tenant_key
      AND other.event_row_id = NEW.event_row_id
      AND other.row_id <> NEW.row_id
      AND other.day_date - other.day_no <> NEW.day_date - NEW.day_no
  ) THEN
    RAISE EXCEPTION 'All days of an event must count day_no from the same first festival day';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_event_day_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_event_day
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_event_day();
--> statement-breakpoint

ALTER TABLE openbeatz_link.ob_event_reference
  ADD CONSTRAINT ob_event_reference_system_valid
  CHECK (reference_system IN ('ticketpay_event', 'ticketpay_shop', 'get_project', 'odoo_event', 'odoo_analytic_account', 'odoo_project', 'odoo_budget', 'analytics_tp_event_dim')),
  ADD CONSTRAINT ob_event_reference_no_valid
  CHECK (
    reference_no = trim(reference_no) AND length(reference_no) BETWEEN 1 AND 200
    AND (reference_system NOT IN ('ticketpay_event', 'ticketpay_shop') OR reference_no ~ '^[0-9]{1,12}$')
    AND (reference_system <> 'get_project' OR reference_no ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  ADD CONSTRAINT ob_event_reference_label_valid
  CHECK (reference_label IS NULL OR length(reference_label) BETWEEN 1 AND 500),
  ADD CONSTRAINT ob_event_reference_role_valid
  CHECK (role IN ('primary_ticketing', 'secondary_ticketing', 'cashless_access', 'accreditation', 'finance', 'marketing', 'test')),
  ADD CONSTRAINT ob_event_reference_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified')),
  ADD CONSTRAINT ob_event_reference_status_valid
  CHECK (link_status IN ('active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_event_reference_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR NULLIF(trim(evidence_reference), '') IS NOT NULL),
  ADD CONSTRAINT ob_event_reference_rule_evidence_valid
  CHECK (link_method <> 'rule_verified' OR evidence_reference ~ '^rule:[^[:space:]]'),
  ADD CONSTRAINT ob_event_reference_supersession_valid
  CHECK ((link_status = 'superseded' AND superseded_at IS NOT NULL) OR (link_status <> 'superseded' AND superseded_at IS NULL)),
  ADD CONSTRAINT ob_event_reference_validity_valid
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to > valid_from),
  -- An external ID points to exactly one event within a validity window.
  ADD CONSTRAINT ob_event_reference_active_window_excl
  EXCLUDE USING gist (
    tenant_key WITH =,
    reference_system WITH =,
    reference_no WITH =,
    tstzrange(valid_from, valid_to) WITH &&
  ) WHERE (link_status = 'active');

-- At most one primary reference per event, system and role.
CREATE UNIQUE INDEX ob_event_reference_primary_unique
  ON openbeatz_link.ob_event_reference (tenant_key, event_row_id, reference_system, role)
  WHERE is_primary AND link_status = 'active';

-- A source record of a reference must be of the matching resource, and test
-- references belong to test events only (and test events carry nothing else).
-- Retiring a reference without changing its claim always succeeds.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_event_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  record_resource TEXT;
  expected_resource TEXT;
  kind TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.link_status <> 'active'
     AND (NEW.event_row_id, NEW.reference_system, NEW.reference_no, NEW.role, NEW.source_record_row_id, NEW.link_method)
       IS NOT DISTINCT FROM (OLD.event_row_id, OLD.reference_system, OLD.reference_no, OLD.role, OLD.source_record_row_id, OLD.link_method) THEN
    RETURN NEW;
  END IF;

  IF NEW.source_record_row_id IS NOT NULL THEN
    SELECT source_resource INTO record_resource
    FROM openbeatz_link.ob_source_record
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;
    IF record_resource IS NULL THEN
      RAISE EXCEPTION 'Source record % is not visible for tenant', NEW.source_record_row_id;
    END IF;
    expected_resource := CASE NEW.reference_system
      WHEN 'ticketpay_event' THEN 'ticketpay:events'
      WHEN 'ticketpay_shop' THEN 'ticketpay:shops'
      WHEN 'get_project' THEN 'get:projects'
    END;
    IF record_resource IS DISTINCT FROM expected_resource THEN
      RAISE EXCEPTION 'Event reference % must name a source record of its own resource', NEW.reference_system;
    END IF;
  END IF;

  IF NEW.link_method = 'source_verified' AND NEW.reference_system NOT IN ('ticketpay_event', 'ticketpay_shop', 'get_project') THEN
    RAISE EXCEPTION 'Only TicketPAY and GET references can be source verified';
  END IF;

  SELECT event_kind INTO kind
  FROM openbeatz.ob_event
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.event_row_id;
  IF kind IS NULL THEN
    RAISE EXCEPTION 'Event % is not visible for tenant', NEW.event_row_id;
  END IF;
  IF NEW.link_status = 'active' AND (NEW.role = 'test') <> (kind = 'test') THEN
    RAISE EXCEPTION 'Test references belong to test events only, and test events carry only test references';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_event_reference_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_event_reference
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_event_reference();

-- Changing an event into or out of `test` must not orphan its references.
CREATE OR REPLACE FUNCTION openbeatz.validate_event_kind_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.event_kind IS DISTINCT FROM OLD.event_kind AND EXISTS (
    SELECT 1 FROM openbeatz_link.ob_event_reference AS reference
    WHERE reference.tenant_key = NEW.tenant_key
      AND reference.event_row_id = NEW.row_id
      AND reference.link_status = 'active'
      AND (reference.role = 'test') <> (NEW.event_kind = 'test')
  ) THEN
    RAISE EXCEPTION 'Event kind % conflicts with its active references', NEW.event_kind;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_event_kind_change_valid
  BEFORE UPDATE OF event_kind ON openbeatz.ob_event
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_event_kind_change();
--> statement-breakpoint

-- Event source links may now also be rule verified (a deterministic rule such
-- as the GET ticket source-name suffix, evidence `rule:<code>@<version>`).
ALTER TABLE openbeatz_link.ob_event_source_link
  DROP CONSTRAINT ob_event_source_link_method_valid,
  ADD CONSTRAINT ob_event_source_link_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified')),
  ADD CONSTRAINT ob_event_source_link_rule_evidence_valid
  CHECK (link_method <> 'rule_verified' OR evidence_reference ~ '^rule:[^[:space:]]');

-- Same as migration 0006, plus: a rule-verified link is either a customer
-- link of an identity observation resource or an event link of a TicketPAY
-- event or GET project.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_source_link_resource()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  resource_value TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.link_status <> 'active'
     AND (NEW.source_record_row_id, NEW.link_method) IS NOT DISTINCT FROM (OLD.source_record_row_id, OLD.link_method) THEN
    RETURN NEW;
  END IF;
  SELECT source_resource INTO resource_value
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;

  IF resource_value IS NULL THEN
    RAISE EXCEPTION 'Source record % is not visible for tenant', NEW.source_record_row_id;
  END IF;

  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_customer_source_link'
     AND resource_value NOT IN ('get:companies', 'sso:users') THEN
    IF resource_value <> 'ticketpay:shop_orders' OR NOT EXISTS (
      SELECT 1
      FROM openbeatz_identity.ob_identity_observation AS observation
      JOIN openbeatz_identity.ob_identity_key AS identity_key
        ON identity_key.tenant_key = observation.tenant_key
       AND identity_key.observation_row_id = observation.row_id
       AND identity_key.key_domain = 'sso-user:v1'
      WHERE observation.tenant_key = NEW.tenant_key
        AND observation.source_record_row_id = NEW.source_record_row_id
        AND observation.role = 'buyer'
        AND observation.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Only get:companies, sso:users and SSO-carrying orders may create a source-verified customer link';
    END IF;
  END IF;
  IF NEW.link_method = 'rule_verified' AND NOT (
    (TG_TABLE_NAME = 'ob_customer_source_link'
      AND resource_value IN ('ticketpay:shop_orders', 'ticketpay:tickets', 'get:tickets', 'get:tag_assignments', 'sso:users'))
    OR (TG_TABLE_NAME = 'ob_event_source_link' AND resource_value IN ('get:projects', 'ticketpay:events'))
  ) THEN
    RAISE EXCEPTION 'A rule-verified link must be a customer link of an identity observation resource or an event link of an event source';
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_item_source_link'
     AND resource_value NOT IN ('get:products', 'get:product_variants', 'ticketpay:products') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified item link';
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_event_source_link'
     AND resource_value NOT IN ('get:projects', 'ticketpay:events') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified event link';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_venue'),
      ('openbeatz', 'ob_festival'),
      ('openbeatz', 'ob_event_day'),
      ('openbeatz_link', 'ob_event_reference')
    ) AS targets(schema_name, table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', target_schema, target_table);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', target_schema, target_table);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I.%I USING (tenant_key = current_setting(''app.tenant_key'', true)) WITH CHECK (tenant_key = current_setting(''app.tenant_key'', true))',
      target_schema,
      target_table
    );
  END LOOP;
END
$$;
--> statement-breakpoint

-- ─── Reader views ────────────────────────────────────────────────────────────
-- Same columns as before (0001), extended at the end by the edition fields and
-- the festival days from 50023. Readers still see views only (0002).
CREATE OR REPLACE VIEW openbeatz_analytics.v_openbeatz_event_overview
WITH (security_barrier = true, security_invoker = false)
AS
WITH metrics AS (
  SELECT
    tenant_key,
    event_row_id,
    source_system,
    currency_key,
    SUM(movement_count)::BIGINT AS movement_count,
    SUM(ticket_delta)::BIGINT AS ticket_delta,
    SUM(validation_delta)::BIGINT AS validation_delta,
    SUM(item_quantity_delta) AS item_quantity_delta,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_event_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id, source_system, currency_key
), links AS (
  SELECT tenant_key, event_row_id, COUNT(*) FILTER (WHERE link_status = 'active')::INTEGER AS active_source_count
  FROM openbeatz_link.ob_event_source_link
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id
), days AS (
  SELECT tenant_key, event_row_id,
    MIN(day_date) FILTER (WHERE is_festival_day) AS festival_starts_on,
    MAX(day_date) FILTER (WHERE is_festival_day) AS festival_ends_on,
    COUNT(*) FILTER (WHERE is_festival_day)::INTEGER AS festival_day_count
  FROM openbeatz.ob_event_day
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, event_row_id
)
SELECT
  event.tenant_key,
  event.row_id AS event_row_id,
  event.event_no,
  event.display_name AS event_name,
  event.status AS event_status,
  event.starts_at,
  event.ends_at,
  metrics.source_system,
  metrics.currency_key,
  COALESCE(metrics.movement_count, 0) AS movement_count,
  COALESCE(metrics.ticket_delta, 0) AS ticket_delta,
  COALESCE(metrics.validation_delta, 0) AS validation_delta,
  COALESCE(metrics.item_quantity_delta, 0) AS item_quantity_delta,
  COALESCE(metrics.source_amount, 0) AS source_amount,
  metrics.normalized_amount_cents,
  COALESCE(links.active_source_count, 0) AS active_source_count,
  metrics.calculated_at,
  event.event_kind,
  event.festival_code,
  event.edition_code,
  event.edition_year,
  event.venue_code,
  event.timezone,
  event.presale_starts_at,
  event.presale_ends_at,
  days.festival_starts_on,
  days.festival_ends_on,
  COALESCE(days.festival_day_count, 0) AS festival_day_count
FROM openbeatz.ob_event AS event
LEFT JOIN metrics
  ON metrics.tenant_key = event.tenant_key AND metrics.event_row_id = event.row_id
LEFT JOIN links
  ON links.tenant_key = event.tenant_key AND links.event_row_id = event.row_id
LEFT JOIN days
  ON days.tenant_key = event.tenant_key AND days.event_row_id = event.row_id
WHERE event.tenant_key = current_setting('app.tenant_key', true);

-- Event and project IDs are not personal data; evidence texts are not exposed.
CREATE VIEW openbeatz_analytics.v_openbeatz_event_reference
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  reference.tenant_key,
  reference.event_row_id,
  event.edition_code,
  event.event_kind,
  reference.reference_system,
  reference.reference_no,
  reference.reference_label,
  reference.role,
  reference.is_primary,
  reference.valid_from,
  reference.valid_to,
  reference.link_method,
  reference.link_status,
  reference.linked_at,
  reference.superseded_at
FROM openbeatz_link.ob_event_reference AS reference
JOIN openbeatz.ob_event AS event
  ON event.tenant_key = reference.tenant_key AND event.row_id = reference.event_row_id
WHERE reference.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_event_day
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  event_day.tenant_key,
  event_day.event_row_id,
  event.edition_code,
  event_day.day_date,
  event_day.day_code,
  event_day.day_no,
  event_day.weekday,
  event_day.is_festival_day
FROM openbeatz.ob_event_day AS event_day
JOIN openbeatz.ob_event AS event
  ON event.tenant_key = event_day.tenant_key AND event.row_id = event_day.event_row_id
WHERE event_day.tenant_key = current_setting('app.tenant_key', true);

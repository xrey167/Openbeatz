CREATE SCHEMA "openbeatz_identity";
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer_identity" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"identity_type" text NOT NULL,
	"identity_hmac" text NOT NULL,
	"verified_by" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_customer_identity_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_customer_merge_log" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"run_row_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"surviving_customer_row_id" uuid NOT NULL,
	"other_customer_row_id" uuid,
	"cause_edge_row_id" uuid,
	"cannot_link_row_id" uuid,
	"from_generation" integer NOT NULL,
	"to_generation" integer NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_customer_merge_log_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_cannot_link" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"a_observation_row_id" uuid NOT NULL,
	"b_observation_row_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"evidence_reference" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_identity_cannot_link_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_identity_cannot_link_tenant_pair_unique" UNIQUE("tenant_key","a_observation_row_id","b_observation_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_cluster" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"generation" integer NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"verification" text NOT NULL,
	"anchor_observation_row_id" uuid NOT NULL,
	"member_count" integer NOT NULL,
	"created_in_run_row_id" uuid NOT NULL,
	"retired_in_run_row_id" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_identity_cluster_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_cluster_member" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"cluster_row_id" uuid NOT NULL,
	"observation_row_id" uuid NOT NULL,
	"joined_via_edge_row_id" uuid,
	"generation" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_identity_cluster_member_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_edge" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"a_observation_row_id" uuid NOT NULL,
	"b_observation_row_id" uuid NOT NULL,
	"rule_id" text NOT NULL,
	"rule_version" integer NOT NULL,
	"matched_key_domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"decision" text NOT NULL,
	"guard_reason" text,
	"review_status" text,
	"review_priority" integer,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"evidence_reference" text,
	"created_in_run_row_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_identity_edge_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_key" (
	"tenant_key" text NOT NULL,
	"observation_row_id" uuid NOT NULL,
	"key_domain" text NOT NULL,
	"key_hmac" text NOT NULL,
	"key_use" text NOT NULL,
	"normalizer_version" integer NOT NULL,
	CONSTRAINT "ob_identity_key_pk" PRIMARY KEY("tenant_key","observation_row_id","key_domain")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_key_stat" (
	"tenant_key" text NOT NULL,
	"key_domain" text NOT NULL,
	"key_hmac" text NOT NULL,
	"observation_count" integer NOT NULL,
	"distinct_given" integer NOT NULL,
	"distinct_family" integer NOT NULL,
	"distinct_dob" integer NOT NULL,
	"distinct_event" integer NOT NULL,
	"shared" boolean NOT NULL,
	"group_flag" boolean NOT NULL,
	"hot" boolean NOT NULL,
	"computed_in_run_row_id" uuid NOT NULL,
	CONSTRAINT "ob_identity_key_stat_pk" PRIMARY KEY("tenant_key","key_domain","key_hmac")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_identity_observation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid NOT NULL,
	"role" text NOT NULL,
	"event_row_id" uuid,
	"event_source_record_row_id" uuid,
	"admission_barcode_hmac" text,
	"admitted" boolean DEFAULT false NOT NULL,
	"parent_observation_row_id" uuid,
	"observed_at" timestamp with time zone NOT NULL,
	"normalizer_version" integer NOT NULL,
	"quality_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"phone_type" text,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_identity_observation_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "merged_into_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_customer_source_link" ADD COLUMN "identity_member_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_customer_source_link" ADD COLUMN "identity_role" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_identity" ADD CONSTRAINT "ob_customer_identity_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_customer_merge_log" ADD CONSTRAINT "ob_customer_merge_log_run_tenant_fk" FOREIGN KEY ("tenant_key","run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_customer_merge_log" ADD CONSTRAINT "ob_customer_merge_log_surviving_tenant_fk" FOREIGN KEY ("tenant_key","surviving_customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_customer_merge_log" ADD CONSTRAINT "ob_customer_merge_log_other_tenant_fk" FOREIGN KEY ("tenant_key","other_customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_customer_merge_log" ADD CONSTRAINT "ob_customer_merge_log_edge_tenant_fk" FOREIGN KEY ("tenant_key","cause_edge_row_id") REFERENCES "openbeatz_identity"."ob_identity_edge"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_customer_merge_log" ADD CONSTRAINT "ob_customer_merge_log_cannot_link_tenant_fk" FOREIGN KEY ("tenant_key","cannot_link_row_id") REFERENCES "openbeatz_identity"."ob_identity_cannot_link"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cannot_link" ADD CONSTRAINT "ob_identity_cannot_link_a_tenant_fk" FOREIGN KEY ("tenant_key","a_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cannot_link" ADD CONSTRAINT "ob_identity_cannot_link_b_tenant_fk" FOREIGN KEY ("tenant_key","b_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster" ADD CONSTRAINT "ob_identity_cluster_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster" ADD CONSTRAINT "ob_identity_cluster_anchor_tenant_fk" FOREIGN KEY ("tenant_key","anchor_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster" ADD CONSTRAINT "ob_identity_cluster_created_run_tenant_fk" FOREIGN KEY ("tenant_key","created_in_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster" ADD CONSTRAINT "ob_identity_cluster_retired_run_tenant_fk" FOREIGN KEY ("tenant_key","retired_in_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster_member" ADD CONSTRAINT "ob_identity_cluster_member_cluster_tenant_fk" FOREIGN KEY ("tenant_key","cluster_row_id") REFERENCES "openbeatz_identity"."ob_identity_cluster"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster_member" ADD CONSTRAINT "ob_identity_cluster_member_observation_tenant_fk" FOREIGN KEY ("tenant_key","observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_cluster_member" ADD CONSTRAINT "ob_identity_cluster_member_edge_tenant_fk" FOREIGN KEY ("tenant_key","joined_via_edge_row_id") REFERENCES "openbeatz_identity"."ob_identity_edge"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_edge" ADD CONSTRAINT "ob_identity_edge_a_tenant_fk" FOREIGN KEY ("tenant_key","a_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_edge" ADD CONSTRAINT "ob_identity_edge_b_tenant_fk" FOREIGN KEY ("tenant_key","b_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_edge" ADD CONSTRAINT "ob_identity_edge_run_tenant_fk" FOREIGN KEY ("tenant_key","created_in_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_key" ADD CONSTRAINT "ob_identity_key_observation_tenant_fk" FOREIGN KEY ("tenant_key","observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_key_stat" ADD CONSTRAINT "ob_identity_key_stat_run_tenant_fk" FOREIGN KEY ("tenant_key","computed_in_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_observation" ADD CONSTRAINT "ob_identity_observation_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_observation" ADD CONSTRAINT "ob_identity_observation_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_observation" ADD CONSTRAINT "ob_identity_observation_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_observation" ADD CONSTRAINT "ob_identity_observation_event_record_tenant_fk" FOREIGN KEY ("tenant_key","event_source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_identity_observation" ADD CONSTRAINT "ob_identity_observation_parent_tenant_fk" FOREIGN KEY ("tenant_key","parent_observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_identity_cluster_tenant_customer_idx" ON "openbeatz_identity"."ob_identity_cluster" USING btree ("tenant_key","customer_row_id");--> statement-breakpoint
CREATE INDEX "ob_identity_cluster_member_tenant_cluster_idx" ON "openbeatz_identity"."ob_identity_cluster_member" USING btree ("tenant_key","cluster_row_id");--> statement-breakpoint
CREATE INDEX "ob_identity_edge_tenant_review_idx" ON "openbeatz_identity"."ob_identity_edge" USING btree ("tenant_key","review_status","review_priority");--> statement-breakpoint
CREATE INDEX "ob_identity_key_tenant_domain_hmac_idx" ON "openbeatz_identity"."ob_identity_key" USING btree ("tenant_key","key_domain","key_hmac");--> statement-breakpoint
CREATE INDEX "ob_identity_observation_tenant_record_idx" ON "openbeatz_identity"."ob_identity_observation" USING btree ("tenant_key","source_record_row_id");--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD CONSTRAINT "ob_customer_merged_into_tenant_fk" FOREIGN KEY ("tenant_key","merged_into_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- ─── Identity resolution: handwritten invariants (docs/openbeatz-identity-resolution-spec.md) ───
-- Table numbers: 50011 ob_customer_identity, 50018 ob_identity_edge, 50019 ob_customer_merge_log,
-- 50061 ob_identity_observation, 50062 ob_identity_key, 50063 ob_identity_key_stat,
-- 50064 ob_identity_cannot_link, 50065 ob_identity_cluster, 50066 ob_identity_cluster_member.

-- The SSO account is a source system of its own (`sso:users`).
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
    WHEN 'sso' THEN resource_value = 'sso:users'
    ELSE FALSE
  END;
$$;
--> statement-breakpoint

ALTER TABLE openbeatz_sync.ob_import_run
  DROP CONSTRAINT ob_import_run_system_valid,
  ADD CONSTRAINT ob_import_run_system_valid CHECK (source_system IN ('get', 'ticketpay', 'sso', 'combined'));

ALTER TABLE openbeatz.ob_customer
  DROP CONSTRAINT ob_customer_status_valid,
  ADD CONSTRAINT ob_customer_status_valid CHECK (status IN ('active', 'inactive', 'archived', 'merged')),
  ADD CONSTRAINT ob_customer_merged_into_valid
  CHECK ((status = 'merged') = (merged_into_row_id IS NOT NULL)),
  ADD CONSTRAINT ob_customer_merged_not_self_valid
  CHECK (merged_into_row_id IS NULL OR merged_into_row_id <> row_id);

ALTER TABLE openbeatz_link.ob_customer_source_link
  DROP CONSTRAINT ob_customer_source_link_method_valid,
  ADD CONSTRAINT ob_customer_source_link_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified')),
  ADD CONSTRAINT ob_customer_source_link_rule_evidence_valid
  CHECK (
    link_method <> 'rule_verified'
    OR (identity_member_row_id IS NOT NULL AND evidence_reference ~ '^identity-member:[0-9a-f-]{36}$')
  ),
  ADD CONSTRAINT ob_customer_source_link_identity_role_valid
  CHECK (identity_role IS NULL OR identity_role IN ('buyer', 'holder', 'get_holder', 'chip_user', 'sso_account')),
  ADD CONSTRAINT ob_customer_source_link_identity_member_tenant_fk
  FOREIGN KEY (tenant_key, identity_member_row_id)
  REFERENCES openbeatz_identity.ob_identity_cluster_member (tenant_key, row_id);

ALTER TABLE openbeatz_ledger.ob_posting_line
  DROP CONSTRAINT ob_posting_line_resolution_valid,
  ADD CONSTRAINT ob_posting_line_resolution_valid
  CHECK (
    (relation_resolution = 'unresolved' AND customer_row_id IS NULL AND item_row_id IS NULL AND event_row_id IS NULL)
    OR (relation_resolution IN ('source_verified', 'manual_verified', 'rule_verified')
        AND (customer_row_id IS NOT NULL OR item_row_id IS NOT NULL OR event_row_id IS NOT NULL))
  );
--> statement-breakpoint

-- Source-link resources: `source_verified` customer links may also come from an
-- SSO account, and from a TicketPAY order only if its active buyer observation
-- carries the `sso-user:v1` key. `rule_verified` is limited to the five
-- identity observation resources and to customer links. Only active claims
-- are validated: retiring a link (superseded, rejected) without changing what
-- it claims must always succeed, even when its evidence is gone by now.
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
  IF NEW.link_method = 'rule_verified' AND (
    TG_TABLE_NAME <> 'ob_customer_source_link'
    OR resource_value NOT IN ('ticketpay:shop_orders', 'ticketpay:tickets', 'get:tickets', 'get:tag_assignments', 'sso:users')
  ) THEN
    RAISE EXCEPTION 'A rule-verified link must be a customer link of an identity observation resource';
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

-- A rule-verified link must point at an active cluster member of the same
-- customer: its evidence is the stored decision, never a free-text claim.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_customer_link_identity_member()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  member_status TEXT;
  member_observation UUID;
  cluster_customer UUID;
  observation_record UUID;
BEGIN
  IF NEW.identity_member_row_id IS NULL OR NEW.link_status <> 'active' THEN
    RETURN NEW;
  END IF;
  SELECT member.status, member.observation_row_id, cluster.customer_row_id
    INTO member_status, member_observation, cluster_customer
  FROM openbeatz_identity.ob_identity_cluster_member AS member
  JOIN openbeatz_identity.ob_identity_cluster AS cluster
    ON cluster.tenant_key = member.tenant_key AND cluster.row_id = member.cluster_row_id
  WHERE member.tenant_key = NEW.tenant_key AND member.row_id = NEW.identity_member_row_id;

  IF member_status IS NULL THEN
    RAISE EXCEPTION 'Identity cluster member % is not visible for tenant', NEW.identity_member_row_id;
  END IF;
  IF member_status <> 'active' THEN
    RAISE EXCEPTION 'A customer link may only use an active identity cluster member';
  END IF;
  IF cluster_customer <> NEW.customer_row_id THEN
    RAISE EXCEPTION 'The identity cluster of the member belongs to another customer';
  END IF;
  SELECT source_record_row_id INTO observation_record
  FROM openbeatz_identity.ob_identity_observation
  WHERE tenant_key = NEW.tenant_key AND row_id = member_observation;
  IF observation_record IS DISTINCT FROM NEW.source_record_row_id THEN
    RAISE EXCEPTION 'The identity cluster member observes another source record';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_customer_source_link_identity_member_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_customer_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_customer_link_identity_member();
--> statement-breakpoint

-- Master-link resolution with the new `rule_verified` tier. The
-- `source_verified` branch is unchanged (strict): a rule-verified link never
-- satisfies a source-verified posting.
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
         AND link.link_status = ''active''
         AND (
           link.link_method = $3
           OR ($3 = ''rule_verified'' AND link.link_method IN (''rule_verified'', ''manual_verified'', ''source_verified''))
         )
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
           OR ($3 = ''rule_verified'' AND link.link_method IN (''rule_verified'', ''manual_verified'', ''source_verified'')
               AND relation.relation_method IN (''source_verified'', ''manual_verified''))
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
    ELSIF p_resolution = 'rule_verified' THEN
      IF openbeatz_link.has_master_link(p_tenant, partner, 'rule_verified', p_kind, p_master) THEN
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

-- ─── Identity tables: checks ─────────────────────────────────────────────────

ALTER TABLE openbeatz.ob_customer_identity
  ADD CONSTRAINT ob_customer_identity_type_valid CHECK (identity_type IN ('sso_user')),
  ADD CONSTRAINT ob_customer_identity_hmac_valid CHECK (identity_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_customer_identity_verified_by_valid CHECK (verified_by IN ('sso_login', 'sso_order')),
  ADD CONSTRAINT ob_customer_identity_status_valid CHECK (status IN ('active', 'superseded')),
  ADD CONSTRAINT ob_customer_identity_seen_valid CHECK (last_seen_at >= first_seen_at),
  ADD CONSTRAINT ob_customer_identity_supersession_valid
  CHECK ((status = 'superseded') = (superseded_at IS NOT NULL));

CREATE UNIQUE INDEX ob_active_customer_identity_hmac_unique
  ON openbeatz.ob_customer_identity (tenant_key, identity_hmac)
  WHERE status = 'active';
CREATE UNIQUE INDEX ob_active_customer_identity_customer_unique
  ON openbeatz.ob_customer_identity (tenant_key, customer_row_id)
  WHERE status = 'active';

ALTER TABLE openbeatz_identity.ob_identity_observation
  ADD CONSTRAINT ob_identity_observation_role_valid
  CHECK (role IN ('buyer', 'holder', 'get_holder', 'chip_user', 'sso_account')),
  ADD CONSTRAINT ob_identity_observation_barcode_hmac_valid
  CHECK (admission_barcode_hmac IS NULL OR admission_barcode_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_identity_observation_normalizer_valid CHECK (normalizer_version > 0),
  ADD CONSTRAINT ob_identity_observation_flags_valid
  CHECK (quality_flags <@ ARRAY[
    'email_invalid', 'email_role', 'email_is_buyers', 'dob_suspect', 'dob_sentinel',
    'dob_implausible', 'dob_unparsed', 'phone_invalid', 'name_placeholder', 'organization',
    'personalized', 'get_drift', 'chip_transfer_suspect'
  ]::TEXT[]),
  ADD CONSTRAINT ob_identity_observation_phone_type_valid
  CHECK (phone_type IS NULL OR phone_type IN ('mobile', 'fixed_line', 'other')),
  ADD CONSTRAINT ob_identity_observation_status_valid
  CHECK (status IN ('active', 'superseded', 'erased')),
  ADD CONSTRAINT ob_identity_observation_supersession_valid
  CHECK ((status = 'active') = (superseded_at IS NULL)),
  ADD CONSTRAINT ob_identity_observation_parent_not_self_valid
  CHECK (parent_observation_row_id IS NULL OR parent_observation_row_id <> row_id);

-- The event context may only be a TicketPAY event or a GET project record.
CREATE OR REPLACE FUNCTION openbeatz_identity.validate_observation_event_record()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  resource_value TEXT;
BEGIN
  IF NEW.event_source_record_row_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT source_resource INTO resource_value
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.event_source_record_row_id;
  IF resource_value IS NULL OR resource_value NOT IN ('ticketpay:events', 'get:projects') THEN
    RAISE EXCEPTION 'The event context of an identity observation must be a ticketpay:events or get:projects record';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_identity_observation_event_record_valid
  BEFORE INSERT OR UPDATE ON openbeatz_identity.ob_identity_observation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.validate_observation_event_record();

CREATE UNIQUE INDEX ob_active_identity_observation_unique
  ON openbeatz_identity.ob_identity_observation (tenant_key, source_record_row_id, role)
  WHERE status = 'active';

ALTER TABLE openbeatz_identity.ob_identity_key
  ADD CONSTRAINT ob_identity_key_hmac_valid CHECK (key_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_identity_key_normalizer_valid CHECK (normalizer_version > 0),
  ADD CONSTRAINT ob_identity_key_domain_use_valid
  CHECK (
    (key_use = 'auto' AND key_domain IN (
      'sso-user:v1', 'person-email-name:v1', 'person-email-given-dob:v1',
      'person-name-dob-mobile:v1', 'person-name-dob-zip:v1'))
    OR (key_use = 'review' AND key_domain IN (
      'person-name-mobile:v1', 'person-name-address:v1', 'person-name-dob:v1',
      'person-phonetic-dob:v1', 'person-email-typo:v1', 'person-name-swapped-dob:v1'))
    OR (key_use = 'stat' AND key_domain IN (
      'person-email:v1', 'person-phone:v1', 'person-email-given:v1', 'person-email-dob:v1',
      'person-phone-given:v1', 'person-phone-name:v1'))
    OR (key_use = 'guard' AND key_domain IN ('g-dob:v1', 'g-given:v1'))
  );

ALTER TABLE openbeatz_identity.ob_identity_key_stat
  ADD CONSTRAINT ob_identity_key_stat_domain_valid
  CHECK (key_domain IN ('person-email:v1', 'person-phone:v1')),
  ADD CONSTRAINT ob_identity_key_stat_hmac_valid CHECK (key_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_identity_key_stat_counts_valid
  CHECK (observation_count > 0 AND distinct_given >= 0 AND distinct_family >= 0
         AND distinct_dob >= 0 AND distinct_event >= 0);

ALTER TABLE openbeatz_identity.ob_identity_edge
  ADD CONSTRAINT ob_identity_edge_order_valid CHECK (a_observation_row_id < b_observation_row_id),
  ADD CONSTRAINT ob_identity_edge_rule_valid
  CHECK (rule_id IN (
    'R0_SSO', 'R2_SAME_ORDER_SELF', 'R7_CHIP_SAME_TICKET', 'R4_EMAIL_GIVEN_DOB',
    'R3_EMAIL_FULLNAME', 'R5_NAME_DOB_MOBILE', 'R6_NAME_DOB_ZIP', 'R8_NAME_MOBILE',
    'R9_NAME_CHANGE', 'R10_NAME_ADDRESS', 'R11_NAME_DOB', 'R12_VARIANTS', 'MANUAL')),
  ADD CONSTRAINT ob_identity_edge_rule_version_valid CHECK (rule_version > 0),
  ADD CONSTRAINT ob_identity_edge_domains_valid
  CHECK (matched_key_domains <@ ARRAY[
    'sso-user:v1', 'person-email-name:v1', 'person-email-given-dob:v1',
    'person-name-dob-mobile:v1', 'person-name-dob-zip:v1', 'person-name-mobile:v1',
    'person-name-address:v1', 'person-name-dob:v1', 'person-phonetic-dob:v1',
    'person-email-typo:v1', 'person-name-swapped-dob:v1', 'person-email:v1',
    'person-phone:v1', 'person-email-given:v1', 'person-email-dob:v1',
    'person-phone-given:v1', 'person-phone-name:v1'
  ]::TEXT[]),
  ADD CONSTRAINT ob_identity_edge_decision_valid
  CHECK (decision IN ('auto_link', 'review', 'guard_blocked')),
  ADD CONSTRAINT ob_identity_edge_guard_reason_valid
  CHECK (
    (decision = 'guard_blocked') = (guard_reason IS NOT NULL)
    AND (guard_reason IS NULL OR guard_reason IN (
      'dob_conflict', 'given_conflict', 'sso_conflict', 'cannot_link', 'event_concurrency',
      'size_cap', 'big_bridge', 'bridge', 'organization'))
  ),
  ADD CONSTRAINT ob_identity_edge_review_status_valid
  CHECK (
    (review_status IS NULL OR review_status IN ('pending', 'accepted', 'rejected'))
    AND ((decision <> 'auto_link') = (review_status IS NOT NULL))
  ),
  ADD CONSTRAINT ob_identity_edge_review_evidence_valid
  CHECK (
    (review_status IN ('accepted', 'rejected')
      AND NULLIF(trim(evidence_reference), '') IS NOT NULL
      AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
    OR (COALESCE(review_status, 'pending') = 'pending'
      AND evidence_reference IS NULL AND reviewed_at IS NULL AND reviewed_by IS NULL)
  ),
  ADD CONSTRAINT ob_identity_edge_manual_valid
  CHECK (rule_id <> 'MANUAL' OR review_status IN ('accepted', 'rejected')),
  ADD CONSTRAINT ob_identity_edge_status_valid CHECK (status IN ('active', 'superseded')),
  ADD CONSTRAINT ob_identity_edge_supersession_valid
  CHECK ((status = 'superseded') = (superseded_at IS NOT NULL));

CREATE UNIQUE INDEX ob_active_identity_edge_unique
  ON openbeatz_identity.ob_identity_edge (tenant_key, a_observation_row_id, b_observation_row_id, rule_id)
  WHERE status = 'active';

ALTER TABLE openbeatz_identity.ob_identity_cannot_link
  ADD CONSTRAINT ob_identity_cannot_link_order_valid CHECK (a_observation_row_id < b_observation_row_id),
  ADD CONSTRAINT ob_identity_cannot_link_reason_valid
  CHECK (reason IN ('review_rejected', 'sso_conflict', 'customer_request', 'event_concurrency')),
  ADD CONSTRAINT ob_identity_cannot_link_evidence_valid CHECK (NULLIF(trim(evidence_reference), '') IS NOT NULL);

ALTER TABLE openbeatz_identity.ob_identity_cluster
  ADD CONSTRAINT ob_identity_cluster_generation_valid CHECK (generation > 0),
  ADD CONSTRAINT ob_identity_cluster_verification_valid
  CHECK (verification IN ('rule_verified', 'manual_verified', 'sso_verified')),
  ADD CONSTRAINT ob_identity_cluster_member_count_valid CHECK (member_count > 0);

ALTER TABLE openbeatz_identity.ob_identity_cluster_member
  ADD CONSTRAINT ob_identity_cluster_member_generation_valid CHECK (generation > 0),
  ADD CONSTRAINT ob_identity_cluster_member_status_valid CHECK (status IN ('active', 'superseded')),
  ADD CONSTRAINT ob_identity_cluster_member_supersession_valid
  CHECK ((status = 'superseded') = (superseded_at IS NOT NULL));

CREATE UNIQUE INDEX ob_active_identity_cluster_member_unique
  ON openbeatz_identity.ob_identity_cluster_member (tenant_key, observation_row_id)
  WHERE status = 'active';

ALTER TABLE openbeatz_identity.ob_customer_merge_log
  ADD CONSTRAINT ob_customer_merge_log_kind_valid
  CHECK (kind IN ('merge', 'split', 'sso_attach', 'sso_split', 'erase')),
  ADD CONSTRAINT ob_customer_merge_log_generation_valid
  CHECK (from_generation >= 0 AND to_generation >= from_generation),
  ADD CONSTRAINT ob_customer_merge_log_other_valid
  CHECK (kind IN ('sso_attach', 'erase') OR other_customer_row_id IS NOT NULL);
--> statement-breakpoint

-- ─── Identity tables: triggers ───────────────────────────────────────────────

-- The role of an observation must match the resource of its source record.
CREATE OR REPLACE FUNCTION openbeatz_identity.validate_observation_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  resource_value TEXT;
  expected_resource TEXT;
  revision_record UUID;
BEGIN
  SELECT source_resource INTO resource_value
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;
  IF resource_value IS NULL THEN
    RAISE EXCEPTION 'Identity observation source record is not visible for tenant';
  END IF;
  expected_resource := CASE NEW.role
      WHEN 'buyer' THEN 'ticketpay:shop_orders'
      WHEN 'holder' THEN 'ticketpay:tickets'
      WHEN 'get_holder' THEN 'get:tickets'
      WHEN 'chip_user' THEN 'get:tag_assignments'
      WHEN 'sso_account' THEN 'sso:users'
    END;
  IF resource_value IS DISTINCT FROM expected_resource THEN
    RAISE EXCEPTION 'Identity role % does not match source resource %', NEW.role, resource_value;
  END IF;
  SELECT source_record_row_id INTO revision_record
  FROM openbeatz_link.ob_source_observation
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_observation_row_id;
  IF revision_record IS DISTINCT FROM NEW.source_record_row_id THEN
    RAISE EXCEPTION 'Identity observation revision belongs to another source record';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_identity_observation_role_valid
  BEFORE INSERT OR UPDATE ON openbeatz_identity.ob_identity_observation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.validate_observation_role();

-- Observations change only their lifecycle; keys never change.
CREATE OR REPLACE FUNCTION openbeatz_identity.restrict_observation_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Identity observations are never deleted; set status erased instead';
  END IF;
  IF (NEW.tenant_key, NEW.source_record_row_id, NEW.source_observation_row_id, NEW.role,
      NEW.normalizer_version, NEW.observed_at)
     IS DISTINCT FROM
     (OLD.tenant_key, OLD.source_record_row_id, OLD.source_observation_row_id, OLD.role,
      OLD.normalizer_version, OLD.observed_at) THEN
    RAISE EXCEPTION 'An identity observation is immutable; supersede it with a new one';
  END IF;
  IF OLD.status <> 'active' AND NEW.status = 'active' THEN
    RAISE EXCEPTION 'A superseded or erased identity observation cannot be reactivated';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_identity_observation_restricted
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_identity_observation
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.restrict_observation_update();

CREATE OR REPLACE FUNCTION openbeatz_identity.reject_key_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Identity keys are immutable';
END;
$$;

CREATE TRIGGER ob_identity_key_immutable
  BEFORE UPDATE ON openbeatz_identity.ob_identity_key
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.reject_key_update();

-- Append-only decision log: only the lifecycle (active → superseded, once)
-- and a single review decision (pending → accepted/rejected) may change.
CREATE OR REPLACE FUNCTION openbeatz_identity.restrict_edge_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'The identity decision log is append-only';
  END IF;
  IF (NEW.row_id, NEW.tenant_key, NEW.a_observation_row_id, NEW.b_observation_row_id, NEW.rule_id,
      NEW.rule_version, NEW.matched_key_domains, NEW.decision, NEW.guard_reason, NEW.review_priority,
      NEW.created_in_run_row_id, NEW.created_at, NEW.mapping_version)
     IS DISTINCT FROM
     (OLD.row_id, OLD.tenant_key, OLD.a_observation_row_id, OLD.b_observation_row_id, OLD.rule_id,
      OLD.rule_version, OLD.matched_key_domains, OLD.decision, OLD.guard_reason, OLD.review_priority,
      OLD.created_in_run_row_id, OLD.created_at, OLD.mapping_version) THEN
    RAISE EXCEPTION 'An identity edge decision is immutable';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'active' AND NEW.status = 'superseded') THEN
    RAISE EXCEPTION 'An identity edge may only be superseded once';
  END IF;
  IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at AND OLD.superseded_at IS NOT NULL THEN
    RAISE EXCEPTION 'The supersession time of an identity edge is fixed';
  END IF;
  IF (NEW.review_status, NEW.reviewed_by, NEW.reviewed_at, NEW.evidence_reference)
     IS DISTINCT FROM (OLD.review_status, OLD.reviewed_by, OLD.reviewed_at, OLD.evidence_reference) THEN
    IF OLD.review_status IS DISTINCT FROM 'pending' OR NEW.review_status NOT IN ('accepted', 'rejected') THEN
      RAISE EXCEPTION 'A review decision is taken exactly once, from pending';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_identity_edge_append_only
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_identity_edge
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.restrict_edge_mutation();

CREATE OR REPLACE FUNCTION openbeatz_identity.reject_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER ob_customer_merge_log_append_only
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_customer_merge_log
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.reject_log_mutation();
CREATE TRIGGER ob_identity_cannot_link_append_only
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_identity_cannot_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.reject_log_mutation();

-- Cluster rows change only by retirement; members only by supersession.
CREATE OR REPLACE FUNCTION openbeatz_identity.restrict_cluster_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% rows are never deleted', TG_TABLE_NAME;
  END IF;
  IF TG_TABLE_NAME = 'ob_identity_cluster' THEN
    IF (NEW.row_id, NEW.tenant_key, NEW.generation, NEW.anchor_observation_row_id, NEW.member_count,
        NEW.created_in_run_row_id, NEW.created_at)
       IS DISTINCT FROM
       (OLD.row_id, OLD.tenant_key, OLD.generation, OLD.anchor_observation_row_id, OLD.member_count,
        OLD.created_in_run_row_id, OLD.created_at)
       OR (OLD.retired_in_run_row_id IS NOT NULL AND NEW.retired_in_run_row_id IS DISTINCT FROM OLD.retired_in_run_row_id) THEN
      RAISE EXCEPTION 'An identity cluster changes only its customer (merge) and its retirement';
    END IF;
  ELSE
    IF (NEW.row_id, NEW.tenant_key, NEW.cluster_row_id, NEW.observation_row_id, NEW.joined_via_edge_row_id,
        NEW.generation, NEW.created_at)
       IS DISTINCT FROM
       (OLD.row_id, OLD.tenant_key, OLD.cluster_row_id, OLD.observation_row_id, OLD.joined_via_edge_row_id,
        OLD.generation, OLD.created_at)
       OR (OLD.status = 'superseded' AND NEW.status = 'active') THEN
      RAISE EXCEPTION 'An identity cluster member changes only by supersession';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_identity_cluster_restricted
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_identity_cluster
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.restrict_cluster_mutation();
CREATE TRIGGER ob_identity_cluster_member_restricted
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_identity_cluster_member
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.restrict_cluster_mutation();
--> statement-breakpoint

-- ─── GDPR erasure ────────────────────────────────────────────────────────────

-- Erases one identity observation: every revision of the same source record
-- and role is set to `erased`, its keys (single-attribute HMACs are personal
-- data) and key statistics are deleted, its cluster memberships and matcher
-- links are superseded. The matcher never observes an erased record again.
-- Runs with the owner's rights (the writer role cannot delete keys) and only
-- for the tenant of the current transaction.
CREATE OR REPLACE FUNCTION openbeatz_identity.erase_observation(p_observation_row_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  record_id UUID;
  role_value TEXT;
  erased_rows UUID[];
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to erase an identity observation';
  END IF;
  SELECT source_record_row_id, role INTO record_id, role_value
  FROM openbeatz_identity.ob_identity_observation
  WHERE tenant_key = tenant AND row_id = p_observation_row_id;
  IF record_id IS NULL THEN
    RAISE EXCEPTION 'Identity observation % is not visible for tenant', p_observation_row_id;
  END IF;
  SELECT array_agg(row_id) INTO erased_rows
  FROM openbeatz_identity.ob_identity_observation
  WHERE tenant_key = tenant AND source_record_row_id = record_id AND role = role_value;

  UPDATE openbeatz_identity.ob_identity_observation
     SET status = 'erased', superseded_at = COALESCE(superseded_at, clock_timestamp())
   WHERE tenant_key = tenant AND row_id = ANY(erased_rows) AND status <> 'erased';
  DELETE FROM openbeatz_identity.ob_identity_key_stat AS stat
   USING openbeatz_identity.ob_identity_key AS identity_key
   WHERE stat.tenant_key = tenant AND identity_key.tenant_key = tenant
     AND identity_key.observation_row_id = ANY(erased_rows)
     AND stat.key_domain = identity_key.key_domain AND stat.key_hmac = identity_key.key_hmac;
  DELETE FROM openbeatz_identity.ob_identity_key
   WHERE tenant_key = tenant AND observation_row_id = ANY(erased_rows);
  UPDATE openbeatz_identity.ob_identity_cluster_member
     SET status = 'superseded', superseded_at = clock_timestamp()
   WHERE tenant_key = tenant AND observation_row_id = ANY(erased_rows) AND status = 'active';
  UPDATE openbeatz_link.ob_customer_source_link
     SET link_status = 'superseded', superseded_at = clock_timestamp()
   WHERE tenant_key = tenant AND source_record_row_id = record_id AND identity_role = role_value
     AND link_status = 'active';
  RETURN cardinality(erased_rows);
END;
$$;

-- Erases everything the matcher holds about one customer (and the customers
-- merged into it): all observations of its clusters and matcher links, its SSO
-- identities (superseded), and an `erase` entry in the merge log. Returns the
-- number of erased observation rows.
CREATE OR REPLACE FUNCTION openbeatz_identity.erase_customer(p_customer_row_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  customers UUID[];
  observation_row UUID;
  erased INTEGER := 0;
  run_id UUID;
  current_generation INTEGER;
  scope TEXT := encode(sha256(convert_to('identity-resolution:erase', 'UTF8')), 'hex');
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to erase a customer';
  END IF;
  WITH RECURSIVE family(row_id) AS (
    SELECT row_id FROM openbeatz.ob_customer WHERE tenant_key = tenant AND row_id = p_customer_row_id
    UNION
    SELECT customer.row_id FROM openbeatz.ob_customer AS customer
      JOIN family ON customer.merged_into_row_id = family.row_id
     WHERE customer.tenant_key = tenant
  )
  SELECT array_agg(row_id) INTO customers FROM family;
  IF customers IS NULL THEN
    RAISE EXCEPTION 'Customer % is not visible for tenant', p_customer_row_id;
  END IF;
  FOR observation_row IN
    SELECT DISTINCT ON (observation.source_record_row_id, observation.role) observation.row_id
      FROM openbeatz_identity.ob_identity_observation AS observation
     WHERE observation.tenant_key = tenant AND observation.status <> 'erased'
       AND (EXISTS (
              SELECT 1 FROM openbeatz_identity.ob_identity_cluster_member AS member
                JOIN openbeatz_identity.ob_identity_cluster AS cluster
                  ON cluster.tenant_key = member.tenant_key AND cluster.row_id = member.cluster_row_id
               WHERE member.tenant_key = tenant AND member.observation_row_id = observation.row_id
                 AND cluster.customer_row_id = ANY(customers))
            OR EXISTS (
              SELECT 1 FROM openbeatz_link.ob_customer_source_link AS link
               WHERE link.tenant_key = tenant AND link.source_record_row_id = observation.source_record_row_id
                 AND link.identity_role = observation.role AND link.customer_row_id = ANY(customers)))
  LOOP
    erased := erased + openbeatz_identity.erase_observation(observation_row);
  END LOOP;
  UPDATE openbeatz.ob_customer_identity
     SET status = 'superseded', superseded_at = clock_timestamp()
   WHERE tenant_key = tenant AND customer_row_id = ANY(customers) AND status = 'active';

  INSERT INTO openbeatz_sync.ob_import_run
    (tenant_key, source_system, source_scope_hash, fence, status, started_at, finished_at, published_at)
  VALUES (tenant, 'combined', scope,
          (SELECT COALESCE(MAX(fence), 0) + 1 FROM openbeatz_sync.ob_import_run
            WHERE tenant_key = tenant AND source_system = 'combined' AND source_scope_hash = scope),
          'published', clock_timestamp(), clock_timestamp(), clock_timestamp())
  RETURNING row_id INTO run_id;
  SELECT COALESCE(MAX(generation), 0) INTO current_generation
  FROM openbeatz_identity.ob_identity_cluster WHERE tenant_key = tenant;
  INSERT INTO openbeatz_identity.ob_customer_merge_log
    (tenant_key, run_row_id, kind, surviving_customer_row_id, from_generation, to_generation)
  VALUES (tenant, run_id, 'erase', p_customer_row_id, current_generation, current_generation);
  RETURN erased;
END;
$$;

REVOKE ALL ON FUNCTION openbeatz_identity.erase_observation(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION openbeatz_identity.erase_customer(UUID) FROM PUBLIC;
--> statement-breakpoint

-- ─── RLS and privileges ──────────────────────────────────────────────────────

REVOKE ALL ON SCHEMA openbeatz_identity FROM PUBLIC;

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_customer_identity'),
      ('openbeatz_identity', 'ob_identity_observation'),
      ('openbeatz_identity', 'ob_identity_key'),
      ('openbeatz_identity', 'ob_identity_key_stat'),
      ('openbeatz_identity', 'ob_identity_edge'),
      ('openbeatz_identity', 'ob_identity_cannot_link'),
      ('openbeatz_identity', 'ob_identity_cluster'),
      ('openbeatz_identity', 'ob_identity_cluster_member'),
      ('openbeatz_identity', 'ob_customer_merge_log')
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

-- ─── Reader views (no PII, no HMAC) ──────────────────────────────────────────

-- Resolves merged customers to their survivor, so analytics never double-count.
CREATE VIEW openbeatz_analytics.v_openbeatz_customer_resolved
WITH (security_barrier = true, security_invoker = false)
AS
WITH RECURSIVE chain AS (
  SELECT tenant_key, row_id AS customer_row_id, row_id AS resolved_row_id, merged_into_row_id, 0 AS depth
  FROM openbeatz.ob_customer
  WHERE tenant_key = current_setting('app.tenant_key', true)
  UNION ALL
  SELECT chain.tenant_key, chain.customer_row_id, next.row_id, next.merged_into_row_id, chain.depth + 1
  FROM chain
  JOIN openbeatz.ob_customer AS next
    ON next.tenant_key = chain.tenant_key AND next.row_id = chain.merged_into_row_id
  WHERE chain.depth < 32
)
SELECT DISTINCT ON (chain.tenant_key, chain.customer_row_id)
  chain.tenant_key,
  chain.customer_row_id,
  chain.resolved_row_id AS resolved_customer_row_id,
  resolved.customer_no AS resolved_customer_no,
  chain.depth AS merge_depth
FROM chain
JOIN openbeatz.ob_customer AS resolved
  ON resolved.tenant_key = chain.tenant_key AND resolved.row_id = chain.resolved_row_id
WHERE chain.merged_into_row_id IS NULL
ORDER BY chain.tenant_key, chain.customer_row_id, chain.depth DESC;

CREATE VIEW openbeatz_analytics.v_openbeatz_identity_review_queue
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  edge.tenant_key,
  edge.row_id AS edge_row_id,
  edge.rule_id,
  edge.rule_version,
  edge.matched_key_domains,
  edge.decision,
  edge.guard_reason,
  edge.review_priority AS priority,
  side_a.role AS a_role,
  side_b.role AS b_role,
  side_a.event_row_id AS a_event_row_id,
  side_b.event_row_id AS b_event_row_id,
  side_a.event_source_record_row_id AS a_event_source_record_row_id,
  side_b.event_source_record_row_id AS b_event_source_record_row_id,
  side_a.quality_flags AS a_quality_flags,
  side_b.quality_flags AS b_quality_flags,
  edge.created_at
FROM openbeatz_identity.ob_identity_edge AS edge
JOIN openbeatz_identity.ob_identity_observation AS side_a
  ON side_a.tenant_key = edge.tenant_key AND side_a.row_id = edge.a_observation_row_id
JOIN openbeatz_identity.ob_identity_observation AS side_b
  ON side_b.tenant_key = edge.tenant_key AND side_b.row_id = edge.b_observation_row_id
WHERE edge.tenant_key = current_setting('app.tenant_key', true)
  AND edge.status = 'active'
  AND edge.review_status = 'pending';

CREATE VIEW openbeatz_analytics.v_openbeatz_customer_identity
WITH (security_barrier = true, security_invoker = false)
AS
WITH members AS (
  SELECT cluster.tenant_key, cluster.customer_row_id, cluster.verification, observation.role
  FROM openbeatz_identity.ob_identity_cluster AS cluster
  JOIN openbeatz_identity.ob_identity_cluster_member AS member
    ON member.tenant_key = cluster.tenant_key AND member.cluster_row_id = cluster.row_id
   AND member.status = 'active'
  JOIN openbeatz_identity.ob_identity_observation AS observation
    ON observation.tenant_key = member.tenant_key AND observation.row_id = member.observation_row_id
  WHERE cluster.tenant_key = current_setting('app.tenant_key', true)
    AND cluster.retired_in_run_row_id IS NULL
), links AS (
  SELECT tenant_key, customer_row_id,
    COUNT(*) FILTER (WHERE link_method = 'source_verified')::INTEGER AS source_verified_links,
    COUNT(*) FILTER (WHERE link_method = 'manual_verified')::INTEGER AS manual_verified_links,
    COUNT(*) FILTER (WHERE link_method = 'rule_verified')::INTEGER AS rule_verified_links
  FROM openbeatz_link.ob_customer_source_link
  WHERE tenant_key = current_setting('app.tenant_key', true) AND link_status = 'active'
  GROUP BY tenant_key, customer_row_id
), sso AS (
  SELECT tenant_key, customer_row_id, TRUE AS has_sso
  FROM openbeatz.ob_customer_identity
  WHERE tenant_key = current_setting('app.tenant_key', true) AND status = 'active'
)
SELECT
  customer.tenant_key,
  customer.row_id AS customer_row_id,
  customer.customer_no,
  customer.customer_kind,
  customer.status,
  CASE
    WHEN COALESCE(sso.has_sso, FALSE) OR bool_or(members.verification = 'sso_verified') THEN 'sso_verified'
    WHEN bool_or(members.verification = 'manual_verified') THEN 'manual_verified'
    WHEN COUNT(members.role) > 0 THEN 'rule_verified'
    ELSE 'unverified'
  END AS identity_confidence,
  COUNT(members.role) FILTER (WHERE members.role = 'buyer')::INTEGER AS buyer_count,
  COUNT(members.role) FILTER (WHERE members.role = 'holder')::INTEGER AS holder_count,
  COUNT(members.role) FILTER (WHERE members.role = 'get_holder')::INTEGER AS get_holder_count,
  COUNT(members.role) FILTER (WHERE members.role = 'chip_user')::INTEGER AS chip_user_count,
  COUNT(members.role) FILTER (WHERE members.role = 'sso_account')::INTEGER AS sso_account_count,
  COALESCE(links.source_verified_links, 0) AS source_verified_links,
  COALESCE(links.manual_verified_links, 0) AS manual_verified_links,
  COALESCE(links.rule_verified_links, 0) AS rule_verified_links
FROM openbeatz.ob_customer AS customer
LEFT JOIN members
  ON members.tenant_key = customer.tenant_key AND members.customer_row_id = customer.row_id
LEFT JOIN links
  ON links.tenant_key = customer.tenant_key AND links.customer_row_id = customer.row_id
LEFT JOIN sso
  ON sso.tenant_key = customer.tenant_key AND sso.customer_row_id = customer.row_id
WHERE customer.tenant_key = current_setting('app.tenant_key', true)
  AND customer.status <> 'merged'
GROUP BY customer.tenant_key, customer.row_id, customer.customer_no, customer.customer_kind,
  customer.status, sso.has_sso, links.source_verified_links, links.manual_verified_links,
  links.rule_verified_links;

-- Customer → TicketPAY order → ticket → GET ticket → chip session → GET
-- transaction, with the method of every hop. Only structural source records.
CREATE VIEW openbeatz_analytics.v_openbeatz_customer_journey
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
 AND transaction_relation.relation_kind = 'transaction'
 AND transaction_relation.relation_status = 'active'
WHERE link.tenant_key = current_setting('app.tenant_key', true)
  AND link.link_status = 'active';

CREATE VIEW openbeatz_analytics.v_openbeatz_identity_quality
WITH (security_barrier = true, security_invoker = false)
AS
WITH observations AS (
  SELECT *
  FROM openbeatz_identity.ob_identity_observation
  WHERE tenant_key = current_setting('app.tenant_key', true) AND status = 'active'
), members AS (
  SELECT member.tenant_key, member.cluster_row_id, member.observation_row_id
  FROM openbeatz_identity.ob_identity_cluster_member AS member
  WHERE member.tenant_key = current_setting('app.tenant_key', true) AND member.status = 'active'
), dob_conflicts AS (
  SELECT members.cluster_row_id
  FROM members
  JOIN openbeatz_identity.ob_identity_key AS identity_key
    ON identity_key.tenant_key = members.tenant_key
   AND identity_key.observation_row_id = members.observation_row_id
   AND identity_key.key_domain = 'g-dob:v1'
  GROUP BY members.cluster_row_id
  HAVING COUNT(DISTINCT identity_key.key_hmac) > 1
), concurrency AS (
  SELECT DISTINCT members.cluster_row_id
  FROM members
  JOIN observations
    ON observations.row_id = members.observation_row_id
  WHERE observations.role IN ('holder', 'chip_user') AND observations.admitted
    AND observations.admission_barcode_hmac IS NOT NULL
    AND COALESCE(observations.event_row_id, observations.event_source_record_row_id) IS NOT NULL
  GROUP BY members.cluster_row_id,
    COALESCE(observations.event_row_id, observations.event_source_record_row_id)
  HAVING COUNT(DISTINCT observations.admission_barcode_hmac) > 1
), stats AS (
  SELECT COUNT(*) AS keys, COUNT(*) FILTER (WHERE shared) AS shared_keys
  FROM openbeatz_identity.ob_identity_key_stat
  WHERE tenant_key = current_setting('app.tenant_key', true)
), backlog AS (
  SELECT jsonb_object_agg(rule_id, pending) AS per_rule
  FROM (
    SELECT rule_id, COUNT(*) AS pending
    FROM openbeatz_identity.ob_identity_edge
    WHERE tenant_key = current_setting('app.tenant_key', true)
      AND status = 'active' AND review_status = 'pending'
    GROUP BY rule_id
  ) AS per_rule
)
SELECT
  current_setting('app.tenant_key', true) AS tenant_key,
  (SELECT COUNT(*) FROM observations) AS observation_count,
  (SELECT jsonb_object_agg(role, count) FROM (
     SELECT role, COUNT(*) AS count FROM observations GROUP BY role) AS per_role) AS observations_per_role,
  (SELECT jsonb_object_agg(flag, count) FROM (
     SELECT unnest(quality_flags) AS flag, COUNT(*) AS count FROM observations GROUP BY 1) AS per_flag) AS quality_flag_counts,
  CASE WHEN stats.keys = 0 THEN 0 ELSE ROUND(stats.shared_keys::NUMERIC / stats.keys, 4) END AS shared_key_rate,
  (SELECT COUNT(*) FROM dob_conflicts) AS clusters_breaking_g1,
  (SELECT COUNT(*) FROM concurrency) AS clusters_breaking_g5,
  COALESCE(backlog.per_rule, '{}'::jsonb) AS review_backlog_per_rule
FROM stats CROSS JOIN backlog;

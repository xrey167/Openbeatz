CREATE TABLE "openbeatz_identity"."ob_consent_source_signal" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"observation_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"role" text NOT NULL,
	"source_field" text NOT NULL,
	"signal" text NOT NULL,
	"value_class" text,
	"source_observed_at" timestamp with time zone NOT NULL,
	"evidence_status" text DEFAULT 'source_flag_unverified' NOT NULL,
	"forwarded_run_row_id" uuid,
	"forward_outcome" text,
	CONSTRAINT "ob_consent_source_signal_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer_attribute_def" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"attribute_code" text NOT NULL,
	"description" text NOT NULL,
	"value_type" text NOT NULL,
	"allowed_values" text[],
	"int_min" integer,
	"int_max" integer,
	"sensitivity" text NOT NULL,
	"source_rank" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ordering_mode" text DEFAULT 'precedence_first' NOT NULL,
	"retention_months" integer NOT NULL,
	"default_purpose_code" text NOT NULL,
	"requires_event" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_customer_attribute_def_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_attribute_def_tenant_code_unique" UNIQUE("tenant_key","attribute_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer_attribute_entry" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint GENERATED ALWAYS AS IDENTITY (sequence name "openbeatz"."ob_customer_attribute_entry_entry_no_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_row_id" uuid NOT NULL,
	"attribute_code" text NOT NULL,
	"event_row_id" uuid,
	"entry_type" text NOT NULL,
	"value_code" text,
	"value_bool" boolean,
	"value_int" integer,
	"source_role" text NOT NULL,
	"observation_attribute_row_id" uuid,
	"candidate_count" integer DEFAULT 1 NOT NULL,
	"conflict_flag" boolean DEFAULT false NOT NULL,
	"purpose_code" text NOT NULL,
	"retention_until" date NOT NULL,
	"reverses_entry_no" bigint,
	"calc_run_row_id" uuid NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ob_customer_attribute_entry_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_attribute_entry_tenant_no_unique" UNIQUE("tenant_key","entry_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer_consent_projection" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint GENERATED ALWAYS AS IDENTITY (sequence name "openbeatz"."ob_customer_consent_projection_entry_no_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_row_id" uuid NOT NULL,
	"odoo_link_row_id" uuid NOT NULL,
	"record_kind" text NOT NULL,
	"channel" text NOT NULL,
	"odoo_purpose" text,
	"status" text,
	"evidence_status" text,
	"consent_source" text,
	"processing_source" text,
	"legal_basis" text,
	"text_version" text,
	"text_sha256" text,
	"doi_status" text,
	"suppression_reason" text,
	"unsubscribe_source" text,
	"preference_code" text,
	"odoo_occurred_at" timestamp with time zone NOT NULL,
	"odoo_revoked_at" timestamp with time zone,
	"odoo_reference" text NOT NULL,
	"import_run_row_id" uuid NOT NULL,
	CONSTRAINT "ob_customer_consent_projection_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_consent_projection_ref_unique" UNIQUE("tenant_key","odoo_reference","record_kind")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer_engagement_entry" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"odoo_link_row_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"event_type" text NOT NULL,
	"campaign_code" text,
	"attributed_revenue_cents" bigint,
	"odoo_reference" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"import_run_row_id" uuid NOT NULL,
	CONSTRAINT "ob_customer_engagement_entry_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_engagement_entry_ref_unique" UNIQUE("tenant_key","odoo_reference","event_type")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_customer_event_stat" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"ir_run_row_id" uuid,
	"edition_no" integer NOT NULL,
	"bought_flag" boolean DEFAULT false NOT NULL,
	"held_flag" boolean DEFAULT false NOT NULL,
	"attended_flag" boolean DEFAULT false NOT NULL,
	"attendance_measurable" boolean DEFAULT false NOT NULL,
	"orders_count" integer DEFAULT 0 NOT NULL,
	"tickets_bought_count" integer DEFAULT 0 NOT NULL,
	"tickets_held_count" integer DEFAULT 0 NOT NULL,
	"ticket_net_cents" bigint DEFAULT 0 NOT NULL,
	"cashless_spend_cents" bigint,
	"tickets_for_others" integer DEFAULT 0 NOT NULL,
	"distinct_other_holders" integer DEFAULT 0 NOT NULL,
	"repersonalized_out_to_other" integer DEFAULT 0 NOT NULL,
	"retention_until" date NOT NULL,
	CONSTRAINT "ob_customer_event_stat_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_event_stat_tenant_run_customer_edition_unique" UNIQUE("tenant_key","calc_run_row_id","customer_row_id","edition_event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_customer_kpi_snapshot" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"ir_run_row_id" uuid,
	"calc_version_code" text NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"lifecycle_stage" text NOT NULL,
	"lifecycle_stage_prev" text,
	"lifecycle_changed_at" date,
	"is_prospect" boolean DEFAULT false NOT NULL,
	"primary_role" text,
	"first_edition_no" integer,
	"last_edition_no" integer,
	"editions_purchased_count" integer DEFAULT 0 NOT NULL,
	"editions_participated_count" integer DEFAULT 0 NOT NULL,
	"editions_attended_count" integer DEFAULT 0 NOT NULL,
	"recency_editions" integer,
	"recency_days" integer,
	"frequency_value" integer,
	"monetary_cents" bigint,
	"r_score" smallint,
	"f_score" smallint,
	"m_score" smallint,
	"rfm_code" text,
	"rfm_segment_code" text,
	"clv_realized_cents" bigint,
	"clv_band" text,
	"has_ticketpay" boolean DEFAULT false NOT NULL,
	"has_get_ticket" boolean DEFAULT false NOT NULL,
	"has_chip" boolean DEFAULT false NOT NULL,
	"retention_until" date NOT NULL,
	CONSTRAINT "ob_customer_kpi_snapshot_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_kpi_snapshot_tenant_run_customer_unique" UNIQUE("tenant_key","calc_run_row_id","customer_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_customer_odoo_link" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"odoo_database" text NOT NULL,
	"odoo_partner_id" integer NOT NULL,
	"external_id" text NOT NULL,
	"link_method" text NOT NULL,
	"status" text NOT NULL,
	"linked_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"evidence_reference" text NOT NULL,
	CONSTRAINT "ob_customer_odoo_link_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_identity"."ob_observation_attribute" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"observation_row_id" uuid NOT NULL,
	"attribute_code" text NOT NULL,
	"event_row_id" uuid,
	"value_code" text,
	"value_bool" boolean,
	"value_int" integer,
	"quality_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"normalizer_version" integer NOT NULL,
	"ir_run_row_id" uuid NOT NULL,
	"derived_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_observation_attribute_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_postal_area" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"country_code" text NOT NULL,
	"postal_area2" text NOT NULL,
	"state_code" text,
	"centroid_latitude" numeric(9, 6),
	"centroid_longitude" numeric(9, 6),
	"license_reference" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_postal_area_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_postal_area_tenant_country_area_unique" UNIQUE("tenant_key","country_code","postal_area2")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_privacy_request" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"request_no" bigint GENERATED ALWAYS AS IDENTITY (sequence name "openbeatz"."ob_privacy_request_request_no_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_row_id" uuid NOT NULL,
	"request_kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"due_at" date NOT NULL,
	"completed_at" timestamp with time zone,
	"case_reference" text NOT NULL,
	"restriction_reason" text,
	"result_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_access_report_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_privacy_request_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_privacy_request_tenant_no_unique" UNIQUE("tenant_key","request_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_processing_purpose" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"purpose_code" text NOT NULL,
	"description" text NOT NULL,
	"is_marketing" boolean DEFAULT false NOT NULL,
	"profiling" boolean DEFAULT false NOT NULL,
	"min_age_years" smallint,
	"min_cell_size" integer,
	"legal_basis_code" text NOT NULL,
	"requires_doi" boolean DEFAULT false NOT NULL,
	"allowed_sensitivity" text[] DEFAULT '{K3,K4}'::text[] NOT NULL,
	"retention_months" integer,
	"active" boolean DEFAULT true NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_processing_purpose_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_processing_purpose_tenant_code_unique" UNIQUE("tenant_key","purpose_code")
);
--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run" ADD COLUMN "ir_run_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "customer_class" text DEFAULT 'consumer' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "customer_class_source" text DEFAULT 'derived' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "blocked_scope" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "restricted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "restriction_reason" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "marketing_objection_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "profiling_objection_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "erased_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "last_modified_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "created_in_run_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "last_profile_run_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "privacy_blocked" boolean GENERATED ALWAYS AS ((status IN ('restricted', 'erased') OR blocked_scope = 'all')) STORED;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "marketing_blocked" boolean GENERATED ALWAYS AS ((status IN ('restricted', 'erased') OR blocked_scope = 'all' OR marketing_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing'))) STORED;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "profiling_blocked" boolean GENERATED ALWAYS AS ((status IN ('restricted', 'erased') OR blocked_scope = 'all' OR marketing_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing') OR profiling_objection_at IS NOT NULL OR blocked_scope IN ('all', 'marketing', 'profiling'))) STORED;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "is_test" boolean GENERATED ALWAYS AS ((customer_class = 'test')) STORED;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer" ADD COLUMN "is_internal" boolean GENERATED ALWAYS AS ((customer_class = 'internal')) STORED;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_consent_source_signal" ADD CONSTRAINT "ob_consent_source_signal_observation_tenant_fk" FOREIGN KEY ("tenant_key","observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_consent_source_signal" ADD CONSTRAINT "ob_consent_source_signal_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_consent_source_signal" ADD CONSTRAINT "ob_consent_source_signal_run_tenant_fk" FOREIGN KEY ("tenant_key","forwarded_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_def" ADD CONSTRAINT "ob_customer_attribute_def_purpose_tenant_fk" FOREIGN KEY ("tenant_key","default_purpose_code") REFERENCES "openbeatz"."ob_processing_purpose"("tenant_key","purpose_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_definition_tenant_fk" FOREIGN KEY ("tenant_key","attribute_code") REFERENCES "openbeatz"."ob_customer_attribute_def"("tenant_key","attribute_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_observation_attribute_tenant_fk" FOREIGN KEY ("tenant_key","observation_attribute_row_id") REFERENCES "openbeatz_identity"."ob_observation_attribute"("tenant_key","row_id") ON DELETE SET NULL ("observation_attribute_row_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_purpose_tenant_fk" FOREIGN KEY ("tenant_key","purpose_code") REFERENCES "openbeatz"."ob_processing_purpose"("tenant_key","purpose_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_reverses_tenant_fk" FOREIGN KEY ("tenant_key","reverses_entry_no") REFERENCES "openbeatz"."ob_customer_attribute_entry"("tenant_key","entry_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_attribute_entry" ADD CONSTRAINT "ob_customer_attribute_entry_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_consent_projection" ADD CONSTRAINT "ob_customer_consent_projection_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_consent_projection" ADD CONSTRAINT "ob_customer_consent_projection_link_tenant_fk" FOREIGN KEY ("tenant_key","odoo_link_row_id") REFERENCES "openbeatz_link"."ob_customer_odoo_link"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_consent_projection" ADD CONSTRAINT "ob_customer_consent_projection_run_tenant_fk" FOREIGN KEY ("tenant_key","import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_engagement_entry" ADD CONSTRAINT "ob_customer_engagement_entry_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_engagement_entry" ADD CONSTRAINT "ob_customer_engagement_entry_link_tenant_fk" FOREIGN KEY ("tenant_key","odoo_link_row_id") REFERENCES "openbeatz_link"."ob_customer_odoo_link"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_customer_engagement_entry" ADD CONSTRAINT "ob_customer_engagement_entry_run_tenant_fk" FOREIGN KEY ("tenant_key","import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_event_stat" ADD CONSTRAINT "ob_customer_event_stat_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_event_stat" ADD CONSTRAINT "ob_customer_event_stat_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_event_stat" ADD CONSTRAINT "ob_customer_event_stat_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_event_stat" ADD CONSTRAINT "ob_customer_event_stat_ir_run_tenant_fk" FOREIGN KEY ("tenant_key","ir_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_kpi_snapshot" ADD CONSTRAINT "ob_customer_kpi_snapshot_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_kpi_snapshot" ADD CONSTRAINT "ob_customer_kpi_snapshot_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_kpi_snapshot" ADD CONSTRAINT "ob_customer_kpi_snapshot_ir_run_tenant_fk" FOREIGN KEY ("tenant_key","ir_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_kpi_snapshot" ADD CONSTRAINT "ob_customer_kpi_snapshot_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_customer_odoo_link" ADD CONSTRAINT "ob_customer_odoo_link_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_observation_attribute" ADD CONSTRAINT "ob_observation_attribute_observation_tenant_fk" FOREIGN KEY ("tenant_key","observation_row_id") REFERENCES "openbeatz_identity"."ob_identity_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_observation_attribute" ADD CONSTRAINT "ob_observation_attribute_definition_tenant_fk" FOREIGN KEY ("tenant_key","attribute_code") REFERENCES "openbeatz"."ob_customer_attribute_def"("tenant_key","attribute_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_observation_attribute" ADD CONSTRAINT "ob_observation_attribute_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_identity"."ob_observation_attribute" ADD CONSTRAINT "ob_observation_attribute_run_tenant_fk" FOREIGN KEY ("tenant_key","ir_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_privacy_request" ADD CONSTRAINT "ob_privacy_request_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_consent_source_signal_tenant_observation_idx" ON "openbeatz_identity"."ob_consent_source_signal" USING btree ("tenant_key","observation_row_id");--> statement-breakpoint
CREATE INDEX "ob_customer_attribute_entry_tenant_customer_attribute_idx" ON "openbeatz"."ob_customer_attribute_entry" USING btree ("tenant_key","customer_row_id","attribute_code","entry_no" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_customer_consent_projection_tenant_customer_idx" ON "openbeatz"."ob_customer_consent_projection" USING btree ("tenant_key","customer_row_id","channel");--> statement-breakpoint
CREATE INDEX "ob_customer_engagement_entry_tenant_customer_idx" ON "openbeatz"."ob_customer_engagement_entry" USING btree ("tenant_key","customer_row_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_customer_event_stat_tenant_customer_idx" ON "openbeatz_analytics"."ob_customer_event_stat" USING btree ("tenant_key","customer_row_id");--> statement-breakpoint
CREATE INDEX "ob_customer_kpi_snapshot_tenant_customer_idx" ON "openbeatz_analytics"."ob_customer_kpi_snapshot" USING btree ("tenant_key","customer_row_id","as_of" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_customer_odoo_link_tenant_customer_idx" ON "openbeatz_link"."ob_customer_odoo_link" USING btree ("tenant_key","customer_row_id");--> statement-breakpoint
CREATE INDEX "ob_observation_attribute_tenant_observation_idx" ON "openbeatz_identity"."ob_observation_attribute" USING btree ("tenant_key","observation_row_id");--> statement-breakpoint
CREATE INDEX "ob_privacy_request_tenant_customer_idx" ON "openbeatz"."ob_privacy_request" USING btree ("tenant_key","customer_row_id");--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run" ADD CONSTRAINT "ob_calc_run_ir_run_tenant_fk" FOREIGN KEY ("tenant_key","ir_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint

-- ─── Customer card (spec docs/openbeatz-customer-card-spec.md, stage 4) ──────
-- Hand-written part. The statements above are generated by drizzle-kit; the
-- generated foreign key from the attribute entry to the observation attribute
-- was changed to ON DELETE SET NULL so that an erasure of an observation is not
-- blocked by entries derived from it.

-- ─── Privacy request guard ───────────────────────────────────────────────────
-- Personal-data protection fields and append-only rows may only change while a
-- privacy request of the current tenant is in progress. The request is named by
-- the transaction-local setting `openbeatz.privacy_request_row_id`, which
-- `execute_privacy_request` sets. The request table itself is writable by the
-- privacy officer only, so the setting cannot be forged by the store writer.
CREATE FUNCTION openbeatz.privacy_request_active()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM openbeatz.ob_privacy_request AS request
     WHERE request.tenant_key = current_setting('app.tenant_key', true)
       AND request.row_id::text = current_setting('openbeatz.privacy_request_row_id', true)
       AND request.status = 'in_progress'
  );
$$;

-- Append-only rows may be changed or removed only by an erasure: the erase flag
-- and an active privacy request must both be present.
CREATE FUNCTION openbeatz.reject_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_setting('openbeatz.privacy_erase', true) = 'on' AND openbeatz.privacy_request_active() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only; % is only allowed during a privacy erasure', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

-- Pure helpers for CHECK constraints.
CREATE FUNCTION openbeatz.attribute_source_rank_valid(source_rank JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_typeof(source_rank) = 'object'
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_each(source_rank) AS ranking(role_name, rank_value)
        WHERE ranking.role_name NOT IN ('buyer', 'holder', 'get_holder', 'chip_user', 'sso_account')
           OR jsonb_typeof(ranking.rank_value) <> 'number'
           OR ranking.rank_value::text !~ '^[1-9][0-9]{0,2}$'
     );
$$;

CREATE FUNCTION openbeatz.attribute_value_codes_valid(value_codes TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT cardinality(value_codes) > 0
     AND NOT EXISTS (
       SELECT 1 FROM unnest(value_codes) AS listed(value_code)
        WHERE listed.value_code IS NULL
           OR listed.value_code !~ '^[A-Z0-9][A-Z0-9_+\-]{0,31}$'
           OR listed.value_code ~ '[0-9]{5,}'
     );
$$;

CREATE FUNCTION openbeatz.touch_last_modified_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.last_modified_at := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ─── 50010 OB Customer ───────────────────────────────────────────────────────
-- Existing rows get neutral display names and no country for persons before the
-- new CHECK constraints apply. RLS is lifted for the owner only for the backfill.
ALTER TABLE openbeatz.ob_customer NO FORCE ROW LEVEL SECURITY;

UPDATE openbeatz.ob_customer AS customer
   SET created_at = COALESCE(
         (SELECT MIN(cluster.created_at) FROM openbeatz_identity.ob_identity_cluster AS cluster
           WHERE cluster.tenant_key = customer.tenant_key AND cluster.customer_row_id = customer.row_id),
         customer.observed_at),
       display_name = CASE
         WHEN customer.customer_kind = 'organization'
           THEN COALESCE(NULLIF(btrim(replace(customer.display_name, '@', ' ')), ''), 'Kunde ' || customer.customer_no)
         ELSE 'Kunde ' || customer.customer_no
       END,
       country_code = CASE WHEN customer.customer_kind = 'organization' THEN customer.country_code END;

UPDATE openbeatz.ob_customer SET last_modified_at = created_at;

ALTER TABLE openbeatz.ob_customer FORCE ROW LEVEL SECURITY;

ALTER TABLE openbeatz.ob_customer
  DROP CONSTRAINT ob_customer_status_valid,
  DROP CONSTRAINT ob_customer_source_of_truth_valid,
  ADD CONSTRAINT ob_customer_status_valid
    CHECK (status IN ('active', 'inactive', 'archived', 'merged', 'restricted', 'erased')),
  ADD CONSTRAINT ob_customer_source_of_truth_valid
    CHECK (source_of_truth IN ('manual', 'get', 'ticketpay', 'mixed', 'sso', 'odoo')),
  ADD CONSTRAINT ob_customer_class_valid
    CHECK (customer_class IN ('consumer', 'guest_only', 'accredited', 'organization', 'internal', 'test')),
  ADD CONSTRAINT ob_customer_class_source_valid
    CHECK (customer_class_source IN ('derived', 'manual')),
  ADD CONSTRAINT ob_customer_blocked_scope_valid
    CHECK (blocked_scope IN ('', 'marketing', 'profiling', 'all')),
  ADD CONSTRAINT ob_customer_restriction_reason_valid
    CHECK (restriction_reason IS NULL OR restriction_reason IN ('art18', 'dispute', 'legal_hold')),
  ADD CONSTRAINT ob_customer_display_name_neutral_valid
    CHECK ((customer_kind IN ('person', 'unknown') AND display_name ~ '^Kunde [0-9]+$')
        OR (customer_kind = 'organization' AND display_name !~ '@')),
  ADD CONSTRAINT ob_customer_country_org_only_valid
    CHECK (customer_kind = 'organization' OR country_code IS NULL),
  ADD CONSTRAINT ob_customer_erased_valid
    CHECK ((status = 'erased') = (erased_at IS NOT NULL)),
  ADD CONSTRAINT ob_customer_restricted_valid
    CHECK (status <> 'restricted' OR (restricted_at IS NOT NULL AND restriction_reason IS NOT NULL));

ALTER TABLE openbeatz.ob_customer
  ADD CONSTRAINT ob_customer_created_in_run_tenant_fk
    FOREIGN KEY (tenant_key, created_in_run_row_id) REFERENCES openbeatz_sync.ob_import_run (tenant_key, row_id),
  ADD CONSTRAINT ob_customer_last_profile_run_tenant_fk
    FOREIGN KEY (tenant_key, last_profile_run_row_id) REFERENCES openbeatz_sync.ob_calc_run (tenant_key, row_id);
--> statement-breakpoint

CREATE FUNCTION openbeatz.guard_customer_privacy_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  protected_change BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    protected_change := NEW.status IN ('restricted', 'erased') OR NEW.blocked_scope <> ''
      OR NEW.restricted_at IS NOT NULL OR NEW.restriction_reason IS NOT NULL
      OR NEW.marketing_objection_at IS NOT NULL OR NEW.profiling_objection_at IS NOT NULL
      OR NEW.erased_at IS NOT NULL;
  ELSE
    protected_change :=
         (NEW.status IS DISTINCT FROM OLD.status
            AND (NEW.status IN ('restricted', 'erased') OR OLD.status IN ('restricted', 'erased')))
      OR NEW.blocked_scope IS DISTINCT FROM OLD.blocked_scope
      OR NEW.restricted_at IS DISTINCT FROM OLD.restricted_at
      OR NEW.restriction_reason IS DISTINCT FROM OLD.restriction_reason
      OR NEW.marketing_objection_at IS DISTINCT FROM OLD.marketing_objection_at
      OR NEW.profiling_objection_at IS DISTINCT FROM OLD.profiling_objection_at
      OR NEW.erased_at IS DISTINCT FROM OLD.erased_at;
  END IF;
  -- merge_customers moves the privacy state onto the survivor and runs as the table owner with this flag set;
  -- the flag alone gives no other role a way around the guard.
  IF protected_change AND current_setting('openbeatz.customer_merge', true) = 'on'
     AND current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = TG_RELID) THEN
    RETURN NEW;
  END IF;
  IF protected_change AND NOT openbeatz.privacy_request_active() THEN
    RAISE EXCEPTION 'Privacy fields of a customer change only through an active privacy request'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_customer_privacy_fields_guard
  BEFORE INSERT OR UPDATE ON openbeatz.ob_customer
  FOR EACH ROW EXECUTE FUNCTION openbeatz.guard_customer_privacy_fields();

CREATE TRIGGER ob_customer_last_modified
  BEFORE UPDATE ON openbeatz.ob_customer
  FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_last_modified_at();
--> statement-breakpoint

-- ─── Job codes and quality flags ─────────────────────────────────────────────
ALTER TABLE openbeatz_sync.ob_calc_run
  DROP CONSTRAINT ob_calc_run_job_code_check,
  ADD CONSTRAINT ob_calc_run_job_code_check CHECK (job_code IN (
    'analytics_prepare', 'stage_extract', 'dim_refresh', 'fact_ticketpay', 'fact_get', 'fact_admission',
    'agg_build', 'reconciliation', 'quality_gate', 'publish', 'customer_map', 'lifecycle_project',
    'customer_event_stats', 'customer_lifecycle', 'cohort_stats', 'customer_kpi', 'publish_customer',
    'segment_eval', 'segment_export', 'report_publish', 'privacy_execute', 'retention_purge',
    'purge_calc_run', 'customer_attributes', 'odoo_contact_sync', 'consent_project',
    'engagement_import', 'profile_export'));

ALTER TABLE openbeatz_analytics.ob_quality_check
  DROP CONSTRAINT ob_quality_check_applies_to_job_check,
  ADD CONSTRAINT ob_quality_check_applies_to_job_check CHECK (applies_to_job IS NULL OR applies_to_job IN (
    'analytics_prepare', 'stage_extract', 'dim_refresh', 'fact_ticketpay', 'fact_get', 'fact_admission',
    'agg_build', 'reconciliation', 'quality_gate', 'publish', 'customer_map', 'lifecycle_project',
    'customer_event_stats', 'customer_lifecycle', 'cohort_stats', 'customer_kpi', 'publish_customer',
    'segment_eval', 'segment_export', 'report_publish', 'privacy_execute', 'retention_purge',
    'purge_calc_run', 'customer_attributes', 'odoo_contact_sync', 'consent_project',
    'engagement_import', 'profile_export'));

ALTER TABLE openbeatz_identity.ob_identity_observation
  DROP CONSTRAINT ob_identity_observation_flags_valid,
  ADD CONSTRAINT ob_identity_observation_flags_valid CHECK (quality_flags <@ ARRAY[
    'email_invalid', 'email_role', 'email_is_buyers', 'dob_suspect', 'dob_sentinel', 'dob_implausible',
    'dob_unparsed', 'phone_invalid', 'name_placeholder', 'organization', 'personalized', 'get_drift',
    'chip_transfer_suspect', 'holder_dob_is_buyers', 'holder_address_is_buyers', 'shared_ticket',
    'accredited', 'guest_list']::TEXT[]);
--> statement-breakpoint

-- ─── 50005 Processing purpose, 50006 attribute catalogue, 50009 postal area ──
ALTER TABLE openbeatz.ob_processing_purpose
  ADD CONSTRAINT ob_processing_purpose_code_valid CHECK (purpose_code ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  ADD CONSTRAINT ob_processing_purpose_legal_basis_valid CHECK (legal_basis_code IN ('a', 'b', 'c', 'f', 'f_or_a')),
  ADD CONSTRAINT ob_processing_purpose_min_age_valid CHECK (min_age_years IS NULL OR min_age_years BETWEEN 0 AND 120),
  ADD CONSTRAINT ob_processing_purpose_min_cell_valid CHECK (min_cell_size IS NULL OR min_cell_size > 0),
  ADD CONSTRAINT ob_processing_purpose_sensitivity_valid
    CHECK (allowed_sensitivity <@ ARRAY['K1', 'K2', 'K3', 'K4']::TEXT[]),
  ADD CONSTRAINT ob_processing_purpose_retention_valid CHECK (retention_months IS NULL OR retention_months > 0),
  ADD CONSTRAINT ob_processing_purpose_mapping_version_valid CHECK (mapping_version > 0);

ALTER TABLE openbeatz.ob_customer_attribute_def
  ADD CONSTRAINT ob_customer_attribute_def_code_valid CHECK (attribute_code ~ '^[A-Z][A-Z0-9_]{1,47}$'),
  ADD CONSTRAINT ob_customer_attribute_def_value_type_valid CHECK (value_type IN ('code', 'bool', 'int')),
  ADD CONSTRAINT ob_customer_attribute_def_sensitivity_valid CHECK (sensitivity IN ('K1', 'K2', 'K3', 'K4')),
  ADD CONSTRAINT ob_customer_attribute_def_ordering_valid
    CHECK (ordering_mode IN ('edition_first', 'precedence_first')),
  ADD CONSTRAINT ob_customer_attribute_def_source_rank_valid CHECK (openbeatz.attribute_source_rank_valid(source_rank)),
  ADD CONSTRAINT ob_customer_attribute_def_allowed_values_valid
    CHECK (allowed_values IS NULL OR openbeatz.attribute_value_codes_valid(allowed_values)),
  ADD CONSTRAINT ob_customer_attribute_def_retention_valid CHECK (retention_months > 0),
  ADD CONSTRAINT ob_customer_attribute_def_mapping_version_valid CHECK (mapping_version > 0),
  ADD CONSTRAINT ob_customer_attribute_def_type_consistent CHECK (
    (value_type = 'code' AND allowed_values IS NOT NULL AND int_min IS NULL AND int_max IS NULL)
    OR (value_type = 'bool' AND allowed_values IS NULL AND int_min IS NULL AND int_max IS NULL)
    OR (value_type = 'int' AND allowed_values IS NULL AND int_min IS NOT NULL AND int_max IS NOT NULL
        AND int_min <= int_max));

ALTER TABLE openbeatz.ob_postal_area
  ADD CONSTRAINT ob_postal_area_country_valid CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT ob_postal_area_area_valid CHECK (postal_area2 ~ '^[0-9A-Z]{2}$'),
  ADD CONSTRAINT ob_postal_area_centroid_valid CHECK (
    (centroid_latitude IS NULL) = (centroid_longitude IS NULL)
    AND (centroid_latitude IS NULL OR (centroid_latitude BETWEEN -90 AND 90 AND centroid_longitude BETWEEN -180 AND 180))),
  ADD CONSTRAINT ob_postal_area_mapping_version_valid CHECK (mapping_version > 0);
--> statement-breakpoint

-- ─── 50067 Observation attribute, 50068 consent source signal (identity) ─────
ALTER TABLE openbeatz_identity.ob_observation_attribute
  ADD CONSTRAINT ob_observation_attribute_value_code_valid CHECK (
    value_code IS NULL OR (value_code ~ '^[A-Z0-9][A-Z0-9_+\-]{0,31}$' AND value_code !~ '[0-9]{5,}')),
  ADD CONSTRAINT ob_observation_attribute_one_value_valid
    CHECK (num_nonnulls(value_code, value_bool, value_int) = 1),
  ADD CONSTRAINT ob_observation_attribute_normalizer_valid CHECK (normalizer_version > 0),
  ADD CONSTRAINT ob_observation_attribute_flags_valid
    CHECK (quality_flags <@ ARRAY['value_unmapped', 'value_out_of_range', 'value_suspect', 'derived_from_partial']::TEXT[]);

CREATE UNIQUE INDEX ob_observation_attribute_natural_unique
  ON openbeatz_identity.ob_observation_attribute (tenant_key, observation_row_id, attribute_code, event_row_id)
  NULLS NOT DISTINCT;

ALTER TABLE openbeatz_identity.ob_consent_source_signal
  ADD CONSTRAINT ob_consent_source_signal_role_valid CHECK (role IN ('buyer', 'holder')),
  ADD CONSTRAINT ob_consent_source_signal_field_valid
    CHECK (source_field IN ('order.newsletter', 'ticket.newsletter', 'ticket.ds_confirmation')),
  ADD CONSTRAINT ob_consent_source_signal_signal_valid CHECK (signal IN ('checked', 'unchecked', 'value_class')),
  ADD CONSTRAINT ob_consent_source_signal_value_class_valid
    CHECK (value_class IS NULL OR value_class ~ '^[A-Z0-9_]{1,32}$'),
  ADD CONSTRAINT ob_consent_source_signal_evidence_valid CHECK (evidence_status = 'source_flag_unverified'),
  ADD CONSTRAINT ob_consent_source_signal_outcome_valid CHECK (forward_outcome IS NULL OR forward_outcome IN
    ('ledger_legacy', 'skipped_objection', 'skipped_minor', 'skipped_unknown_age', 'not_forwarded')),
  ADD CONSTRAINT ob_consent_source_signal_kind_valid CHECK (
    (source_field = 'ticket.ds_confirmation') = (signal = 'value_class')
    AND (signal = 'value_class') = (value_class IS NOT NULL)),
  ADD CONSTRAINT ob_consent_source_signal_ds_not_forwarded_valid
    CHECK (source_field <> 'ticket.ds_confirmation' OR forwarded_run_row_id IS NULL);
--> statement-breakpoint

-- ─── 50012 Attribute entry (append-only ledger) ──────────────────────────────
ALTER TABLE openbeatz.ob_customer_attribute_entry
  ADD CONSTRAINT ob_customer_attribute_entry_type_valid
    CHECK (entry_type IN ('observed', 'cleared', 'correction', 'erased')),
  ADD CONSTRAINT ob_customer_attribute_entry_role_valid
    CHECK (source_role IN ('buyer', 'holder', 'get_holder', 'chip_user', 'sso_account', 'odoo', 'manual', 'derived')),
  ADD CONSTRAINT ob_customer_attribute_entry_value_code_valid CHECK (
    value_code IS NULL OR (value_code ~ '^[A-Z0-9][A-Z0-9_+\-]{0,31}$' AND value_code !~ '[0-9]{5,}')),
  ADD CONSTRAINT ob_customer_attribute_entry_value_shape_valid CHECK (
    (entry_type IN ('observed', 'correction') AND num_nonnulls(value_code, value_bool, value_int) = 1)
    OR (entry_type IN ('cleared', 'erased') AND num_nonnulls(value_code, value_bool, value_int) = 0)),
  ADD CONSTRAINT ob_customer_attribute_entry_candidate_count_valid CHECK (candidate_count > 0),
  ADD CONSTRAINT ob_customer_attribute_entry_retention_valid CHECK (retention_until >= observed_at::date),
  ADD CONSTRAINT ob_customer_attribute_entry_reverses_valid CHECK (
    reverses_entry_no IS NULL OR entry_type IN ('correction', 'cleared', 'erased')),
  ADD CONSTRAINT ob_customer_attribute_entry_reference_valid CHECK (
    source_role NOT IN ('odoo', 'manual', 'derived') OR observation_attribute_row_id IS NULL);

CREATE UNIQUE INDEX ob_customer_attribute_entry_run_natural_unique
  ON openbeatz.ob_customer_attribute_entry
     (tenant_key, calc_run_row_id, customer_row_id, attribute_code, event_row_id, entry_type)
  NULLS NOT DISTINCT;

-- ─── 50069 Odoo link ─────────────────────────────────────────────────────────
ALTER TABLE openbeatz_link.ob_customer_odoo_link
  ADD CONSTRAINT ob_customer_odoo_link_database_valid CHECK (odoo_database ~ '^[a-z0-9_.-]{1,63}$'),
  -- An erased link keeps no partner reference: partner 0 and the neutral external id mark the tombstone.
  ADD CONSTRAINT ob_customer_odoo_link_partner_valid CHECK (
    odoo_partner_id > 0
    OR (odoo_partner_id = 0 AND status <> 'active' AND external_id ~ '^erased:' AND evidence_reference ~ '^erased:')),
  ADD CONSTRAINT ob_customer_odoo_link_external_valid CHECK (external_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  ADD CONSTRAINT ob_customer_odoo_link_method_valid
    CHECK (link_method IN ('external_id', 'matched_key', 'manual', 'odoo_export')),
  ADD CONSTRAINT ob_customer_odoo_link_status_valid CHECK (status IN ('active', 'superseded', 'revoked')),
  ADD CONSTRAINT ob_customer_odoo_link_supersede_valid CHECK ((status = 'active') = (superseded_at IS NULL)),
  ADD CONSTRAINT ob_customer_odoo_link_evidence_valid CHECK (evidence_reference ~ '^[A-Za-z0-9_.:-]{1,120}$');

CREATE UNIQUE INDEX ob_customer_odoo_link_customer_database_active_unique
  ON openbeatz_link.ob_customer_odoo_link (tenant_key, customer_row_id, odoo_database) WHERE status = 'active';
CREATE UNIQUE INDEX ob_customer_odoo_link_database_partner_active_unique
  ON openbeatz_link.ob_customer_odoo_link (tenant_key, odoo_database, odoo_partner_id) WHERE status = 'active';

-- A link never changes except to be superseded or revoked, once.
CREATE FUNCTION openbeatz_link.guard_odoo_link_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ob_customer_odoo_link rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF (NEW.row_id, NEW.tenant_key, NEW.customer_row_id, NEW.odoo_database, NEW.link_method, NEW.linked_at)
     IS DISTINCT FROM
     (OLD.row_id, OLD.tenant_key, OLD.customer_row_id, OLD.odoo_database, OLD.link_method, OLD.linked_at) THEN
    RAISE EXCEPTION 'ob_customer_odoo_link rows only change status and superseded_at' USING ERRCODE = '55000';
  END IF;
  IF (NEW.odoo_partner_id, NEW.external_id, NEW.evidence_reference)
     IS DISTINCT FROM (OLD.odoo_partner_id, OLD.external_id, OLD.evidence_reference) THEN
    -- Only an erasure replaces the partner reference, and only by the neutral tombstone.
    IF NOT (current_setting('openbeatz.privacy_erase', true) = 'on' AND openbeatz.privacy_request_active()
            AND NEW.odoo_partner_id = 0 AND NEW.external_id = 'erased:' || OLD.row_id
            AND NEW.evidence_reference = 'erased:' || OLD.row_id) THEN
      RAISE EXCEPTION 'ob_customer_odoo_link rows only change status and superseded_at' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF OLD.status <> 'active' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A superseded or revoked Odoo link cannot change again' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ob_customer_odoo_link_guard
  BEFORE UPDATE OR DELETE ON openbeatz_link.ob_customer_odoo_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.guard_odoo_link_change();
--> statement-breakpoint

-- ─── 50013 Consent projection, 50070 engagement entry (append-only) ──────────
ALTER TABLE openbeatz.ob_customer_consent_projection
  ADD CONSTRAINT ob_customer_consent_projection_kind_valid CHECK (
    record_kind IN ('consent', 'suppression', 'suppression_lifted', 'doi', 'unsubscribe', 'preference')),
  ADD CONSTRAINT ob_customer_consent_projection_channel_valid CHECK (channel IN ('email', 'sms', 'whatsapp')),
  ADD CONSTRAINT ob_customer_consent_projection_status_valid
    CHECK (status IS NULL OR status IN ('granted', 'revoked', 'refused', 'pending')),
  ADD CONSTRAINT ob_customer_consent_projection_evidence_valid
    CHECK (evidence_status IS NULL OR evidence_status IN ('verified', 'source_flag_unverified', 'imported_unverified')),
  ADD CONSTRAINT ob_customer_consent_projection_doi_valid
    CHECK (doi_status IS NULL OR doi_status IN ('none', 'pending', 'confirmed', 'not_required', 'expired')),
  ADD CONSTRAINT ob_customer_consent_projection_legal_basis_valid
    CHECK (legal_basis IS NULL OR legal_basis IN ('a', 'b', 'c', 'f', 'f_or_a')),
  ADD CONSTRAINT ob_customer_consent_projection_text_hash_valid
    CHECK (text_sha256 IS NULL OR text_sha256 ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_customer_consent_projection_codes_valid CHECK (
    COALESCE(odoo_purpose, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(consent_source, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(processing_source, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(text_version, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(suppression_reason, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(unsubscribe_source, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'
    AND COALESCE(preference_code, '') ~ '^[A-Za-z0-9_.:-]{0,64}$'),
  ADD CONSTRAINT ob_customer_consent_projection_reference_valid
    CHECK (odoo_reference ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  ADD CONSTRAINT ob_customer_consent_projection_revoked_valid
    CHECK (odoo_revoked_at IS NULL OR odoo_revoked_at >= odoo_occurred_at),
  -- A tombstone left by an erasure keeps only the neutral fields.
  ADD CONSTRAINT ob_customer_consent_projection_kind_fields_valid CHECK (
    odoo_reference ~ '^erased:'
    OR (record_kind = 'consent' AND status IS NOT NULL AND evidence_status IS NOT NULL AND legal_basis IS NOT NULL
        AND odoo_purpose IS NOT NULL)
    OR (record_kind = 'doi' AND doi_status IS NOT NULL AND odoo_purpose IS NOT NULL)
    OR (record_kind IN ('suppression', 'suppression_lifted') AND suppression_reason IS NOT NULL)
    OR (record_kind = 'unsubscribe' AND unsubscribe_source IS NOT NULL)
    OR (record_kind = 'preference' AND preference_code IS NOT NULL));

ALTER TABLE openbeatz.ob_customer_engagement_entry
  ADD CONSTRAINT ob_customer_engagement_entry_channel_valid CHECK (channel IN ('email', 'sms', 'whatsapp')),
  ADD CONSTRAINT ob_customer_engagement_entry_event_valid CHECK (event_type IN (
    'accepted', 'delivered', 'soft_bounce', 'hard_bounce', 'open', 'click', 'reply', 'complaint',
    'provider_timeout', 'unsubscribe', 'attribution')),
  ADD CONSTRAINT ob_customer_engagement_entry_campaign_valid
    CHECK (campaign_code IS NULL OR campaign_code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  ADD CONSTRAINT ob_customer_engagement_entry_reference_valid CHECK (odoo_reference ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  ADD CONSTRAINT ob_customer_engagement_entry_revenue_valid CHECK (
    attributed_revenue_cents IS NULL OR (event_type = 'attribution' AND attributed_revenue_cents >= 0));

-- Append-only ledgers: only an erasure inside an active privacy request changes them.
CREATE TRIGGER ob_customer_attribute_entry_append_only
  BEFORE UPDATE OR DELETE ON openbeatz.ob_customer_attribute_entry
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_append_only_mutation();
CREATE TRIGGER ob_customer_consent_projection_append_only
  BEFORE UPDATE OR DELETE ON openbeatz.ob_customer_consent_projection
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_append_only_mutation();
CREATE TRIGGER ob_customer_engagement_entry_append_only
  BEFORE UPDATE OR DELETE ON openbeatz.ob_customer_engagement_entry
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_append_only_mutation();
CREATE TRIGGER ob_observation_attribute_append_only
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_observation_attribute
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_append_only_mutation();
CREATE TRIGGER ob_consent_source_signal_append_only
  BEFORE UPDATE OR DELETE ON openbeatz_identity.ob_consent_source_signal
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_append_only_mutation();
--> statement-breakpoint

-- ─── 50014 Privacy request ───────────────────────────────────────────────────
ALTER TABLE openbeatz.ob_privacy_request
  ADD CONSTRAINT ob_privacy_request_kind_valid CHECK (request_kind IN (
    'access', 'rectification', 'erasure', 'restriction', 'lift_restriction',
    'objection_profiling', 'objection_marketing')),
  ADD CONSTRAINT ob_privacy_request_status_valid CHECK (status IN ('open', 'in_progress', 'completed', 'rejected')),
  ADD CONSTRAINT ob_privacy_request_due_valid CHECK (due_at >= received_at::date),
  ADD CONSTRAINT ob_privacy_request_case_reference_valid CHECK (case_reference ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  ADD CONSTRAINT ob_privacy_request_restriction_reason_valid CHECK (
    (request_kind = 'restriction') = (restriction_reason IS NOT NULL)
    AND (restriction_reason IS NULL OR restriction_reason IN ('art18', 'dispute', 'legal_hold'))),
  ADD CONSTRAINT ob_privacy_request_completed_valid CHECK (
    (status IN ('completed', 'rejected')) = (completed_at IS NOT NULL)),
  ADD CONSTRAINT ob_privacy_request_result_valid CHECK (jsonb_typeof(result_counts) = 'object'),
  ADD CONSTRAINT ob_privacy_request_mapping_version_valid CHECK (mapping_version > 0);

CREATE FUNCTION openbeatz.guard_privacy_request_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  status_order TEXT[] := ARRAY['open', 'in_progress', 'completed'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ob_privacy_request rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF (NEW.row_id, NEW.tenant_key, NEW.request_no, NEW.customer_row_id, NEW.request_kind, NEW.received_at,
      NEW.due_at, NEW.case_reference, NEW.restriction_reason)
     IS DISTINCT FROM
     (OLD.row_id, OLD.tenant_key, OLD.request_no, OLD.customer_row_id, OLD.request_kind, OLD.received_at,
      OLD.due_at, OLD.case_reference, OLD.restriction_reason) THEN
    RAISE EXCEPTION 'A privacy request only changes status, completion and result' USING ERRCODE = '55000';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('completed', 'rejected')
       OR (NEW.status <> 'rejected'
           AND array_position(status_order, NEW.status) < array_position(status_order, OLD.status)) THEN
      RAISE EXCEPTION 'Privacy request status moves forward only (% to %)', OLD.status, NEW.status
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD.status IN ('completed', 'rejected') AND
        (NEW.completed_at IS DISTINCT FROM OLD.completed_at OR NEW.result_counts IS DISTINCT FROM OLD.result_counts) THEN
    RAISE EXCEPTION 'A closed privacy request does not change' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ob_privacy_request_guard
  BEFORE UPDATE OR DELETE ON openbeatz.ob_privacy_request
  FOR EACH ROW EXECUTE FUNCTION openbeatz.guard_privacy_request_change();
--> statement-breakpoint

-- ─── 50015 KPI snapshot, 50016 event statistics (analytics) ──────────────────
ALTER TABLE openbeatz_analytics.ob_customer_kpi_snapshot
  ADD CONSTRAINT ob_customer_kpi_snapshot_scores_valid CHECK (
    (r_score IS NULL OR r_score BETWEEN 1 AND 5) AND (f_score IS NULL OR f_score BETWEEN 1 AND 5)
    AND (m_score IS NULL OR m_score BETWEEN 1 AND 5)),
  ADD CONSTRAINT ob_customer_kpi_snapshot_rfm_valid CHECK (rfm_code IS NULL OR rfm_code ~ '^[1-5]{3}$'),
  ADD CONSTRAINT ob_customer_kpi_snapshot_codes_valid CHECK (
    calc_version_code ~ '^[A-Za-z0-9_.:-]{1,64}$'
    AND lifecycle_stage ~ '^[A-Z][A-Z0-9_]{1,31}$'
    AND (lifecycle_stage_prev IS NULL OR lifecycle_stage_prev ~ '^[A-Z][A-Z0-9_]{1,31}$')
    AND (primary_role IS NULL OR primary_role ~ '^[a-z_]{1,32}$')
    AND (rfm_segment_code IS NULL OR rfm_segment_code ~ '^[A-Z][A-Z0-9_]{1,31}$')
    AND (clv_band IS NULL OR clv_band ~ '^[A-Z0-9_]{1,32}$')),
  ADD CONSTRAINT ob_customer_kpi_snapshot_counts_valid CHECK (
    editions_purchased_count >= 0 AND editions_participated_count >= 0 AND editions_attended_count >= 0
    AND (recency_editions IS NULL OR recency_editions >= 0) AND (recency_days IS NULL OR recency_days >= 0)
    AND (frequency_value IS NULL OR frequency_value >= 0)
    AND (first_edition_no IS NULL OR first_edition_no > 0) AND (last_edition_no IS NULL OR last_edition_no > 0)
    AND (first_edition_no IS NULL OR last_edition_no IS NULL OR first_edition_no <= last_edition_no));

ALTER TABLE openbeatz_analytics.ob_customer_event_stat
  ADD CONSTRAINT ob_customer_event_stat_counts_valid CHECK (
    edition_no > 0 AND orders_count >= 0 AND tickets_bought_count >= 0 AND tickets_held_count >= 0
    AND tickets_for_others >= 0 AND distinct_other_holders >= 0 AND repersonalized_out_to_other >= 0
    AND (cashless_spend_cents IS NULL OR cashless_spend_cents >= 0)),
  ADD CONSTRAINT ob_customer_event_stat_attendance_valid CHECK (NOT attended_flag OR attendance_measurable);
--> statement-breakpoint
--> statement-breakpoint

-- ─── Value validation against the attribute catalogue ────────────────────────
-- The catalogue (50006) decides which codes, ranges and source roles an
-- attribute accepts. The trigger functions run with the owner's rights so the
-- writer roles need no read access to the catalogue or to the identity schema.
CREATE FUNCTION openbeatz.assert_attribute_value_valid(
  p_tenant TEXT, p_attribute_code TEXT, p_event_row_id UUID,
  p_value_code TEXT, p_value_bool BOOLEAN, p_value_int INTEGER, p_source_role TEXT, p_has_value BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  definition openbeatz.ob_customer_attribute_def%ROWTYPE;
BEGIN
  SELECT * INTO definition FROM openbeatz.ob_customer_attribute_def
   WHERE tenant_key = p_tenant AND attribute_code = p_attribute_code;
  IF NOT FOUND OR NOT definition.active THEN
    RAISE EXCEPTION 'Attribute % is not defined or not active', p_attribute_code USING ERRCODE = '23514';
  END IF;
  IF definition.requires_event AND p_event_row_id IS NULL THEN
    RAISE EXCEPTION 'Attribute % requires an edition', p_attribute_code USING ERRCODE = '23514';
  END IF;
  IF NOT definition.requires_event AND p_event_row_id IS NOT NULL THEN
    RAISE EXCEPTION 'Attribute % carries no edition', p_attribute_code USING ERRCODE = '23514';
  END IF;
  IF p_source_role IN ('buyer', 'holder', 'get_holder', 'chip_user', 'sso_account')
     AND NOT (definition.source_rank ? p_source_role) THEN
    RAISE EXCEPTION 'Source role % is not allowed for attribute %', p_source_role, p_attribute_code
      USING ERRCODE = '23514';
  END IF;
  IF NOT p_has_value THEN
    RETURN;
  END IF;
  IF definition.value_type = 'code' AND (p_value_code IS NULL OR NOT (p_value_code = ANY(definition.allowed_values))) THEN
    RAISE EXCEPTION 'Value is not allowed for attribute %', p_attribute_code USING ERRCODE = '23514';
  ELSIF definition.value_type = 'bool' AND p_value_bool IS NULL THEN
    RAISE EXCEPTION 'Attribute % takes a boolean value', p_attribute_code USING ERRCODE = '23514';
  ELSIF definition.value_type = 'int'
        AND (p_value_int IS NULL OR p_value_int < definition.int_min OR p_value_int > definition.int_max) THEN
    RAISE EXCEPTION 'Value is out of range for attribute %', p_attribute_code USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE FUNCTION openbeatz_identity.validate_observation_attribute()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  observation_role TEXT;
BEGIN
  SELECT role INTO observation_role FROM openbeatz_identity.ob_identity_observation
   WHERE tenant_key = NEW.tenant_key AND row_id = NEW.observation_row_id;
  PERFORM openbeatz.assert_attribute_value_valid(
    NEW.tenant_key, NEW.attribute_code, NEW.event_row_id,
    NEW.value_code, NEW.value_bool, NEW.value_int, observation_role, TRUE);
  RETURN NEW;
END;
$$;
CREATE TRIGGER ob_observation_attribute_validate
  BEFORE INSERT ON openbeatz_identity.ob_observation_attribute
  FOR EACH ROW EXECUTE FUNCTION openbeatz_identity.validate_observation_attribute();

CREATE FUNCTION openbeatz.validate_customer_attribute_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  customer_status TEXT;
BEGIN
  SELECT status INTO customer_status FROM openbeatz.ob_customer
   WHERE tenant_key = NEW.tenant_key AND row_id = NEW.customer_row_id;
  IF customer_status IN ('restricted', 'erased', 'merged') THEN
    RAISE EXCEPTION 'No attribute entries for a % customer', customer_status USING ERRCODE = '23514';
  END IF;
  PERFORM openbeatz.assert_attribute_value_valid(
    NEW.tenant_key, NEW.attribute_code, NEW.event_row_id,
    NEW.value_code, NEW.value_bool, NEW.value_int, NEW.source_role,
    NEW.entry_type IN ('observed', 'correction'));
  RETURN NEW;
END;
$$;
CREATE TRIGGER ob_customer_attribute_entry_validate
  BEFORE INSERT ON openbeatz.ob_customer_attribute_entry
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_customer_attribute_entry();
--> statement-breakpoint

-- Consent records and engagement of an erased customer are never written again: the erasure removed them
-- and a late projection run must not bring them back.
CREATE FUNCTION openbeatz.reject_erased_customer_ledger_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  customer_status TEXT;
BEGIN
  SELECT status INTO customer_status FROM openbeatz.ob_customer
   WHERE tenant_key = NEW.tenant_key AND row_id = NEW.customer_row_id;
  IF customer_status = 'erased' THEN
    RAISE EXCEPTION 'No % rows for an erased customer', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ob_customer_consent_projection_erased_guard
  BEFORE INSERT ON openbeatz.ob_customer_consent_projection
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_erased_customer_ledger_insert();
CREATE TRIGGER ob_customer_engagement_entry_erased_guard
  BEFORE INSERT ON openbeatz.ob_customer_engagement_entry
  FOR EACH ROW EXECUTE FUNCTION openbeatz.reject_erased_customer_ledger_insert();
--> statement-breakpoint

-- Marks customers as merged into their survivors (`[{"other": uuid, "survivor": uuid}]`, current tenant).
-- Restriction and objections never get lost by a merge: the survivor takes over the strictest privacy state
-- of every customer merged into it, while the merged customer keeps its own history.
CREATE FUNCTION openbeatz_identity.merge_customers(p_pairs JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  pair RECORD;
  other_customer openbeatz.ob_customer%ROWTYPE;
  survivor_customer openbeatz.ob_customer%ROWTYPE;
  merged_count INTEGER := 0;
  scope_rank TEXT[] := ARRAY['', 'marketing', 'profiling', 'all'];
  previous_flag TEXT := COALESCE(current_setting('openbeatz.customer_merge', true), '');
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to merge customers';
  END IF;
  PERFORM set_config('openbeatz.customer_merge', 'on', true);
  FOR pair IN SELECT * FROM jsonb_to_recordset(p_pairs) AS merge_pair(other UUID, survivor UUID)
  LOOP
    SELECT * INTO other_customer FROM openbeatz.ob_customer
     WHERE tenant_key = tenant AND row_id = pair.other FOR UPDATE;
    SELECT * INTO survivor_customer FROM openbeatz.ob_customer
     WHERE tenant_key = tenant AND row_id = pair.survivor FOR UPDATE;
    IF other_customer.row_id IS NULL OR survivor_customer.row_id IS NULL OR pair.other = pair.survivor THEN
      RAISE EXCEPTION 'Customers % and % cannot be merged for tenant', pair.other, pair.survivor;
    END IF;
    IF other_customer.status = 'erased' OR survivor_customer.status = 'erased' THEN
      RAISE EXCEPTION 'An erased customer cannot take part in a merge' USING ERRCODE = '23514';
    END IF;
    UPDATE openbeatz.ob_customer
       SET status = CASE WHEN survivor_customer.status = 'restricted' OR other_customer.status = 'restricted'
                         THEN 'restricted' ELSE status END,
           restricted_at = CASE WHEN survivor_customer.status <> 'restricted' AND other_customer.status = 'restricted'
                                THEN other_customer.restricted_at ELSE restricted_at END,
           restriction_reason = CASE WHEN survivor_customer.status <> 'restricted' AND other_customer.status = 'restricted'
                                     THEN other_customer.restriction_reason ELSE restriction_reason END,
           blocked_scope = scope_rank[GREATEST(array_position(scope_rank, blocked_scope),
                                               array_position(scope_rank, other_customer.blocked_scope))],
           marketing_objection_at = LEAST(marketing_objection_at, other_customer.marketing_objection_at),
           profiling_objection_at = LEAST(profiling_objection_at, other_customer.profiling_objection_at)
     WHERE tenant_key = tenant AND row_id = pair.survivor;
    UPDATE openbeatz.ob_customer SET status = 'merged', merged_into_row_id = pair.survivor
     WHERE tenant_key = tenant AND row_id = pair.other;
    merged_count := merged_count + 1;
  END LOOP;
  PERFORM set_config('openbeatz.customer_merge', previous_flag, true);
  RETURN merged_count;
END;
$$;
REVOKE ALL ON FUNCTION openbeatz_identity.merge_customers(JSONB) FROM PUBLIC;
--> statement-breakpoint

-- ─── Row-level security ──────────────────────────────────────────────────────
DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_processing_purpose'),
      ('openbeatz', 'ob_customer_attribute_def'),
      ('openbeatz', 'ob_postal_area'),
      ('openbeatz_identity', 'ob_observation_attribute'),
      ('openbeatz_identity', 'ob_consent_source_signal'),
      ('openbeatz', 'ob_customer_attribute_entry'),
      ('openbeatz_link', 'ob_customer_odoo_link'),
      ('openbeatz', 'ob_customer_consent_projection'),
      ('openbeatz', 'ob_customer_engagement_entry'),
      ('openbeatz', 'ob_privacy_request'),
      ('openbeatz_analytics', 'ob_customer_kpi_snapshot'),
      ('openbeatz_analytics', 'ob_customer_event_stat')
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

-- ─── Candidates for the customer attributes ──────────────────────────────────
-- The job `customer_attributes` reads the observation attributes only through
-- this function. It needs a running calculation run of the tenant, resolves
-- merged customers to their survivor and leaves out customers with a privacy
-- block. No key or HMAC leaves the identity schema.
CREATE FUNCTION openbeatz_identity.derive_customer_attribute_candidates(p_calc_run_row_id UUID)
RETURNS TABLE (
  customer_row_id UUID,
  attribute_code TEXT,
  event_row_id UUID,
  value_code TEXT,
  value_bool BOOLEAN,
  value_int INTEGER,
  observation_attribute_row_id UUID,
  source_role TEXT,
  observed_at TIMESTAMPTZ,
  candidate_count INTEGER,
  conflict_flag BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to derive attribute candidates';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM openbeatz_sync.ob_calc_run AS run
     WHERE run.tenant_key = tenant AND run.row_id = p_calc_run_row_id
       AND run.job_code = 'customer_attributes' AND run.status = 'running'
  ) THEN
    RAISE EXCEPTION 'Calculation run % is not a running customer_attributes run of this tenant', p_calc_run_row_id;
  END IF;
  RETURN QUERY
  WITH candidate AS (
    SELECT resolved.resolved_customer_row_id AS survivor_row_id,
           attribute.attribute_code AS candidate_code,
           attribute.event_row_id AS candidate_event_row_id,
           attribute.value_code AS candidate_value_code,
           attribute.value_bool AS candidate_value_bool,
           attribute.value_int AS candidate_value_int,
           attribute.row_id AS attribute_row_id,
           observation.role AS observation_role,
           observation.observed_at AS observation_observed_at,
           (definition.source_rank ->> observation.role)::INTEGER AS role_rank,
           definition.ordering_mode,
           edition.starts_at
      FROM openbeatz_identity.ob_observation_attribute AS attribute
      JOIN openbeatz_identity.ob_identity_observation AS observation
        ON observation.tenant_key = attribute.tenant_key AND observation.row_id = attribute.observation_row_id
       AND observation.status = 'active'
      JOIN openbeatz_identity.ob_identity_cluster_member AS member
        ON member.tenant_key = observation.tenant_key AND member.observation_row_id = observation.row_id
       AND member.status = 'active'
      JOIN openbeatz_identity.ob_identity_cluster AS cluster
        ON cluster.tenant_key = member.tenant_key AND cluster.row_id = member.cluster_row_id
       AND cluster.retired_in_run_row_id IS NULL
      JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
        ON resolved.tenant_key = cluster.tenant_key AND resolved.customer_row_id = cluster.customer_row_id
      JOIN openbeatz.ob_customer AS survivor
        ON survivor.tenant_key = resolved.tenant_key AND survivor.row_id = resolved.resolved_customer_row_id
       AND NOT survivor.privacy_blocked
      JOIN openbeatz.ob_customer_attribute_def AS definition
        ON definition.tenant_key = attribute.tenant_key AND definition.attribute_code = attribute.attribute_code
       AND definition.active
      LEFT JOIN openbeatz.ob_event AS edition
        ON edition.tenant_key = attribute.tenant_key AND edition.row_id = attribute.event_row_id
     WHERE attribute.tenant_key = tenant
       AND COALESCE(attribute.value_code, '') <> 'UNKNOWN'
       AND definition.source_rank ? observation.role
  ),
  ranked AS (
    SELECT candidate.*,
           min(candidate.role_rank) OVER (
             PARTITION BY candidate.survivor_row_id, candidate.candidate_code, candidate.candidate_event_row_id,
                          CASE WHEN candidate.ordering_mode = 'edition_first' THEN candidate.starts_at END
           ) AS minimum_rank,
           max(candidate.starts_at) OVER (
             PARTITION BY candidate.survivor_row_id, candidate.candidate_code, candidate.candidate_event_row_id
           ) AS latest_start
      FROM candidate
  ),
  statistics AS (
    SELECT ranked.survivor_row_id, ranked.candidate_code, ranked.candidate_event_row_id,
           count(*)::INTEGER AS candidates,
           COALESCE(count(DISTINCT COALESCE(ranked.candidate_value_code, ranked.candidate_value_bool::TEXT,
                                            ranked.candidate_value_int::TEXT))
             FILTER (WHERE ranked.role_rank = ranked.minimum_rank
                       AND (ranked.ordering_mode <> 'edition_first'
                            OR ranked.starts_at IS NOT DISTINCT FROM ranked.latest_start)) > 1, FALSE) AS conflicting
      FROM ranked
     GROUP BY ranked.survivor_row_id, ranked.candidate_code, ranked.candidate_event_row_id
  )
  SELECT DISTINCT ON (ranked.survivor_row_id, ranked.candidate_code, ranked.candidate_event_row_id)
         ranked.survivor_row_id, ranked.candidate_code, ranked.candidate_event_row_id,
         ranked.candidate_value_code, ranked.candidate_value_bool, ranked.candidate_value_int,
         ranked.attribute_row_id, ranked.observation_role, ranked.observation_observed_at,
         statistics.candidates, statistics.conflicting
    FROM ranked
    JOIN statistics
      ON statistics.survivor_row_id = ranked.survivor_row_id
     AND statistics.candidate_code = ranked.candidate_code
     AND statistics.candidate_event_row_id IS NOT DISTINCT FROM ranked.candidate_event_row_id
   ORDER BY ranked.survivor_row_id, ranked.candidate_code, ranked.candidate_event_row_id,
            CASE WHEN ranked.ordering_mode = 'edition_first' THEN ranked.starts_at END DESC NULLS LAST,
            ranked.role_rank NULLS LAST, ranked.starts_at DESC NULLS LAST,
            ranked.observation_observed_at DESC, ranked.attribute_row_id;
END;
$$;
--> statement-breakpoint

-- ─── Erasure of an observation now also removes its attributes and signals ───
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
  previous_erase_flag TEXT := COALESCE(current_setting('openbeatz.privacy_erase', true), '');
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to erase an identity observation';
  END IF;
  IF NOT openbeatz.privacy_request_active() THEN
    RAISE EXCEPTION 'An identity observation is erased only through an active privacy request'
      USING ERRCODE = '42501';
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

  PERFORM set_config('openbeatz.privacy_erase', 'on', true);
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
  DELETE FROM openbeatz_identity.ob_observation_attribute
   WHERE tenant_key = tenant AND observation_row_id = ANY(erased_rows);
  DELETE FROM openbeatz_identity.ob_consent_source_signal
   WHERE tenant_key = tenant AND observation_row_id = ANY(erased_rows);
  UPDATE openbeatz_identity.ob_identity_cluster_member
     SET status = 'superseded', superseded_at = clock_timestamp()
   WHERE tenant_key = tenant AND observation_row_id = ANY(erased_rows) AND status = 'active';
  UPDATE openbeatz_link.ob_customer_source_link
     SET link_status = 'superseded', superseded_at = clock_timestamp()
   WHERE tenant_key = tenant AND source_record_row_id = record_id AND identity_role = role_value
     AND link_status = 'active';
  PERFORM set_config('openbeatz.privacy_erase', previous_erase_flag, true);
  RETURN cardinality(erased_rows);
END;
$$;
--> statement-breakpoint

-- ─── Privacy requests ────────────────────────────────────────────────────────
-- Executes one request of the current tenant and returns the result counts.
-- Only the privacy officer role may call it. Erasure removes the customer card
-- of the survivor and of every customer merged into it, keeps a neutral
-- tombstone per consent record and marks the customers as erased.
CREATE FUNCTION openbeatz.execute_privacy_request(p_request_row_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  request openbeatz.ob_privacy_request%ROWTYPE;
  survivor_row_id UUID;
  survivor_status TEXT;
  family UUID[];
  counts JSONB := '{}'::JSONB;
  affected INTEGER;
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to execute a privacy request';
  END IF;
  SELECT * INTO request FROM openbeatz.ob_privacy_request
   WHERE tenant_key = tenant AND row_id = p_request_row_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Privacy request % is not visible for tenant', p_request_row_id;
  END IF;
  IF request.status NOT IN ('open', 'in_progress') THEN
    RAISE EXCEPTION 'Privacy request % is already %', p_request_row_id, request.status;
  END IF;
  IF request.request_kind = 'access' AND request.last_access_report_at IS NULL THEN
    RAISE EXCEPTION 'Build the access report before completing access request %', p_request_row_id;
  END IF;

  SELECT resolved.resolved_customer_row_id INTO survivor_row_id
    FROM openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
   WHERE resolved.customer_row_id = request.customer_row_id;
  IF survivor_row_id IS NULL THEN
    survivor_row_id := request.customer_row_id;
  END IF;
  SELECT status INTO survivor_status FROM openbeatz.ob_customer
   WHERE tenant_key = tenant AND row_id = survivor_row_id;

  IF request.status = 'open' THEN
    UPDATE openbeatz.ob_privacy_request SET status = 'in_progress'
     WHERE tenant_key = tenant AND row_id = request.row_id;
  END IF;
  PERFORM set_config('openbeatz.privacy_request_row_id', request.row_id::TEXT, true);

  IF request.request_kind = 'erasure' THEN
    IF survivor_status = 'erased' THEN
      RAISE EXCEPTION 'Customer of request % is already erased', p_request_row_id;
    END IF;
    WITH RECURSIVE members(row_id) AS (
      SELECT row_id FROM openbeatz.ob_customer WHERE tenant_key = tenant AND row_id = survivor_row_id
      UNION
      SELECT customer.row_id FROM openbeatz.ob_customer AS customer
        JOIN members ON customer.merged_into_row_id = members.row_id
       WHERE customer.tenant_key = tenant
    )
    SELECT array_agg(row_id) INTO family FROM members;
    PERFORM set_config('openbeatz.privacy_erase', 'on', true);
    counts := jsonb_build_object('observations_erased', openbeatz_identity.erase_customer(survivor_row_id));

    DELETE FROM openbeatz.ob_customer_attribute_entry WHERE tenant_key = tenant AND customer_row_id = ANY(family);
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('attribute_entries_deleted', affected);
    DELETE FROM openbeatz.ob_customer_engagement_entry WHERE tenant_key = tenant AND customer_row_id = ANY(family);
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('engagement_entries_deleted', affected);
    DELETE FROM openbeatz_analytics.ob_customer_kpi_snapshot WHERE tenant_key = tenant AND customer_row_id = ANY(family);
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('kpi_snapshots_deleted', affected);
    DELETE FROM openbeatz_analytics.ob_customer_event_stat WHERE tenant_key = tenant AND customer_row_id = ANY(family);
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('event_stats_deleted', affected);
    UPDATE openbeatz.ob_customer_consent_projection
       SET odoo_reference = 'erased:' || entry_no, odoo_purpose = NULL, status = NULL, evidence_status = NULL,
           consent_source = NULL, processing_source = NULL, legal_basis = NULL, text_version = NULL,
           text_sha256 = NULL, doi_status = NULL, suppression_reason = NULL, unsubscribe_source = NULL,
           preference_code = NULL, odoo_revoked_at = NULL
     WHERE tenant_key = tenant AND customer_row_id = ANY(family) AND odoo_reference !~ '^erased:';
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('consent_records_neutralized', affected);
    -- Every link of the family loses its partner reference, whatever its status; active links are revoked.
    UPDATE openbeatz_link.ob_customer_odoo_link
       SET status = CASE WHEN status = 'active' THEN 'revoked' ELSE status END,
           superseded_at = COALESCE(superseded_at, clock_timestamp()),
           odoo_partner_id = 0, external_id = 'erased:' || row_id, evidence_reference = 'erased:' || row_id
     WHERE tenant_key = tenant AND customer_row_id = ANY(family) AND odoo_partner_id <> 0;
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('odoo_links_revoked', affected);
    UPDATE openbeatz.ob_customer
       SET status = 'erased', erased_at = clock_timestamp(), blocked_scope = 'all', merged_into_row_id = NULL
     WHERE tenant_key = tenant AND row_id = ANY(family);
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := counts || jsonb_build_object('customers_erased', affected);
    PERFORM set_config('openbeatz.privacy_erase', '', true);
  ELSIF request.request_kind = 'restriction' THEN
    IF survivor_status NOT IN ('active', 'inactive', 'archived') THEN
      RAISE EXCEPTION 'Customer of request % cannot be restricted in status %', p_request_row_id, survivor_status;
    END IF;
    UPDATE openbeatz.ob_customer
       SET status = 'restricted', restricted_at = clock_timestamp(), restriction_reason = request.restriction_reason
     WHERE tenant_key = tenant AND row_id = survivor_row_id;
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := jsonb_build_object('customers_restricted', affected);
  ELSIF request.request_kind = 'lift_restriction' THEN
    IF survivor_status <> 'restricted' THEN
      RAISE EXCEPTION 'Customer of request % is not restricted', p_request_row_id;
    END IF;
    UPDATE openbeatz.ob_customer
       SET status = 'active'
     WHERE tenant_key = tenant AND row_id = survivor_row_id;
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := jsonb_build_object('restrictions_lifted', affected);
  ELSIF request.request_kind = 'objection_profiling' THEN
    UPDATE openbeatz.ob_customer
       SET profiling_objection_at = COALESCE(profiling_objection_at, clock_timestamp())
     WHERE tenant_key = tenant AND row_id = survivor_row_id AND status <> 'erased'
       AND profiling_objection_at IS NULL;
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := jsonb_build_object('profiling_objections_recorded', affected);
  ELSIF request.request_kind = 'objection_marketing' THEN
    UPDATE openbeatz.ob_customer
       SET marketing_objection_at = COALESCE(marketing_objection_at, clock_timestamp())
     WHERE tenant_key = tenant AND row_id = survivor_row_id AND status <> 'erased'
       AND marketing_objection_at IS NULL;
    GET DIAGNOSTICS affected = ROW_COUNT;
    counts := jsonb_build_object('marketing_objections_recorded', affected);
  END IF;

  UPDATE openbeatz.ob_privacy_request
     SET status = 'completed', completed_at = clock_timestamp(), result_counts = counts
   WHERE tenant_key = tenant AND row_id = request.row_id;
  PERFORM set_config('openbeatz.privacy_request_row_id', '', true);
  RETURN counts;
END;
$$;

-- Access report for one customer: everything the store holds about the
-- customer and its merged customers, without any key, HMAC or consent text hash.
CREATE FUNCTION openbeatz.build_access_report(p_customer_no BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  survivor_row_id UUID;
  family UUID[];
  report JSONB;
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'app.tenant_key must be set to build an access report';
  END IF;
  SELECT resolved.resolved_customer_row_id INTO survivor_row_id
    FROM openbeatz.ob_customer AS customer
    JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
      ON resolved.customer_row_id = customer.row_id
   WHERE customer.tenant_key = tenant AND customer.customer_no = p_customer_no;
  IF survivor_row_id IS NULL THEN
    RAISE EXCEPTION 'Customer % is not visible for tenant', p_customer_no;
  END IF;
  WITH RECURSIVE members(row_id) AS (
    SELECT row_id FROM openbeatz.ob_customer WHERE tenant_key = tenant AND row_id = survivor_row_id
    UNION
    SELECT customer.row_id FROM openbeatz.ob_customer AS customer
      JOIN members ON customer.merged_into_row_id = members.row_id
     WHERE customer.tenant_key = tenant
  )
  SELECT array_agg(row_id) INTO family FROM members;

  SELECT jsonb_build_object(
    'customer', (SELECT jsonb_build_object(
        'customer_no', customer.customer_no, 'customer_kind', customer.customer_kind,
        'customer_class', customer.customer_class, 'status', customer.status,
        'country_code', customer.country_code, 'created_at', customer.created_at,
        'restricted_at', customer.restricted_at, 'restriction_reason', customer.restriction_reason,
        'marketing_objection_at', customer.marketing_objection_at,
        'profiling_objection_at', customer.profiling_objection_at, 'erased_at', customer.erased_at,
        'merged_customer_count', cardinality(family) - 1)
      FROM openbeatz.ob_customer AS customer WHERE customer.tenant_key = tenant AND customer.row_id = survivor_row_id),
    'attributes', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'attribute_code', latest.attribute_code, 'edition_no', edition.event_no,
        'value_code', latest.value_code, 'value_bool', latest.value_bool, 'value_int', latest.value_int,
        'source_role', latest.source_role, 'purpose_code', latest.purpose_code,
        'observed_at', latest.observed_at, 'retention_until', latest.retention_until)
        ORDER BY latest.attribute_code, edition.event_no)
      FROM (
        SELECT DISTINCT ON (entry.attribute_code, entry.event_row_id) entry.*
          FROM openbeatz.ob_customer_attribute_entry AS entry
         WHERE entry.tenant_key = tenant AND entry.customer_row_id = ANY(family)
           AND NOT EXISTS (
             SELECT 1 FROM openbeatz.ob_customer_attribute_entry AS reversal
              WHERE reversal.tenant_key = entry.tenant_key AND reversal.reverses_entry_no = entry.entry_no)
         ORDER BY entry.attribute_code, entry.event_row_id, entry.entry_no DESC) AS latest
      LEFT JOIN openbeatz.ob_event AS edition
        ON edition.tenant_key = latest.tenant_key AND edition.row_id = latest.event_row_id
      WHERE latest.entry_type IN ('observed', 'correction')), '[]'::JSONB),
    'kpi', (SELECT to_jsonb(snapshot) - 'row_id' - 'tenant_key' - 'customer_row_id' - 'calc_run_row_id' - 'ir_run_row_id'
      FROM openbeatz_analytics.ob_customer_kpi_snapshot AS snapshot
      WHERE snapshot.tenant_key = tenant AND snapshot.customer_row_id = survivor_row_id
      ORDER BY snapshot.as_of DESC LIMIT 1),
    'edition_stats', COALESCE((SELECT jsonb_agg(to_jsonb(stat) - 'row_id' - 'tenant_key' - 'customer_row_id'
        - 'edition_event_row_id' - 'calc_run_row_id' - 'ir_run_row_id' ORDER BY stat.edition_no)
      FROM (SELECT DISTINCT ON (event_stat.edition_no) event_stat.*
              FROM openbeatz_analytics.ob_customer_event_stat AS event_stat
             WHERE event_stat.tenant_key = tenant AND event_stat.customer_row_id = ANY(family)
             ORDER BY event_stat.edition_no, event_stat.retention_until DESC) AS stat), '[]'::JSONB),
    'consent', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'record_kind', projection.record_kind, 'channel', projection.channel, 'purpose', projection.odoo_purpose,
        'status', projection.status, 'evidence_status', projection.evidence_status,
        'legal_basis', projection.legal_basis, 'text_version', projection.text_version,
        'doi_status', projection.doi_status, 'suppression_reason', projection.suppression_reason,
        'unsubscribe_source', projection.unsubscribe_source, 'occurred_at', projection.odoo_occurred_at,
        'revoked_at', projection.odoo_revoked_at) ORDER BY projection.odoo_occurred_at, projection.entry_no)
      FROM openbeatz.ob_customer_consent_projection AS projection
      WHERE projection.tenant_key = tenant AND projection.customer_row_id = ANY(family)), '[]'::JSONB),
    'odoo_links', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'odoo_database', link.odoo_database, 'odoo_partner_id', link.odoo_partner_id, 'status', link.status,
        'linked_at', link.linked_at, 'superseded_at', link.superseded_at) ORDER BY link.linked_at)
      FROM openbeatz_link.ob_customer_odoo_link AS link
      WHERE link.tenant_key = tenant AND link.customer_row_id = ANY(family)), '[]'::JSONB),
    'engagement_counts', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'channel', grouped.channel, 'event_type', grouped.event_type, 'events', grouped.events,
        'first_at', grouped.first_at, 'last_at', grouped.last_at) ORDER BY grouped.channel, grouped.event_type)
      FROM (SELECT engagement.channel, engagement.event_type, count(*) AS events,
                   min(engagement.occurred_at) AS first_at, max(engagement.occurred_at) AS last_at
              FROM openbeatz.ob_customer_engagement_entry AS engagement
             WHERE engagement.tenant_key = tenant AND engagement.customer_row_id = ANY(family)
             GROUP BY engagement.channel, engagement.event_type) AS grouped), '[]'::JSONB),
    'privacy_requests', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'request_no', request.request_no, 'request_kind', request.request_kind, 'status', request.status,
        'received_at', request.received_at, 'due_at', request.due_at, 'completed_at', request.completed_at)
        ORDER BY request.request_no)
      FROM openbeatz.ob_privacy_request AS request
      WHERE request.tenant_key = tenant AND request.customer_row_id = ANY(family)), '[]'::JSONB)
  ) INTO report;

  UPDATE openbeatz.ob_privacy_request
     SET last_access_report_at = clock_timestamp()
   WHERE tenant_key = tenant AND customer_row_id = ANY(family)
     AND request_kind = 'access' AND status IN ('open', 'in_progress');
  RETURN report;
END;
$$;

REVOKE ALL ON FUNCTION openbeatz.assert_attribute_value_valid(TEXT, TEXT, UUID, TEXT, BOOLEAN, INTEGER, TEXT, BOOLEAN) FROM PUBLIC;
-- privacy_request_active() stays executable: the guard triggers call it as the session role and it
-- only reports whether the named request of the current tenant is in progress.
REVOKE ALL ON FUNCTION openbeatz_identity.validate_observation_attribute() FROM PUBLIC;
REVOKE ALL ON FUNCTION openbeatz.validate_customer_attribute_entry() FROM PUBLIC;
REVOKE ALL ON FUNCTION openbeatz_identity.derive_customer_attribute_candidates(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION openbeatz.execute_privacy_request(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION openbeatz.build_access_report(BIGINT) FROM PUBLIC;
--> statement-breakpoint

--> statement-breakpoint
-- Customer card views (spec 5.9 to 5.11). All views are security barrier, tenant filtered and free of
-- HMAC values. The restricted view is the only one that exposes K1 attributes.
CREATE VIEW openbeatz_analytics.v_customer_attribute_current
  WITH (security_barrier = true, security_invoker = false) AS
SELECT DISTINCT ON (resolved.resolved_customer_row_id, entry.attribute_code, entry.event_row_id)
  entry.tenant_key,
  resolved.resolved_customer_row_id AS customer_row_id,
  entry.attribute_code,
  entry.event_row_id,
  entry.value_code,
  entry.value_bool,
  entry.value_int,
  entry.source_role,
  entry.entry_type,
  entry.entry_no,
  entry.candidate_count,
  entry.conflict_flag,
  entry.observed_at,
  definition.sensitivity
FROM openbeatz.ob_customer_attribute_entry AS entry
JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
  ON resolved.tenant_key = entry.tenant_key AND resolved.customer_row_id = entry.customer_row_id
JOIN openbeatz.ob_customer_attribute_def AS definition
  ON definition.tenant_key = entry.tenant_key AND definition.attribute_code = entry.attribute_code
WHERE entry.tenant_key = current_setting('app.tenant_key', true)
  AND entry.entry_type IN ('observed', 'correction')
  AND entry.retention_until >= current_date
  AND NOT EXISTS (
    SELECT 1 FROM openbeatz.ob_customer_attribute_entry AS reversal
    WHERE reversal.tenant_key = entry.tenant_key
      AND reversal.reverses_entry_no = entry.entry_no)
ORDER BY resolved.resolved_customer_row_id, entry.attribute_code, entry.event_row_id,
  (entry.entry_type = 'correction') DESC, entry.entry_no DESC;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_attribute_conflict
  WITH (security_barrier = true, security_invoker = false) AS
SELECT tenant_key, customer_row_id, attribute_code, event_row_id, candidate_count, observed_at
FROM openbeatz_analytics.v_customer_attribute_current
WHERE conflict_flag IS TRUE;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_contact_point
  WITH (security_barrier = true, security_invoker = false) AS
SELECT
  customer.tenant_key,
  customer.customer_row_id,
  COALESCE(max(current_value.value_code) FILTER (WHERE current_value.attribute_code = 'EMAIL_STATUS'), 'NONE')
    AS email_status,
  COALESCE(max(current_value.value_code) FILTER (WHERE current_value.attribute_code = 'MOBILE_STATUS'), 'NONE')
    AS mobile_status,
  COALESCE(bool_or(current_value.value_bool) FILTER (WHERE current_value.attribute_code = 'ADDRESS_COMPLETE'), false)
    AS address_complete,
  COALESCE(bool_or(current_value.value_bool) FILTER (WHERE current_value.attribute_code = 'EMAIL_VERIFIED'), false)
    AS email_verified,
  EXISTS (
    SELECT 1
    FROM openbeatz_identity.ob_identity_cluster AS cluster
    JOIN openbeatz_identity.ob_identity_cluster_member AS member
      ON member.tenant_key = cluster.tenant_key AND member.cluster_row_id = cluster.row_id
     AND member.status = 'active'
    JOIN openbeatz_identity.ob_identity_observation AS observation
      ON observation.tenant_key = member.tenant_key AND observation.row_id = member.observation_row_id
     AND observation.status = 'active'
    JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
      ON resolved.tenant_key = cluster.tenant_key AND resolved.customer_row_id = cluster.customer_row_id
    WHERE cluster.tenant_key = customer.tenant_key
      AND cluster.retired_in_run_row_id IS NULL
      AND resolved.resolved_customer_row_id = customer.customer_row_id
      AND 'email_is_buyers' = ANY (observation.quality_flags)) AS email_is_buyers
FROM (
  SELECT tenant_key, row_id AS customer_row_id
  FROM openbeatz.ob_customer
  WHERE tenant_key = current_setting('app.tenant_key', true)
    AND status NOT IN ('merged', 'erased')) AS customer
LEFT JOIN openbeatz_analytics.v_customer_attribute_current AS current_value
  ON current_value.tenant_key = customer.tenant_key AND current_value.customer_row_id = customer.customer_row_id
 AND current_value.attribute_code IN ('EMAIL_STATUS', 'MOBILE_STATUS', 'ADDRESS_COMPLETE', 'EMAIL_VERIFIED')
GROUP BY customer.tenant_key, customer.customer_row_id;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_consent_current
  WITH (security_barrier = true, security_invoker = false) AS
WITH base AS (
  SELECT resolved.resolved_customer_row_id AS customer_row_id, projection.tenant_key, projection.entry_no,
    projection.odoo_link_row_id, projection.record_kind, projection.channel, projection.odoo_purpose,
    projection.status, projection.evidence_status, projection.legal_basis, projection.text_version,
    projection.doi_status, projection.suppression_reason, projection.odoo_occurred_at
  FROM openbeatz.ob_customer_consent_projection AS projection
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
    ON resolved.tenant_key = projection.tenant_key AND resolved.customer_row_id = projection.customer_row_id
  WHERE projection.tenant_key = current_setting('app.tenant_key', true)
    AND projection.odoo_reference !~ '^erased:'),
consent AS (
  SELECT DISTINCT ON (customer_row_id, channel, odoo_purpose) * FROM base
  WHERE record_kind = 'consent'
  ORDER BY customer_row_id, channel, odoo_purpose, odoo_occurred_at DESC, entry_no DESC),
doi AS (
  SELECT DISTINCT ON (customer_row_id, channel, odoo_purpose) * FROM base
  WHERE record_kind = 'doi'
  ORDER BY customer_row_id, channel, odoo_purpose, odoo_occurred_at DESC, entry_no DESC),
unsubscribe AS (
  SELECT DISTINCT ON (customer_row_id, channel) * FROM base
  WHERE record_kind = 'unsubscribe'
  ORDER BY customer_row_id, channel, odoo_occurred_at DESC, entry_no DESC),
suppression AS (
  SELECT DISTINCT ON (customer_row_id, channel)
    customer_row_id, channel, record_kind = 'suppression' AS suppressed, suppression_reason
  FROM base
  WHERE record_kind IN ('suppression', 'suppression_lifted')
  ORDER BY customer_row_id, channel, odoo_occurred_at DESC, entry_no DESC)
SELECT
  consent.tenant_key,
  consent.customer_row_id,
  consent.channel,
  consent.odoo_purpose,
  consent.status,
  consent.evidence_status,
  consent.legal_basis,
  consent.text_version,
  consent.odoo_occurred_at AS consent_occurred_at,
  consent.odoo_link_row_id,
  doi.doi_status,
  unsubscribe.odoo_occurred_at AS unsubscribed_at,
  COALESCE(suppression.suppressed, false) AS suppressed,
  suppression.suppression_reason
FROM consent
LEFT JOIN doi USING (customer_row_id, channel, odoo_purpose)
LEFT JOIN unsubscribe USING (customer_row_id, channel)
LEFT JOIN suppression USING (customer_row_id, channel);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_attribute_current_age
  WITH (security_barrier = true, security_invoker = false) AS
SELECT
  current_value.tenant_key,
  current_value.customer_row_id,
  max(
    CASE current_value.value_code
      WHEN 'U16' THEN 0 WHEN '16-17' THEN 16 WHEN '18-20' THEN 18 WHEN '21-24' THEN 21
      WHEN '25-29' THEN 25 WHEN '30-34' THEN 30 WHEN '35-44' THEN 35 WHEN '45+' THEN 45
      ELSE NULL END
    + floor(extract(year FROM age(now(), event.starts_at)))::integer) AS age_min_now
FROM openbeatz_analytics.v_customer_attribute_current AS current_value
JOIN openbeatz.ob_event AS event
  ON event.tenant_key = current_value.tenant_key AND event.row_id = current_value.event_row_id
WHERE current_value.attribute_code = 'AGE_BAND_AT_EVENT'
  AND current_value.value_code <> 'UNKNOWN'
GROUP BY current_value.tenant_key, current_value.customer_row_id;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_reachability_preview
  WITH (security_barrier = true, security_invoker = false) AS
SELECT
  customer.tenant_key,
  customer.row_id AS customer_row_id,
  (
    COALESCE(link.status = 'active', false)
    AND contact.email_status = 'VALID'
    AND consent.status = 'granted'
    AND consent.evidence_status = 'verified'
    AND COALESCE(consent.doi_status, 'none') IN ('confirmed', 'not_required')
    AND NOT COALESCE(consent.suppressed, false)
    AND (consent.unsubscribed_at IS NULL OR consent.unsubscribed_at < consent.consent_occurred_at)
    AND NOT customer.marketing_blocked
    AND customer.customer_class IN ('consumer', 'guest_only')
    AND age.age_min_now IS NOT NULL
    AND age.age_min_now >= purpose.min_age_years) AS email_reachable_preview
FROM openbeatz.ob_customer AS customer
JOIN openbeatz.ob_processing_purpose AS purpose
  ON purpose.tenant_key = customer.tenant_key AND purpose.purpose_code = 'MKT_NEWSLETTER'
LEFT JOIN openbeatz_analytics.v_customer_contact_point AS contact
  ON contact.tenant_key = customer.tenant_key AND contact.customer_row_id = customer.row_id
LEFT JOIN openbeatz_analytics.v_customer_consent_current AS consent
  ON consent.tenant_key = customer.tenant_key AND consent.customer_row_id = customer.row_id
 AND consent.channel = 'email' AND consent.odoo_purpose = 'MKT_NEWSLETTER'
LEFT JOIN openbeatz_link.ob_customer_odoo_link AS link
  ON link.tenant_key = consent.tenant_key AND link.row_id = consent.odoo_link_row_id
LEFT JOIN openbeatz_analytics.v_customer_attribute_current_age AS age
  ON age.tenant_key = customer.tenant_key AND age.customer_row_id = customer.row_id
WHERE customer.tenant_key = current_setting('app.tenant_key', true)
  AND customer.status NOT IN ('merged', 'erased');
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_engagement_current
  WITH (security_barrier = true, security_invoker = false) AS
WITH aggregated AS (
  SELECT
    resolved.tenant_key,
    resolved.resolved_customer_row_id AS customer_row_id,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'delivered') AS last_delivered_at,
    count(*) FILTER (WHERE entry.event_type = 'delivered' AND entry.occurred_at >= now() - interval '90 days')::integer
      AS delivered_count_90d,
    bool_or(entry.event_type = 'delivered') AS delivered_ever,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'open') AS last_open_at,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'click') AS last_click_at,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'reply') AS last_reply_at,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'hard_bounce') AS last_hard_bounce_at,
    count(*) FILTER (WHERE entry.event_type = 'hard_bounce')::integer AS hard_bounce_count,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'complaint') AS complaint_at,
    max(entry.occurred_at) FILTER (WHERE entry.event_type = 'attribution') AS last_paid_order_at
  FROM openbeatz.ob_customer_engagement_entry AS entry
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved AS resolved
    ON resolved.tenant_key = entry.tenant_key AND resolved.customer_row_id = entry.customer_row_id
  WHERE entry.tenant_key = current_setting('app.tenant_key', true)
  GROUP BY resolved.tenant_key, resolved.resolved_customer_row_id),
suppressed AS (
  SELECT DISTINCT ON (customer_row_id) customer_row_id, suppressed
  FROM openbeatz_analytics.v_customer_consent_current
  WHERE channel = 'email'
  ORDER BY customer_row_id, suppressed DESC)
SELECT
  aggregated.*,
  COALESCE(suppressed.suppressed, false) OR aggregated.complaint_at IS NOT NULL AS suppressed_email,
  CASE
    WHEN COALESCE(suppressed.suppressed, false) OR aggregated.complaint_at IS NOT NULL THEN 'SUPPRESSED'
    WHEN NOT COALESCE(aggregated.delivered_ever, false) THEN 'NEVER_MAILED'
    WHEN aggregated.last_click_at >= now() - interval '90 days' THEN 'ACTIVE'
    WHEN greatest(aggregated.last_click_at, aggregated.last_open_at, aggregated.last_reply_at)
           >= now() - interval '180 days'
      OR aggregated.last_paid_order_at >= now() - interval '180 days' THEN 'WARM'
    WHEN greatest(aggregated.last_click_at, aggregated.last_open_at, aggregated.last_reply_at,
           aggregated.last_paid_order_at) >= now() - interval '365 days' THEN 'PASSIVE'
    ELSE 'UNENGAGED' END AS engagement_band
FROM aggregated
LEFT JOIN suppressed ON suppressed.customer_row_id = aggregated.customer_row_id;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_kpi_latest
  WITH (security_barrier = true, security_invoker = false) AS
SELECT DISTINCT ON (snapshot.customer_row_id) snapshot.*
FROM openbeatz_analytics.ob_customer_kpi_snapshot AS snapshot
JOIN openbeatz_sync.ob_calc_run AS run
  ON run.tenant_key = snapshot.tenant_key AND run.row_id = snapshot.calc_run_row_id
 AND run.status = 'published'
WHERE snapshot.tenant_key = current_setting('app.tenant_key', true)
  AND snapshot.retention_until >= current_date
ORDER BY snapshot.customer_row_id, snapshot.as_of DESC, run.published_at DESC NULLS LAST;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_edition_timeline
  WITH (security_barrier = true, security_invoker = false) AS
SELECT stat.*
FROM openbeatz_analytics.ob_customer_event_stat AS stat
JOIN openbeatz_sync.ob_calc_run AS run
  ON run.tenant_key = stat.tenant_key AND run.row_id = stat.calc_run_row_id
 AND run.status = 'published'
WHERE stat.tenant_key = current_setting('app.tenant_key', true)
  AND stat.retention_until >= current_date;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_card
  WITH (security_barrier = true, security_invoker = false) AS
SELECT
  identity.tenant_key,
  identity.customer_row_id,
  identity.customer_no AS resolved_customer_no,
  identity.customer_kind,
  identity.status,
  customer.customer_class,
  customer.marketing_blocked,
  customer.profiling_blocked,
  identity.identity_confidence,
  identity.buyer_count AS role_count_b,
  identity.holder_count AS role_count_h,
  identity.get_holder_count AS role_count_gh,
  identity.chip_user_count AS role_count_c,
  identity.sso_account_count AS role_count_s,
  identity.buyer_count > 0 AS is_buyer,
  identity.holder_count > 0 AS is_holder,
  identity.get_holder_count > 0 AS is_get_holder,
  identity.chip_user_count > 0 AS is_chip_user,
  identity.sso_account_count > 0 AS has_sso,
  EXISTS (
    SELECT 1 FROM openbeatz_link.ob_customer_odoo_link AS link
    WHERE link.tenant_key = identity.tenant_key AND link.customer_row_id = identity.customer_row_id
      AND link.status = 'active') AS odoo_partner_linked,
  (SELECT count(*)::integer FROM openbeatz_analytics.v_customer_attribute_conflict AS conflict
    WHERE conflict.customer_row_id = identity.customer_row_id) AS attribute_conflict_count,
  kpi.lifecycle_stage,
  kpi.is_prospect,
  kpi.primary_role,
  kpi.first_edition_no,
  kpi.last_edition_no,
  kpi.editions_purchased_count,
  kpi.editions_participated_count,
  kpi.editions_attended_count,
  kpi.recency_editions,
  kpi.frequency_value,
  kpi.monetary_cents,
  kpi.rfm_code,
  kpi.rfm_segment_code,
  kpi.clv_band,
  kpi.has_ticketpay,
  kpi.has_get_ticket,
  kpi.has_chip,
  kpi.as_of AS kpi_as_of,
  contact.email_status,
  contact.mobile_status,
  contact.address_complete,
  contact.email_verified,
  reach.email_reachable_preview,
  engagement.engagement_band,
  (SELECT jsonb_object_agg(current_value.attribute_code, COALESCE(current_value.value_code,
      current_value.value_bool::text, current_value.value_int::text))
    FROM openbeatz_analytics.v_customer_attribute_current AS current_value
    WHERE current_value.customer_row_id = identity.customer_row_id
      AND current_value.event_row_id IS NULL
      AND current_value.sensitivity IN ('K3', 'K4')) AS attributes
FROM openbeatz_analytics.v_openbeatz_customer_identity AS identity
JOIN openbeatz.ob_customer AS customer
  ON customer.tenant_key = identity.tenant_key AND customer.row_id = identity.customer_row_id
LEFT JOIN openbeatz_analytics.v_customer_kpi_latest AS kpi
  ON kpi.tenant_key = identity.tenant_key AND kpi.customer_row_id = identity.customer_row_id
LEFT JOIN openbeatz_analytics.v_customer_contact_point AS contact
  ON contact.tenant_key = identity.tenant_key AND contact.customer_row_id = identity.customer_row_id
LEFT JOIN openbeatz_analytics.v_customer_reachability_preview AS reach
  ON reach.tenant_key = identity.tenant_key AND reach.customer_row_id = identity.customer_row_id
LEFT JOIN openbeatz_analytics.v_customer_engagement_current AS engagement
  ON engagement.tenant_key = identity.tenant_key AND engagement.customer_row_id = identity.customer_row_id
WHERE identity.status NOT IN ('merged', 'erased')
  AND NOT customer.privacy_blocked;
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_customer_card_restricted
  WITH (security_barrier = true, security_invoker = false) AS
SELECT
  card.*,
  (SELECT jsonb_object_agg(current_value.attribute_code, COALESCE(current_value.value_code,
      current_value.value_bool::text, current_value.value_int::text))
    FROM openbeatz_analytics.v_customer_attribute_current AS current_value
    WHERE current_value.customer_row_id = card.customer_row_id
      AND current_value.event_row_id IS NULL
      AND current_value.sensitivity = 'K1') AS restricted_attributes
FROM openbeatz_analytics.v_customer_card AS card
JOIN openbeatz.ob_customer AS customer
  ON customer.tenant_key = card.tenant_key AND customer.row_id = card.customer_row_id
WHERE NOT customer.profiling_blocked
  AND EXISTS (
    SELECT 1 FROM openbeatz_analytics.v_customer_attribute_current_age AS age
    WHERE age.tenant_key = card.tenant_key AND age.customer_row_id = card.customer_row_id
      AND age.age_min_now >= 18);

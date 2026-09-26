CREATE SCHEMA "openbeatz_analytics";
--> statement-breakpoint
CREATE SCHEMA "openbeatz_ledger";
--> statement-breakpoint
CREATE SCHEMA "openbeatz_link";
--> statement-breakpoint
CREATE SCHEMA "openbeatz";
--> statement-breakpoint
CREATE SCHEMA "openbeatz_sync";
--> statement-breakpoint
CREATE SEQUENCE "openbeatz"."ob_customer_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE SEQUENCE "openbeatz"."ob_item_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE SEQUENCE "openbeatz"."ob_event_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE SEQUENCE "openbeatz_ledger"."ob_posting_line_entry_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_customer_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"currency_key" text,
	"movement_count" integer DEFAULT 0 NOT NULL,
	"item_quantity_delta" numeric DEFAULT 0 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"source_amount" numeric DEFAULT 0 NOT NULL,
	"normalized_amount_cents" bigint,
	"calculated_from_import_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_customer_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_daily_metric_tenant_date_customer_system_currency_unique" UNIQUE("tenant_key","metric_date","customer_row_id","source_system","currency_key")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_event_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"currency_key" text,
	"movement_count" integer DEFAULT 0 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"validation_delta" integer DEFAULT 0 NOT NULL,
	"item_quantity_delta" numeric DEFAULT 0 NOT NULL,
	"source_amount" numeric DEFAULT 0 NOT NULL,
	"normalized_amount_cents" bigint,
	"calculated_from_import_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_event_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_event_daily_metric_tenant_date_event_system_currency_unique" UNIQUE("tenant_key","metric_date","event_row_id","source_system","currency_key")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_finance_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid,
	"source_system" text NOT NULL,
	"currency_key" text NOT NULL,
	"source_amount" numeric DEFAULT 0 NOT NULL,
	"normalized_amount_cents" bigint,
	"reconciled_amount" numeric,
	"variance_amount" numeric,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"calculated_from_import_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_finance_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_finance_daily_metric_tenant_date_event_system_currency_unique" UNIQUE("tenant_key","metric_date","event_row_id","source_system","currency_key")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_item_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"item_row_id" uuid NOT NULL,
	"event_row_id" uuid,
	"source_system" text NOT NULL,
	"currency_key" text,
	"movement_count" integer DEFAULT 0 NOT NULL,
	"item_quantity_delta" numeric DEFAULT 0 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"source_amount" numeric DEFAULT 0 NOT NULL,
	"normalized_amount_cents" bigint,
	"calculated_from_import_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_item_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_daily_metric_tenant_date_item_event_system_currency_unique" UNIQUE("tenant_key","metric_date","item_row_id","event_row_id","source_system","currency_key")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_customer" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_no" bigint DEFAULT nextval('openbeatz.ob_customer_no_seq'::regclass) NOT NULL,
	"display_name" text NOT NULL,
	"customer_kind" text DEFAULT 'unknown' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"country_code" text,
	"source_of_truth" text DEFAULT 'manual' NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_customer_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_tenant_no_unique" UNIQUE("tenant_key","customer_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_customer_source_link" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"customer_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"link_method" text NOT NULL,
	"link_status" text DEFAULT 'active' NOT NULL,
	"evidence_reference" text,
	"linked_by" text,
	"linked_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_customer_source_link_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_customer_source_link_tenant_customer_source_unique" UNIQUE("tenant_key","customer_row_id","source_record_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_event" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_no" bigint DEFAULT nextval('openbeatz.ob_event_no_seq'::regclass) NOT NULL,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"source_of_truth" text DEFAULT 'manual' NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_event_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_event_tenant_no_unique" UNIQUE("tenant_key","event_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_event_source_link" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"link_method" text NOT NULL,
	"link_status" text DEFAULT 'active' NOT NULL,
	"evidence_reference" text,
	"linked_by" text,
	"linked_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_event_source_link_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_event_source_link_tenant_event_source_unique" UNIQUE("tenant_key","event_row_id","source_record_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_finance_reconciliation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid,
	"source_system" text NOT NULL,
	"currency_key" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"source_amount" numeric,
	"reconciled_amount" numeric,
	"variance_amount" numeric,
	"financial_status" text NOT NULL,
	"approval_status" text NOT NULL,
	"evidence_reference" text,
	"revision" integer NOT NULL,
	"approved_at" timestamp with time zone,
	"recorded_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_finance_reconciliation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_finance_reconciliation_tenant_event_system_period_revision_unique" UNIQUE("tenant_key","event_row_id","source_system","currency_key","period_start","period_end","revision")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_sync"."ob_import_run" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_system" text NOT NULL,
	"source_scope_hash" text NOT NULL,
	"fence" bigint NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"error_code" text,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_import_run_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_import_run_tenant_system_scope_fence_unique" UNIQUE("tenant_key","source_system","source_scope_hash","fence")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_no" bigint DEFAULT nextval('openbeatz.ob_item_no_seq'::regclass) NOT NULL,
	"display_name" text NOT NULL,
	"item_kind" text DEFAULT 'unknown' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"base_unit" text,
	"source_of_truth" text DEFAULT 'manual' NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_tenant_no_unique" UNIQUE("tenant_key","item_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_item_source_link" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"link_method" text NOT NULL,
	"link_status" text DEFAULT 'active' NOT NULL,
	"evidence_reference" text,
	"linked_by" text,
	"linked_at" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_source_link_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_source_link_tenant_item_source_unique" UNIQUE("tenant_key","item_row_id","source_record_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_observation_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"event_row_id" uuid,
	"operation_kind" text NOT NULL,
	"is_opening_balance" boolean DEFAULT false NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_posting_group_tenant_observation_operation_unique" UNIQUE("tenant_key","source_observation_row_id","operation_kind"),
	CONSTRAINT "ob_posting_group_tenant_row_origin_unique" UNIQUE("tenant_key","row_id","source_observation_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_posting_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint DEFAULT nextval('openbeatz_ledger.ob_posting_line_entry_no_seq'::regclass) NOT NULL,
	"posting_group_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"customer_row_id" uuid,
	"item_row_id" uuid,
	"event_row_id" uuid,
	"relation_resolution" text DEFAULT 'unresolved' NOT NULL,
	"posting_kind" text NOT NULL,
	"posting_leg" integer DEFAULT 1 NOT NULL,
	"customer_delta" integer DEFAULT 0 NOT NULL,
	"item_quantity_delta" numeric DEFAULT 0 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"validation_delta" integer DEFAULT 0 NOT NULL,
	"credit_delta" numeric DEFAULT 0 NOT NULL,
	"source_amount" numeric,
	"currency_key" text,
	"normalized_amount_cents" bigint,
	"normalization_state" text DEFAULT 'source_only' NOT NULL,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"reversal_of_row_id" uuid,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_posting_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_posting_line_tenant_entry_unique" UNIQUE("tenant_key","entry_no"),
	CONSTRAINT "ob_posting_line_tenant_observation_kind_leg_unique" UNIQUE("tenant_key","source_observation_row_id","posting_kind","posting_leg")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_sync"."ob_source_capability" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"import_enabled" boolean DEFAULT false NOT NULL,
	"contract_state" text DEFAULT 'unverified' NOT NULL,
	"last_validated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_capability_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_capability_tenant_system_resource_unique" UNIQUE("tenant_key","source_system","source_resource")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_sync"."ob_source_cursor" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"cursor_value" text,
	"last_source_updated_at" timestamp with time zone,
	"last_import_run_row_id" uuid,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_cursor_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_cursor_tenant_system_resource_unique" UNIQUE("tenant_key","source_system","source_resource")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_source_observation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"import_run_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"source_revision_hash" text NOT NULL,
	"projection_hash" text NOT NULL,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_observation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_observation_tenant_record_revision_unique" UNIQUE("tenant_key","source_record_row_id","source_revision_hash")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_source_record" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"source_record_hmac" text NOT NULL,
	"first_observed_at" timestamp with time zone NOT NULL,
	"last_observed_at" timestamp with time zone NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_record_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_record_tenant_system_resource_hmac_unique" UNIQUE("tenant_key","source_system","source_resource","source_record_hmac")
);
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_daily_metric" ADD CONSTRAINT "ob_customer_daily_metric_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_customer_daily_metric" ADD CONSTRAINT "ob_customer_daily_metric_import_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_event_daily_metric" ADD CONSTRAINT "ob_event_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_event_daily_metric" ADD CONSTRAINT "ob_event_daily_metric_import_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_finance_daily_metric" ADD CONSTRAINT "ob_finance_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_finance_daily_metric" ADD CONSTRAINT "ob_finance_daily_metric_import_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_import_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_customer_source_link" ADD CONSTRAINT "ob_customer_source_link_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_customer_source_link" ADD CONSTRAINT "ob_customer_source_link_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_event_source_link" ADD CONSTRAINT "ob_event_source_link_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_event_source_link" ADD CONSTRAINT "ob_event_source_link_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_finance_reconciliation" ADD CONSTRAINT "ob_finance_reconciliation_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD CONSTRAINT "ob_item_source_link_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD CONSTRAINT "ob_item_source_link_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_group" ADD CONSTRAINT "ob_posting_group_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_group" ADD CONSTRAINT "ob_posting_group_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_group_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id") REFERENCES "openbeatz_ledger"."ob_posting_group"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_group_origin_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id","source_observation_row_id") REFERENCES "openbeatz_ledger"."ob_posting_group"("tenant_key","row_id","source_observation_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_customer_tenant_fk" FOREIGN KEY ("tenant_key","customer_row_id") REFERENCES "openbeatz"."ob_customer"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_reversal_tenant_fk" FOREIGN KEY ("tenant_key","reversal_of_row_id") REFERENCES "openbeatz_ledger"."ob_posting_line"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_source_cursor" ADD CONSTRAINT "ob_source_cursor_import_run_tenant_fk" FOREIGN KEY ("tenant_key","last_import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_observation" ADD CONSTRAINT "ob_source_observation_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_observation" ADD CONSTRAINT "ob_source_observation_import_run_tenant_fk" FOREIGN KEY ("tenant_key","import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_customer_tenant_display_name_idx" ON "openbeatz"."ob_customer" USING btree ("tenant_key","display_name");--> statement-breakpoint
CREATE INDEX "ob_event_tenant_starts_idx" ON "openbeatz"."ob_event" USING btree ("tenant_key","starts_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_import_run_tenant_system_started_idx" ON "openbeatz_sync"."ob_import_run" USING btree ("tenant_key","source_system","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_item_tenant_display_name_idx" ON "openbeatz"."ob_item" USING btree ("tenant_key","display_name");--> statement-breakpoint
CREATE INDEX "ob_posting_group_tenant_effective_idx" ON "openbeatz_ledger"."ob_posting_group" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_posting_line_tenant_effective_idx" ON "openbeatz_ledger"."ob_posting_line" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_posting_line_tenant_customer_effective_idx" ON "openbeatz_ledger"."ob_posting_line" USING btree ("tenant_key","customer_row_id","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_posting_line_tenant_item_effective_idx" ON "openbeatz_ledger"."ob_posting_line" USING btree ("tenant_key","item_row_id","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_source_observation_tenant_record_observed_idx" ON "openbeatz_link"."ob_source_observation" USING btree ("tenant_key","source_record_row_id","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_source_record_tenant_system_resource_seen_idx" ON "openbeatz_link"."ob_source_record" USING btree ("tenant_key","source_system","source_resource","last_observed_at" DESC NULLS LAST);

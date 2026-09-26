CREATE SCHEMA "get_analytics";
--> statement-breakpoint
CREATE SCHEMA "get_history";
--> statement-breakpoint
CREATE SCHEMA "get_ledger";
--> statement-breakpoint
CREATE SCHEMA "get";
--> statement-breakpoint
CREATE SCHEMA "get_sync";
--> statement-breakpoint
CREATE SEQUENCE "get_ledger"."get_posting_line_entry_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE TABLE "get_analytics"."get_finance_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"project_row_id" uuid NOT NULL,
	"currency_symbol" text NOT NULL,
	"source_currency_value_gross" numeric DEFAULT 0 NOT NULL,
	"source_credit_value_gross" numeric DEFAULT 0 NOT NULL,
	"reconciled_currency_value" numeric,
	"variance_currency_value" numeric,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "get_finance_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_finance_daily_metric_tenant_date_project_currency_unique" UNIQUE("tenant_key","metric_date","project_row_id","currency_symbol")
);
--> statement-breakpoint
CREATE TABLE "get_analytics"."get_product_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"project_row_id" uuid NOT NULL,
	"product_row_id" uuid NOT NULL,
	"variant_count" integer DEFAULT 0 NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "get_product_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_product_daily_metric_tenant_date_product_unique" UNIQUE("tenant_key","metric_date","product_row_id")
);
--> statement-breakpoint
CREATE TABLE "get_analytics"."get_project_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"project_row_id" uuid NOT NULL,
	"currency_symbol" text,
	"transaction_count" integer DEFAULT 0 NOT NULL,
	"ticket_observed_count" integer DEFAULT 0 NOT NULL,
	"ticket_cancelled_count" integer DEFAULT 0 NOT NULL,
	"validation_count" integer DEFAULT 0 NOT NULL,
	"validation_reversal_count" integer DEFAULT 0 NOT NULL,
	"credit_delta" numeric DEFAULT 0 NOT NULL,
	"currency_value_gross" numeric DEFAULT 0 NOT NULL,
	"work_seconds" bigint DEFAULT 0 NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "get_project_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_project_daily_metric_tenant_date_project_currency_unique" UNIQUE("tenant_key","metric_date","project_row_id","currency_symbol")
);
--> statement-breakpoint
CREATE TABLE "get_analytics"."get_site_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"project_row_id" uuid NOT NULL,
	"site_row_id" uuid NOT NULL,
	"transaction_count" integer DEFAULT 0 NOT NULL,
	"validation_count" integer DEFAULT 0 NOT NULL,
	"credit_delta" numeric DEFAULT 0 NOT NULL,
	"currency_value_gross" numeric DEFAULT 0 NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "get_site_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_site_daily_metric_tenant_date_site_unique" UNIQUE("tenant_key","metric_date","site_row_id")
);
--> statement-breakpoint
CREATE TABLE "get_analytics"."get_finance_reconciliation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"currency_symbol" text NOT NULL,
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
	CONSTRAINT "get_finance_reconciliation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_finance_reconciliation_tenant_project_period_revision_unique" UNIQUE("tenant_key","project_row_id","currency_symbol","period_start","period_end","revision")
);
--> statement-breakpoint
CREATE TABLE "get"."get_accounting_category" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"category_key" text,
	"name" text,
	CONSTRAINT "get_accounting_category_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_accounting_category_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_accounting_category_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_area" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"parent_area_source_id" text,
	"parent_area_row_id" uuid,
	"area_key" text,
	"name" text,
	"max_pax_count" integer,
	"counted_worker_types" text[],
	CONSTRAINT "get_area_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_area_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_area_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_company" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"name" text,
	"country_iso" text,
	"vat_id_hmac" text,
	"gln_hmac" text,
	"tax_number_hmac" text,
	CONSTRAINT "get_company_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_company_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_company_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_field" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"field_key" text,
	"name" text,
	"description" text,
	"field_type" text NOT NULL,
	"start_bit" integer NOT NULL,
	"num_bits" integer NOT NULL,
	"min_value" integer NOT NULL,
	"max_value" integer NOT NULL,
	CONSTRAINT "get_field_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_field_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_field_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_product" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"product_list_source_id" text,
	"product_list_row_id" uuid,
	"name" text,
	"color" text,
	"product_type" text NOT NULL,
	"external_id_hmac" text,
	"ean_hmac" text,
	CONSTRAINT "get_product_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_product_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_product_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_product_list" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"name" text,
	CONSTRAINT "get_product_list_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_product_list_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_product_list_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_product_variant" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"product_source_id" text NOT NULL,
	"product_row_id" uuid NOT NULL,
	"variant_ordinal" integer NOT NULL,
	"external_id_hmac" text,
	"price_in_credits" numeric,
	"gift_part_credits" numeric,
	"enable_field_query" boolean NOT NULL,
	"accounting_category_name" text,
	"tax_rate" numeric NOT NULL,
	"is_default" boolean NOT NULL,
	CONSTRAINT "get_product_variant_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_product_variant_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_product_variant_tenant_source_id_unique" UNIQUE("tenant_key","source_id"),
	CONSTRAINT "get_product_variant_tenant_product_ordinal_unique" UNIQUE("tenant_key","product_row_id","variant_ordinal")
);
--> statement-breakpoint
CREATE TABLE "get"."get_project" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"name" text,
	"short_id" text,
	"currency_symbol" text,
	"begins_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	CONSTRAINT "get_project_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_project_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_project_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get_sync"."get_resource_capability" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"resource" text NOT NULL,
	"import_enabled" boolean DEFAULT false NOT NULL,
	"contract_state" text DEFAULT 'unverified' NOT NULL,
	"last_validated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_resource_capability_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_resource_capability_tenant_resource_unique" UNIQUE("tenant_key","resource")
);
--> statement-breakpoint
CREATE TABLE "get"."get_site" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"check_in_area_source_id" text,
	"check_in_area_row_id" uuid,
	"check_out_area_source_id" text,
	"check_out_area_row_id" uuid,
	"name" text,
	"status" text NOT NULL,
	CONSTRAINT "get_site_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_site_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_site_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get_sync"."get_sync_cursor" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"resource" text NOT NULL,
	"project_source_id" text,
	"cursor_value" text,
	"last_source_updated_at" timestamp with time zone,
	"last_sync_run_row_id" uuid,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_sync_cursor_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_sync_cursor_tenant_resource_project_unique" UNIQUE("tenant_key","resource","project_source_id")
);
--> statement-breakpoint
CREATE TABLE "get_sync"."get_sync_scope" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"discovery_mode" text DEFAULT 'configured_project_allowlist' NOT NULL,
	"scope_hash" text NOT NULL,
	"allowed_project_source_ids" text[] NOT NULL,
	"restricted_fetch_verified" boolean DEFAULT false NOT NULL,
	"active_resources" text[] NOT NULL,
	"discovered_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_sync_scope_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_sync_scope_tenant_hash_unique" UNIQUE("tenant_key","scope_hash")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_assignment" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"ticket_source_id" text,
	"ticket_row_id" uuid,
	"tag_session_hmac" text,
	"external_ticket_id_hmac" text,
	"assignment_type" text NOT NULL,
	"status" text NOT NULL,
	"is_identity_provider" boolean NOT NULL,
	"is_primary_identity" boolean NOT NULL,
	"ticket_type_id_hmac" text,
	"ticket_type_key" text,
	CONSTRAINT "get_tag_assignment_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_assignment_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_assignment_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_blacklist" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"tag_number_hmac" text,
	"tag_session_counter" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"block_on_site" boolean,
	"block_online" boolean,
	CONSTRAINT "get_tag_blacklist_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_blacklist_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_blacklist_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_change" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"transaction_source_id" text NOT NULL,
	"transaction_row_id" uuid,
	"unit_source_id" text NOT NULL,
	"unit_row_id" uuid,
	"site_source_id" text NOT NULL,
	"site_row_id" uuid,
	"external_reference_hmac" text,
	"tag_session_hmac" text,
	"reference_date" text NOT NULL,
	"cancellation_requested" boolean NOT NULL,
	"status" text NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_tag_change_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_change_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_change_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_change_item" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"tag_change_source_id" text NOT NULL,
	"tag_change_row_id" uuid NOT NULL,
	"item_ordinal" integer NOT NULL,
	"reference_hmac" text,
	"name" text,
	"tax_rate" numeric NOT NULL,
	"accounting_category" text,
	"change_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_tag_change_item_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_change_item_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_change_item_tenant_source_id_unique" UNIQUE("tenant_key","source_id"),
	CONSTRAINT "get_tag_change_item_tenant_parent_ordinal_unique" UNIQUE("tenant_key","tag_change_row_id","item_ordinal")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_overview" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"tag_number_hmac" text,
	"session_counter" integer NOT NULL,
	"available_credits" numeric NOT NULL,
	"locked_credits" numeric NOT NULL,
	CONSTRAINT "get_tag_overview_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_overview_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_overview_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tag_state" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"tag_number_hmac" text,
	"session_counter" integer,
	"root_tag_number_hmac" text,
	"root_session_counter" integer,
	"is_root_tag" boolean NOT NULL,
	"is_blocked" boolean NOT NULL,
	"last_state_at" timestamp with time zone,
	"manager_group" integer,
	"normal_credits" numeric,
	"pure_gift_credits" numeric,
	"pre_gift_credits" numeric,
	"total_credits" numeric,
	"credits_for_payout" numeric,
	"project_flag_field_count" integer DEFAULT 0 NOT NULL,
	"project_counter_field_count" integer DEFAULT 0 NOT NULL,
	"project_text_field_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_tag_state_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tag_state_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tag_state_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_tax_rate" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"name" text,
	"rate" numeric NOT NULL,
	CONSTRAINT "get_tax_rate_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_tax_rate_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_tax_rate_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_ticket" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"external_id_hmac" text,
	"barcode_hmac" text,
	"master_barcode_hmac" text,
	"ticket_type_name" text,
	"cancelled" boolean NOT NULL,
	"holder_company_name" text,
	"source_name" text,
	CONSTRAINT "get_ticket_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_ticket_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_ticket_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_ticket_change" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text NOT NULL,
	"unit_row_id" uuid,
	"site_source_id" text NOT NULL,
	"site_row_id" uuid,
	"external_reference_hmac" text,
	"item_count" integer DEFAULT 0 NOT NULL,
	"apply_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_ticket_change_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_ticket_change_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_ticket_change_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_ticket_change_apply" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"ticket_change_source_id" text NOT NULL,
	"ticket_change_row_id" uuid NOT NULL,
	"apply_ordinal" integer NOT NULL,
	"destination_transaction_source_id" text NOT NULL,
	"destination_transaction_row_id" uuid,
	"applied_at" timestamp with time zone NOT NULL,
	"tag_session_hmac" text,
	"applied_online" boolean NOT NULL,
	"tag_change_external_reference_hmac" text,
	"result_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_ticket_change_apply_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_ticket_change_apply_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_ticket_change_apply_tenant_source_id_unique" UNIQUE("tenant_key","source_id"),
	CONSTRAINT "get_ticket_change_apply_tenant_parent_ordinal_unique" UNIQUE("tenant_key","ticket_change_row_id","apply_ordinal")
);
--> statement-breakpoint
CREATE TABLE "get"."get_ticket_change_item" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"ticket_change_source_id" text NOT NULL,
	"ticket_change_row_id" uuid NOT NULL,
	"item_ordinal" integer NOT NULL,
	"reference_hmac" text,
	"name" text,
	"tax_rate" numeric NOT NULL,
	"accounting_category" text,
	"change_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "get_ticket_change_item_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_ticket_change_item_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_ticket_change_item_tenant_source_id_unique" UNIQUE("tenant_key","source_id"),
	CONSTRAINT "get_ticket_change_item_tenant_parent_ordinal_unique" UNIQUE("tenant_key","ticket_change_row_id","item_ordinal")
);
--> statement-breakpoint
CREATE TABLE "get"."get_ticket_validation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"ticket_source_id" text,
	"ticket_row_id" uuid,
	"ticket_type_id_hmac" text,
	"barcode_hmac" text,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"site_source_id" text,
	"site_row_id" uuid,
	"ticket_declared_valid" boolean NOT NULL,
	"ticket_valid" boolean NOT NULL,
	"is_reversal" boolean NOT NULL,
	"visits" integer NOT NULL,
	CONSTRAINT "get_ticket_validation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_ticket_validation_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_ticket_validation_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_unit" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"parent_unit_source_id" text,
	"parent_unit_row_id" uuid,
	"company_source_id" text,
	"name" text,
	"access_number" integer,
	"manager_query" text,
	CONSTRAINT "get_unit_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_unit_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_unit_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_work_time" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text NOT NULL,
	"unit_row_id" uuid,
	"worker_tag_session_hmac" text,
	"begin_stamp_source_id" text,
	"begin_stamp_row_id" uuid,
	"begins_at" timestamp with time zone,
	"begin_site_source_id" text,
	"begin_site_row_id" uuid,
	"begin_cost_center_id_hmac" text,
	"ends_at" timestamp with time zone,
	"end_stamp_source_id" text,
	"end_stamp_row_id" uuid,
	"end_site_source_id" text,
	"end_site_row_id" uuid,
	"end_cost_center_id_hmac" text,
	"hours" numeric,
	"seconds" integer,
	"rating" integer,
	CONSTRAINT "get_work_time_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_work_time_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_work_time_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get"."get_work_time_stamp" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"unit_source_id" text NOT NULL,
	"unit_row_id" uuid,
	"site_source_id" text,
	"site_row_id" uuid,
	"cost_center_id_hmac" text,
	"cost_center_name" text,
	"worker_tag_session_hmac" text,
	"operator_tag_session_hmac" text,
	"stamp_type" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"rating" integer NOT NULL,
	CONSTRAINT "get_work_time_stamp_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_work_time_stamp_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_work_time_stamp_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "get_ledger"."get_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_revision_row_id" uuid NOT NULL,
	"project_row_id" uuid,
	"operation_kind" text NOT NULL,
	"is_opening_balance" boolean DEFAULT false NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_posting_group_tenant_revision_operation_unique" UNIQUE("tenant_key","source_revision_row_id","operation_kind"),
	CONSTRAINT "get_posting_group_tenant_row_origin_unique" UNIQUE("tenant_key","row_id","source_record_row_id","source_revision_row_id")
);
--> statement-breakpoint
CREATE TABLE "get_ledger"."get_posting_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint DEFAULT nextval('get_ledger.get_posting_line_entry_no_seq'::regclass) NOT NULL,
	"posting_group_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_revision_row_id" uuid NOT NULL,
	"project_row_id" uuid,
	"site_row_id" uuid,
	"unit_row_id" uuid,
	"company_row_id" uuid,
	"product_row_id" uuid,
	"ticket_row_id" uuid,
	"transaction_row_id" uuid,
	"tag_assignment_row_id" uuid,
	"ticket_validation_row_id" uuid,
	"work_time_row_id" uuid,
	"posting_kind" text NOT NULL,
	"posting_leg" integer DEFAULT 1 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"validation_delta" integer DEFAULT 0 NOT NULL,
	"credit_delta" numeric DEFAULT 0 NOT NULL,
	"currency_value_gross" numeric,
	"work_seconds_delta" integer DEFAULT 0 NOT NULL,
	"currency_symbol" text,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"reversal_of_row_id" uuid,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_posting_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_posting_line_tenant_entry_unique" UNIQUE("tenant_key","entry_no"),
	CONSTRAINT "get_posting_line_tenant_revision_kind_leg_unique" UNIQUE("tenant_key","source_revision_row_id","posting_kind","posting_leg")
);
--> statement-breakpoint
CREATE TABLE "get_history"."get_source_record" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"resource" text NOT NULL,
	"source_id" text NOT NULL,
	"source_hmac" text NOT NULL,
	"first_observed_at" timestamp with time zone NOT NULL,
	"last_observed_at" timestamp with time zone NOT NULL,
	"last_source_updated_at" timestamp with time zone,
	"last_sync_run_row_id" uuid,
	"is_source_missing" boolean DEFAULT false NOT NULL,
	"missing_observed_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_source_record_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_source_record_tenant_resource_source_unique" UNIQUE("tenant_key","resource","source_id"),
	CONSTRAINT "get_source_record_tenant_resource_hmac_unique" UNIQUE("tenant_key","resource","source_hmac")
);
--> statement-breakpoint
CREATE TABLE "get_history"."get_source_revision" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"sync_run_row_id" uuid NOT NULL,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone NOT NULL,
	"projection_hash" text NOT NULL,
	"changed_fields" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_source_revision_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_source_revision_tenant_row_record_unique" UNIQUE("tenant_key","row_id","source_record_row_id"),
	CONSTRAINT "get_source_revision_tenant_record_hash_unique" UNIQUE("tenant_key","source_record_row_id","projection_hash")
);
--> statement-breakpoint
CREATE TABLE "get_sync"."get_sync_run" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"scope_row_id" uuid NOT NULL,
	"fence" bigint NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"error_code" text,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "get_sync_run_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_sync_run_tenant_scope_fence_unique" UNIQUE("tenant_key","scope_row_id","fence")
);
--> statement-breakpoint
CREATE TABLE "get"."get_transaction" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"project_source_id" text NOT NULL,
	"project_row_id" uuid NOT NULL,
	"site_source_id" text,
	"site_row_id" uuid,
	"unit_source_id" text,
	"unit_row_id" uuid,
	"site_name" text,
	"unit_name" text,
	"total_credits_gross" numeric NOT NULL,
	"real_credits_gross" numeric NOT NULL,
	"gift_credits_gross" numeric NOT NULL,
	"currency_value_gross" numeric NOT NULL,
	"status" text NOT NULL,
	"transaction_at" timestamp with time zone,
	"server_received_at" timestamp with time zone NOT NULL,
	"receipt_number_hmac" text,
	"transaction_type" text NOT NULL,
	CONSTRAINT "get_transaction_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_transaction_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_transaction_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
ALTER TABLE "get_analytics"."get_finance_daily_metric" ADD CONSTRAINT "get_finance_daily_metric_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_finance_daily_metric" ADD CONSTRAINT "get_finance_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_product_daily_metric" ADD CONSTRAINT "get_product_daily_metric_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_product_daily_metric" ADD CONSTRAINT "get_product_daily_metric_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "get"."get_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_product_daily_metric" ADD CONSTRAINT "get_product_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_project_daily_metric" ADD CONSTRAINT "get_project_daily_metric_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_project_daily_metric" ADD CONSTRAINT "get_project_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_site_daily_metric" ADD CONSTRAINT "get_site_daily_metric_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_site_daily_metric" ADD CONSTRAINT "get_site_daily_metric_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_site_daily_metric" ADD CONSTRAINT "get_site_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_analytics"."get_finance_reconciliation" ADD CONSTRAINT "get_finance_reconciliation_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_accounting_category" ADD CONSTRAINT "get_accounting_category_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_accounting_category" ADD CONSTRAINT "get_accounting_category_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_area" ADD CONSTRAINT "get_area_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_area" ADD CONSTRAINT "get_area_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_area" ADD CONSTRAINT "get_area_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_area" ADD CONSTRAINT "get_area_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_area" ADD CONSTRAINT "get_area_parent_tenant_fk" FOREIGN KEY ("tenant_key","parent_area_row_id") REFERENCES "get"."get_area"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_company" ADD CONSTRAINT "get_company_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_company" ADD CONSTRAINT "get_company_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_company" ADD CONSTRAINT "get_company_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_company" ADD CONSTRAINT "get_company_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_field" ADD CONSTRAINT "get_field_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_field" ADD CONSTRAINT "get_field_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_field" ADD CONSTRAINT "get_field_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD CONSTRAINT "get_product_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD CONSTRAINT "get_product_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD CONSTRAINT "get_product_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD CONSTRAINT "get_product_list_tenant_fk" FOREIGN KEY ("tenant_key","product_list_row_id") REFERENCES "get"."get_product_list"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_list" ADD CONSTRAINT "get_product_list_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_list" ADD CONSTRAINT "get_product_list_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_list" ADD CONSTRAINT "get_product_list_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_list" ADD CONSTRAINT "get_product_list_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD CONSTRAINT "get_product_variant_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD CONSTRAINT "get_product_variant_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD CONSTRAINT "get_product_variant_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "get"."get_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_project" ADD CONSTRAINT "get_project_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_project" ADD CONSTRAINT "get_project_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_checkin_area_tenant_fk" FOREIGN KEY ("tenant_key","check_in_area_row_id") REFERENCES "get"."get_area"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_checkout_area_tenant_fk" FOREIGN KEY ("tenant_key","check_out_area_row_id") REFERENCES "get"."get_area"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_sync"."get_sync_cursor" ADD CONSTRAINT "get_sync_cursor_run_tenant_fk" FOREIGN KEY ("tenant_key","last_sync_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_assignment" ADD CONSTRAINT "get_tag_assignment_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_assignment" ADD CONSTRAINT "get_tag_assignment_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_assignment" ADD CONSTRAINT "get_tag_assignment_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_assignment" ADD CONSTRAINT "get_tag_assignment_ticket_tenant_fk" FOREIGN KEY ("tenant_key","ticket_row_id") REFERENCES "get"."get_ticket"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_blacklist" ADD CONSTRAINT "get_tag_blacklist_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_blacklist" ADD CONSTRAINT "get_tag_blacklist_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_blacklist" ADD CONSTRAINT "get_tag_blacklist_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_blacklist" ADD CONSTRAINT "get_tag_blacklist_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_transaction_tenant_fk" FOREIGN KEY ("tenant_key","transaction_row_id") REFERENCES "get"."get_transaction"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change" ADD CONSTRAINT "get_tag_change_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change_item" ADD CONSTRAINT "get_tag_change_item_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change_item" ADD CONSTRAINT "get_tag_change_item_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_change_item" ADD CONSTRAINT "get_tag_change_item_parent_tenant_fk" FOREIGN KEY ("tenant_key","tag_change_row_id") REFERENCES "get"."get_tag_change"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_overview" ADD CONSTRAINT "get_tag_overview_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_overview" ADD CONSTRAINT "get_tag_overview_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_overview" ADD CONSTRAINT "get_tag_overview_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_state" ADD CONSTRAINT "get_tag_state_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_state" ADD CONSTRAINT "get_tag_state_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tag_state" ADD CONSTRAINT "get_tag_state_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" ADD CONSTRAINT "get_tax_rate_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" ADD CONSTRAINT "get_tax_rate_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" ADD CONSTRAINT "get_tax_rate_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD CONSTRAINT "get_ticket_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD CONSTRAINT "get_ticket_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD CONSTRAINT "get_ticket_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change" ADD CONSTRAINT "get_ticket_change_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change" ADD CONSTRAINT "get_ticket_change_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change" ADD CONSTRAINT "get_ticket_change_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change" ADD CONSTRAINT "get_ticket_change_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change" ADD CONSTRAINT "get_ticket_change_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_apply" ADD CONSTRAINT "get_ticket_change_apply_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_apply" ADD CONSTRAINT "get_ticket_change_apply_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_apply" ADD CONSTRAINT "get_ticket_change_apply_parent_tenant_fk" FOREIGN KEY ("tenant_key","ticket_change_row_id") REFERENCES "get"."get_ticket_change"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_apply" ADD CONSTRAINT "get_ticket_change_apply_transaction_tenant_fk" FOREIGN KEY ("tenant_key","destination_transaction_row_id") REFERENCES "get"."get_transaction"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_item" ADD CONSTRAINT "get_ticket_change_item_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_item" ADD CONSTRAINT "get_ticket_change_item_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_change_item" ADD CONSTRAINT "get_ticket_change_item_parent_tenant_fk" FOREIGN KEY ("tenant_key","ticket_change_row_id") REFERENCES "get"."get_ticket_change"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_ticket_tenant_fk" FOREIGN KEY ("tenant_key","ticket_row_id") REFERENCES "get"."get_ticket"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_ticket_validation" ADD CONSTRAINT "get_ticket_validation_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD CONSTRAINT "get_unit_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD CONSTRAINT "get_unit_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD CONSTRAINT "get_unit_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD CONSTRAINT "get_unit_parent_tenant_fk" FOREIGN KEY ("tenant_key","parent_unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_begin_stamp_tenant_fk" FOREIGN KEY ("tenant_key","begin_stamp_row_id") REFERENCES "get"."get_work_time_stamp"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_end_stamp_tenant_fk" FOREIGN KEY ("tenant_key","end_stamp_row_id") REFERENCES "get"."get_work_time_stamp"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_begin_site_tenant_fk" FOREIGN KEY ("tenant_key","begin_site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time" ADD CONSTRAINT "get_work_time_end_site_tenant_fk" FOREIGN KEY ("tenant_key","end_site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time_stamp" ADD CONSTRAINT "get_work_time_stamp_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time_stamp" ADD CONSTRAINT "get_work_time_stamp_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time_stamp" ADD CONSTRAINT "get_work_time_stamp_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time_stamp" ADD CONSTRAINT "get_work_time_stamp_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_work_time_stamp" ADD CONSTRAINT "get_work_time_stamp_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_group" ADD CONSTRAINT "get_posting_group_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_group" ADD CONSTRAINT "get_posting_group_revision_tenant_fk" FOREIGN KEY ("tenant_key","source_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_group" ADD CONSTRAINT "get_posting_group_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_group_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id") REFERENCES "get_ledger"."get_posting_group"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_group_origin_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id","source_record_row_id","source_revision_row_id") REFERENCES "get_ledger"."get_posting_group"("tenant_key","row_id","source_record_row_id","source_revision_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_revision_tenant_fk" FOREIGN KEY ("tenant_key","source_revision_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_company_tenant_fk" FOREIGN KEY ("tenant_key","company_row_id") REFERENCES "get"."get_company"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "get"."get_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_ticket_tenant_fk" FOREIGN KEY ("tenant_key","ticket_row_id") REFERENCES "get"."get_ticket"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_transaction_tenant_fk" FOREIGN KEY ("tenant_key","transaction_row_id") REFERENCES "get"."get_transaction"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_tag_assignment_tenant_fk" FOREIGN KEY ("tenant_key","tag_assignment_row_id") REFERENCES "get"."get_tag_assignment"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_ticket_validation_tenant_fk" FOREIGN KEY ("tenant_key","ticket_validation_row_id") REFERENCES "get"."get_ticket_validation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_work_time_tenant_fk" FOREIGN KEY ("tenant_key","work_time_row_id") REFERENCES "get"."get_work_time"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_ledger"."get_posting_line" ADD CONSTRAINT "get_posting_line_reversal_tenant_fk" FOREIGN KEY ("tenant_key","reversal_of_row_id") REFERENCES "get_ledger"."get_posting_line"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_history"."get_source_record" ADD CONSTRAINT "get_source_record_sync_run_tenant_fk" FOREIGN KEY ("tenant_key","last_sync_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_history"."get_source_revision" ADD CONSTRAINT "get_source_revision_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_history"."get_source_revision" ADD CONSTRAINT "get_source_revision_sync_run_tenant_fk" FOREIGN KEY ("tenant_key","sync_run_row_id") REFERENCES "get_sync"."get_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get_sync"."get_sync_run" ADD CONSTRAINT "get_sync_run_scope_tenant_fk" FOREIGN KEY ("tenant_key","scope_row_id") REFERENCES "get_sync"."get_sync_scope"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD CONSTRAINT "get_transaction_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD CONSTRAINT "get_transaction_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD CONSTRAINT "get_transaction_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD CONSTRAINT "get_transaction_site_tenant_fk" FOREIGN KEY ("tenant_key","site_row_id") REFERENCES "get"."get_site"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD CONSTRAINT "get_transaction_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_row_id") REFERENCES "get"."get_unit"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "get_area_tenant_project_idx" ON "get"."get_area" USING btree ("tenant_key","project_row_id");--> statement-breakpoint
CREATE INDEX "get_company_tenant_project_name_idx" ON "get"."get_company" USING btree ("tenant_key","project_row_id","name");--> statement-breakpoint
CREATE INDEX "get_product_tenant_project_name_idx" ON "get"."get_product" USING btree ("tenant_key","project_row_id","name");--> statement-breakpoint
CREATE INDEX "get_project_tenant_begin_idx" ON "get"."get_project" USING btree ("tenant_key","begins_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_site_tenant_project_status_idx" ON "get"."get_site" USING btree ("tenant_key","project_row_id","status");--> statement-breakpoint
CREATE INDEX "get_sync_scope_tenant_observed_idx" ON "get_sync"."get_sync_scope" USING btree ("tenant_key","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_tag_assignment_tenant_project_status_idx" ON "get"."get_tag_assignment" USING btree ("tenant_key","project_row_id","status");--> statement-breakpoint
CREATE INDEX "get_ticket_tenant_project_cancelled_idx" ON "get"."get_ticket" USING btree ("tenant_key","project_row_id","cancelled");--> statement-breakpoint
CREATE INDEX "get_ticket_validation_tenant_project_observed_idx" ON "get"."get_ticket_validation" USING btree ("tenant_key","project_row_id","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_unit_tenant_project_idx" ON "get"."get_unit" USING btree ("tenant_key","project_row_id");--> statement-breakpoint
CREATE INDEX "get_posting_group_tenant_effective_idx" ON "get_ledger"."get_posting_group" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_posting_line_tenant_effective_idx" ON "get_ledger"."get_posting_line" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_source_record_tenant_resource_seen_idx" ON "get_history"."get_source_record" USING btree ("tenant_key","resource","last_observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_source_revision_tenant_record_observed_idx" ON "get_history"."get_source_revision" USING btree ("tenant_key","source_record_row_id","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_sync_run_tenant_status_started_idx" ON "get_sync"."get_sync_run" USING btree ("tenant_key","status","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "get_transaction_tenant_project_received_idx" ON "get"."get_transaction" USING btree ("tenant_key","project_row_id","server_received_at" DESC NULLS LAST);

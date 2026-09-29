-- Hand-added before the generated tables: the review number series AP is the
-- default of ob_item_mapping_review.entry_no.
CREATE SEQUENCE "openbeatz_link"."ob_item_mapping_review_no_seq" AS BIGINT;
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_allotment" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid NOT NULL,
	"allotment_code" text NOT NULL,
	"allotment_type" text NOT NULL,
	"description" text,
	"parent_allotment_row_id" uuid,
	"planned_quantity" numeric,
	"unit_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_allotment_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_allotment_tenant_event_row_unique" UNIQUE("tenant_key","event_row_id","row_id"),
	CONSTRAINT "ob_allotment_tenant_event_code_unique" UNIQUE("tenant_key","event_row_id","allotment_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_business_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"business_posting_group_code" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_business_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_business_posting_group_tenant_code_unique" UNIQUE("tenant_key","business_posting_group_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_general_posting_setup" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"business_posting_group_code" text NOT NULL,
	"product_posting_group_code" text NOT NULL,
	"event_row_id" uuid,
	"odoo_income_account_code" text,
	"odoo_expense_account_code" text,
	"odoo_liability_account_code" text,
	"analytic_plan_code" text,
	"revenue_position_code" text,
	"release_status" text DEFAULT 'pruefung' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_general_posting_setup_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_general_posting_setup_tenant_key_unique" UNIQUE NULLS NOT DISTINCT("tenant_key","business_posting_group_code","product_posting_group_code","event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_issue_type" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"issue_type_code" text NOT NULL,
	"description" text NOT NULL,
	"description_en" text,
	"is_free_issue" boolean DEFAULT false NOT NULL,
	"default_business_posting_group_code" text NOT NULL,
	"default_vat_business_posting_group_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_issue_type_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_issue_type_tenant_code_unique" UNIQUE("tenant_key","issue_type_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_attribute" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"attribute_code" text NOT NULL,
	"description" text NOT NULL,
	"description_en" text,
	"odoo_create_variant" text DEFAULT 'dynamic' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_attribute_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_attribute_tenant_code_unique" UNIQUE("tenant_key","attribute_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_attribute_value" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"attribute_code" text NOT NULL,
	"value_code" text NOT NULL,
	"description" text NOT NULL,
	"description_en" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_attribute_value_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_attribute_value_tenant_code_unique" UNIQUE("tenant_key","attribute_code","value_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_category" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"category_code" text NOT NULL,
	"parent_category_row_id" uuid,
	"level" smallint NOT NULL,
	"description" text NOT NULL,
	"description_en" text,
	"default_item_kind" text,
	"default_product_posting_group_code" text,
	"default_vat_product_posting_group_code" text,
	"default_base_unit_code" text,
	"admission_relevant_default" boolean DEFAULT false NOT NULL,
	"revenue_class" text,
	"odoo_category_path" text,
	"requires_analytic" boolean DEFAULT false NOT NULL,
	"segmentable" boolean DEFAULT true NOT NULL,
	"valid_from" date,
	"valid_until" date,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_category_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_category_tenant_code_unique" UNIQUE("tenant_key","category_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_item_mapping_review" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint DEFAULT nextval('openbeatz_link.ob_item_mapping_review_no_seq'::regclass) NOT NULL,
	"source_system_code" text NOT NULL,
	"reference_type" text NOT NULL,
	"reference_no" text NOT NULL,
	"reference_qualifier" text,
	"event_row_id" uuid,
	"source_label" text,
	"observed_metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"affected_amount_cents" bigint,
	"affected_credits" numeric,
	"proposed_item_row_id" uuid,
	"proposed_variant_code" text,
	"proposed_issue_type_code" text,
	"proposed_category_code" text,
	"proposed_by_rule_row_id" uuid,
	"reason_code" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assigned_role" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"resulting_reference_row_id" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_mapping_review_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_mapping_review_tenant_entry_unique" UNIQUE("tenant_key","entry_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_item_mapping_rule" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"rule_code" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"priority" integer NOT NULL,
	"source_system_code" text NOT NULL,
	"reference_type" text NOT NULL,
	"event_scope_row_id" uuid,
	"match_field" text NOT NULL,
	"match_operator" text NOT NULL,
	"match_pattern" text NOT NULL,
	"normalizer_code" text,
	"guard" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expected_vat_basis_points" integer,
	"target_item_row_id" uuid,
	"variant_template" text,
	"attribute_extraction" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"price_stage_extraction" jsonb,
	"issue_type_extraction" jsonb,
	"sales_channel_extraction" jsonb,
	"result_mode" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" text NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"valid_from_mapping_version" integer DEFAULT 1 NOT NULL,
	"valid_until_mapping_version" integer,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_mapping_rule_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_mapping_rule_tenant_code_version_unique" UNIQUE("tenant_key","rule_code","version")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_item_name_synonym" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"normalizer_code" text DEFAULT 'N1' NOT NULL,
	"from_text" text NOT NULL,
	"to_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_name_synonym_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_name_synonym_tenant_from_unique" UNIQUE("tenant_key","normalizer_code","from_text")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_package_component" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"package_item_row_id" uuid NOT NULL,
	"component_item_row_id" uuid NOT NULL,
	"component_variant_row_id" uuid,
	"quantity" numeric DEFAULT 1 NOT NULL,
	"allocation_basis" text NOT NULL,
	"allocation_value" bigint,
	"event_row_id" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_package_component_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_package_component_tenant_line_unique" UNIQUE NULLS NOT DISTINCT("tenant_key","package_item_row_id","component_item_row_id","component_variant_row_id","event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_item_reference" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_row_id" uuid NOT NULL,
	"item_variant_row_id" uuid,
	"source_system_code" text NOT NULL,
	"reference_type" text NOT NULL,
	"reference_no" text NOT NULL,
	"reference_qualifier" text,
	"event_row_id" uuid,
	"source_record_row_id" uuid,
	"issue_type_code" text,
	"source_name_snapshot" text,
	"observed_name_hash" text,
	"link_method" text NOT NULL,
	"mapping_rule_row_id" uuid,
	"status" text DEFAULT 'proposed' NOT NULL,
	"valid_from" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"evidence_reference" text,
	"linked_by" text,
	"linked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_reference_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_sales_price" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_row_id" uuid NOT NULL,
	"item_variant_row_id" uuid NOT NULL,
	"event_row_id" uuid NOT NULL,
	"sales_channel" text NOT NULL,
	"issue_type_code" text NOT NULL,
	"customer_price_group_code" text,
	"price_phase_row_id" uuid,
	"price_stage_no" smallint,
	"price_stage_count" smallint,
	"price_stage_label_source" text,
	"unit_price_gross_cents" bigint,
	"pos_price_gross_cents" bigint,
	"customer_fee_gross_cents" bigint,
	"currency_key" text,
	"sales_start" timestamp with time zone,
	"sales_end" timestamp with time zone,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"allotment_row_id" uuid,
	"item_reference_row_id" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_sales_price_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_sales_price_tenant_reference_channel_unique" UNIQUE("tenant_key","item_reference_row_id","sales_channel")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_variant" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_row_id" uuid NOT NULL,
	"variant_code" text NOT NULL,
	"description" text,
	"description_en" text,
	"default_location_code" text,
	"festival_day_mask" bit(7),
	"status" text DEFAULT 'active' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_variant_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_variant_tenant_item_row_unique" UNIQUE("tenant_key","item_row_id","row_id"),
	CONSTRAINT "ob_item_variant_tenant_item_code_unique" UNIQUE("tenant_key","item_row_id","variant_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_item_variant_attribute" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"item_row_id" uuid NOT NULL,
	"item_variant_row_id" uuid NOT NULL,
	"attribute_code" text NOT NULL,
	"value_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_item_variant_attribute_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_item_variant_attribute_tenant_variant_attribute_unique" UNIQUE("tenant_key","item_variant_row_id","attribute_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_price_phase" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid NOT NULL,
	"schema_code" text NOT NULL,
	"phase_no" smallint NOT NULL,
	"phase_count" smallint NOT NULL,
	"is_box_office" boolean DEFAULT false NOT NULL,
	"relative_position" numeric(4, 3) NOT NULL,
	"phase_class" text NOT NULL,
	"first_sales_start" timestamp with time zone,
	"last_sales_end" timestamp with time zone,
	"days_before_festival_start" integer,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_price_phase_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_price_phase_tenant_event_row_unique" UNIQUE("tenant_key","event_row_id","row_id"),
	CONSTRAINT "ob_price_phase_tenant_event_schema_phase_unique" UNIQUE("tenant_key","event_row_id","schema_code","phase_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_product_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"product_posting_group_code" text NOT NULL,
	"description" text NOT NULL,
	"financial_treatment" text NOT NULL,
	"requires_finance_approval" boolean DEFAULT true NOT NULL,
	"release_status" text DEFAULT 'pruefung' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_product_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_product_posting_group_tenant_code_unique" UNIQUE("tenant_key","product_posting_group_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_link"."ob_source_category_map" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_system_code" text NOT NULL,
	"source_kind" text NOT NULL,
	"source_key" text NOT NULL,
	"source_qualifier" text,
	"item_category_row_id" uuid,
	"revenue_class" text,
	"issue_type_code" text,
	"link_method" text NOT NULL,
	"evidence_reference" text,
	"status" text DEFAULT 'proposed' NOT NULL,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_source_category_map_tenant_row_unique" UNIQUE("tenant_key","row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz"."ob_unit_of_measure" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"unit_code" text NOT NULL,
	"description" text NOT NULL,
	"description_en" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_unit_of_measure_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_unit_of_measure_tenant_code_unique" UNIQUE("tenant_key","unit_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_vat_business_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"vat_business_posting_group_code" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_vat_business_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_vat_business_posting_group_tenant_code_unique" UNIQUE("tenant_key","vat_business_posting_group_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_vat_posting_setup" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"vat_business_posting_group_code" text NOT NULL,
	"vat_product_posting_group_code" text NOT NULL,
	"vat_percent" numeric(5, 2),
	"vat_calculation_type" text NOT NULL,
	"odoo_sale_tax_xmlid" text,
	"odoo_purchase_tax_xmlid" text,
	"odoo_fiscal_position_xmlid" text,
	"release_status" text DEFAULT 'pruefung' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_vat_posting_setup_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_vat_posting_setup_tenant_key_unique" UNIQUE("tenant_key","vat_business_posting_group_code","vat_product_posting_group_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_ledger"."ob_vat_product_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"vat_product_posting_group_code" text NOT NULL,
	"description" text NOT NULL,
	"rate_basis_points" integer,
	"source_rate_values" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"accepted_source_rates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"posting_blocked" boolean DEFAULT false NOT NULL,
	"release_status" text DEFAULT 'pruefung' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_vat_product_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_vat_product_posting_group_tenant_code_unique" UNIQUE("tenant_key","vat_product_posting_group_code")
);
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" DROP CONSTRAINT "ob_item_daily_metric_tenant_date_item_event_system_currency_unique";--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "status" SET DEFAULT 'review';--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD COLUMN "item_variant_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD COLUMN "issue_type_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD COLUMN "price_phase_class" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "item_code" text;--> statement-breakpoint
-- Existing items get their automatic code AR-G + item_no before the column
-- becomes mandatory (forced RLS is lifted only inside this migration).
ALTER TABLE "openbeatz"."ob_item" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "openbeatz"."ob_item"
  SET "item_code" = 'AR-G' || CASE WHEN length("item_no"::text) < 6 THEN lpad("item_no"::text, 6, '0') ELSE "item_no"::text END
  WHERE "item_code" IS NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "item_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "display_name_en" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "item_category_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "product_posting_group_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "vat_product_posting_group_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "base_unit_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "admission_relevant" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "excluded_from_customer_kpi" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "is_system_item" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "has_components" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "sale_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "purchase_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "odoo_sync_level" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "collective_item_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "edition_event_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "predecessor_item_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "blocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD COLUMN "updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD COLUMN "item_variant_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD COLUMN "item_reference_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_resolution" text DEFAULT 'unresolved' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_variant_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "unit_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "unit_price_cents" bigint;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "issue_type_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "business_posting_group_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "product_posting_group_code_snapshot" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "vat_product_posting_group_code_snapshot" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "source_vat_rate_basis_points" integer;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_category_code_snapshot" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "price_phase_class_snapshot" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_sales_price_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_reference_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_reference_key_no" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "item_reference_key_qualifier" text;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "applies_to_posting_line_row_id" uuid;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD COLUMN "value_reason_code" text;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_allotment" ADD CONSTRAINT "ob_allotment_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_allotment" ADD CONSTRAINT "ob_allotment_parent_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id","parent_allotment_row_id") REFERENCES "openbeatz"."ob_allotment"("tenant_key","event_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_allotment" ADD CONSTRAINT "ob_allotment_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_code") REFERENCES "openbeatz"."ob_unit_of_measure"("tenant_key","unit_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_general_posting_setup" ADD CONSTRAINT "ob_general_posting_setup_business_group_tenant_fk" FOREIGN KEY ("tenant_key","business_posting_group_code") REFERENCES "openbeatz_ledger"."ob_business_posting_group"("tenant_key","business_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_general_posting_setup" ADD CONSTRAINT "ob_general_posting_setup_product_group_tenant_fk" FOREIGN KEY ("tenant_key","product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_product_posting_group"("tenant_key","product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_general_posting_setup" ADD CONSTRAINT "ob_general_posting_setup_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_issue_type" ADD CONSTRAINT "ob_issue_type_business_group_tenant_fk" FOREIGN KEY ("tenant_key","default_business_posting_group_code") REFERENCES "openbeatz_ledger"."ob_business_posting_group"("tenant_key","business_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_issue_type" ADD CONSTRAINT "ob_issue_type_vat_business_group_tenant_fk" FOREIGN KEY ("tenant_key","default_vat_business_posting_group_code") REFERENCES "openbeatz_ledger"."ob_vat_business_posting_group"("tenant_key","vat_business_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_attribute_value" ADD CONSTRAINT "ob_item_attribute_value_attribute_tenant_fk" FOREIGN KEY ("tenant_key","attribute_code") REFERENCES "openbeatz"."ob_item_attribute"("tenant_key","attribute_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_category" ADD CONSTRAINT "ob_item_category_parent_tenant_fk" FOREIGN KEY ("tenant_key","parent_category_row_id") REFERENCES "openbeatz"."ob_item_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_category" ADD CONSTRAINT "ob_item_category_product_group_tenant_fk" FOREIGN KEY ("tenant_key","default_product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_product_posting_group"("tenant_key","product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_category" ADD CONSTRAINT "ob_item_category_vat_product_group_tenant_fk" FOREIGN KEY ("tenant_key","default_vat_product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_vat_product_posting_group"("tenant_key","vat_product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_category" ADD CONSTRAINT "ob_item_category_base_unit_tenant_fk" FOREIGN KEY ("tenant_key","default_base_unit_code") REFERENCES "openbeatz"."ob_unit_of_measure"("tenant_key","unit_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_item_tenant_fk" FOREIGN KEY ("tenant_key","proposed_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","proposed_issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_category_tenant_fk" FOREIGN KEY ("tenant_key","proposed_category_code") REFERENCES "openbeatz"."ob_item_category"("tenant_key","category_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_rule_tenant_fk" FOREIGN KEY ("tenant_key","proposed_by_rule_row_id") REFERENCES "openbeatz_link"."ob_item_mapping_rule"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_review" ADD CONSTRAINT "ob_item_mapping_review_reference_tenant_fk" FOREIGN KEY ("tenant_key","resulting_reference_row_id") REFERENCES "openbeatz_link"."ob_item_reference"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_rule" ADD CONSTRAINT "ob_item_mapping_rule_event_tenant_fk" FOREIGN KEY ("tenant_key","event_scope_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_mapping_rule" ADD CONSTRAINT "ob_item_mapping_rule_target_item_tenant_fk" FOREIGN KEY ("tenant_key","target_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_package_component" ADD CONSTRAINT "ob_item_package_component_package_tenant_fk" FOREIGN KEY ("tenant_key","package_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_package_component" ADD CONSTRAINT "ob_item_package_component_component_tenant_fk" FOREIGN KEY ("tenant_key","component_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_package_component" ADD CONSTRAINT "ob_item_package_component_variant_tenant_fk" FOREIGN KEY ("tenant_key","component_item_row_id","component_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_package_component" ADD CONSTRAINT "ob_item_package_component_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_reference" ADD CONSTRAINT "ob_item_reference_rule_tenant_fk" FOREIGN KEY ("tenant_key","mapping_rule_row_id") REFERENCES "openbeatz_link"."ob_item_mapping_rule"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_phase_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id","price_phase_row_id") REFERENCES "openbeatz"."ob_price_phase"("tenant_key","event_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_allotment_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id","allotment_row_id") REFERENCES "openbeatz"."ob_allotment"("tenant_key","event_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_sales_price" ADD CONSTRAINT "ob_item_sales_price_reference_tenant_fk" FOREIGN KEY ("tenant_key","item_reference_row_id") REFERENCES "openbeatz_link"."ob_item_reference"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_variant" ADD CONSTRAINT "ob_item_variant_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_variant_attribute" ADD CONSTRAINT "ob_item_variant_attribute_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item_variant_attribute" ADD CONSTRAINT "ob_item_variant_attribute_value_tenant_fk" FOREIGN KEY ("tenant_key","attribute_code","value_code") REFERENCES "openbeatz"."ob_item_attribute_value"("tenant_key","attribute_code","value_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_price_phase" ADD CONSTRAINT "ob_price_phase_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_category_map" ADD CONSTRAINT "ob_source_category_map_category_tenant_fk" FOREIGN KEY ("tenant_key","item_category_row_id") REFERENCES "openbeatz"."ob_item_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_source_category_map" ADD CONSTRAINT "ob_source_category_map_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_vat_posting_setup" ADD CONSTRAINT "ob_vat_posting_setup_vat_business_group_tenant_fk" FOREIGN KEY ("tenant_key","vat_business_posting_group_code") REFERENCES "openbeatz_ledger"."ob_vat_business_posting_group"("tenant_key","vat_business_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_vat_posting_setup" ADD CONSTRAINT "ob_vat_posting_setup_vat_product_group_tenant_fk" FOREIGN KEY ("tenant_key","vat_product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_vat_product_posting_group"("tenant_key","vat_product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_item_category_tenant_parent_idx" ON "openbeatz"."ob_item_category" USING btree ("tenant_key","parent_category_row_id");--> statement-breakpoint
CREATE INDEX "ob_item_mapping_review_tenant_status_idx" ON "openbeatz_link"."ob_item_mapping_review" USING btree ("tenant_key","status","reason_code");--> statement-breakpoint
CREATE INDEX "ob_item_reference_tenant_item_idx" ON "openbeatz_link"."ob_item_reference" USING btree ("tenant_key","item_row_id");--> statement-breakpoint
CREATE INDEX "ob_item_reference_tenant_key_idx" ON "openbeatz_link"."ob_item_reference" USING btree ("tenant_key","source_system_code","reference_type","reference_no");--> statement-breakpoint
CREATE INDEX "ob_item_sales_price_tenant_item_event_idx" ON "openbeatz"."ob_item_sales_price" USING btree ("tenant_key","item_row_id","event_row_id");--> statement-breakpoint
CREATE INDEX "ob_item_variant_attribute_tenant_item_idx" ON "openbeatz"."ob_item_variant_attribute" USING btree ("tenant_key","item_row_id");--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_category_tenant_fk" FOREIGN KEY ("tenant_key","item_category_row_id") REFERENCES "openbeatz"."ob_item_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_product_group_tenant_fk" FOREIGN KEY ("tenant_key","product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_product_posting_group"("tenant_key","product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_vat_product_group_tenant_fk" FOREIGN KEY ("tenant_key","vat_product_posting_group_code") REFERENCES "openbeatz_ledger"."ob_vat_product_posting_group"("tenant_key","vat_product_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_base_unit_tenant_fk" FOREIGN KEY ("tenant_key","base_unit_code") REFERENCES "openbeatz"."ob_unit_of_measure"("tenant_key","unit_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_collective_tenant_fk" FOREIGN KEY ("tenant_key","collective_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_edition_event_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_predecessor_tenant_fk" FOREIGN KEY ("tenant_key","predecessor_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD CONSTRAINT "ob_item_source_link_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_link"."ob_item_source_link" ADD CONSTRAINT "ob_item_source_link_reference_tenant_fk" FOREIGN KEY ("tenant_key","item_reference_row_id") REFERENCES "openbeatz_link"."ob_item_reference"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_item_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","item_row_id","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_unit_tenant_fk" FOREIGN KEY ("tenant_key","unit_code") REFERENCES "openbeatz"."ob_unit_of_measure"("tenant_key","unit_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_issue_type_tenant_fk" FOREIGN KEY ("tenant_key","issue_type_code") REFERENCES "openbeatz"."ob_issue_type"("tenant_key","issue_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_business_group_tenant_fk" FOREIGN KEY ("tenant_key","business_posting_group_code") REFERENCES "openbeatz_ledger"."ob_business_posting_group"("tenant_key","business_posting_group_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_sales_price_tenant_fk" FOREIGN KEY ("tenant_key","item_sales_price_row_id") REFERENCES "openbeatz"."ob_item_sales_price"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_item_reference_tenant_fk" FOREIGN KEY ("tenant_key","item_reference_row_id") REFERENCES "openbeatz_link"."ob_item_reference"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_ledger"."ob_posting_line" ADD CONSTRAINT "ob_posting_line_applies_to_tenant_fk" FOREIGN KEY ("tenant_key","applies_to_posting_line_row_id") REFERENCES "openbeatz_ledger"."ob_posting_line"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_item_tenant_category_idx" ON "openbeatz"."ob_item" USING btree ("tenant_key","item_category_row_id");--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_item_daily_metric" ADD CONSTRAINT "ob_item_daily_metric_tenant_dimension_unique" UNIQUE NULLS NOT DISTINCT("tenant_key","metric_date","item_row_id","item_variant_row_id","event_row_id","issue_type_code","price_phase_class","source_system","currency_key");--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ADD CONSTRAINT "ob_item_tenant_code_unique" UNIQUE("tenant_key","item_code");--> statement-breakpoint

-- ─── Existing items: holding state before the columns become mandatory ─────
-- Items written before this migration have no category, posting groups or
-- unit code yet. They are parked, per tenant, in the technical leaf TEC-UNK
-- with the posting groups TECHNISCH / UST-OFFEN (blocked, never released),
-- their free-text base unit mapped to a unit code (fallback STUECK), status
-- `review` instead of `active` (set below, once the status list allows it),
-- and the variant STANDARD. The reference rows
-- carry the same values as seedReferenceCatalog(), which later upserts them.
-- Stage 3 re-assigns these items; the admission rule is checked as soon as
-- category or kind change. Runs before the handwritten triggers and checks,
-- which validate the parked rows when they are added below.
ALTER TABLE "openbeatz"."ob_item" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TEMPORARY TABLE ob_item_legacy_unit AS
SELECT item.tenant_key, item.row_id,
  CASE
    WHEN upper(trim(item.base_unit)) IN ('STUECK', 'PERSON', 'PLATZ', 'LITER', 'GUTHABEN', 'EURO') THEN upper(trim(item.base_unit))
    WHEN upper(trim(item.base_unit)) IN ('PERS', 'PAX') THEN 'PERSON'
    WHEN upper(trim(item.base_unit)) IN ('L', 'LTR') THEN 'LITER'
    WHEN upper(trim(item.base_unit)) IN ('EUR', '€') THEN 'EURO'
    ELSE 'STUECK'
  END AS unit_code
FROM "openbeatz"."ob_item" AS item;--> statement-breakpoint
INSERT INTO "openbeatz"."ob_unit_of_measure" (tenant_key, unit_code, description, description_en)
SELECT DISTINCT legacy.tenant_key, legacy.unit_code, unit.description, unit.description_en
FROM ob_item_legacy_unit AS legacy
JOIN (VALUES
  ('STUECK', 'Stück', 'Piece'),
  ('PERSON', 'Person', 'Person'),
  ('PLATZ', 'Platz', 'Pitch'),
  ('LITER', 'Liter', 'Litre'),
  ('GUTHABEN', 'Guthaben (Credit)', 'Credit'),
  ('EURO', 'Euro', 'Euro')
) AS unit(unit_code, description, description_en) ON unit.unit_code = legacy.unit_code
ON CONFLICT (tenant_key, unit_code) DO NOTHING;--> statement-breakpoint
INSERT INTO "openbeatz"."ob_unit_of_measure" (tenant_key, unit_code, description, description_en)
SELECT DISTINCT tenant_key, 'STUECK', 'Stück', 'Piece'
FROM ob_item_legacy_unit
ON CONFLICT (tenant_key, unit_code) DO NOTHING;--> statement-breakpoint
INSERT INTO "openbeatz_ledger"."ob_product_posting_group"
  (tenant_key, product_posting_group_code, description, financial_treatment, requires_finance_approval)
SELECT DISTINCT tenant_key, 'TECHNISCH', 'Technische Bewegungen', 'none', FALSE
FROM ob_item_legacy_unit
ON CONFLICT (tenant_key, product_posting_group_code) DO NOTHING;--> statement-breakpoint
INSERT INTO "openbeatz_ledger"."ob_vat_product_posting_group"
  (tenant_key, vat_product_posting_group_code, description, rate_basis_points, posting_blocked)
SELECT DISTINCT tenant_key, 'UST-OFFEN', 'Steuerliche Behandlung offen, Buchung gesperrt', NULL::INTEGER, TRUE
FROM ob_item_legacy_unit
ON CONFLICT (tenant_key, vat_product_posting_group_code) DO NOTHING;--> statement-breakpoint
INSERT INTO "openbeatz"."ob_item_category"
  (tenant_key, category_code, parent_category_row_id, level, description, default_item_kind,
   default_product_posting_group_code, default_base_unit_code, revenue_class, odoo_category_path,
   requires_analytic, segmentable)
SELECT DISTINCT tenant_key, 'TEC', NULL::UUID, 1, 'Technische Bewegungen (keine Geldwirkung, nicht nach Odoo)',
  'unknown', 'TECHNISCH', 'STUECK', 'TECHNICAL', 'OpenBeatz / Technisch', FALSE, FALSE
FROM ob_item_legacy_unit
ON CONFLICT (tenant_key, category_code) DO NOTHING;--> statement-breakpoint
INSERT INTO "openbeatz"."ob_item_category"
  (tenant_key, category_code, parent_category_row_id, level, description, default_item_kind,
   default_product_posting_group_code, default_base_unit_code, revenue_class, odoo_category_path,
   requires_analytic, segmentable)
SELECT DISTINCT legacy.tenant_key, 'TEC-UNK', root.row_id, 2, 'Altbestand ohne Zuordnung (vor Migration 0008)',
  'unknown', 'TECHNISCH', 'STUECK', 'TECHNICAL',
  'OpenBeatz / Technisch / Altbestand ohne Zuordnung (vor Migration 0008)', FALSE, FALSE
FROM ob_item_legacy_unit AS legacy
JOIN "openbeatz"."ob_item_category" AS root
  ON root.tenant_key = legacy.tenant_key AND root.category_code = 'TEC'
ON CONFLICT (tenant_key, category_code) DO NOTHING;--> statement-breakpoint
UPDATE "openbeatz"."ob_item" AS item
SET item_category_row_id = category.row_id,
    product_posting_group_code = 'TECHNISCH',
    vat_product_posting_group_code = 'UST-OFFEN',
    base_unit_code = legacy.unit_code
FROM ob_item_legacy_unit AS legacy, "openbeatz"."ob_item_category" AS category
WHERE legacy.tenant_key = item.tenant_key AND legacy.row_id = item.row_id
  AND category.tenant_key = item.tenant_key AND category.category_code = 'TEC-UNK';--> statement-breakpoint
INSERT INTO "openbeatz"."ob_item_variant" (tenant_key, item_row_id, variant_code, description)
SELECT tenant_key, row_id, 'STANDARD', 'Standard'
FROM ob_item_legacy_unit
ON CONFLICT (tenant_key, item_row_id, variant_code) DO NOTHING;--> statement-breakpoint
DROP TABLE ob_item_legacy_unit;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "item_category_row_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "product_posting_group_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "vat_product_posting_group_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" ALTER COLUMN "base_unit_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_item" DROP COLUMN "base_unit";--> statement-breakpoint

-- ─── Item catalog: handwritten invariants ────────────────────────────────────
-- Table numbers (docs/openbeatz-article-structure-plan.md §3.1): 50030 ob_item
-- (extension), 50031 ob_item_variant, 50032 ob_item_reference, 50033
-- ob_item_category, 50034 ob_item_attribute, 50035 ob_item_attribute_value,
-- 50036 ob_item_mapping_rule, 50037 ob_item_mapping_review, 50038
-- ob_source_category_map, 50039 ob_item_variant_attribute, 50041
-- ob_item_sales_price, 50042 ob_item_package_component, 50043 ob_price_phase,
-- 50044 ob_allotment, 50045 ob_unit_of_measure, 50046 ob_issue_type, 50055
-- ob_product_posting_group, 50056 ob_vat_product_posting_group, 50057
-- ob_business_posting_group, 50058 ob_vat_business_posting_group, 50059
-- ob_general_posting_setup, 50060 ob_vat_posting_setup. 50040 (OB Location)
-- is not part of this migration.

ALTER SEQUENCE openbeatz_link.ob_item_mapping_review_no_seq
  OWNED BY openbeatz_link.ob_item_mapping_review.entry_no;

-- Derived GET master records per position key and GET ticket types are
-- source resources from now on (audit H12, M11).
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
      'get:ticket_validations', 'get:tag_states', 'get:tag_overviews',
      'get:position_keys', 'get:ticket_types'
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

-- Source resources a posting fact may have when a reference type proves its item.
CREATE OR REPLACE FUNCTION openbeatz_link.item_reference_fact_resources(reference_type_value TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT CASE reference_type_value
    WHEN 'tp_product' THEN ARRAY['ticketpay:products', 'ticketpay:tickets']
    WHEN 'tp_ticket' THEN ARRAY['ticketpay:tickets']
    WHEN 'tp_fee_type' THEN ARRAY['ticketpay:fees']
    WHEN 'tp_voucher_pool' THEN ARRAY['ticketpay:vouchers']
    WHEN 'tp_donation' THEN ARRAY['ticketpay:paid_donations']
    WHEN 'tp_sold_article' THEN ARRAY['ticketpay:sold_articles']
    WHEN 'get_product' THEN ARRAY['get:products', 'get:transaction_items']
    WHEN 'get_product_variant' THEN ARRAY['get:product_variants', 'get:transaction_items']
    WHEN 'get_system_key' THEN ARRAY['get:position_keys', 'get:transaction_items']
    WHEN 'get_item_type' THEN ARRAY['get:transaction_items']
    WHEN 'get_ticket_type' THEN ARRAY['get:ticket_types', 'get:tickets', 'get:transaction_items']
    ELSE ARRAY[]::TEXT[]
  END;
$$;

-- The resource of the source record a reference names (if it names one).
CREATE OR REPLACE FUNCTION openbeatz_link.item_reference_record_resources(reference_type_value TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT CASE reference_type_value
    WHEN 'tp_product' THEN ARRAY['ticketpay:products']
    WHEN 'tp_ticket' THEN ARRAY['ticketpay:tickets']
    WHEN 'tp_fee_type' THEN ARRAY['ticketpay:fees']
    WHEN 'tp_voucher_pool' THEN ARRAY['ticketpay:vouchers']
    WHEN 'tp_donation' THEN ARRAY['ticketpay:paid_donations']
    WHEN 'tp_sold_article' THEN ARRAY['ticketpay:sold_articles']
    WHEN 'get_product' THEN ARRAY['get:products']
    WHEN 'get_product_variant' THEN ARRAY['get:product_variants']
    WHEN 'get_system_key' THEN ARRAY['get:position_keys', 'get:transaction_items']
    WHEN 'get_item_type' THEN ARRAY['get:transaction_items']
    WHEN 'get_ticket_type' THEN ARRAY['get:ticket_types', 'get:tickets']
    ELSE ARRAY[]::TEXT[]
  END;
$$;
--> statement-breakpoint

-- ─── Touch triggers ──────────────────────────────────────────────────────────

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_item'),
      ('openbeatz', 'ob_item_variant'),
      ('openbeatz', 'ob_item_category'),
      ('openbeatz', 'ob_item_attribute'),
      ('openbeatz', 'ob_item_attribute_value'),
      ('openbeatz', 'ob_item_variant_attribute'),
      ('openbeatz', 'ob_item_sales_price'),
      ('openbeatz', 'ob_item_package_component'),
      ('openbeatz', 'ob_price_phase'),
      ('openbeatz', 'ob_allotment'),
      ('openbeatz', 'ob_unit_of_measure'),
      ('openbeatz', 'ob_issue_type'),
      ('openbeatz_link', 'ob_item_reference'),
      ('openbeatz_link', 'ob_item_mapping_rule'),
      ('openbeatz_link', 'ob_item_mapping_review'),
      ('openbeatz_link', 'ob_source_category_map'),
      ('openbeatz_link', 'ob_item_name_synonym'),
      ('openbeatz_ledger', 'ob_product_posting_group'),
      ('openbeatz_ledger', 'ob_vat_product_posting_group'),
      ('openbeatz_ledger', 'ob_business_posting_group'),
      ('openbeatz_ledger', 'ob_vat_business_posting_group'),
      ('openbeatz_ledger', 'ob_general_posting_setup'),
      ('openbeatz_ledger', 'ob_vat_posting_setup')
    ) AS targets(schema_name, table_name)
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_updated_at()',
      target_table || '_touch_updated_at',
      target_schema,
      target_table
    );
  END LOOP;
END
$$;
--> statement-breakpoint

-- ─── Posting groups and matrices (50055–50060) ───────────────────────────────

ALTER TABLE openbeatz.ob_unit_of_measure
  ADD CONSTRAINT ob_unit_of_measure_code_valid CHECK (unit_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_unit_of_measure_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200);

ALTER TABLE openbeatz_ledger.ob_business_posting_group
  ADD CONSTRAINT ob_business_posting_group_code_valid CHECK (business_posting_group_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_business_posting_group_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200);

ALTER TABLE openbeatz_ledger.ob_vat_business_posting_group
  ADD CONSTRAINT ob_vat_business_posting_group_code_valid CHECK (vat_business_posting_group_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_vat_business_posting_group_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200);

ALTER TABLE openbeatz_ledger.ob_product_posting_group
  ADD CONSTRAINT ob_product_posting_group_code_valid CHECK (product_posting_group_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_product_posting_group_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_product_posting_group_treatment_valid
  CHECK (financial_treatment IN ('revenue', 'revenue_split', 'revenue_ancillary', 'expense', 'liability_passthrough', 'revenue_reduction_or_marketing', 'deposit_follows_supply', 'security_deposit_liability', 'voucher_undecided', 'passthrough', 'passthrough_after_reconciliation', 'revenue_reduction', 'none')),
  ADD CONSTRAINT ob_product_posting_group_release_valid CHECK (release_status IN ('pruefung', 'freigegeben')),
  ADD CONSTRAINT ob_product_posting_group_approval_valid
  CHECK ((release_status = 'freigegeben') = (approved_by IS NOT NULL AND approved_at IS NOT NULL));

ALTER TABLE openbeatz_ledger.ob_vat_product_posting_group
  ADD CONSTRAINT ob_vat_product_posting_group_code_valid CHECK (vat_product_posting_group_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_vat_product_posting_group_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_vat_product_posting_group_rate_valid CHECK (rate_basis_points IS NULL OR rate_basis_points BETWEEN 0 AND 10000),
  ADD CONSTRAINT ob_vat_product_posting_group_source_rates_valid CHECK (jsonb_typeof(source_rate_values) = 'array'),
  ADD CONSTRAINT ob_vat_product_posting_group_accepted_rates_valid CHECK (jsonb_typeof(accepted_source_rates) = 'array'),
  ADD CONSTRAINT ob_vat_product_posting_group_release_valid CHECK (release_status IN ('pruefung', 'freigegeben')),
  ADD CONSTRAINT ob_vat_product_posting_group_approval_valid
  CHECK ((release_status = 'freigegeben') = (approved_by IS NOT NULL AND approved_at IS NOT NULL));

ALTER TABLE openbeatz.ob_issue_type
  ADD CONSTRAINT ob_issue_type_code_valid CHECK (issue_type_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_issue_type_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200);

ALTER TABLE openbeatz_ledger.ob_general_posting_setup
  ADD CONSTRAINT ob_general_posting_setup_release_valid CHECK (release_status IN ('pruefung', 'freigegeben')),
  ADD CONSTRAINT ob_general_posting_setup_approval_valid
  CHECK ((release_status = 'freigegeben') = (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  ADD CONSTRAINT ob_general_posting_setup_revenue_position_valid
  CHECK (revenue_position_code IS NULL OR revenue_position_code ~ '^[A-Z0-9][A-Z0-9-]{0,29}$'),
  ADD CONSTRAINT ob_general_posting_setup_codes_valid
  CHECK (
    (odoo_income_account_code IS NULL OR length(odoo_income_account_code) BETWEEN 1 AND 64)
    AND (odoo_expense_account_code IS NULL OR length(odoo_expense_account_code) BETWEEN 1 AND 64)
    AND (odoo_liability_account_code IS NULL OR length(odoo_liability_account_code) BETWEEN 1 AND 64)
    AND (analytic_plan_code IS NULL OR length(analytic_plan_code) BETWEEN 1 AND 64)
  );

ALTER TABLE openbeatz_ledger.ob_vat_posting_setup
  ADD CONSTRAINT ob_vat_posting_setup_type_valid CHECK (vat_calculation_type IN ('normal', 'none', 'follow_main_line')),
  ADD CONSTRAINT ob_vat_posting_setup_percent_valid
  CHECK (
    (vat_calculation_type = 'normal' AND vat_percent BETWEEN 0 AND 100)
    OR (vat_calculation_type = 'none' AND (vat_percent IS NULL OR vat_percent = 0))
    OR (vat_calculation_type = 'follow_main_line' AND vat_percent IS NULL)
  ),
  ADD CONSTRAINT ob_vat_posting_setup_release_valid CHECK (release_status IN ('pruefung', 'freigegeben')),
  ADD CONSTRAINT ob_vat_posting_setup_approval_valid
  CHECK ((release_status = 'freigegeben') = (approved_by IS NOT NULL AND approved_at IS NOT NULL));

-- True when an item with these posting groups may be sold or be active: both
-- groups are released, the VAT group is not blocked, and at least one released
-- row of each matrix (50059, 50060) exists for them (plan §3.4 rule 7).
CREATE OR REPLACE FUNCTION openbeatz_ledger.item_posting_released(
  p_tenant TEXT,
  p_product_group TEXT,
  p_vat_product_group TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
      SELECT 1 FROM openbeatz_ledger.ob_product_posting_group
      WHERE tenant_key = p_tenant AND product_posting_group_code = p_product_group
        AND release_status = 'freigegeben'
    )
    AND EXISTS (
      SELECT 1 FROM openbeatz_ledger.ob_vat_product_posting_group
      WHERE tenant_key = p_tenant AND vat_product_posting_group_code = p_vat_product_group
        AND release_status = 'freigegeben' AND NOT posting_blocked
    )
    AND EXISTS (
      SELECT 1 FROM openbeatz_ledger.ob_general_posting_setup
      WHERE tenant_key = p_tenant AND product_posting_group_code = p_product_group
        AND release_status = 'freigegeben'
    )
    AND EXISTS (
      SELECT 1 FROM openbeatz_ledger.ob_vat_posting_setup
      WHERE tenant_key = p_tenant AND vat_product_posting_group_code = p_vat_product_group
        AND release_status = 'freigegeben'
    );
$$;
--> statement-breakpoint

-- ─── Category tree (50033) ───────────────────────────────────────────────────

ALTER TABLE openbeatz.ob_item_category
  ADD CONSTRAINT ob_item_category_code_valid CHECK (category_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_category_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_item_category_level_valid CHECK (level BETWEEN 1 AND 4),
  ADD CONSTRAINT ob_item_category_root_valid CHECK ((level = 1) = (parent_category_row_id IS NULL)),
  ADD CONSTRAINT ob_item_category_not_self_valid CHECK (parent_category_row_id IS DISTINCT FROM row_id),
  ADD CONSTRAINT ob_item_category_default_kind_valid
  CHECK (default_item_kind IS NULL OR default_item_kind IN ('product', 'admission', 'service', 'credit', 'unknown', 'accreditation', 'camping', 'accommodation', 'rental', 'add_on', 'upgrade', 'package', 'food_beverage', 'merchandise', 'goods', 'gift_credit', 'deposit', 'security_deposit', 'voucher', 'tip', 'donation', 'fee_customer', 'fee_provider', 'discount')),
  ADD CONSTRAINT ob_item_category_revenue_class_valid
  CHECK (revenue_class IS NULL OR revenue_class IN ('TICKET_ADMISSION', 'TICKET_CAMPING', 'TICKET_VIP', 'TICKET_UPGRADE', 'TICKET_ADDON', 'EXPERIENCE', 'PARKING', 'MERCH', 'FNB_BEVERAGE', 'FNB_FOOD', 'FNB_OTHER', 'SERVICE', 'DEPOSIT', 'CASHLESS_TOPUP', 'CASHLESS_PAYOUT', 'CASHLESS_PRELOAD', 'FEE', 'TIP', 'DONATION', 'VOUCHER', 'DISCOUNT', 'ACCREDITATION', 'TECHNICAL')),
  ADD CONSTRAINT ob_item_category_validity_valid CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from),
  ADD CONSTRAINT ob_item_category_odoo_path_valid CHECK (odoo_category_path IS NULL OR length(trim(odoo_category_path)) BETWEEN 1 AND 300);

-- Admission (guard G5) is only allowed under ERL-EIN, but never for on-site
-- entitlements (ERL-EIN-BER) or accreditations (ERL-EIN-AKK).
CREATE OR REPLACE FUNCTION openbeatz.category_allows_admission(p_tenant TEXT, p_category UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  WITH RECURSIVE path AS (
    SELECT row_id, parent_category_row_id, category_code, 1 AS depth
    FROM openbeatz.ob_item_category
    WHERE tenant_key = p_tenant AND row_id = p_category
    UNION ALL
    SELECT parent.row_id, parent.parent_category_row_id, parent.category_code, path.depth + 1
    FROM path
    JOIN openbeatz.ob_item_category AS parent
      ON parent.tenant_key = p_tenant AND parent.row_id = path.parent_category_row_id
    WHERE path.depth < 8
  )
  SELECT COALESCE(bool_or(category_code = 'ERL-EIN'), FALSE)
    AND NOT COALESCE(bool_or(category_code IN ('ERL-EIN-BER', 'ERL-EIN-AKK')), FALSE)
  FROM path;
$$;

-- The tree stays a tree: the level follows the parent, no cycle arises, and
-- items hang on leaves only. Re-hanging keeps every admission item under
-- ERL-EIN (AFTER trigger below, when the new path is visible).
CREATE OR REPLACE FUNCTION openbeatz.validate_item_category()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_level SMALLINT;
BEGIN
  IF NEW.parent_category_row_id IS NOT NULL THEN
    SELECT level INTO parent_level
    FROM openbeatz.ob_item_category
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.parent_category_row_id;
    IF parent_level IS NULL THEN
      RAISE EXCEPTION 'Parent category % is not visible for tenant', NEW.parent_category_row_id;
    END IF;
    IF NEW.level <> parent_level + 1 THEN
      RAISE EXCEPTION 'Category % must be on level % below its parent', NEW.category_code, parent_level + 1;
    END IF;
    IF EXISTS (
      WITH RECURSIVE up AS (
        SELECT row_id, parent_category_row_id, 1 AS depth
        FROM openbeatz.ob_item_category
        WHERE tenant_key = NEW.tenant_key AND row_id = NEW.parent_category_row_id
        UNION ALL
        SELECT parent.row_id, parent.parent_category_row_id, up.depth + 1
        FROM up
        JOIN openbeatz.ob_item_category AS parent
          ON parent.tenant_key = NEW.tenant_key AND parent.row_id = up.parent_category_row_id
        WHERE up.depth < 8
      )
      SELECT 1 FROM up WHERE row_id = NEW.row_id
    ) THEN
      RAISE EXCEPTION 'Category % would create a cycle', NEW.category_code;
    END IF;
    IF EXISTS (
      SELECT 1 FROM openbeatz.ob_item
      WHERE tenant_key = NEW.tenant_key AND item_category_row_id = NEW.parent_category_row_id
    ) THEN
      RAISE EXCEPTION 'Category % has items and cannot get sub-categories', NEW.parent_category_row_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.level <> OLD.level AND EXISTS (
      SELECT 1 FROM openbeatz.ob_item_category
      WHERE tenant_key = NEW.tenant_key AND parent_category_row_id = NEW.row_id
    ) THEN
      RAISE EXCEPTION 'Category % has sub-categories; move them first', NEW.category_code;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_category_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_item_category
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_item_category();

CREATE OR REPLACE FUNCTION openbeatz.validate_item_category_admission()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM openbeatz.ob_item AS item
    WHERE item.tenant_key = NEW.tenant_key
      AND item.item_kind = 'admission'
      AND NOT openbeatz.category_allows_admission(item.tenant_key, item.item_category_row_id)
  ) THEN
    RAISE EXCEPTION 'Re-hanging category % would move admission items out of ERL-EIN', NEW.category_code;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER ob_item_category_admission_valid
  AFTER UPDATE OF parent_category_row_id, category_code ON openbeatz.ob_item_category
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_item_category_admission();
--> statement-breakpoint

-- ─── Item (50030) ────────────────────────────────────────────────────────────

ALTER TABLE openbeatz.ob_item
  DROP CONSTRAINT ob_item_kind_valid,
  DROP CONSTRAINT ob_item_status_valid,
  ADD CONSTRAINT ob_item_kind_valid
  CHECK (item_kind IN ('product', 'admission', 'service', 'credit', 'unknown', 'accreditation', 'camping', 'accommodation', 'rental', 'add_on', 'upgrade', 'package', 'food_beverage', 'merchandise', 'goods', 'gift_credit', 'deposit', 'security_deposit', 'voucher', 'tip', 'donation', 'fee_customer', 'fee_provider', 'discount')),
  ADD CONSTRAINT ob_item_status_valid CHECK (status IN ('active', 'inactive', 'archived', 'review')),
  ADD CONSTRAINT ob_item_code_valid CHECK (item_code ~ '^AR-[A-Z0-9-]{1,17}$'),
  ADD CONSTRAINT ob_item_display_name_valid CHECK (length(trim(display_name)) BETWEEN 1 AND 500),
  ADD CONSTRAINT ob_item_odoo_sync_level_valid CHECK (odoo_sync_level IN ('item', 'collective', 'none')),
  ADD CONSTRAINT ob_item_collective_valid
  CHECK ((odoo_sync_level = 'collective') = (collective_item_row_id IS NOT NULL)),
  ADD CONSTRAINT ob_item_collective_not_self_valid CHECK (collective_item_row_id IS DISTINCT FROM row_id),
  ADD CONSTRAINT ob_item_predecessor_not_self_valid CHECK (predecessor_item_row_id IS DISTINCT FROM row_id),
  -- Items carry no event; the only exception are edition-bound packages.
  ADD CONSTRAINT ob_item_edition_valid CHECK (edition_event_row_id IS NULL OR item_kind = 'package');

-- Items that exist at this point were written before this migration and sit
-- in the holding leaf TEC-UNK: none of them stays active (see above).
ALTER TABLE openbeatz.ob_item NO FORCE ROW LEVEL SECURITY;
UPDATE openbeatz.ob_item SET status = 'review' WHERE status = 'active';
ALTER TABLE openbeatz.ob_item FORCE ROW LEVEL SECURITY;

-- Automatic code AR-G + item_no for items without a curated code.
CREATE OR REPLACE FUNCTION openbeatz.assign_item_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.item_code IS NULL THEN
    NEW.item_code := 'AR-G' || CASE
      WHEN length(NEW.item_no::text) < 6 THEN lpad(NEW.item_no::text, 6, '0')
      ELSE NEW.item_no::text
    END;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_assign_code
  BEFORE INSERT ON openbeatz.ob_item
  FOR EACH ROW EXECUTE FUNCTION openbeatz.assign_item_code();

CREATE OR REPLACE FUNCTION openbeatz.validate_item()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  collective_level TEXT;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.item_category_row_id IS DISTINCT FROM OLD.item_category_row_id THEN
    IF EXISTS (
      SELECT 1 FROM openbeatz.ob_item_category
      WHERE tenant_key = NEW.tenant_key AND parent_category_row_id = NEW.item_category_row_id
    ) THEN
      RAISE EXCEPTION 'Item % must be assigned to a leaf category', NEW.item_code;
    END IF;
  END IF;

  IF NEW.item_kind = 'admission'
     AND (TG_OP = 'INSERT' OR (NEW.item_kind, NEW.item_category_row_id) IS DISTINCT FROM (OLD.item_kind, OLD.item_category_row_id))
     AND NOT openbeatz.category_allows_admission(NEW.tenant_key, NEW.item_category_row_id) THEN
    RAISE EXCEPTION 'Admission item % must be in ERL-EIN (not ERL-EIN-BER or ERL-EIN-AKK)', NEW.item_code;
  END IF;

  IF NEW.collective_item_row_id IS NOT NULL THEN
    SELECT odoo_sync_level INTO collective_level
    FROM openbeatz.ob_item
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.collective_item_row_id;
    IF collective_level IS DISTINCT FROM 'item' THEN
      RAISE EXCEPTION 'The collective item of % must be synced to Odoo as an own item', NEW.item_code;
    END IF;
  END IF;

  IF (NEW.sale_allowed OR NEW.status = 'active')
     AND (TG_OP = 'INSERT'
       OR (NEW.sale_allowed, NEW.status, NEW.product_posting_group_code, NEW.vat_product_posting_group_code)
          IS DISTINCT FROM (OLD.sale_allowed, OLD.status, OLD.product_posting_group_code, OLD.vat_product_posting_group_code))
     AND NOT openbeatz_ledger.item_posting_released(NEW.tenant_key, NEW.product_posting_group_code, NEW.vat_product_posting_group_code) THEN
    RAISE EXCEPTION 'Item % may only be active or for sale with a released posting matrix', NEW.item_code;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_item
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_item();
--> statement-breakpoint

-- ─── Variants and attributes (50031, 50034, 50035, 50039) ────────────────────

ALTER TABLE openbeatz.ob_item_variant
  ADD CONSTRAINT ob_item_variant_code_valid CHECK (variant_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_variant_status_valid CHECK (status IN ('active', 'blocked')),
  ADD CONSTRAINT ob_item_variant_location_valid
  CHECK (default_location_code IS NULL OR default_location_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_variant_sort_valid CHECK (sort_order >= 0);

ALTER TABLE openbeatz.ob_item_attribute
  ADD CONSTRAINT ob_item_attribute_code_valid CHECK (attribute_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_attribute_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_item_attribute_odoo_valid CHECK (odoo_create_variant IN ('always', 'dynamic', 'no_variant'));

ALTER TABLE openbeatz.ob_item_attribute_value
  ADD CONSTRAINT ob_item_attribute_value_code_valid CHECK (value_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_attribute_value_description_valid CHECK (length(trim(description)) BETWEEN 1 AND 200);

-- Every item has at least one variant; STANDARD is the only variant of an
-- item without variant-forming attributes; an item without any attribute has
-- exactly STANDARD; and attribute combinations are unique per item (Odoo
-- product.product). Checked at commit, so an item and its variants can be
-- written in one transaction.
CREATE OR REPLACE FUNCTION openbeatz.check_item_variant_rules(p_tenant TEXT, p_item UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  code TEXT;
  variant_count INTEGER;
  has_standard BOOLEAN;
  attribute_count INTEGER;
BEGIN
  SELECT item_code INTO code FROM openbeatz.ob_item WHERE tenant_key = p_tenant AND row_id = p_item;
  IF code IS NULL THEN
    RETURN;
  END IF;
  SELECT COUNT(*), COALESCE(bool_or(variant_code = 'STANDARD'), FALSE)
    INTO variant_count, has_standard
  FROM openbeatz.ob_item_variant
  WHERE tenant_key = p_tenant AND item_row_id = p_item;
  IF variant_count = 0 THEN
    RAISE EXCEPTION 'Item % needs at least one variant', code;
  END IF;
  IF has_standard AND variant_count > 1 THEN
    RAISE EXCEPTION 'STANDARD must be the only variant of item %', code;
  END IF;
  SELECT COUNT(*) INTO attribute_count
  FROM openbeatz.ob_item_variant_attribute
  WHERE tenant_key = p_tenant AND item_row_id = p_item;
  IF attribute_count = 0 AND NOT has_standard THEN
    RAISE EXCEPTION 'Item % has no attributes and must have exactly the variant STANDARD', code;
  END IF;
  IF EXISTS (
    SELECT combination
    FROM (
      SELECT variant.row_id,
        string_agg(attribute.attribute_code || '=' || attribute.value_code, ',' ORDER BY attribute.attribute_code) AS combination
      FROM openbeatz.ob_item_variant AS variant
      LEFT JOIN openbeatz.ob_item_variant_attribute AS attribute
        ON attribute.tenant_key = variant.tenant_key AND attribute.item_variant_row_id = variant.row_id
      WHERE variant.tenant_key = p_tenant AND variant.item_row_id = p_item
      GROUP BY variant.row_id
    ) AS combinations
    GROUP BY combination
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'The attribute combinations of the variants of item % must be unique', code;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION openbeatz.enforce_item_variant_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'ob_item' THEN
    PERFORM openbeatz.check_item_variant_rules(NEW.tenant_key, NEW.row_id);
  ELSE
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      PERFORM openbeatz.check_item_variant_rules(OLD.tenant_key, OLD.item_row_id);
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      PERFORM openbeatz.check_item_variant_rules(NEW.tenant_key, NEW.item_row_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ob_item_variant_rules
  AFTER INSERT ON openbeatz.ob_item
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION openbeatz.enforce_item_variant_rules();
CREATE CONSTRAINT TRIGGER ob_item_variant_rules
  AFTER INSERT OR UPDATE OR DELETE ON openbeatz.ob_item_variant
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION openbeatz.enforce_item_variant_rules();
CREATE CONSTRAINT TRIGGER ob_item_variant_rules
  AFTER INSERT OR UPDATE OR DELETE ON openbeatz.ob_item_variant_attribute
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION openbeatz.enforce_item_variant_rules();
--> statement-breakpoint

-- ─── Price phases, allotments, sales prices, packages (50041–50044) ──────────

ALTER TABLE openbeatz.ob_price_phase
  ADD CONSTRAINT ob_price_phase_schema_valid CHECK (schema_code ~ '^[A-Z0-9][A-Z0-9-]{0,9}$'),
  ADD CONSTRAINT ob_price_phase_count_valid CHECK (phase_count BETWEEN 1 AND 50),
  ADD CONSTRAINT ob_price_phase_no_valid
  CHECK (
    (NOT is_box_office AND phase_no BETWEEN 1 AND phase_count)
    OR (is_box_office AND phase_no = phase_count + 1)
  ),
  ADD CONSTRAINT ob_price_phase_class_valid
  CHECK (phase_class IN ('FRUEHBUCHER', 'FRUEH', 'MITTE', 'SPAET', 'LETZTE', 'TAGESKASSE')),
  ADD CONSTRAINT ob_price_phase_position_valid CHECK (relative_position BETWEEN 0 AND 1.01),
  ADD CONSTRAINT ob_price_phase_sales_valid
  CHECK (last_sales_end IS NULL OR first_sales_start IS NULL OR last_sales_end >= first_sales_start);

-- relative_position = (n − 1) / (N − 1), box office = 1.01; the class follows
-- from it (FRUEHBUCHER n = 1, FRUEH ≤ 0.34, MITTE ≤ 0.67, SPAET < 1, LETZTE
-- n = N, TAGESKASSE). Days before the first festival day come from 50023.
CREATE OR REPLACE FUNCTION openbeatz.derive_price_phase()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  position NUMERIC;
  festival_start DATE;
  event_timezone TEXT;
BEGIN
  IF NEW.is_box_office THEN
    NEW.relative_position := 1.01;
    NEW.phase_class := 'TAGESKASSE';
  ELSE
    position := CASE WHEN NEW.phase_count <= 1 THEN 0
      ELSE (NEW.phase_no - 1)::NUMERIC / (NEW.phase_count - 1) END;
    NEW.relative_position := round(position, 3);
    NEW.phase_class := CASE
      WHEN NEW.phase_no = 1 THEN 'FRUEHBUCHER'
      WHEN NEW.phase_no = NEW.phase_count THEN 'LETZTE'
      WHEN position <= 0.34 THEN 'FRUEH'
      WHEN position <= 0.67 THEN 'MITTE'
      ELSE 'SPAET'
    END;
  END IF;

  SELECT MIN(day_date) FILTER (WHERE is_festival_day) INTO festival_start
  FROM openbeatz.ob_event_day
  WHERE tenant_key = NEW.tenant_key AND event_row_id = NEW.event_row_id;
  SELECT timezone INTO event_timezone
  FROM openbeatz.ob_event
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.event_row_id;
  NEW.days_before_festival_start := CASE
    WHEN festival_start IS NULL OR NEW.first_sales_start IS NULL THEN NULL
    ELSE festival_start - (NEW.first_sales_start AT TIME ZONE COALESCE(event_timezone, 'Europe/Berlin'))::DATE
  END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_price_phase_derive
  BEFORE INSERT OR UPDATE ON openbeatz.ob_price_phase
  FOR EACH ROW EXECUTE FUNCTION openbeatz.derive_price_phase();

-- days_before_festival_start follows the festival days (50023) and the time
-- zone of the edition: changing either re-derives the edition's price phases,
-- so a phase written before its event days never keeps a stale or empty value.
CREATE OR REPLACE FUNCTION openbeatz.rederive_event_price_phases()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'ob_event' THEN
    UPDATE openbeatz.ob_price_phase SET phase_no = phase_no
    WHERE tenant_key = NEW.tenant_key AND event_row_id = NEW.row_id;
    RETURN NULL;
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE openbeatz.ob_price_phase SET phase_no = phase_no
    WHERE tenant_key = OLD.tenant_key AND event_row_id = OLD.event_row_id;
  END IF;
  IF TG_OP = 'INSERT' THEN
    UPDATE openbeatz.ob_price_phase SET phase_no = phase_no
    WHERE tenant_key = NEW.tenant_key AND event_row_id = NEW.event_row_id;
  ELSIF TG_OP = 'UPDATE' AND NEW.event_row_id IS DISTINCT FROM OLD.event_row_id THEN
    UPDATE openbeatz.ob_price_phase SET phase_no = phase_no
    WHERE tenant_key = NEW.tenant_key AND event_row_id = NEW.event_row_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER ob_event_day_rederive_price_phases
  AFTER INSERT OR UPDATE OF event_row_id, day_date, is_festival_day OR DELETE ON openbeatz.ob_event_day
  FOR EACH ROW EXECUTE FUNCTION openbeatz.rederive_event_price_phases();

CREATE TRIGGER ob_event_rederive_price_phases
  AFTER UPDATE OF timezone ON openbeatz.ob_event
  FOR EACH ROW WHEN (NEW.timezone IS DISTINCT FROM OLD.timezone)
  EXECUTE FUNCTION openbeatz.rederive_event_price_phases();

ALTER TABLE openbeatz.ob_allotment
  ADD CONSTRAINT ob_allotment_code_valid CHECK (allotment_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_allotment_type_valid
  CHECK (allotment_type IN ('PREISPHASE', 'KAPAZITAET', 'FREI-ALLGEMEIN', 'GAESTELISTE', 'GEWINNSPIEL', 'INKLUSION', 'AKKREDITIERUNG')),
  ADD CONSTRAINT ob_allotment_quantity_valid CHECK (planned_quantity IS NULL OR planned_quantity >= 0),
  ADD CONSTRAINT ob_allotment_parent_not_self_valid CHECK (parent_allotment_row_id IS DISTINCT FROM row_id);

ALTER TABLE openbeatz.ob_item_sales_price
  ADD CONSTRAINT ob_item_sales_price_channel_valid
  CHECK (sales_channel IN ('presale_online', 'box_office', 'pos_onsite', 'manager', 'addon', 'resale')),
  ADD CONSTRAINT ob_item_sales_price_price_group_valid
  CHECK (customer_price_group_code IS NULL OR customer_price_group_code ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  ADD CONSTRAINT ob_item_sales_price_stage_valid
  CHECK (
    (price_stage_no IS NULL AND price_stage_count IS NULL)
    OR (price_stage_count BETWEEN 1 AND 50 AND price_stage_no BETWEEN 1 AND price_stage_count)
  ),
  ADD CONSTRAINT ob_item_sales_price_label_valid
  CHECK (price_stage_label_source IS NULL OR length(price_stage_label_source) BETWEEN 1 AND 200),
  ADD CONSTRAINT ob_item_sales_price_amounts_valid
  CHECK (
    (unit_price_gross_cents IS NULL OR unit_price_gross_cents >= 0)
    AND (pos_price_gross_cents IS NULL OR pos_price_gross_cents >= 0)
    AND (customer_fee_gross_cents IS NULL OR customer_fee_gross_cents >= 0)
  ),
  ADD CONSTRAINT ob_item_sales_price_currency_valid CHECK (currency_key IS NULL OR currency_key ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT ob_item_sales_price_windows_valid
  CHECK (
    (sales_end IS NULL OR sales_start IS NULL OR sales_end >= sales_start)
    AND (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
  );

-- A price needs an edition code, and its origin reference must name the same
-- item, variant and edition.
CREATE OR REPLACE FUNCTION openbeatz.validate_item_sales_price()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  edition TEXT;
  reference RECORD;
BEGIN
  SELECT edition_code INTO edition
  FROM openbeatz.ob_event
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.event_row_id;
  IF edition IS NULL THEN
    RAISE EXCEPTION 'Sales prices require an event with an edition code';
  END IF;

  IF NEW.item_reference_row_id IS NOT NULL THEN
    SELECT item_row_id, item_variant_row_id, event_row_id, status INTO reference
    FROM openbeatz_link.ob_item_reference
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.item_reference_row_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item reference % is not visible for tenant', NEW.item_reference_row_id;
    END IF;
    IF reference.item_row_id <> NEW.item_row_id
       OR (reference.item_variant_row_id IS NOT NULL AND reference.item_variant_row_id <> NEW.item_variant_row_id)
       OR (reference.event_row_id IS NOT NULL AND reference.event_row_id <> NEW.event_row_id) THEN
      RAISE EXCEPTION 'The origin reference of a sales price must name its item, variant and edition';
    END IF;
    IF reference.status NOT IN ('proposed', 'active') THEN
      RAISE EXCEPTION 'The origin reference of a sales price must be proposed or active';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_sales_price_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_item_sales_price
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_item_sales_price();

ALTER TABLE openbeatz.ob_item_package_component
  ADD CONSTRAINT ob_item_package_component_quantity_valid CHECK (quantity > 0),
  ADD CONSTRAINT ob_item_package_component_not_self_valid CHECK (component_item_row_id <> package_item_row_id),
  ADD CONSTRAINT ob_item_package_component_allocation_valid
  CHECK (
    (allocation_basis = 'fixed_amount' AND allocation_value >= 0)
    OR (allocation_basis = 'share_basis_points' AND allocation_value BETWEEN 0 AND 10000)
    OR (allocation_basis = 'standalone_price' AND allocation_value IS NULL)
  );

-- Components belong to packages (or items with included components), follow
-- the package edition, and shares never exceed 100 %.
CREATE OR REPLACE FUNCTION openbeatz.validate_item_package_component()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  package RECORD;
  share_total BIGINT;
BEGIN
  SELECT item_kind, has_components, edition_event_row_id, item_code INTO package
  FROM openbeatz.ob_item
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.package_item_row_id;
  IF package.item_kind IS DISTINCT FROM 'package' AND NOT COALESCE(package.has_components, FALSE) THEN
    RAISE EXCEPTION 'Item % is neither a package nor marked has_components', package.item_code;
  END IF;
  IF package.edition_event_row_id IS NOT NULL AND NEW.event_row_id IS NOT NULL
     AND package.edition_event_row_id <> NEW.event_row_id THEN
    RAISE EXCEPTION 'Components of an edition-bound package belong to its edition';
  END IF;
  -- Serialize share checks per package and event: under READ COMMITTED two
  -- concurrent inserts would otherwise both see the old sum and both pass.
  IF NEW.allocation_basis = 'share_basis_points' THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended('ob_item_package_component:' || NEW.tenant_key || ':' || NEW.package_item_row_id::text
        || ':' || COALESCE(NEW.event_row_id::text, ''), 0)
    );
  END IF;
  SELECT COALESCE(SUM(allocation_value), 0) INTO share_total
  FROM openbeatz.ob_item_package_component
  WHERE tenant_key = NEW.tenant_key
    AND package_item_row_id = NEW.package_item_row_id
    AND event_row_id IS NOT DISTINCT FROM NEW.event_row_id
    AND allocation_basis = 'share_basis_points'
    AND row_id <> NEW.row_id;
  IF NEW.allocation_basis = 'share_basis_points' AND share_total + NEW.allocation_value > 10000 THEN
    RAISE EXCEPTION 'Component shares of package % exceed 10000 basis points', package.item_code;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_package_component_valid
  BEFORE INSERT OR UPDATE ON openbeatz.ob_item_package_component
  FOR EACH ROW EXECUTE FUNCTION openbeatz.validate_item_package_component();
--> statement-breakpoint

-- ─── Mapping rules (50036) ───────────────────────────────────────────────────

ALTER TABLE openbeatz_link.ob_item_mapping_rule
  ADD CONSTRAINT ob_item_mapping_rule_code_valid CHECK (rule_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_mapping_rule_version_valid CHECK (version > 0),
  ADD CONSTRAINT ob_item_mapping_rule_priority_valid CHECK (priority >= 0),
  ADD CONSTRAINT ob_item_mapping_rule_system_valid
  CHECK (
    (source_system_code = 'ticketpay' AND reference_type LIKE 'tp\_%')
    OR (source_system_code = 'get' AND reference_type LIKE 'get\_%')
  ),
  ADD CONSTRAINT ob_item_mapping_rule_match_field_valid
  CHECK (match_field IN ('name_de', 'article_group_id', 'product_type', 'fee_type_sign', 'product_key', 'product_variant_key', 'item_type', 'accounting_category_key', 'ticket_type_name')),
  ADD CONSTRAINT ob_item_mapping_rule_operator_valid CHECK (match_operator IN ('equals', 'regex')),
  ADD CONSTRAINT ob_item_mapping_rule_pattern_valid CHECK (length(match_pattern) BETWEEN 1 AND 1000),
  ADD CONSTRAINT ob_item_mapping_rule_normalizer_valid CHECK (normalizer_code IS NULL OR normalizer_code IN ('N1', 'N2')),
  ADD CONSTRAINT ob_item_mapping_rule_guard_valid CHECK (jsonb_typeof(guard) = 'object'),
  ADD CONSTRAINT ob_item_mapping_rule_extraction_valid
  CHECK (
    jsonb_typeof(attribute_extraction) = 'object'
    AND (price_stage_extraction IS NULL OR jsonb_typeof(price_stage_extraction) = 'object')
    AND (issue_type_extraction IS NULL OR jsonb_typeof(issue_type_extraction) = 'object')
    AND (sales_channel_extraction IS NULL OR jsonb_typeof(sales_channel_extraction) = 'object')
  ),
  ADD CONSTRAINT ob_item_mapping_rule_vat_valid
  CHECK (expected_vat_basis_points IS NULL OR expected_vat_basis_points BETWEEN 0 AND 10000),
  ADD CONSTRAINT ob_item_mapping_rule_result_mode_valid CHECK (result_mode IN ('auto_link', 'propose')),
  -- Only deterministic keys may link automatically; names, groups and ticket
  -- types only ever propose.
  ADD CONSTRAINT ob_item_mapping_rule_auto_link_valid
  CHECK (result_mode <> 'auto_link' OR match_field IN ('fee_type_sign', 'product_key', 'product_variant_key', 'item_type')),
  -- Rules apply per edition; only deterministic system keys are edition-free.
  ADD CONSTRAINT ob_item_mapping_rule_scope_valid
  CHECK (event_scope_row_id IS NOT NULL OR match_field IN ('fee_type_sign', 'product_key', 'product_variant_key', 'item_type')),
  ADD CONSTRAINT ob_item_mapping_rule_status_valid CHECK (status IN ('draft', 'approved', 'retired')),
  ADD CONSTRAINT ob_item_mapping_rule_approval_valid
  CHECK (
    (status = 'draft' AND approved_by IS NULL AND approved_at IS NULL)
    OR (status IN ('approved', 'retired') AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  -- Four-eyes principle: whoever approves a rule must not have created it.
  ADD CONSTRAINT ob_item_mapping_rule_four_eyes_valid CHECK (approved_by IS NULL OR approved_by <> created_by),
  ADD CONSTRAINT ob_item_mapping_rule_versions_valid
  CHECK (valid_from_mapping_version > 0 AND (valid_until_mapping_version IS NULL OR valid_until_mapping_version >= valid_from_mapping_version));

CREATE UNIQUE INDEX ob_item_mapping_rule_approved_unique
  ON openbeatz_link.ob_item_mapping_rule (tenant_key, rule_code)
  WHERE status = 'approved';

-- Approved rules are frozen: a change is a new version. Only the retirement
-- (and the end of its mapping-version validity) may still be recorded.
CREATE OR REPLACE FUNCTION openbeatz_link.restrict_item_mapping_rule_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
    RAISE EXCEPTION 'A retired mapping rule cannot be reactivated; create a new version';
  END IF;
  IF OLD.status IN ('approved', 'retired') AND (
    NEW.rule_code, NEW.version, NEW.priority, NEW.source_system_code, NEW.reference_type,
    NEW.event_scope_row_id, NEW.match_field, NEW.match_operator, NEW.match_pattern,
    NEW.normalizer_code, NEW.guard, NEW.expected_vat_basis_points, NEW.target_item_row_id,
    NEW.variant_template, NEW.attribute_extraction, NEW.price_stage_extraction,
    NEW.issue_type_extraction, NEW.sales_channel_extraction, NEW.result_mode,
    NEW.created_by, NEW.approved_by, NEW.approved_at, NEW.valid_from_mapping_version
  ) IS DISTINCT FROM (
    OLD.rule_code, OLD.version, OLD.priority, OLD.source_system_code, OLD.reference_type,
    OLD.event_scope_row_id, OLD.match_field, OLD.match_operator, OLD.match_pattern,
    OLD.normalizer_code, OLD.guard, OLD.expected_vat_basis_points, OLD.target_item_row_id,
    OLD.variant_template, OLD.attribute_extraction, OLD.price_stage_extraction,
    OLD.issue_type_extraction, OLD.sales_channel_extraction, OLD.result_mode,
    OLD.created_by, OLD.approved_by, OLD.approved_at, OLD.valid_from_mapping_version
  ) THEN
    RAISE EXCEPTION 'An approved mapping rule is frozen; create a new version';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_mapping_rule_frozen
  BEFORE UPDATE ON openbeatz_link.ob_item_mapping_rule
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.restrict_item_mapping_rule_update();
--> statement-breakpoint

-- ─── Item references (50032) ─────────────────────────────────────────────────

ALTER TABLE openbeatz_link.ob_item_reference
  ADD CONSTRAINT ob_item_reference_system_valid CHECK (source_system_code IN ('ticketpay', 'get', 'odoo', 'manual')),
  ADD CONSTRAINT ob_item_reference_type_valid
  CHECK (
    (source_system_code = 'ticketpay' AND reference_type IN ('tp_product', 'tp_ticket', 'tp_fee_type', 'tp_voucher_pool', 'tp_donation', 'tp_sold_article'))
    OR (source_system_code = 'get' AND reference_type IN ('get_product', 'get_product_variant', 'get_system_key', 'get_item_type', 'get_ticket_type'))
    OR (source_system_code = 'odoo' AND reference_type IN ('odoo_template', 'odoo_product'))
    OR (source_system_code = 'manual' AND reference_type = 'manual')
  ),
  -- Source keys only: GET product ids are UUIDs (a ticket barcode from
  -- `product_ean` of a TicketValidation is rejected), TicketPAY ids are
  -- numbers, and no key may look like an e-mail address.
  ADD CONSTRAINT ob_item_reference_no_valid
  CHECK (
    reference_no = trim(reference_no) AND length(reference_no) BETWEEN 1 AND 200
    AND position('@' IN reference_no) = 0
    AND (reference_type NOT IN ('get_product', 'get_product_variant')
      OR reference_no ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    AND (reference_type NOT IN ('tp_product', 'tp_ticket', 'tp_voucher_pool', 'tp_donation', 'tp_sold_article')
      OR reference_no ~ '^[0-9]{1,12}$')
    AND (reference_type <> 'tp_fee_type' OR reference_no ~ '^[a-z][a-z0-9_]{0,63}$')
    AND (reference_type <> 'get_item_type' OR reference_no ~ '^[A-Za-z][A-Za-z0-9]{0,63}$')
    AND (reference_type <> 'get_system_key' OR reference_no ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$')
    -- GET ticket types and manual keys are names: they are stored masked
    -- like review labels (no chip id; account and holder names are replaced
    -- by the projector before writing, plan §4.7 Managerkonten).
    AND (reference_type NOT IN ('get_ticket_type', 'manual') OR reference_no !~ '[0-9A-Fa-f]{14,}')
  ),
  ADD CONSTRAINT ob_item_reference_qualifier_valid
  CHECK (reference_qualifier IS NULL OR (reference_qualifier = trim(reference_qualifier) AND length(reference_qualifier) BETWEEN 1 AND 100 AND position('@' IN reference_qualifier) = 0)),
  ADD CONSTRAINT ob_item_reference_name_valid
  -- The snapshot is masked like review labels: no e-mail address, no chip id
  -- (14 or more hex digits).
  CHECK (
    source_name_snapshot IS NULL
    OR (length(source_name_snapshot) BETWEEN 1 AND 500 AND position('@' IN source_name_snapshot) = 0
        AND source_name_snapshot !~ '[0-9A-Fa-f]{14,}')
  ),
  ADD CONSTRAINT ob_item_reference_name_hash_valid CHECK (observed_name_hash IS NULL OR observed_name_hash ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT ob_item_reference_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified', 'rule_proposed')),
  ADD CONSTRAINT ob_item_reference_status_valid CHECK (status IN ('proposed', 'active', 'rejected', 'superseded')),
  -- A proposal is never active; an active reference always has a verified method.
  ADD CONSTRAINT ob_item_reference_status_method_valid
  CHECK ((status = 'proposed') = (link_method = 'rule_proposed') OR status IN ('rejected', 'superseded')),
  ADD CONSTRAINT ob_item_reference_proposal_valid CHECK (link_method <> 'rule_proposed' OR status <> 'active'),
  ADD CONSTRAINT ob_item_reference_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR NULLIF(trim(evidence_reference), '') IS NOT NULL),
  ADD CONSTRAINT ob_item_reference_rule_evidence_valid
  CHECK (link_method NOT IN ('rule_verified', 'rule_proposed') OR (evidence_reference ~ '^rule:[^[:space:]]' AND mapping_rule_row_id IS NOT NULL)),
  -- Only deterministic keys can be rule verified; name rules only propose.
  ADD CONSTRAINT ob_item_reference_rule_type_valid
  CHECK (link_method <> 'rule_verified' OR reference_type IN ('tp_fee_type', 'tp_voucher_pool', 'tp_donation', 'get_system_key', 'get_item_type')),
  ADD CONSTRAINT ob_item_reference_source_type_valid
  CHECK (link_method <> 'source_verified' OR reference_type IN ('get_product', 'get_product_variant', 'odoo_template', 'odoo_product')),
  ADD CONSTRAINT ob_item_reference_manual_type_valid CHECK (reference_type <> 'manual' OR link_method = 'manual_verified'),
  ADD CONSTRAINT ob_item_reference_supersession_valid
  CHECK ((status = 'superseded' AND superseded_at IS NOT NULL) OR (status <> 'superseded' AND superseded_at IS NULL)),
  -- Edition-bound keys carry their edition (records without one wait as missing_event).
  ADD CONSTRAINT ob_item_reference_event_valid
  CHECK (event_row_id IS NOT NULL OR reference_type NOT IN ('tp_product', 'tp_voucher_pool', 'tp_donation', 'tp_sold_article', 'get_product', 'get_product_variant', 'get_ticket_type')),
  -- A priced source product always points at a variant, never only at an item.
  ADD CONSTRAINT ob_item_reference_variant_valid
  CHECK (status <> 'active' OR item_variant_row_id IS NOT NULL OR reference_type NOT IN ('tp_product', 'tp_ticket', 'tp_sold_article', 'get_product', 'get_product_variant'));

-- One proposed or active reference per source key and edition.
CREATE UNIQUE INDEX ob_item_reference_live_key_unique
  ON openbeatz_link.ob_item_reference (tenant_key, source_system_code, reference_type, reference_no, reference_qualifier, event_row_id)
  NULLS NOT DISTINCT
  WHERE status IN ('proposed', 'active');

-- The source record of a reference is of the reference's resource, and rule
-- references carry exactly the evidence `rule:<rule_code>@<version>` of an
-- approved rule for the same reference type and edition (auto_link rules for
-- rule_verified). Retiring a reference always succeeds.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_item_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  record_resource TEXT;
  rule RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IN ('rejected', 'superseded')
     AND (NEW.item_row_id, NEW.item_variant_row_id, NEW.reference_type, NEW.reference_no, NEW.link_method, NEW.mapping_rule_row_id)
       IS NOT DISTINCT FROM (OLD.item_row_id, OLD.item_variant_row_id, OLD.reference_type, OLD.reference_no, OLD.link_method, OLD.mapping_rule_row_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.source_record_row_id IS NOT NULL THEN
    SELECT source_resource INTO record_resource
    FROM openbeatz_link.ob_source_record
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;
    IF record_resource IS NULL THEN
      RAISE EXCEPTION 'Source record % is not visible for tenant', NEW.source_record_row_id;
    END IF;
    IF NOT record_resource = ANY (openbeatz_link.item_reference_record_resources(NEW.reference_type)) THEN
      RAISE EXCEPTION 'Reference type % cannot name a % source record', NEW.reference_type, record_resource;
    END IF;
  END IF;

  IF NEW.mapping_rule_row_id IS NOT NULL THEN
    SELECT rule_code, version, status, result_mode, reference_type, event_scope_row_id INTO rule
    FROM openbeatz_link.ob_item_mapping_rule
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.mapping_rule_row_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Mapping rule % is not visible for tenant', NEW.mapping_rule_row_id;
    END IF;
    IF rule.reference_type <> NEW.reference_type
       OR (rule.event_scope_row_id IS NOT NULL AND rule.event_scope_row_id IS DISTINCT FROM NEW.event_row_id) THEN
      RAISE EXCEPTION 'Mapping rule % does not apply to this reference type or edition', rule.rule_code;
    END IF;
    IF NEW.link_method IN ('rule_verified', 'rule_proposed')
       AND NEW.evidence_reference <> 'rule:' || rule.rule_code || '@' || rule.version THEN
      RAISE EXCEPTION 'Rule evidence must be rule:%@%', rule.rule_code, rule.version;
    END IF;
    IF NEW.link_method = 'rule_verified' AND NEW.status = 'active'
       AND (rule.status <> 'approved' OR rule.result_mode <> 'auto_link') THEN
      RAISE EXCEPTION 'Only an approved auto_link rule can verify a % reference', NEW.reference_type;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_reference_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_item_reference
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_item_reference();
--> statement-breakpoint

-- ─── Review list (50037), source categories (50038), synonyms ───────────────

ALTER TABLE openbeatz_link.ob_item_mapping_review
  ADD CONSTRAINT ob_item_mapping_review_entry_positive CHECK (entry_no > 0),
  ADD CONSTRAINT ob_item_mapping_review_system_valid CHECK (source_system_code IN ('ticketpay', 'get', 'odoo', 'manual')),
  ADD CONSTRAINT ob_item_mapping_review_type_valid CHECK (reference_type ~ '^[a-z][a-z_]{1,39}$'),
  ADD CONSTRAINT ob_item_mapping_review_no_valid
  CHECK (
    reference_no = trim(reference_no) AND length(reference_no) BETWEEN 1 AND 200
    AND position('@' IN reference_no) = 0
    AND (reference_type NOT IN ('get_product', 'get_product_variant')
      OR reference_no ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    -- Keys in the review list are masked like its labels: no chip id.
    AND reference_no !~ '[0-9A-Fa-f]{14,}'
  ),
  ADD CONSTRAINT ob_item_mapping_review_qualifier_valid
  CHECK (
    reference_qualifier IS NULL
    OR (length(reference_qualifier) BETWEEN 1 AND 100 AND position('@' IN reference_qualifier) = 0
        AND reference_qualifier !~ '[0-9A-Fa-f]{14,}')
  ),
  -- Labels are masked: no e-mail address and no chip id (14 or more hex digits).
  ADD CONSTRAINT ob_item_mapping_review_label_valid
  CHECK (source_label IS NULL OR (length(source_label) BETWEEN 1 AND 500 AND position('@' IN source_label) = 0 AND source_label !~ '[0-9A-Fa-f]{14,}')),
  -- Observed metrics are counts and amounts only: a fixed key list with
  -- numeric values, so no free text (names, e-mail addresses, chip ids) can
  -- reach the reader view.
  ADD CONSTRAINT ob_item_mapping_review_metrics_valid
  CHECK (
    jsonb_typeof(observed_metrics) = 'object'
    AND observed_metrics - ARRAY['line_count', 'quantity', 'amount_cents', 'vat_rate_basis_points', 'price_min_cents', 'price_max_cents']::text[] = '{}'::jsonb
    AND NOT jsonb_path_exists(observed_metrics, '$.* ? (@.type() != "number")')
  ),
  ADD CONSTRAINT ob_item_mapping_review_variant_valid
  CHECK (proposed_variant_code IS NULL OR proposed_variant_code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  ADD CONSTRAINT ob_item_mapping_review_reason_valid
  CHECK (reason_code IN ('new_proposal', 'no_rule', 'rule_conflict', 'unknown_attribute_value', 'vat_mismatch', 'vat_review', 'bundled_credit', 'fee_vat_ambiguous', 'zero_price_paid_item', 'priced_free_item', 'unpaid_checked_in', 'pos_price_mismatch', 'name_changed', 'category_conflict', 'new_source_key', 'new_edition', 'package_without_components', 'missing_event', 'missing_master', 'privacy_block', 'unresolved_amount', 'no_sales')),
  ADD CONSTRAINT ob_item_mapping_review_status_valid
  CHECK (status IN ('open', 'in_review', 'accepted', 'rejected', 'deferred', 'reopened')),
  ADD CONSTRAINT ob_item_mapping_review_role_valid
  CHECK (assigned_role IS NULL OR assigned_role IN ('TICKETING', 'GASTRONOMIE', 'BUCHHALTUNG')),
  ADD CONSTRAINT ob_item_mapping_review_decision_valid
  CHECK (
    (status IN ('accepted', 'rejected') AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
    OR (status NOT IN ('accepted', 'rejected') AND decided_at IS NULL)
  ),
  ADD CONSTRAINT ob_item_mapping_review_result_valid
  CHECK (status <> 'accepted' OR resulting_reference_row_id IS NOT NULL),
  ADD CONSTRAINT ob_item_mapping_review_note_valid CHECK (decision_note IS NULL OR length(decision_note) BETWEEN 1 AND 2000);

-- One undecided entry per source key, edition and reason (never per posting line).
CREATE UNIQUE INDEX ob_item_mapping_review_open_unique
  ON openbeatz_link.ob_item_mapping_review (tenant_key, source_system_code, reference_type, reference_no, reference_qualifier, event_row_id, reason_code)
  NULLS NOT DISTINCT
  WHERE status IN ('open', 'in_review', 'deferred', 'reopened');

ALTER TABLE openbeatz_link.ob_source_category_map
  ADD CONSTRAINT ob_source_category_map_system_valid
  CHECK (
    (source_system_code = 'ticketpay' AND source_kind IN ('tp_article_group', 'tp_fee_type'))
    OR (source_system_code = 'get' AND source_kind IN ('get_accounting_category', 'get_item_type'))
  ),
  -- TicketPAY article groups are addressed by their id, never by name or slug.
  ADD CONSTRAINT ob_source_category_map_key_valid
  CHECK (
    source_key = trim(source_key) AND length(source_key) BETWEEN 1 AND 200
    AND (source_kind <> 'tp_article_group' OR source_key ~ '^[0-9]{1,12}$')
    AND (source_kind <> 'tp_fee_type' OR source_key ~ '^[a-z][a-z0-9_]{0,63}$')
  ),
  ADD CONSTRAINT ob_source_category_map_qualifier_valid
  CHECK (source_qualifier IS NULL OR (source_qualifier = trim(source_qualifier) AND length(source_qualifier) BETWEEN 1 AND 100)),
  ADD CONSTRAINT ob_source_category_map_target_valid CHECK (item_category_row_id IS NOT NULL OR issue_type_code IS NOT NULL),
  ADD CONSTRAINT ob_source_category_map_issue_type_valid CHECK (issue_type_code IS NULL OR source_kind = 'tp_article_group'),
  ADD CONSTRAINT ob_source_category_map_revenue_class_valid
  CHECK (revenue_class IS NULL OR revenue_class IN ('TICKET_ADMISSION', 'TICKET_CAMPING', 'TICKET_VIP', 'TICKET_UPGRADE', 'TICKET_ADDON', 'EXPERIENCE', 'PARKING', 'MERCH', 'FNB_BEVERAGE', 'FNB_FOOD', 'FNB_OTHER', 'SERVICE', 'DEPOSIT', 'CASHLESS_TOPUP', 'CASHLESS_PAYOUT', 'CASHLESS_PRELOAD', 'FEE', 'TIP', 'DONATION', 'VOUCHER', 'DISCOUNT', 'ACCREDITATION', 'TECHNICAL')),
  ADD CONSTRAINT ob_source_category_map_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified')),
  ADD CONSTRAINT ob_source_category_map_manual_evidence_valid
  CHECK (link_method <> 'manual_verified' OR NULLIF(trim(evidence_reference), '') IS NOT NULL),
  ADD CONSTRAINT ob_source_category_map_rule_evidence_valid
  CHECK (link_method <> 'rule_verified' OR evidence_reference ~ '^rule:[^[:space:]]'),
  ADD CONSTRAINT ob_source_category_map_status_valid CHECK (status IN ('proposed', 'active', 'superseded', 'rejected')),
  ADD CONSTRAINT ob_source_category_map_supersession_valid
  CHECK ((status = 'superseded' AND superseded_at IS NOT NULL) OR (status <> 'superseded' AND superseded_at IS NULL));

CREATE UNIQUE INDEX ob_source_category_map_live_key_unique
  ON openbeatz_link.ob_source_category_map (tenant_key, source_system_code, source_kind, source_key, source_qualifier)
  NULLS NOT DISTINCT
  WHERE status IN ('proposed', 'active');

ALTER TABLE openbeatz_link.ob_item_name_synonym
  ADD CONSTRAINT ob_item_name_synonym_normalizer_valid CHECK (normalizer_code IN ('N1', 'N2')),
  ADD CONSTRAINT ob_item_name_synonym_text_valid
  CHECK (length(from_text) BETWEEN 1 AND 300 AND length(to_text) BETWEEN 1 AND 300 AND from_text <> to_text);
--> statement-breakpoint

-- ─── Item source links (50002 part) ──────────────────────────────────────────

-- Item links may be rule verified from now on; such a link names the active
-- rule-verified reference it was generated from.
ALTER TABLE openbeatz_link.ob_item_source_link
  DROP CONSTRAINT ob_item_source_link_method_valid,
  ADD CONSTRAINT ob_item_source_link_method_valid
  CHECK (link_method IN ('source_verified', 'manual_verified', 'rule_verified')),
  ADD CONSTRAINT ob_item_source_link_rule_evidence_valid
  CHECK (link_method <> 'rule_verified' OR (evidence_reference ~ '^rule:[^[:space:]]' AND item_reference_row_id IS NOT NULL));

-- A link generated from a reference repeats its item, variant and method, and
-- the reference must be active. The reference type must fit the resource of
-- the linked record (a tp_fee_type reference only links ticketpay:fees, an
-- Odoo reference links no source record), manual references only link
-- manually, and a reference that names a source record can only be used for
-- that record.
CREATE OR REPLACE FUNCTION openbeatz_link.validate_item_source_link_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  reference RECORD;
  record_resource TEXT;
BEGIN
  IF NEW.item_reference_row_id IS NULL OR NEW.link_status <> 'active' THEN
    RETURN NEW;
  END IF;
  SELECT item_row_id, item_variant_row_id, link_method, status, source_record_row_id, reference_type INTO reference
  FROM openbeatz_link.ob_item_reference
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.item_reference_row_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item reference % is not visible for tenant', NEW.item_reference_row_id;
  END IF;
  SELECT source_resource INTO record_resource
  FROM openbeatz_link.ob_source_record
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_record_row_id;
  IF reference.reference_type = 'manual' THEN
    IF NEW.link_method <> 'manual_verified' THEN
      RAISE EXCEPTION 'A manual item reference only creates manually verified links';
    END IF;
  ELSIF record_resource IS NULL
     OR NOT record_resource = ANY (openbeatz_link.item_reference_fact_resources(reference.reference_type)) THEN
    RAISE EXCEPTION 'Reference type % cannot link a % source record', reference.reference_type, record_resource;
  END IF;
  IF reference.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active item reference creates a source link';
  END IF;
  IF reference.item_row_id <> NEW.item_row_id
     OR reference.item_variant_row_id IS DISTINCT FROM NEW.item_variant_row_id
     OR reference.link_method <> NEW.link_method THEN
    RAISE EXCEPTION 'A source link must repeat item, variant and method of its reference';
  END IF;
  IF reference.source_record_row_id IS NOT NULL AND reference.source_record_row_id <> NEW.source_record_row_id THEN
    RAISE EXCEPTION 'The reference belongs to another source record';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ob_item_source_link_reference_valid
  BEFORE INSERT OR UPDATE ON openbeatz_link.ob_item_source_link
  FOR EACH ROW EXECUTE FUNCTION openbeatz_link.validate_item_source_link_reference();

-- Same as migration 0007, plus item links: source verified also for GET
-- position keys and (only via a GET product or variant reference, see above)
-- GET positions; rule verified for the deterministic item keys. TicketPAY fees
-- and vouchers have deterministic keys only (plan §5.1: tp_fee_type and
-- tp_voucher_pool are auto_link rules), so their item links are rule or
-- manually verified, never source verified.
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
    OR (TG_TABLE_NAME = 'ob_item_source_link'
      AND resource_value IN ('ticketpay:fees', 'ticketpay:vouchers', 'ticketpay:paid_donations', 'get:transaction_items', 'get:position_keys'))
  ) THEN
    RAISE EXCEPTION 'Unsupported source resource for a rule-verified link';
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_item_source_link' THEN
    IF resource_value = 'get:transaction_items' THEN
      IF NEW.item_reference_row_id IS NULL THEN
        RAISE EXCEPTION 'A source-verified item link on % needs its item reference', resource_value;
      END IF;
    ELSIF resource_value NOT IN ('get:products', 'get:product_variants', 'ticketpay:products', 'get:position_keys') THEN
      RAISE EXCEPTION 'Unsupported source resource for a source-verified item link';
    END IF;
  END IF;
  IF NEW.link_method = 'source_verified' AND TG_TABLE_NAME = 'ob_event_source_link'
     AND resource_value NOT IN ('get:projects', 'ticketpay:events') THEN
    RAISE EXCEPTION 'Unsupported source resource for a source-verified event link';
  END IF;
  RETURN NEW;
END;
$$;

-- Source-internal item relations may also point at a GET position key.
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

-- ─── Posting lines: separate item resolution (plan §3.2, corrections 16–18) ──

-- Existing lines keep their meaning: an item they carry gets the old shared
-- resolution, and customer/event resolution becomes unresolved where neither
-- is set. The ledger is append-only, so the backfill runs with its guards
-- lifted inside this migration only.
ALTER TABLE openbeatz_ledger.ob_posting_line NO FORCE ROW LEVEL SECURITY;
ALTER TABLE openbeatz_ledger.ob_posting_line DISABLE TRIGGER ob_posting_line_immutable;
ALTER TABLE openbeatz_ledger.ob_posting_line DISABLE TRIGGER ob_posting_line_canonical_link_valid;
-- The origin guard reads ob_posting_group under forced RLS; a migration sets no
-- tenant, so it would see no group and reject every existing line. The backfill
-- touches no origin column.
ALTER TABLE openbeatz_ledger.ob_posting_line DISABLE TRIGGER ob_posting_line_origin_valid;
ALTER TABLE openbeatz_ledger.ob_posting_line DROP CONSTRAINT ob_posting_line_resolution_valid;
UPDATE openbeatz_ledger.ob_posting_line
  SET item_resolution = relation_resolution
  WHERE item_row_id IS NOT NULL;
UPDATE openbeatz_ledger.ob_posting_line
  SET relation_resolution = 'unresolved'
  WHERE customer_row_id IS NULL AND event_row_id IS NULL AND relation_resolution <> 'unresolved';
ALTER TABLE openbeatz_ledger.ob_posting_line ENABLE TRIGGER ob_posting_line_origin_valid;
ALTER TABLE openbeatz_ledger.ob_posting_line ENABLE TRIGGER ob_posting_line_canonical_link_valid;
ALTER TABLE openbeatz_ledger.ob_posting_line ENABLE TRIGGER ob_posting_line_immutable;
ALTER TABLE openbeatz_ledger.ob_posting_line FORCE ROW LEVEL SECURITY;

ALTER TABLE openbeatz_ledger.ob_posting_line
  ADD CONSTRAINT ob_posting_line_resolution_valid
  CHECK (
    (relation_resolution = 'unresolved' AND customer_row_id IS NULL AND event_row_id IS NULL)
    OR (relation_resolution IN ('source_verified', 'manual_verified', 'rule_verified')
        AND (customer_row_id IS NOT NULL OR event_row_id IS NOT NULL))
  ),
  ADD CONSTRAINT ob_posting_line_item_resolution_valid
  CHECK (
    (item_resolution = 'unresolved' AND item_row_id IS NULL AND item_variant_row_id IS NULL AND item_reference_row_id IS NULL)
    OR (item_resolution IN ('source_verified', 'manual_verified', 'rule_verified') AND item_row_id IS NOT NULL)
  ),
  ADD CONSTRAINT ob_posting_line_source_vat_valid
  CHECK (source_vat_rate_basis_points IS NULL OR source_vat_rate_basis_points BETWEEN 0 AND 10000),
  ADD CONSTRAINT ob_posting_line_price_phase_class_valid
  CHECK (price_phase_class_snapshot IS NULL OR price_phase_class_snapshot IN ('FRUEHBUCHER', 'FRUEH', 'MITTE', 'SPAET', 'LETZTE', 'TAGESKASSE')),
  ADD CONSTRAINT ob_posting_line_value_reason_valid
  CHECK (value_reason_code IS NULL OR value_reason_code ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  ADD CONSTRAINT ob_posting_line_applies_to_not_self_valid
  CHECK (applies_to_posting_line_row_id IS DISTINCT FROM row_id),
  -- The reference path states the source key it was resolved from; keys are
  -- masked like reference keys (no e-mail address, no chip id).
  ADD CONSTRAINT ob_posting_line_item_reference_key_valid
  CHECK (
    (item_reference_row_id IS NULL AND item_reference_key_no IS NULL AND item_reference_key_qualifier IS NULL)
    OR (item_reference_row_id IS NOT NULL AND item_reference_key_no IS NOT NULL
      AND length(item_reference_key_no) BETWEEN 1 AND 200
      AND position('@' IN item_reference_key_no) = 0
      AND (item_reference_key_qualifier IS NULL
        OR (length(item_reference_key_qualifier) BETWEEN 1 AND 100 AND position('@' IN item_reference_key_qualifier) = 0)))
  );

ALTER TABLE openbeatz_analytics.ob_item_daily_metric
  ADD CONSTRAINT ob_item_daily_metric_price_phase_class_valid
  CHECK (price_phase_class IS NULL OR price_phase_class IN ('FRUEHBUCHER', 'FRUEH', 'MITTE', 'SPAET', 'LETZTE', 'TAGESKASSE'));

-- Master-link resolution with the variant: when a posting names a variant,
-- the proving item link must name the same variant. Otherwise unchanged from
-- migration 0006 (strict source_verified tier, rule tier accepts any verified
-- link). The old five-argument function is replaced, not overloaded.
DROP FUNCTION openbeatz_link.has_bridged_master_link(TEXT, UUID, TEXT, TEXT, UUID);
DROP FUNCTION openbeatz_link.has_master_link(TEXT, UUID, TEXT, TEXT, UUID);

CREATE FUNCTION openbeatz_link.has_master_link(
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

  EXECUTE format(
    'SELECT EXISTS (
       SELECT 1 FROM openbeatz_link.%1$I AS link
       WHERE link.tenant_key = $1 AND link.%2$I = $5 AND link.source_record_row_id = $2
         AND link.link_status = ''active''%3$s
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
        AND link.link_status = ''active''%3$s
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
    master_column,
    variant_condition
  )
  INTO found
  USING p_tenant, p_record, p_resolution, p_kind, p_master, p_variant;
  RETURN found;
END;
$$;

CREATE FUNCTION openbeatz_link.has_bridged_master_link(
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
         AND openbeatz_link.has_master_link(p_tenant, partner, 'source_verified', p_kind, p_master, p_variant) THEN
        RETURN TRUE;
      END IF;
    ELSIF p_resolution = 'rule_verified' THEN
      IF openbeatz_link.has_master_link(p_tenant, partner, 'rule_verified', p_kind, p_master, p_variant) THEN
        RETURN TRUE;
      END IF;
    ELSIF openbeatz_link.has_master_link(p_tenant, partner, 'manual_verified', p_kind, p_master, p_variant)
       OR (bridge.relation_method = 'manual_verified'
           AND openbeatz_link.has_master_link(p_tenant, partner, 'source_verified', p_kind, p_master, p_variant)) THEN
      RETURN TRUE;
    END IF;
  END LOOP;
  RETURN FALSE;
END;
$$;

-- The third proof path of an item (plan §3.2, 50032): the line names an
-- active reference of the same item (and variant), whose method fits the
-- item resolution, whose reference type fits the resource of the fact, whose
-- key (reference_no, reference_qualifier) is exactly the source key the line
-- states in item_reference_key_no / item_reference_key_qualifier, whose
-- edition is the line's event, and whose source record (if any) is the fact
-- or a record the fact relates to. Fees and GET system positions need no
-- source link per line this way. The source key on the line is written by the
-- projector from the fact; the store cannot re-derive it, because source
-- records hold only HMACs (see audit 5.4).
CREATE OR REPLACE FUNCTION openbeatz_ledger.item_reference_proves_line(
  p_tenant TEXT,
  p_reference UUID,
  p_fact_record UUID,
  p_fact_resource TEXT,
  p_resolution TEXT,
  p_item UUID,
  p_variant UUID,
  p_event UUID,
  p_key_no TEXT,
  p_key_qualifier TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM openbeatz_link.ob_item_reference AS reference
    WHERE reference.tenant_key = p_tenant
      AND reference.row_id = p_reference
      AND reference.status = 'active'
      AND reference.item_row_id = p_item
      AND (p_variant IS NULL OR reference.item_variant_row_id = p_variant)
      AND (
        reference.link_method = p_resolution
        OR (p_resolution = 'rule_verified' AND reference.link_method IN ('source_verified', 'manual_verified'))
      )
      AND (reference.reference_type = 'manual'
        OR (p_fact_resource = ANY (openbeatz_link.item_reference_fact_resources(reference.reference_type))
          AND reference.reference_no = p_key_no
          AND reference.reference_qualifier IS NOT DISTINCT FROM p_key_qualifier))
      AND (reference.event_row_id IS NULL OR reference.event_row_id = p_event)
      AND (
        reference.source_record_row_id IS NULL
        OR reference.source_record_row_id = p_fact_record
        OR EXISTS (
          SELECT 1 FROM openbeatz_link.ob_source_relation AS relation
          WHERE relation.tenant_key = p_tenant
            AND relation.from_source_record_row_id = p_fact_record
            AND relation.to_source_record_row_id = reference.source_record_row_id
            AND relation.relation_kind = 'item'
            AND relation.relation_status = 'active'
        )
      )
  );
$$;

-- Customer and event are checked against relation_resolution, item and
-- variant against item_resolution (direct link, relation, bridge, or the
-- reference path). A line with a known event and an unknown item is valid.
CREATE OR REPLACE FUNCTION openbeatz_ledger.validate_canonical_posting_links()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  fact_source_record UUID;
  fact_resource TEXT;
BEGIN
  IF NEW.relation_resolution = 'unresolved' AND NEW.item_resolution = 'unresolved' THEN
    RETURN NEW;
  END IF;

  SELECT source_record_row_id, source_resource INTO fact_source_record, fact_resource
  FROM openbeatz_link.ob_source_observation
  WHERE tenant_key = NEW.tenant_key AND row_id = NEW.source_observation_row_id;
  IF fact_source_record IS NULL THEN
    RAISE EXCEPTION 'Posting source observation is not visible for tenant';
  END IF;

  -- Unresolved sides are left to the CHECK constraints.
  IF NEW.relation_resolution <> 'unresolved' AND NEW.customer_row_id IS NOT NULL AND NOT (
    openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'customer', NEW.customer_row_id)
    OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'customer', NEW.customer_row_id)
  ) THEN
    RAISE EXCEPTION 'Canonical customer lacks an active verified source link';
  END IF;

  IF NEW.relation_resolution <> 'unresolved' AND NEW.event_row_id IS NOT NULL AND NOT (
    openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'event', NEW.event_row_id)
    OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.relation_resolution, 'event', NEW.event_row_id)
  ) THEN
    RAISE EXCEPTION 'Canonical event lacks an active verified source link';
  END IF;

  IF NEW.item_resolution <> 'unresolved' AND NEW.item_row_id IS NOT NULL THEN
    IF NEW.item_reference_row_id IS NOT NULL THEN
      IF NOT openbeatz_ledger.item_reference_proves_line(
        NEW.tenant_key, NEW.item_reference_row_id, fact_source_record, fact_resource,
        NEW.item_resolution, NEW.item_row_id, NEW.item_variant_row_id, NEW.event_row_id,
        NEW.item_reference_key_no, NEW.item_reference_key_qualifier
      ) THEN
        RAISE EXCEPTION 'Item reference does not prove the canonical item of this posting';
      END IF;
    ELSIF NOT (
      openbeatz_link.has_master_link(NEW.tenant_key, fact_source_record, NEW.item_resolution, 'item', NEW.item_row_id, NEW.item_variant_row_id)
      OR openbeatz_link.has_bridged_master_link(NEW.tenant_key, fact_source_record, NEW.item_resolution, 'item', NEW.item_row_id, NEW.item_variant_row_id)
    ) THEN
      RAISE EXCEPTION 'Canonical item lacks an active verified source link';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ─── RLS ─────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT * FROM (VALUES
      ('openbeatz', 'ob_item_variant'),
      ('openbeatz', 'ob_item_category'),
      ('openbeatz', 'ob_item_attribute'),
      ('openbeatz', 'ob_item_attribute_value'),
      ('openbeatz', 'ob_item_variant_attribute'),
      ('openbeatz', 'ob_item_sales_price'),
      ('openbeatz', 'ob_item_package_component'),
      ('openbeatz', 'ob_price_phase'),
      ('openbeatz', 'ob_allotment'),
      ('openbeatz', 'ob_unit_of_measure'),
      ('openbeatz', 'ob_issue_type'),
      ('openbeatz_link', 'ob_item_reference'),
      ('openbeatz_link', 'ob_item_mapping_rule'),
      ('openbeatz_link', 'ob_item_mapping_review'),
      ('openbeatz_link', 'ob_source_category_map'),
      ('openbeatz_link', 'ob_item_name_synonym'),
      ('openbeatz_ledger', 'ob_product_posting_group'),
      ('openbeatz_ledger', 'ob_vat_product_posting_group'),
      ('openbeatz_ledger', 'ob_business_posting_group'),
      ('openbeatz_ledger', 'ob_vat_business_posting_group'),
      ('openbeatz_ledger', 'ob_general_posting_setup'),
      ('openbeatz_ledger', 'ob_vat_posting_setup')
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

-- ─── Reader views (no personal data; approver names are not exposed) ────────

-- Category path from the root, for views and snapshots.
CREATE VIEW openbeatz_analytics.v_openbeatz_item_category_tree
WITH (security_barrier = true, security_invoker = false)
AS
WITH RECURSIVE tree AS (
  SELECT tenant_key, row_id, category_code, parent_category_row_id, level,
    category_code::TEXT AS category_path, row_id AS root_row_id
  FROM openbeatz.ob_item_category
  WHERE tenant_key = current_setting('app.tenant_key', true) AND parent_category_row_id IS NULL
  UNION ALL
  SELECT child.tenant_key, child.row_id, child.category_code, child.parent_category_row_id, child.level,
    tree.category_path || ' / ' || child.category_code, tree.root_row_id
  FROM tree
  JOIN openbeatz.ob_item_category AS child
    ON child.tenant_key = tree.tenant_key AND child.parent_category_row_id = tree.row_id
  WHERE tree.level < 4
)
SELECT
  tree.tenant_key,
  tree.row_id AS item_category_row_id,
  tree.category_code,
  tree.level,
  tree.category_path,
  root.category_code AS root_category_code,
  category.description,
  category.description_en,
  category.default_item_kind,
  category.default_product_posting_group_code,
  category.default_vat_product_posting_group_code,
  category.default_base_unit_code,
  category.admission_relevant_default,
  category.revenue_class,
  category.odoo_category_path,
  category.requires_analytic,
  category.segmentable,
  category.valid_from,
  category.valid_until,
  NOT EXISTS (
    SELECT 1 FROM openbeatz.ob_item_category AS child
    WHERE child.tenant_key = tree.tenant_key AND child.parent_category_row_id = tree.row_id
  ) AS is_leaf
FROM tree
JOIN openbeatz.ob_item_category AS category
  ON category.tenant_key = tree.tenant_key AND category.row_id = tree.row_id
JOIN openbeatz.ob_item_category AS root
  ON root.tenant_key = tree.tenant_key AND root.row_id = tree.root_row_id;

CREATE VIEW openbeatz_analytics.v_openbeatz_item_catalog
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  item.tenant_key,
  item.row_id AS item_row_id,
  item.item_no,
  item.item_code,
  item.display_name AS item_name,
  item.display_name_en AS item_name_en,
  item.item_kind,
  item.status AS item_status,
  item.blocked,
  tree.category_code AS item_category_code,
  tree.category_path AS item_category_path,
  tree.revenue_class,
  item.product_posting_group_code,
  product_group.financial_treatment,
  item.vat_product_posting_group_code,
  item.base_unit_code,
  item.admission_relevant,
  item.excluded_from_customer_kpi,
  item.is_system_item,
  item.has_components,
  item.sale_allowed,
  item.purchase_allowed,
  item.odoo_sync_level,
  collective.item_code AS collective_item_code,
  edition.edition_code AS edition_code,
  predecessor.item_code AS predecessor_item_code,
  (SELECT COUNT(*) FROM openbeatz.ob_item_variant AS variant
    WHERE variant.tenant_key = item.tenant_key AND variant.item_row_id = item.row_id)::INTEGER AS variant_count,
  (SELECT COUNT(*) FROM openbeatz_link.ob_item_reference AS reference
    WHERE reference.tenant_key = item.tenant_key AND reference.item_row_id = item.row_id
      AND reference.status = 'active')::INTEGER AS active_reference_count,
  openbeatz_ledger.item_posting_released(item.tenant_key, item.product_posting_group_code, item.vat_product_posting_group_code) AS posting_released
FROM openbeatz.ob_item AS item
JOIN openbeatz_analytics.v_openbeatz_item_category_tree AS tree
  ON tree.tenant_key = item.tenant_key AND tree.item_category_row_id = item.item_category_row_id
JOIN openbeatz_ledger.ob_product_posting_group AS product_group
  ON product_group.tenant_key = item.tenant_key AND product_group.product_posting_group_code = item.product_posting_group_code
LEFT JOIN openbeatz.ob_item AS collective
  ON collective.tenant_key = item.tenant_key AND collective.row_id = item.collective_item_row_id
LEFT JOIN openbeatz.ob_item AS predecessor
  ON predecessor.tenant_key = item.tenant_key AND predecessor.row_id = item.predecessor_item_row_id
LEFT JOIN openbeatz.ob_event AS edition
  ON edition.tenant_key = item.tenant_key AND edition.row_id = item.edition_event_row_id
WHERE item.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_item_variant
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  variant.tenant_key,
  variant.item_row_id,
  item.item_code,
  variant.row_id AS item_variant_row_id,
  variant.variant_code,
  item.item_code || '/' || variant.variant_code AS odoo_default_code,
  variant.description,
  variant.description_en,
  variant.default_location_code,
  variant.festival_day_mask::TEXT AS festival_day_mask,
  variant.status,
  variant.sort_order,
  COALESCE((
    SELECT string_agg(attribute.attribute_code || '=' || attribute.value_code, ',' ORDER BY attribute.attribute_code)
    FROM openbeatz.ob_item_variant_attribute AS attribute
    WHERE attribute.tenant_key = variant.tenant_key AND attribute.item_variant_row_id = variant.row_id
  ), '') AS attribute_combination
FROM openbeatz.ob_item_variant AS variant
JOIN openbeatz.ob_item AS item
  ON item.tenant_key = variant.tenant_key AND item.row_id = variant.item_row_id
WHERE variant.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_item_sales_price
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  price.tenant_key,
  price.row_id AS item_sales_price_row_id,
  item.item_code,
  variant.variant_code,
  event.edition_code,
  price.sales_channel,
  price.issue_type_code,
  price.customer_price_group_code,
  phase.schema_code AS price_schema_code,
  phase.phase_no AS price_phase_no,
  phase.phase_class AS price_phase_class,
  phase.relative_position AS price_phase_relative_position,
  price.price_stage_no,
  price.price_stage_count,
  price.price_stage_label_source,
  price.unit_price_gross_cents,
  price.pos_price_gross_cents,
  price.customer_fee_gross_cents,
  price.currency_key,
  price.sales_start,
  price.sales_end,
  price.valid_from,
  price.valid_until,
  allotment.allotment_code
FROM openbeatz.ob_item_sales_price AS price
JOIN openbeatz.ob_item AS item
  ON item.tenant_key = price.tenant_key AND item.row_id = price.item_row_id
JOIN openbeatz.ob_item_variant AS variant
  ON variant.tenant_key = price.tenant_key AND variant.row_id = price.item_variant_row_id
JOIN openbeatz.ob_event AS event
  ON event.tenant_key = price.tenant_key AND event.row_id = price.event_row_id
LEFT JOIN openbeatz.ob_price_phase AS phase
  ON phase.tenant_key = price.tenant_key AND phase.row_id = price.price_phase_row_id
LEFT JOIN openbeatz.ob_allotment AS allotment
  ON allotment.tenant_key = price.tenant_key AND allotment.row_id = price.allotment_row_id
WHERE price.tenant_key = current_setting('app.tenant_key', true);

-- The review list for the business units: masked labels, role instead of person.
CREATE VIEW openbeatz_analytics.v_openbeatz_item_mapping_review
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  review.tenant_key,
  review.row_id AS review_row_id,
  'AP' || lpad(review.entry_no::TEXT, 6, '0') AS review_no,
  review.source_system_code,
  review.reference_type,
  review.reference_no,
  review.reference_qualifier,
  event.edition_code,
  review.source_label,
  review.observed_metrics,
  review.affected_amount_cents,
  review.affected_credits,
  proposed.item_code AS proposed_item_code,
  review.proposed_variant_code,
  review.proposed_issue_type_code,
  review.proposed_category_code,
  rule.rule_code AS proposed_by_rule_code,
  rule.version AS proposed_by_rule_version,
  review.reason_code,
  review.reason_code IN ('vat_mismatch', 'vat_review', 'bundled_credit', 'privacy_block') AS always_blocking,
  review.status,
  review.assigned_role,
  review.decided_at,
  review.created_at,
  review.updated_at
FROM openbeatz_link.ob_item_mapping_review AS review
LEFT JOIN openbeatz.ob_event AS event
  ON event.tenant_key = review.tenant_key AND event.row_id = review.event_row_id
LEFT JOIN openbeatz.ob_item AS proposed
  ON proposed.tenant_key = review.tenant_key AND proposed.row_id = review.proposed_item_row_id
LEFT JOIN openbeatz_link.ob_item_mapping_rule AS rule
  ON rule.tenant_key = review.tenant_key AND rule.row_id = review.proposed_by_rule_row_id
WHERE review.tenant_key = current_setting('app.tenant_key', true);

CREATE VIEW openbeatz_analytics.v_openbeatz_posting_setup
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  setup.tenant_key,
  'general' AS matrix,
  setup.business_posting_group_code AS row_group_code,
  setup.product_posting_group_code AS column_group_code,
  event.edition_code,
  setup.revenue_position_code,
  setup.odoo_income_account_code,
  setup.odoo_expense_account_code,
  setup.odoo_liability_account_code,
  setup.analytic_plan_code,
  NULL::NUMERIC AS vat_percent,
  NULL::TEXT AS vat_calculation_type,
  NULL::TEXT AS odoo_fiscal_position_xmlid,
  setup.release_status,
  setup.approved_at
FROM openbeatz_ledger.ob_general_posting_setup AS setup
LEFT JOIN openbeatz.ob_event AS event
  ON event.tenant_key = setup.tenant_key AND event.row_id = setup.event_row_id
WHERE setup.tenant_key = current_setting('app.tenant_key', true)
UNION ALL
SELECT
  setup.tenant_key,
  'vat' AS matrix,
  setup.vat_business_posting_group_code,
  setup.vat_product_posting_group_code,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  setup.vat_percent,
  setup.vat_calculation_type,
  setup.odoo_fiscal_position_xmlid,
  setup.release_status,
  setup.approved_at
FROM openbeatz_ledger.ob_vat_posting_setup AS setup
WHERE setup.tenant_key = current_setting('app.tenant_key', true);

-- Same columns as before (0001), extended at the end by the item structure.
CREATE OR REPLACE VIEW openbeatz_analytics.v_openbeatz_item_activity
WITH (security_barrier = true, security_invoker = false)
AS
WITH metrics AS (
  SELECT
    tenant_key,
    item_row_id,
    event_row_id,
    source_system,
    currency_key,
    SUM(movement_count)::BIGINT AS movement_count,
    SUM(item_quantity_delta) AS item_quantity_delta,
    SUM(ticket_delta)::BIGINT AS ticket_delta,
    SUM(source_amount) AS source_amount,
    SUM(normalized_amount_cents)::BIGINT AS normalized_amount_cents,
    MAX(calculated_at) AS calculated_at
  FROM openbeatz_analytics.ob_item_daily_metric
  WHERE tenant_key = current_setting('app.tenant_key', true)
  GROUP BY tenant_key, item_row_id, event_row_id, source_system, currency_key
)
SELECT
  item.tenant_key,
  item.row_id AS item_row_id,
  item.item_no,
  item.display_name AS item_name,
  item.item_kind,
  item.status AS item_status,
  metrics.event_row_id,
  metrics.source_system,
  metrics.currency_key,
  COALESCE(metrics.movement_count, 0) AS movement_count,
  COALESCE(metrics.item_quantity_delta, 0) AS item_quantity_delta,
  COALESCE(metrics.ticket_delta, 0) AS ticket_delta,
  COALESCE(metrics.source_amount, 0) AS source_amount,
  metrics.normalized_amount_cents,
  metrics.calculated_at,
  item.item_code,
  category.category_code AS item_category_code,
  item.product_posting_group_code,
  item.vat_product_posting_group_code,
  item.admission_relevant,
  item.excluded_from_customer_kpi
FROM openbeatz.ob_item AS item
JOIN openbeatz.ob_item_category AS category
  ON category.tenant_key = item.tenant_key AND category.row_id = item.item_category_row_id
LEFT JOIN metrics
  ON metrics.tenant_key = item.tenant_key AND metrics.item_row_id = item.row_id
WHERE item.tenant_key = current_setting('app.tenant_key', true);

-- Same columns as before (0001), extended at the end by the item resolution.
CREATE OR REPLACE VIEW openbeatz_analytics.v_openbeatz_movement_day
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE AS metric_date,
  line.source_system,
  line.source_resource,
  line.customer_row_id,
  line.item_row_id,
  line.event_row_id,
  line.relation_resolution,
  line.currency_key,
  SUM(line.customer_delta)::BIGINT AS customer_delta,
  SUM(line.item_quantity_delta) AS item_quantity_delta,
  SUM(line.ticket_delta)::BIGINT AS ticket_delta,
  SUM(line.validation_delta)::BIGINT AS validation_delta,
  SUM(line.credit_delta) AS credit_delta,
  SUM(COALESCE(line.source_amount, 0)) AS source_amount,
  SUM(line.normalized_amount_cents)::BIGINT AS normalized_amount_cents,
  MAX(line.observed_at) AS observed_at,
  line.item_resolution
FROM openbeatz_ledger.ob_posting_line AS line
WHERE line.tenant_key = current_setting('app.tenant_key', true)
GROUP BY
  line.tenant_key,
  (line.effective_at AT TIME ZONE 'UTC')::DATE,
  line.source_system,
  line.source_resource,
  line.customer_row_id,
  line.item_row_id,
  line.event_row_id,
  line.relation_resolution,
  line.item_resolution,
  line.currency_key;
--> statement-breakpoint

-- Resolves the posting matrix like Business Central: the edition-specific row
-- wins over the default row without edition (e.g. FREIKONTINGENT × EINTRITT ×
-- OB26 → its revenue position). Only rows released by accounting count: a
-- draft edition row never replaces the released default (plan §3.4 rule 7).
-- Returns no row when nothing released is set up.
CREATE OR REPLACE FUNCTION openbeatz_ledger.resolve_general_posting_setup(
  p_tenant TEXT,
  p_business_group TEXT,
  p_product_group TEXT,
  p_event UUID
)
RETURNS SETOF openbeatz_ledger.ob_general_posting_setup
LANGUAGE sql
STABLE
AS $$
  SELECT setup.*
  FROM openbeatz_ledger.ob_general_posting_setup AS setup
  WHERE setup.tenant_key = p_tenant
    AND setup.business_posting_group_code = p_business_group
    AND setup.product_posting_group_code = p_product_group
    AND (setup.event_row_id = p_event OR setup.event_row_id IS NULL)
    AND setup.release_status = 'freigegeben'
  ORDER BY setup.event_row_id IS NULL
  LIMIT 1;
$$;

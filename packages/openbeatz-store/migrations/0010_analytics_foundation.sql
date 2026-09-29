CREATE TABLE "openbeatz"."ob_amount_type" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"amount_type_code" text NOT NULL,
	"source_system" text NOT NULL,
	"unit" text NOT NULL,
	"revenue_relevance" text NOT NULL,
	"sign_rule" text NOT NULL,
	"category_code" text,
	"future_posting_kind" text,
	"description" text NOT NULL,
	CONSTRAINT "ob_amount_type_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_amount_type_tenant_code_unique" UNIQUE("tenant_key","amount_type_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_calc_partition_current" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"object_no" integer NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ob_calc_partition_current_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_calc_partition_current_tenant_partition_unique" UNIQUE("tenant_key","object_no","calc_version_code","edition_event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_sync"."ob_calc_run" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"job_code" text NOT NULL,
	"fence_scope" text NOT NULL,
	"fence" bigint DEFAULT 0 NOT NULL,
	"input_source_runs" text[] DEFAULT '{}' NOT NULL,
	"input_import_run_row_ids" uuid[] DEFAULT '{}' NOT NULL,
	"input_calc_run_row_ids" uuid[] DEFAULT '{}' NOT NULL,
	"identity_generation" integer,
	"as_of" timestamp with time zone NOT NULL,
	"calc_version_code" text,
	"input_fingerprint" text,
	"job_version" text NOT NULL,
	"error_code" text,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_calc_run_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_calc_run_tenant_scope_fence_unique" UNIQUE("tenant_key","fence_scope","fence")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_sync"."ob_calc_run_partition" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"object_no" integer NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_watermark" timestamp with time zone,
	"source_row_count" bigint,
	"row_count" bigint DEFAULT 0 NOT NULL,
	"content_hash" text,
	"gate_status" text DEFAULT 'pending' NOT NULL,
	"outcome" text DEFAULT 'built' NOT NULL,
	CONSTRAINT "ob_calc_run_partition_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_calc_run_partition_tenant_run_object_edition_unique" UNIQUE("tenant_key","calc_run_row_id","object_no","edition_event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_dim_date" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calendar_date" date NOT NULL,
	"iso_year" smallint NOT NULL,
	"iso_week" smallint NOT NULL,
	"weekday_no" smallint NOT NULL,
	"weekday_caption" text NOT NULL,
	"month_no" smallint NOT NULL,
	"quarter_no" smallint NOT NULL,
	"is_weekend" boolean NOT NULL,
	"is_public_holiday_by" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ob_dim_date_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_dim_date_tenant_date_unique" UNIQUE("tenant_key","calendar_date")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_dim_hour" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"hour_no" smallint NOT NULL,
	"daypart_code" text NOT NULL,
	"business_hour_no" smallint NOT NULL,
	CONSTRAINT "ob_dim_hour_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_dim_hour_tenant_hour_unique" UNIQUE("tenant_key","hour_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_edition_data_coverage" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"edition_seq" smallint NOT NULL,
	"event_kind" text NOT NULL,
	"ticketpay_loaded" boolean DEFAULT false NOT NULL,
	"get_project_row_id" uuid,
	"payments_observed_from" date,
	"payment_coverage_pct" numeric(5, 2),
	"has_ticket_lineage" boolean DEFAULT false NOT NULL,
	"has_ticket_fee" boolean DEFAULT false NOT NULL,
	"has_original_price" boolean DEFAULT false NOT NULL,
	"has_payment_method_code" boolean DEFAULT false NOT NULL,
	"checkin_source" text DEFAULT 'none' NOT NULL,
	"checkin_timestamp_source" text DEFAULT 'none' NOT NULL,
	"has_get_cashless" boolean DEFAULT false NOT NULL,
	"credit_normalization_verified" boolean DEFAULT false NOT NULL,
	"payout_open" boolean DEFAULT false NOT NULL,
	"carryover_2020_ticket_count" integer DEFAULT 0 NOT NULL,
	"camping_bundled_in_admission" boolean DEFAULT false NOT NULL,
	"parking_channel" text,
	"presale_start_date" date,
	"real_presale_start_date" date,
	"left_censored" boolean DEFAULT false NOT NULL,
	"edition_closed" boolean DEFAULT false NOT NULL,
	"reference_event_row_ids" uuid[] DEFAULT '{}' NOT NULL,
	"identity_run_row_id" uuid,
	"holder_observation_share_pct" numeric(5, 2),
	"personalized_status_share_pct" numeric(5, 2),
	"bridge_share_pct" numeric(5, 2),
	"cashless_attributed_share_pct" numeric(5, 2),
	CONSTRAINT "ob_edition_data_coverage_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_edition_data_coverage_tenant_run_edition_unique" UNIQUE("tenant_key","calc_run_row_id","edition_event_row_id")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_admission" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"admission_record_row_id" uuid NOT NULL,
	"bridged_get_ticket_record_row_id" uuid,
	"admission_origin" text NOT NULL,
	"is_admission_category" boolean DEFAULT false NOT NULL,
	"is_valid" boolean DEFAULT false NOT NULL,
	"get_cancelled" boolean DEFAULT false NOT NULL,
	"status_conflict" boolean DEFAULT false NOT NULL,
	"primary_chip_session_record_row_id" uuid,
	"primary_assignment_record_row_id" uuid,
	"secondary_assignment_count" integer DEFAULT 0 NOT NULL,
	"checked_in_tp" boolean DEFAULT false NOT NULL,
	"checked_in_get" boolean,
	"first_checkin_at" timestamp with time zone,
	"last_checkin_at" timestamp with time zone,
	"checkin_day_count" smallint DEFAULT 0 NOT NULL,
	"visit_status" text NOT NULL,
	"visit_source" text,
	"holder_role_eligible" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ob_fact_admission_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_admission_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_checkin_event" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"checkin_kind" text NOT NULL,
	"admission_record_row_id" uuid NOT NULL,
	"is_admission_category" boolean DEFAULT false NOT NULL,
	"chip_session_record_row_id" uuid,
	"checkin_at" timestamp with time zone,
	"business_date" date,
	"festival_day_no" smallint,
	CONSTRAINT "ob_fact_checkin_event_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_checkin_event_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_chip_session" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"chip_session_record_row_id" uuid NOT NULL,
	"primary_assignment_record_row_id" uuid,
	"primary_admission_record_row_id" uuid,
	"session_class" text NOT NULL,
	"first_transaction_at" timestamp with time zone,
	"last_transaction_at" timestamp with time zone,
	"active_business_days" smallint DEFAULT 0 NOT NULL,
	"pos_transaction_count" integer DEFAULT 0 NOT NULL,
	"spend_credits_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"spend_credits_gift" numeric(14, 2) DEFAULT '0' NOT NULL,
	"spend_real_cents" bigint,
	"deposit_net_credits" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tip_credits" numeric(14, 2) DEFAULT '0' NOT NULL,
	"topup_pos_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"preload_online_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"preload_ticket_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"gift_received" numeric(14, 2) DEFAULT '0' NOT NULL,
	"payout_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"open_real_credits" numeric(14, 2) DEFAULT '0' NOT NULL,
	"open_gift_credits" numeric(14, 2) DEFAULT '0' NOT NULL,
	"restore_count" smallint DEFAULT 0 NOT NULL,
	"restored_from_session_record_row_id" uuid,
	CONSTRAINT "ob_fact_chip_session_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_chip_session_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_credit_movement" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"movement_kind" text NOT NULL,
	"real_credit_delta" numeric(14, 2) DEFAULT '0' NOT NULL,
	"gift_credit_delta" numeric(14, 2) DEFAULT '0' NOT NULL,
	"money_cents" bigint,
	"payment_method_code" text,
	"chip_session_record_row_id" uuid,
	"transaction_at" timestamp with time zone,
	"business_date" date,
	CONSTRAINT "ob_fact_credit_movement_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_credit_movement_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_fee_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"order_record_row_id" uuid,
	"fee_type" text NOT NULL,
	"fee_item_row_id" uuid,
	"direction" text,
	"category_code" text,
	"source_amount_cents" bigint NOT NULL,
	"openbeatz_amount_cents" bigint,
	"direction_status" text,
	"is_percentage" boolean DEFAULT false NOT NULL,
	"calendar_date" date,
	CONSTRAINT "ob_fact_fee_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_fee_line_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_payment" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"source_system" text NOT NULL,
	"payment_kind" text NOT NULL,
	"payment_method_code" text,
	"country_code" text,
	"amount_cents" bigint NOT NULL,
	"order_record_row_id" uuid,
	"transaction_record_row_id" uuid,
	"calendar_date" date,
	"business_date" date,
	CONSTRAINT "ob_fact_payment_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_payment_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_pos_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"transaction_record_row_id" uuid NOT NULL,
	"chip_session_record_row_id" uuid,
	"location_operator_row_id" uuid,
	"location_site_row_id" uuid,
	"transaction_type" text,
	"line_kind" text NOT NULL,
	"amount_type_code" text NOT NULL,
	"item_row_id" uuid,
	"item_variant_row_id" uuid,
	"item_category_row_id" uuid NOT NULL,
	"category_resolution" text NOT NULL,
	"source_accounting_category_row_id" uuid,
	"revenue_class" text,
	"is_revenue" boolean DEFAULT false NOT NULL,
	"quantity" numeric(14, 3) DEFAULT '0' NOT NULL,
	"credits_real" numeric(14, 2) DEFAULT '0' NOT NULL,
	"credits_gift" numeric(14, 2) DEFAULT '0' NOT NULL,
	"real_amount_cents" bigint,
	"direct_money_cents" bigint,
	"transaction_at" timestamp with time zone,
	"calendar_date" date,
	"business_date" date,
	"business_hour_no" smallint,
	"festival_day_no" smallint,
	CONSTRAINT "ob_fact_pos_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_pos_line_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_sales_order" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"order_record_row_id" uuid NOT NULL,
	"attributed_order_record_row_id" uuid NOT NULL,
	"parent_order_class" text,
	"order_class" text NOT NULL,
	"channel_code" text,
	"sale_kind_code" text,
	"is_main_order" boolean DEFAULT false NOT NULL,
	"is_guest_list" boolean DEFAULT false NOT NULL,
	"is_variance" boolean DEFAULT false NOT NULL,
	"order_amount_cents" bigint,
	"resale_volume_cents" bigint DEFAULT 0 NOT NULL,
	"repersonalization_fee_cents" bigint DEFAULT 0 NOT NULL,
	"sold_ticket_count" integer DEFAULT 0 NOT NULL,
	"sold_admission_count" integer DEFAULT 0 NOT NULL,
	"ticket_revenue_cents" bigint DEFAULT 0 NOT NULL,
	"customer_fee_cents" bigint,
	"payment_method_code" text,
	"has_payment_transaction" boolean DEFAULT false NOT NULL,
	"has_promo_code" boolean DEFAULT false NOT NULL,
	"campaign_row_id" uuid,
	"language_code" text,
	"order_created_at" timestamp with time zone,
	"calendar_date" date,
	"days_before_start" integer,
	"days_after_presale_start" integer,
	CONSTRAINT "ob_fact_sales_order_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_sales_order_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_fact_ticket_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"calc_version_code" text NOT NULL,
	"edition_event_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_observation_row_id" uuid,
	"leg_no" smallint DEFAULT 0 NOT NULL,
	"is_excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"occurred_at_quality" text DEFAULT 'exact' NOT NULL,
	"row_hash" text NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"ticket_record_row_id" uuid NOT NULL,
	"order_record_row_id" uuid,
	"attributed_order_record_row_id" uuid,
	"parent_ticket_record_row_id" uuid,
	"get_ticket_record_row_id" uuid,
	"item_row_id" uuid,
	"item_variant_row_id" uuid,
	"item_category_row_id" uuid,
	"is_admission" boolean DEFAULT false NOT NULL,
	"issue_type_code" text,
	"price_phase_row_id" uuid,
	"price_tier_no" smallint,
	"price_tier_denominator" smallint,
	"price_tier_relative" numeric(4, 3),
	"channel_code" text,
	"ticket_channel_code" text,
	"payment_method_code" text,
	"sale_kind_code" text,
	"order_status" text,
	"ticket_status" text,
	"is_sold" boolean DEFAULT false NOT NULL,
	"was_sold_origin" boolean DEFAULT false NOT NULL,
	"is_valid_ticket" boolean DEFAULT false NOT NULL,
	"is_valid_admission" boolean DEFAULT false NOT NULL,
	"is_invitation" boolean DEFAULT false NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	"is_withdrawn" boolean DEFAULT false NOT NULL,
	"ticket_cancel_kind" text,
	"order_cancelled" boolean DEFAULT false NOT NULL,
	"transfer_out_kind" text,
	"transfer_in_kind" text,
	"is_carryover_2020" boolean DEFAULT false NOT NULL,
	"holder_role_eligible" boolean DEFAULT false NOT NULL,
	"status_conflict_get" boolean DEFAULT false NOT NULL,
	"ticket_revenue_cents" bigint DEFAULT 0 NOT NULL,
	"origin_revenue_cents" bigint DEFAULT 0 NOT NULL,
	"origin_customer_fee_cents" bigint,
	"origin_discount_cents" bigint,
	"list_price_cents" bigint,
	"original_price_cents" bigint,
	"discount_cents" bigint,
	"customer_fee_cents" bigint,
	"ticket_created_at" timestamp with time zone,
	"status_changed_at" timestamp with time zone,
	"calendar_date" date,
	"days_before_start" integer,
	"days_after_presale_start" integer,
	CONSTRAINT "ob_fact_ticket_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_fact_ticket_line_tenant_run_source_leg_unique" UNIQUE("tenant_key","calc_run_row_id","source_record_row_id","leg_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_kpi_calc_version" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_version_code" text NOT NULL,
	"description" text,
	"recency_basis" text DEFAULT 'last_paid_order' NOT NULL,
	"recency_thresholds" integer[] NOT NULL,
	"frequency_basis" text DEFAULT 'editions_purchased' NOT NULL,
	"frequency_thresholds" integer[] NOT NULL,
	"monetary_basis" text DEFAULT 'ticket_net' NOT NULL,
	"monetary_window_editions" smallint DEFAULT 3 NOT NULL,
	"monetary_thresholds_cents" bigint[] NOT NULL,
	"early_bird_days_after_presale_start" integer DEFAULT 30 NOT NULL,
	"group_min_tickets" integer DEFAULT 4 NOT NULL,
	"age_band_scheme" text DEFAULT 'standard' NOT NULL,
	"sold_ticket_rule" text DEFAULT 'price_gt_0' NOT NULL,
	"claimed_counts_as_sold" boolean DEFAULT true NOT NULL,
	"include_vouchered" boolean DEFAULT false NOT NULL,
	"resale_volume_policy" text DEFAULT 'separate' NOT NULL,
	"carryover_2020_policy" text DEFAULT 'invitation' NOT NULL,
	"customer_fee_basis" text DEFAULT 'ticket_fee' NOT NULL,
	"admission_category_codes" text[] DEFAULT '{}' NOT NULL,
	"admission_category_paths" text[] DEFAULT '{}' NOT NULL,
	"visit_sources" text[] DEFAULT '{tp_flag,get_validation,get_access_check,get_assignment_scan,get_chip_transaction}' NOT NULL,
	"addon_attribution" text DEFAULT 'parent_order' NOT NULL,
	"credit_cent_factor" integer DEFAULT 100 NOT NULL,
	"gift_credit_policy" text DEFAULT 'separate' NOT NULL,
	"deposit_memo_policy" text DEFAULT 'exclude' NOT NULL,
	"active_definition" text DEFAULT 'buyer_or_participant' NOT NULL,
	"early_bird_max_price_tier_relative" numeric(4, 3) DEFAULT '0.5' NOT NULL,
	"min_cell_size" integer DEFAULT 5 NOT NULL,
	"min_pattern_size" integer DEFAULT 10 NOT NULL,
	"clv_horizon_editions" smallint DEFAULT 3 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"approval_evidence" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "ob_kpi_calc_version_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_kpi_calc_version_tenant_code_unique" UNIQUE("tenant_key","calc_version_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_kpi_calc_version_rfm_map" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_version_code" text NOT NULL,
	"line_no" smallint NOT NULL,
	"rfm_pattern" text NOT NULL,
	"segment_code" text NOT NULL,
	CONSTRAINT "ob_kpi_calc_version_rfm_map_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_kpi_calc_version_rfm_map_tenant_version_line_unique" UNIQUE("tenant_key","calc_version_code","line_no")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_kpi_definition" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"kpi_code" text NOT NULL,
	"calc_version_code" text NOT NULL,
	"caption" text NOT NULL,
	"grain" text NOT NULL,
	"unit" text NOT NULL,
	"additive" text NOT NULL,
	"source_view" text,
	"definition_reference" text,
	"requires" text[] DEFAULT '{}' NOT NULL,
	"purpose_code" text,
	"coverage_signal" text,
	"status" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "ob_kpi_definition_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_kpi_definition_tenant_code_version_unique" UNIQUE("tenant_key","kpi_code","calc_version_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_quality_check" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"check_code" text NOT NULL,
	"check_class" text NOT NULL,
	"scope" text NOT NULL,
	"severity" text NOT NULL,
	"description" text NOT NULL,
	"tolerance_abs" numeric(20, 4),
	"tolerance_pct" numeric(8, 4),
	"expected_reference" text,
	"check_function" text,
	"applies_to_job" text,
	"status" text DEFAULT 'planned' NOT NULL,
	CONSTRAINT "ob_quality_check_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_quality_check_tenant_code_unique" UNIQUE("tenant_key","check_code")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_quality_check_result" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"calc_run_row_id" uuid NOT NULL,
	"check_code" text NOT NULL,
	"edition_event_row_id" uuid,
	"dimension_key" text DEFAULT '' NOT NULL,
	"left_value" numeric(24, 4),
	"right_value" numeric(24, 4),
	"difference" numeric(24, 4),
	"unit" text,
	"result" text NOT NULL,
	"reason_code" text,
	"checked_row_count" bigint,
	"failed_row_count" bigint,
	"checked_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_quality_check_result_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_quality_check_result_tenant_run_check_key_unique" UNIQUE NULLS NOT DISTINCT("tenant_key","calc_run_row_id","check_code","edition_event_row_id","dimension_key")
);
--> statement-breakpoint
CREATE TABLE "openbeatz_analytics"."ob_source_control_total" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"import_run_row_id" uuid NOT NULL,
	"source_system" text NOT NULL,
	"source_resource" text NOT NULL,
	"source_event_key" text DEFAULT '' NOT NULL,
	"measure_code" text NOT NULL,
	"value" numeric(24, 4) NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "ob_source_control_total_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "ob_source_control_total_tenant_run_measure_unique" UNIQUE("tenant_key","import_run_row_id","source_system","source_resource","source_event_key","measure_code")
);
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "business_day_cutoff" interval DEFAULT '05:00:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "finance_close_status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD COLUMN "finance_closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_calc_partition_current" ADD CONSTRAINT "ob_calc_partition_current_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_calc_partition_current" ADD CONSTRAINT "ob_calc_partition_current_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_calc_partition_current" ADD CONSTRAINT "ob_calc_partition_current_event_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run" ADD CONSTRAINT "ob_calc_run_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run_partition" ADD CONSTRAINT "ob_calc_run_partition_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run_partition" ADD CONSTRAINT "ob_calc_run_partition_event_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_edition_data_coverage" ADD CONSTRAINT "ob_edition_data_coverage_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_edition_data_coverage" ADD CONSTRAINT "ob_edition_data_coverage_event_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_fee_item_tenant_fk" FOREIGN KEY ("tenant_key","fee_item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_amount_type_tenant_fk" FOREIGN KEY ("tenant_key","amount_type_code") REFERENCES "openbeatz"."ob_amount_type"("tenant_key","amount_type_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_item_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_item_category_tenant_fk" FOREIGN KEY ("tenant_key","item_category_row_id") REFERENCES "openbeatz"."ob_item_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_edition_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "openbeatz_link"."ob_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_source_observation_tenant_fk" FOREIGN KEY ("tenant_key","source_observation_row_id") REFERENCES "openbeatz_link"."ob_source_observation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_item_tenant_fk" FOREIGN KEY ("tenant_key","item_row_id") REFERENCES "openbeatz"."ob_item"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_item_variant_tenant_fk" FOREIGN KEY ("tenant_key","item_variant_row_id") REFERENCES "openbeatz"."ob_item_variant"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_item_category_tenant_fk" FOREIGN KEY ("tenant_key","item_category_row_id") REFERENCES "openbeatz"."ob_item_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_price_phase_tenant_fk" FOREIGN KEY ("tenant_key","price_phase_row_id") REFERENCES "openbeatz"."ob_price_phase"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version_rfm_map" ADD CONSTRAINT "ob_kpi_calc_version_rfm_map_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_definition" ADD CONSTRAINT "ob_kpi_definition_version_tenant_fk" FOREIGN KEY ("tenant_key","calc_version_code") REFERENCES "openbeatz_analytics"."ob_kpi_calc_version"("tenant_key","calc_version_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check_result" ADD CONSTRAINT "ob_quality_check_result_run_tenant_fk" FOREIGN KEY ("tenant_key","calc_run_row_id") REFERENCES "openbeatz_sync"."ob_calc_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check_result" ADD CONSTRAINT "ob_quality_check_result_check_tenant_fk" FOREIGN KEY ("tenant_key","check_code") REFERENCES "openbeatz_analytics"."ob_quality_check"("tenant_key","check_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check_result" ADD CONSTRAINT "ob_quality_check_result_event_tenant_fk" FOREIGN KEY ("tenant_key","edition_event_row_id") REFERENCES "openbeatz"."ob_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_source_control_total" ADD CONSTRAINT "ob_source_control_total_import_run_tenant_fk" FOREIGN KEY ("tenant_key","import_run_row_id") REFERENCES "openbeatz_sync"."ob_import_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ob_calc_partition_current_tenant_run_idx" ON "openbeatz_analytics"."ob_calc_partition_current" USING btree ("tenant_key","calc_run_row_id");--> statement-breakpoint
CREATE INDEX "ob_calc_run_tenant_job_started_idx" ON "openbeatz_sync"."ob_calc_run" USING btree ("tenant_key","job_code","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ob_fact_admission_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_admission" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_admission_tenant_admission_idx" ON "openbeatz_analytics"."ob_fact_admission" USING btree ("tenant_key","admission_record_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_checkin_event_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_checkin_event" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_chip_session_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_chip_session" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_chip_session_tenant_session_idx" ON "openbeatz_analytics"."ob_fact_chip_session" USING btree ("tenant_key","chip_session_record_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_credit_movement_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_credit_movement" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_fee_line_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_fee_line" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_payment_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_payment" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_pos_line_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_pos_line" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_pos_line_tenant_transaction_idx" ON "openbeatz_analytics"."ob_fact_pos_line" USING btree ("tenant_key","transaction_record_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_sales_order_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_sales_order" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_sales_order_tenant_order_idx" ON "openbeatz_analytics"."ob_fact_sales_order" USING btree ("tenant_key","order_record_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_ticket_line_tenant_run_edition_idx" ON "openbeatz_analytics"."ob_fact_ticket_line" USING btree ("tenant_key","calc_run_row_id","edition_event_row_id");--> statement-breakpoint
CREATE INDEX "ob_fact_ticket_line_tenant_ticket_idx" ON "openbeatz_analytics"."ob_fact_ticket_line" USING btree ("tenant_key","ticket_record_row_id");--> statement-breakpoint
-- ---------------------------------------------------------------------------
-- Migration 0010 (handwritten part): analytics foundation.
-- Business day cutoff, publication gate and version lock as database rules.
-- Spec: docs/openbeatz-analytics-lifecycle-spec.md (3.3 to 3.6, 4.14, 4.15, 6.1, 8.1).
-- ---------------------------------------------------------------------------

-- Value checks for every enumerated text column (generated from the TypeScript value lists).
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_recency_basis_check" CHECK ("recency_basis" IN ('last_paid_order', 'last_attended_edition'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_frequency_basis_check" CHECK ("frequency_basis" IN ('editions_purchased', 'editions_attended', 'orders'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_monetary_basis_check" CHECK ("monetary_basis" IN ('ticket_net', 'ticket_net_plus_cashless'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_sold_ticket_rule_check" CHECK ("sold_ticket_rule" IN ('price_gt_0', 'no_parent'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_resale_volume_policy_check" CHECK ("resale_volume_policy" IN ('separate', 'exclude'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_carryover_2020_policy_check" CHECK ("carryover_2020_policy" IN ('invitation', 'exchange_sale', 'exclude_from_kpi'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_customer_fee_basis_check" CHECK ("customer_fee_basis" IN ('ticket_fee', 'ticket_fee_plus_fee_types'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_addon_attribution_check" CHECK ("addon_attribution" IN ('parent_order', 'own_order'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_deposit_memo_policy_check" CHECK ("deposit_memo_policy" IN ('exclude', 'count_quantity'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_active_definition_check" CHECK ("active_definition" IN ('buyer_or_participant', 'buyer_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_status_check" CHECK ("status" IN ('draft', 'approved', 'retired'));
--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run" ADD CONSTRAINT "ob_calc_run_job_code_check" CHECK ("job_code" IN ('analytics_prepare', 'stage_extract', 'dim_refresh', 'fact_ticketpay', 'fact_get', 'fact_admission', 'agg_build', 'reconciliation', 'quality_gate', 'publish', 'customer_map', 'lifecycle_project', 'customer_event_stats', 'customer_lifecycle', 'cohort_stats', 'customer_kpi', 'publish_customer', 'segment_eval', 'segment_export', 'report_publish', 'privacy_execute', 'retention_purge', 'purge_calc_run'));
--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run" ADD CONSTRAINT "ob_calc_run_status_check" CHECK ("status" IN ('running', 'gates_failed', 'published', 'unchanged', 'failed', 'superseded'));
--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run_partition" ADD CONSTRAINT "ob_calc_run_partition_gate_status_check" CHECK ("gate_status" IN ('pending', 'passed', 'failed'));
--> statement-breakpoint
ALTER TABLE "openbeatz_sync"."ob_calc_run_partition" ADD CONSTRAINT "ob_calc_run_partition_outcome_check" CHECK ("outcome" IN ('built', 'unchanged', 'skipped'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_dim_hour" ADD CONSTRAINT "ob_dim_hour_daypart_code_check" CHECK ("daypart_code" IN ('NIGHT', 'MORNING', 'MIDDAY', 'AFTERNOON', 'EVENING', 'LATE'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_edition_data_coverage" ADD CONSTRAINT "ob_edition_data_coverage_event_kind_check" CHECK ("event_kind" IN ('festival_edition', 'test', 'side_event', 'other'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_edition_data_coverage" ADD CONSTRAINT "ob_edition_data_coverage_checkin_source_check" CHECK ("checkin_source" IN ('tp_flag', 'get', 'both', 'none'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_edition_data_coverage" ADD CONSTRAINT "ob_edition_data_coverage_checkin_timestamp_source_check" CHECK ("checkin_timestamp_source" IN ('none', 'get'));
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_amount_type" ADD CONSTRAINT "ob_amount_type_source_system_check" CHECK ("source_system" IN ('get', 'ticketpay', 'sso'));
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_amount_type" ADD CONSTRAINT "ob_amount_type_unit_check" CHECK ("unit" IN ('EUR_CENT', 'CREDIT_REAL', 'CREDIT_GIFT'));
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_amount_type" ADD CONSTRAINT "ob_amount_type_revenue_relevance_check" CHECK ("revenue_relevance" IN ('revenue', 'revenue_reduction', 'revenue_ancillary', 'liability', 'passthrough', 'deposit', 'tip', 'memo', 'expense'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_definition" ADD CONSTRAINT "ob_kpi_definition_grain_check" CHECK ("grain" IN ('edition', 'edition_day', 'customer', 'customer_edition', 'cohort'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_definition" ADD CONSTRAINT "ob_kpi_definition_additive_check" CHECK ("additive" IN ('full', 'over_dimensions_only', 'none'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_definition" ADD CONSTRAINT "ob_kpi_definition_status_check" CHECK ("status" IN ('active', 'planned', 'retired'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check" ADD CONSTRAINT "ob_quality_check_check_class_check" CHECK ("check_class" IN ('reconciliation', 'quality_gate', 'privacy_gate'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check" ADD CONSTRAINT "ob_quality_check_scope_check" CHECK ("scope" IN ('edition', 'all'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check" ADD CONSTRAINT "ob_quality_check_severity_check" CHECK ("severity" IN ('blocking', 'warning'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check" ADD CONSTRAINT "ob_quality_check_applies_to_job_check" CHECK ("applies_to_job" IS NULL OR "applies_to_job" IN ('analytics_prepare', 'stage_extract', 'dim_refresh', 'fact_ticketpay', 'fact_get', 'fact_admission', 'agg_build', 'reconciliation', 'quality_gate', 'publish', 'customer_map', 'lifecycle_project', 'customer_event_stats', 'customer_lifecycle', 'cohort_stats', 'customer_kpi', 'publish_customer', 'segment_eval', 'segment_export', 'report_publish', 'privacy_execute', 'retention_purge', 'purge_calc_run'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check" ADD CONSTRAINT "ob_quality_check_status_check" CHECK ("status" IN ('active', 'planned', 'retired'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_quality_check_result" ADD CONSTRAINT "ob_quality_check_result_result_check" CHECK ("result" IN ('pass', 'warn', 'fail', 'not_measurable'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_source_control_total" ADD CONSTRAINT "ob_source_control_total_source_system_check" CHECK ("source_system" IN ('get', 'ticketpay', 'sso'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_source_control_total" ADD CONSTRAINT "ob_source_control_total_source_resource_check" CHECK ("source_resource" IN ('get:projects', 'get:sites', 'get:areas', 'get:companies', 'get:units', 'get:fields', 'get:product_lists', 'get:products', 'get:product_variants', 'get:accounting_categories', 'get:tickets', 'get:transactions', 'get:transaction_items', 'get:tax_rates', 'get:tag_assignments', 'get:tag_blacklists', 'get:tag_changes', 'get:tag_change_items', 'get:ticket_changes', 'get:ticket_change_items', 'get:ticket_change_applies', 'get:work_time_stamps', 'get:work_times', 'get:ticket_validations', 'get:tag_states', 'get:tag_overviews', 'get:position_keys', 'get:ticket_types', 'ticketpay:shops', 'ticketpay:events', 'ticketpay:products', 'ticketpay:campaigns', 'ticketpay:shop_orders', 'ticketpay:transactions', 'ticketpay:tickets', 'ticketpay:sold_articles', 'ticketpay:cancellations', 'ticketpay:shop_visitors', 'ticketpay:employees', 'ticketpay:vouchers', 'ticketpay:paid_donations', 'ticketpay:fees', 'sso:users'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_source_control_total" ADD CONSTRAINT "ob_source_control_total_measure_code_check" CHECK ("measure_code" IN ('row_count', 'sum_amount_cents', 'sum_real_credits', 'sum_gift_credits', 'sum_money'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_source_system_check" CHECK ("source_system" IN ('get', 'ticketpay', 'sso'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_payment_kind_check" CHECK ("payment_kind" IN ('payment', 'refund', 'derived_payment', 'get_topup_money', 'get_direct_payment', 'get_payout'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_line_kind_check" CHECK ("line_kind" IN ('sale', 'return', 'memo'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_category_resolution_check" CHECK ("category_resolution" IN ('item', 'source_category', 'unresolved'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_movement_kind_check" CHECK ("movement_kind" IN ('topup_pos', 'preload_online', 'preload_ticket', 'gift_at_entry', 'api_correction', 'money_transfer', 'restore_out', 'restore_in', 'payout_online'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_checkin_kind_check" CHECK ("checkin_kind" IN ('tp_flag', 'get_validation', 'get_access_check', 'get_assignment_scan'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_admission_origin_check" CHECK ("admission_origin" IN ('ticketpay', 'get_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_visit_status_check" CHECK ("visit_status" IN ('visited', 'not_visited', 'not_determinable'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_session_class_check" CHECK ("session_class" IN ('purchase_order', 'invitation', 'resale_other', 'get_own_ticket', 'no_ticket', 'no_assignment'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_sales_order" ADD CONSTRAINT "ob_fact_sales_order_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_ticket_line" ADD CONSTRAINT "ob_fact_ticket_line_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_fee_line" ADD CONSTRAINT "ob_fact_fee_line_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_payment" ADD CONSTRAINT "ob_fact_payment_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_pos_line" ADD CONSTRAINT "ob_fact_pos_line_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_credit_movement" ADD CONSTRAINT "ob_fact_credit_movement_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_checkin_event" ADD CONSTRAINT "ob_fact_checkin_event_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_admission" ADD CONSTRAINT "ob_fact_admission_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_exclusion_reason_check" CHECK ("exclusion_reason" IS NULL OR "exclusion_reason" IN ('test_event', 'test_item', 'reference_event_only', 'accreditation', 'crew_no_ticket', 'carryover_2020'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_fact_chip_session" ADD CONSTRAINT "ob_fact_chip_session_occurred_at_quality_check" CHECK ("occurred_at_quality" IN ('exact', 'derived_from_successor', 'last_update_proxy', 'edition_only'));
--> statement-breakpoint
ALTER TABLE "openbeatz_analytics"."ob_kpi_calc_version" ADD CONSTRAINT "ob_kpi_calc_version_gift_credit_policy_check" CHECK ("gift_credit_policy" = 'separate');
--> statement-breakpoint
ALTER TABLE "openbeatz"."ob_event" ADD CONSTRAINT "ob_event_finance_close_status_check" CHECK ("finance_close_status" IN ('open', 'festival_done', 'payout_running', 'closed'));

--> statement-breakpoint
-- Rule checks: thresholds, ranges, hashes and lifecycle columns.
ALTER TABLE openbeatz.ob_event
  ADD CONSTRAINT ob_event_business_day_cutoff_check
  CHECK (business_day_cutoff >= interval '00:00:00' AND business_day_cutoff < interval '12:00:00');

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_kpi_calc_version
  ADD CONSTRAINT ob_kpi_calc_version_code_check
  CHECK (calc_version_code ~ '^[A-Z0-9][A-Z0-9._-]{0,19}$'),
  ADD CONSTRAINT ob_kpi_calc_version_recency_thresholds_check
  CHECK (
    cardinality(recency_thresholds) = 4
    AND array_position(recency_thresholds, NULL::integer) IS NULL
    AND recency_thresholds[1] < recency_thresholds[2]
    AND recency_thresholds[2] < recency_thresholds[3]
    AND recency_thresholds[3] < recency_thresholds[4]
  ),
  ADD CONSTRAINT ob_kpi_calc_version_frequency_thresholds_check
  CHECK (
    cardinality(frequency_thresholds) = 4
    AND array_position(frequency_thresholds, NULL::integer) IS NULL
    AND frequency_thresholds[1] > frequency_thresholds[2]
    AND frequency_thresholds[2] > frequency_thresholds[3]
    AND frequency_thresholds[3] > frequency_thresholds[4]
  ),
  ADD CONSTRAINT ob_kpi_calc_version_monetary_thresholds_check
  CHECK (
    cardinality(monetary_thresholds_cents) = 4
    AND array_position(monetary_thresholds_cents, NULL::bigint) IS NULL
    AND monetary_thresholds_cents[1] > monetary_thresholds_cents[2]
    AND monetary_thresholds_cents[2] > monetary_thresholds_cents[3]
    AND monetary_thresholds_cents[3] > monetary_thresholds_cents[4]
  ),
  ADD CONSTRAINT ob_kpi_calc_version_visit_sources_check
  CHECK (
    cardinality(visit_sources) >= 1
    AND array_position(visit_sources, NULL::text) IS NULL
    AND visit_sources <@ ARRAY['tp_flag', 'get_validation', 'get_access_check', 'get_assignment_scan', 'get_chip_transaction']::text[]
  ),
  ADD CONSTRAINT ob_kpi_calc_version_ranges_check
  CHECK (
    credit_cent_factor BETWEEN 1 AND 1000000
    AND min_cell_size BETWEEN 1 AND 1000
    AND min_pattern_size >= min_cell_size
    AND monetary_window_editions BETWEEN 1 AND 20
    AND clv_horizon_editions BETWEEN 1 AND 20
    AND early_bird_max_price_tier_relative BETWEEN 0 AND 1
    AND early_bird_days_after_presale_start >= 0
    AND group_min_tickets >= 2
  ),
  ADD CONSTRAINT ob_kpi_calc_version_approval_check
  CHECK (
    status <> 'approved'
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approval_evidence IS NOT NULL)
  ),
  ADD CONSTRAINT ob_kpi_calc_version_default_approved_check
  CHECK (NOT is_default OR status = 'approved');

--> statement-breakpoint
CREATE UNIQUE INDEX ob_kpi_calc_version_default_unique
  ON openbeatz_analytics.ob_kpi_calc_version (tenant_key)
  WHERE is_default;

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_kpi_calc_version_rfm_map
  ADD CONSTRAINT ob_kpi_calc_version_rfm_map_line_check
  CHECK (line_no BETWEEN 1 AND 99),
  ADD CONSTRAINT ob_kpi_calc_version_rfm_map_pattern_check
  CHECK (rfm_pattern ~ '^([1-5.]|\[[1-5]{1,5}\]){3}$'),
  ADD CONSTRAINT ob_kpi_calc_version_rfm_map_segment_check
  CHECK (segment_code ~ '^[A-Z][A-Z0-9_]{0,39}$');

--> statement-breakpoint
ALTER TABLE openbeatz_sync.ob_calc_run
  ADD CONSTRAINT ob_calc_run_fence_check CHECK (fence >= 1),
  ADD CONSTRAINT ob_calc_run_job_version_check CHECK (length(trim(job_version)) BETWEEN 1 AND 60),
  ADD CONSTRAINT ob_calc_run_fence_scope_check CHECK (length(trim(fence_scope)) BETWEEN 1 AND 120),
  ADD CONSTRAINT ob_calc_run_input_fingerprint_check
  CHECK (input_fingerprint IS NULL OR input_fingerprint ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT ob_calc_run_status_timestamps_check
  CHECK (
    (status = 'running' AND finished_at IS NULL AND published_at IS NULL)
    OR (
      status <> 'running'
      AND finished_at IS NOT NULL
      AND ((status IN ('published', 'superseded')) = (published_at IS NOT NULL))
    )
  );

--> statement-breakpoint
ALTER TABLE openbeatz_sync.ob_calc_run_partition
  ADD CONSTRAINT ob_calc_run_partition_object_no_check CHECK (object_no >= 50000),
  ADD CONSTRAINT ob_calc_run_partition_counts_check
  CHECK (row_count >= 0 AND (source_row_count IS NULL OR source_row_count >= 0)),
  ADD CONSTRAINT ob_calc_run_partition_content_hash_check
  CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{32,64}$');

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_calc_partition_current
  ADD CONSTRAINT ob_calc_partition_current_object_no_check CHECK (object_no >= 50000);

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_dim_date
  ADD CONSTRAINT ob_dim_date_parts_check
  CHECK (
    iso_week BETWEEN 1 AND 53
    AND weekday_no BETWEEN 1 AND 7
    AND month_no BETWEEN 1 AND 12
    AND quarter_no BETWEEN 1 AND 4
    AND is_weekend = (weekday_no >= 6)
  );

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_dim_hour
  ADD CONSTRAINT ob_dim_hour_parts_check
  CHECK (hour_no BETWEEN 0 AND 23 AND business_hour_no BETWEEN 1 AND 24);

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_edition_data_coverage
  ADD CONSTRAINT ob_edition_data_coverage_percent_check
  CHECK (
    (payment_coverage_pct IS NULL OR payment_coverage_pct BETWEEN 0 AND 100)
    AND (holder_observation_share_pct IS NULL OR holder_observation_share_pct BETWEEN 0 AND 100)
    AND (personalized_status_share_pct IS NULL OR personalized_status_share_pct BETWEEN 0 AND 100)
    AND (bridge_share_pct IS NULL OR bridge_share_pct BETWEEN 0 AND 100)
    AND (cashless_attributed_share_pct IS NULL OR cashless_attributed_share_pct BETWEEN 0 AND 100)
  ),
  ADD CONSTRAINT ob_edition_data_coverage_carryover_check CHECK (carryover_2020_ticket_count >= 0);

--> statement-breakpoint
ALTER TABLE openbeatz.ob_amount_type
  ADD CONSTRAINT ob_amount_type_code_check CHECK (amount_type_code ~ '^[A-Z][A-Z0-9_]{0,39}$'),
  ADD CONSTRAINT ob_amount_type_sign_rule_check CHECK (sign_rule IN ('positive', 'negative', 'signed')),
  ADD CONSTRAINT ob_amount_type_description_check CHECK (length(trim(description)) BETWEEN 1 AND 300);

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_kpi_definition
  ADD CONSTRAINT ob_kpi_definition_code_check CHECK (kpi_code ~ '^[A-Z][A-Z0-9-]{0,39}$'),
  ADD CONSTRAINT ob_kpi_definition_caption_check CHECK (length(trim(caption)) BETWEEN 1 AND 200);

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_quality_check
  ADD CONSTRAINT ob_quality_check_code_check CHECK (check_code ~ '^(Q-[0-9]{2}|R-[A-Z]{1,3}-[0-9]{2})$'),
  ADD CONSTRAINT ob_quality_check_description_check CHECK (length(trim(description)) BETWEEN 1 AND 400),
  ADD CONSTRAINT ob_quality_check_tolerance_check
  CHECK ((tolerance_abs IS NULL OR tolerance_abs >= 0) AND (tolerance_pct IS NULL OR tolerance_pct >= 0));

--> statement-breakpoint
ALTER TABLE openbeatz_analytics.ob_quality_check_result
  ADD CONSTRAINT ob_quality_check_result_counts_check
  CHECK (
    (checked_row_count IS NULL OR checked_row_count >= 0)
    AND (failed_row_count IS NULL OR failed_row_count >= 0)
    AND (checked_row_count IS NULL OR failed_row_count IS NULL OR failed_row_count <= checked_row_count)
  );

--> statement-breakpoint
-- Fact tables: hash format, leg number and the pairing of exclusion flag and reason.
DO $$
DECLARE
  fact_table TEXT;
BEGIN
  FOREACH fact_table IN ARRAY ARRAY[
    'ob_fact_sales_order', 'ob_fact_ticket_line', 'ob_fact_fee_line', 'ob_fact_payment',
    'ob_fact_pos_line', 'ob_fact_credit_movement', 'ob_fact_checkin_event', 'ob_fact_admission',
    'ob_fact_chip_session'
  ] LOOP
    EXECUTE format(
      'ALTER TABLE openbeatz_analytics.%I ADD CONSTRAINT %I CHECK (row_hash ~ ''^[0-9a-f]{32}$'' AND leg_no >= 0)',
      fact_table, fact_table || '_hash_leg_check'
    );
    EXECUTE format(
      'ALTER TABLE openbeatz_analytics.%I ADD CONSTRAINT %I CHECK (is_excluded = (exclusion_reason IS NOT NULL))',
      fact_table, fact_table || '_exclusion_check'
    );
  END LOOP;
END;
$$;

--> statement-breakpoint
-- Calendar and scoring helpers. The business day starts at the cutoff of the edition (default 05:00).
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_calendar_date(p_at TIMESTAMPTZ, p_timezone TEXT)
RETURNS DATE
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (p_at AT TIME ZONE p_timezone)::date;
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_business_date(
  p_at TIMESTAMPTZ,
  p_timezone TEXT,
  p_cutoff INTERVAL DEFAULT interval '05:00:00'
)
RETURNS DATE
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ((p_at AT TIME ZONE p_timezone) - p_cutoff)::date;
$$;

--> statement-breakpoint
-- Score 5 is best. Frequency and monetary value: higher is better (thresholds descending).
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_score_desc(p_value NUMERIC, p_thresholds NUMERIC[])
RETURNS SMALLINT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL THEN NULL
    WHEN p_value >= p_thresholds[1] THEN 5
    WHEN p_value >= p_thresholds[2] THEN 4
    WHEN p_value >= p_thresholds[3] THEN 3
    WHEN p_value >= p_thresholds[4] THEN 2
    ELSE 1
  END::smallint;
$$;

--> statement-breakpoint
-- Recency: fewer days is better (thresholds ascending).
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_score_asc(p_value NUMERIC, p_thresholds NUMERIC[])
RETURNS SMALLINT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL THEN NULL
    WHEN p_value <= p_thresholds[1] THEN 5
    WHEN p_value <= p_thresholds[2] THEN 4
    WHEN p_value <= p_thresholds[3] THEN 3
    WHEN p_value <= p_thresholds[4] THEN 2
    ELSE 1
  END::smallint;
$$;

--> statement-breakpoint
-- Small-cell suppression: a positive count below the minimum cell size is hidden.
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_mask_count(p_count BIGINT, p_min_cell_size INTEGER)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_count > 0 AND p_count < p_min_cell_size THEN NULL ELSE p_count END;
$$;

--> statement-breakpoint
-- Anonymous Gregorian algorithm (Meeus, Jones, Butcher).
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_easter_sunday(p_year INTEGER)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  golden_number INTEGER := p_year % 19;
  century INTEGER := p_year / 100;
  year_of_century INTEGER := p_year % 100;
  century_quarter INTEGER := century / 4;
  century_remainder INTEGER := century % 4;
  correction_moon INTEGER := (century + 8) / 25;
  correction_solar INTEGER := (century - correction_moon + 1) / 3;
  epact INTEGER := (19 * golden_number + century - century_quarter - correction_solar + 15) % 30;
  year_quarter INTEGER := year_of_century / 4;
  year_remainder INTEGER := year_of_century % 4;
  weekday_offset INTEGER := (32 + 2 * century_remainder + 2 * year_quarter - epact - year_remainder) % 7;
  correction_edge INTEGER := (golden_number + 11 * epact + 22 * weekday_offset) / 451;
  easter_month INTEGER := (epact + weekday_offset - 7 * correction_edge + 114) / 31;
  easter_day INTEGER := ((epact + weekday_offset - 7 * correction_edge + 114) % 31) + 1;
BEGIN
  RETURN make_date(p_year, easter_month, easter_day);
END;
$$;

--> statement-breakpoint
-- Statewide public holidays of Bavaria. Assumption of All Saints (15 August) applies only in
-- communities with a Catholic majority and is deliberately not flagged.
CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_is_public_holiday_by(p_date DATE)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT
    (EXTRACT(month FROM p_date), EXTRACT(day FROM p_date)) IN
      ((1, 1), (1, 6), (5, 1), (10, 3), (11, 1), (12, 25), (12, 26))
    OR p_date IN (
      openbeatz_analytics.ob_easter_sunday(EXTRACT(year FROM p_date)::integer) - 2,
      openbeatz_analytics.ob_easter_sunday(EXTRACT(year FROM p_date)::integer) + 1,
      openbeatz_analytics.ob_easter_sunday(EXTRACT(year FROM p_date)::integer) + 39,
      openbeatz_analytics.ob_easter_sunday(EXTRACT(year FROM p_date)::integer) + 50,
      openbeatz_analytics.ob_easter_sunday(EXTRACT(year FROM p_date)::integer) + 60
    );
$$;

--> statement-breakpoint
-- Keep updated_at current on versions.
CREATE TRIGGER ob_kpi_calc_version_touch_updated_at
  BEFORE UPDATE ON openbeatz_analytics.ob_kpi_calc_version
  FOR EACH ROW EXECUTE FUNCTION openbeatz.touch_updated_at();

--> statement-breakpoint
-- Approved and retired versions are frozen. Only the default flag and the step
-- approved -> retired may change; a draft may be approved once the approval columns are set.
CREATE OR REPLACE FUNCTION openbeatz_analytics.guard_calc_version_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  volatile_columns TEXT[] := ARRAY['is_default', 'status', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'calc version % is % and cannot be deleted', OLD.calc_version_code, OLD.status
        USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status = 'retired' THEN
      RAISE EXCEPTION 'calc version % must be approved before it is retired', OLD.calc_version_code
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'retired') THEN
    RAISE EXCEPTION 'calc version % is approved and cannot return to draft', OLD.calc_version_code
      USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
    RAISE EXCEPTION 'calc version % is retired', OLD.calc_version_code USING ERRCODE = '23514';
  END IF;
  IF (to_jsonb(NEW) - volatile_columns) IS DISTINCT FROM (to_jsonb(OLD) - volatile_columns) THEN
    RAISE EXCEPTION 'calc version % is % and its rules cannot change; create a new version',
      OLD.calc_version_code, OLD.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_kpi_calc_version_lock
  BEFORE UPDATE OR DELETE ON openbeatz_analytics.ob_kpi_calc_version
  FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.guard_calc_version_lock();

--> statement-breakpoint
-- Children of a version (segment map, KPI definitions) change only while the version is a draft.
CREATE OR REPLACE FUNCTION openbeatz_analytics.guard_calc_version_child()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  affected_status TEXT;
  affected_code TEXT;
  affected_tenant TEXT;
  affected_codes TEXT[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    affected_tenant := NEW.tenant_key;
    affected_codes := ARRAY[NEW.calc_version_code];
  ELSIF TG_OP = 'DELETE' THEN
    affected_tenant := OLD.tenant_key;
    affected_codes := ARRAY[OLD.calc_version_code];
  ELSE
    affected_tenant := OLD.tenant_key;
    affected_codes := ARRAY[OLD.calc_version_code, NEW.calc_version_code];
  END IF;

  FOREACH affected_code IN ARRAY affected_codes LOOP
    SELECT status INTO affected_status
    FROM openbeatz_analytics.ob_kpi_calc_version
    WHERE tenant_key = affected_tenant AND calc_version_code = affected_code;
    IF affected_status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'calc version % is not a draft; % on % is rejected', affected_code, TG_OP, TG_TABLE_NAME
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_kpi_calc_version_rfm_map_lock
  BEFORE INSERT OR UPDATE OR DELETE ON openbeatz_analytics.ob_kpi_calc_version_rfm_map
  FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.guard_calc_version_child();

--> statement-breakpoint
CREATE TRIGGER ob_kpi_definition_lock
  BEFORE INSERT OR UPDATE OR DELETE ON openbeatz_analytics.ob_kpi_definition
  FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.guard_calc_version_child();

--> statement-breakpoint
-- Fence: strictly monotonic per tenant and fence scope, assigned under an advisory lock so that a
-- slow older writer can be recognised and rejected. Fact writers hold the shared side of the lock.
CREATE OR REPLACE FUNCTION openbeatz_sync.assign_calc_run_fence()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status <> 'running' THEN
    RAISE EXCEPTION 'a calc run starts in status running' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(NEW.tenant_key || ':' || NEW.fence_scope));
  SELECT COALESCE(MAX(fence), 0) + 1
  INTO NEW.fence
  FROM openbeatz_sync.ob_calc_run
  WHERE tenant_key = NEW.tenant_key AND fence_scope = NEW.fence_scope;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_calc_run_assign_fence
  BEFORE INSERT ON openbeatz_sync.ob_calc_run
  FOR EACH ROW EXECUTE FUNCTION openbeatz_sync.assign_calc_run_fence();

--> statement-breakpoint
-- True only inside the publication and purge functions: the transaction-local flag names the run
-- and the current role is the owner of the definer functions, so a writer role cannot forge it.
CREATE OR REPLACE FUNCTION openbeatz_analytics.calc_context_matches(p_setting TEXT, p_expected TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_expected IS NOT NULL
    AND p_expected <> ''
    AND current_setting(p_setting, true) = p_expected
    AND current_user = (
      SELECT pg_get_userbyid(proowner)
      FROM pg_proc
      WHERE oid = to_regprocedure('openbeatz_analytics.publish_calc_run(uuid,bigint)')
    );
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION openbeatz_sync.guard_calc_run_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  outcome_columns TEXT[] := ARRAY[
    'status', 'finished_at', 'published_at', 'error_code', 'calc_version_code', 'input_fingerprint'
  ];
BEGIN
  IF (to_jsonb(NEW) - outcome_columns) IS DISTINCT FROM (to_jsonb(OLD) - outcome_columns) THEN
    RAISE EXCEPTION 'calc run % has immutable input columns', OLD.row_id USING ERRCODE = '23514';
  END IF;

  -- The version of a run is set once; facts carry it from their first row on and the pointers
  -- written at publication must name the same version.
  IF OLD.calc_version_code IS NOT NULL AND NEW.calc_version_code IS DISTINCT FROM OLD.calc_version_code THEN
    RAISE EXCEPTION 'calc run % keeps its calc version %', OLD.row_id, OLD.calc_version_code
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'running' THEN
    IF NEW.status = 'published'
       AND NOT openbeatz_analytics.calc_context_matches('openbeatz.publish_calc_run', OLD.row_id::text) THEN
      RAISE EXCEPTION 'calc run % is published only by publish_calc_run', OLD.row_id USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'superseded' THEN
      RAISE EXCEPTION 'a running calc run cannot be superseded' USING ERRCODE = '23514';
    END IF;
    IF NEW.status <> 'running' AND NEW.finished_at IS NULL THEN
      NEW.finished_at := clock_timestamp();
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'published' AND NEW.status = 'superseded' THEN
    IF NOT openbeatz_analytics.calc_context_matches('openbeatz.publish_calc_run', current_setting('openbeatz.publish_calc_run', true)) THEN
      RAISE EXCEPTION 'calc run % is superseded only by publish_calc_run', OLD.row_id USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
      RAISE EXCEPTION 'superseding calc run % changes nothing but its status', OLD.row_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'calc run % is % and cannot change', OLD.row_id, OLD.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_calc_run_guard_update
  BEFORE UPDATE ON openbeatz_sync.ob_calc_run
  FOR EACH ROW EXECUTE FUNCTION openbeatz_sync.guard_calc_run_update();

--> statement-breakpoint
-- Runs are the audit trail of every publication; they are never deleted.
CREATE OR REPLACE FUNCTION openbeatz_sync.reject_calc_run_removal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed; runs are an audit trail', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_calc_run_reject_delete
  BEFORE DELETE ON openbeatz_sync.ob_calc_run
  FOR EACH ROW EXECUTE FUNCTION openbeatz_sync.reject_calc_run_removal();

--> statement-breakpoint
CREATE TRIGGER ob_calc_run_reject_truncate
  BEFORE TRUNCATE ON openbeatz_sync.ob_calc_run
  FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_sync.reject_calc_run_removal();

--> statement-breakpoint
-- Partition rows change only while their run is running.
CREATE OR REPLACE FUNCTION openbeatz_sync.guard_calc_run_partition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  run_status TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO run_status
    FROM openbeatz_sync.ob_calc_run
    WHERE tenant_key = NEW.tenant_key AND row_id = NEW.calc_run_row_id;
  ELSE
    IF TG_OP = 'UPDATE' THEN
      IF OLD.calc_run_row_id IS DISTINCT FROM NEW.calc_run_row_id
         OR OLD.object_no IS DISTINCT FROM NEW.object_no
         OR OLD.edition_event_row_id IS DISTINCT FROM NEW.edition_event_row_id
         OR OLD.tenant_key IS DISTINCT FROM NEW.tenant_key THEN
        RAISE EXCEPTION 'partition identity is immutable' USING ERRCODE = '23514';
      END IF;
    END IF;
    SELECT status INTO run_status
    FROM openbeatz_sync.ob_calc_run
    WHERE tenant_key = OLD.tenant_key AND row_id = OLD.calc_run_row_id;
  END IF;
  IF run_status IS DISTINCT FROM 'running' THEN
    RAISE EXCEPTION 'partitions change only while the calc run is running (status %)', run_status
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_calc_run_partition_guard
  BEFORE INSERT OR UPDATE OR DELETE ON openbeatz_sync.ob_calc_run_partition
  FOR EACH ROW EXECUTE FUNCTION openbeatz_sync.guard_calc_run_partition();

--> statement-breakpoint
-- Pointers are written only by publish_calc_run.
CREATE OR REPLACE FUNCTION openbeatz_analytics.guard_calc_partition_current()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION '% on % is not allowed', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
  END IF;
  -- publish_calc_run retires the pointer of a replaced single-partition object (the customer snapshot
  -- of an earlier edition); nothing else deletes pointers.
  IF TG_OP = 'DELETE' THEN
    IF NOT openbeatz_analytics.calc_context_matches(
         'openbeatz.publish_calc_run', current_setting('openbeatz.publish_calc_run', true)) THEN
      RAISE EXCEPTION 'DELETE on % is not allowed', TG_TABLE_NAME USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF NOT openbeatz_analytics.calc_context_matches('openbeatz.publish_calc_run', NEW.calc_run_row_id::text) THEN
    RAISE EXCEPTION 'partition pointers are written only by publish_calc_run' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_calc_partition_current_guard
  BEFORE INSERT OR UPDATE OR DELETE ON openbeatz_analytics.ob_calc_partition_current
  FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.guard_calc_partition_current();

--> statement-breakpoint
CREATE TRIGGER ob_calc_partition_current_reject_truncate
  BEFORE TRUNCATE ON openbeatz_analytics.ob_calc_partition_current
  FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_analytics.guard_calc_partition_current();

--> statement-breakpoint
-- Fact inserts: run must be running, carry the fact's version and hold the highest fence of its
-- scope. The shared advisory lock keeps a newer run from being created while a writer is active,
-- and the publication lock waits for open writers.
CREATE OR REPLACE FUNCTION openbeatz_analytics.guard_fact_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  scope_lock RECORD;
  offending_row_count BIGINT;
BEGIN
  FOR scope_lock IN
    SELECT DISTINCT run.tenant_key, run.fence_scope
    FROM new_rows AS inserted
    JOIN openbeatz_sync.ob_calc_run AS run
      ON run.tenant_key = inserted.tenant_key AND run.row_id = inserted.calc_run_row_id
    ORDER BY run.tenant_key, run.fence_scope
  LOOP
    PERFORM pg_advisory_xact_lock_shared(hashtext(scope_lock.tenant_key || ':' || scope_lock.fence_scope));
  END LOOP;

  SELECT count(*) INTO offending_row_count
  FROM new_rows AS inserted
  JOIN openbeatz_sync.ob_calc_run AS run
    ON run.tenant_key = inserted.tenant_key AND run.row_id = inserted.calc_run_row_id
  WHERE run.status <> 'running'
    OR run.calc_version_code IS DISTINCT FROM inserted.calc_version_code
    OR run.fence < (
      SELECT MAX(newest.fence)
      FROM openbeatz_sync.ob_calc_run AS newest
      WHERE newest.tenant_key = run.tenant_key AND newest.fence_scope = run.fence_scope
    );
  IF offending_row_count > 0 THEN
    RAISE EXCEPTION '% fact rows rejected: run is not running, has another version or a stale fence',
      offending_row_count USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

--> statement-breakpoint
-- Facts are never updated. Rows leave only through purge_calc_run.
CREATE OR REPLACE FUNCTION openbeatz_analytics.guard_fact_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF openbeatz_analytics.calc_context_matches('openbeatz.purge_calc_run', OLD.calc_run_row_id::text) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'fact rows are removed only by purge_calc_run' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION '% on fact table % is not allowed; facts are immutable', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

--> statement-breakpoint
DO $$
DECLARE
  fact_table TEXT;
BEGIN
  FOREACH fact_table IN ARRAY ARRAY[
    'ob_fact_sales_order', 'ob_fact_ticket_line', 'ob_fact_fee_line', 'ob_fact_payment',
    'ob_fact_pos_line', 'ob_fact_credit_movement', 'ob_fact_checkin_event', 'ob_fact_admission',
    'ob_fact_chip_session'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT ON openbeatz_analytics.%I REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_analytics.guard_fact_insert()',
      fact_table || '_guard_insert', fact_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON openbeatz_analytics.%I FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_analytics.guard_fact_change()',
      fact_table || '_reject_update', fact_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE DELETE ON openbeatz_analytics.%I FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.guard_fact_change()',
      fact_table || '_guard_delete', fact_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON openbeatz_analytics.%I FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_analytics.guard_fact_change()',
      fact_table || '_reject_truncate', fact_table
    );
  END LOOP;
END;
$$;

--> statement-breakpoint
-- Quality results are append only.
CREATE OR REPLACE FUNCTION openbeatz_analytics.reject_quality_result_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed; results are append only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

--> statement-breakpoint
CREATE TRIGGER ob_quality_check_result_reject_change
  BEFORE UPDATE OR DELETE ON openbeatz_analytics.ob_quality_check_result
  FOR EACH ROW EXECUTE FUNCTION openbeatz_analytics.reject_quality_result_change();

--> statement-breakpoint
CREATE TRIGGER ob_quality_check_result_reject_truncate
  BEFORE TRUNCATE ON openbeatz_analytics.ob_quality_check_result
  FOR EACH STATEMENT EXECUTE FUNCTION openbeatz_analytics.reject_quality_result_change();

--> statement-breakpoint
-- Publication: gate check, pointer switch and run state in one transaction.
-- The pointer table, the run status and the fact rows are otherwise not writable by job roles.
CREATE OR REPLACE FUNCTION openbeatz_analytics.publish_calc_run(p_calc_run_row_id UUID, p_fence BIGINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  current_run openbeatz_sync.ob_calc_run%ROWTYPE;
  newest_fence BIGINT;
  partition_count BIGINT;
  open_partition_count BIGINT;
  blocking_failure_count BIGINT;
  missing_gate_codes TEXT;
  partition_row RECORD;
  fact_table TEXT;
  fact_row_count BIGINT;
  foreign_version_count BIGINT;
  publication_time TIMESTAMPTZ;
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'publish_calc_run requires app.tenant_key' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO current_run
  FROM openbeatz_sync.ob_calc_run
  WHERE tenant_key = tenant AND row_id = p_calc_run_row_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calc run % does not exist for the tenant', p_calc_run_row_id USING ERRCODE = '23503';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(tenant || ':' || current_run.fence_scope));

  SELECT * INTO current_run
  FROM openbeatz_sync.ob_calc_run
  WHERE tenant_key = tenant AND row_id = p_calc_run_row_id
  FOR UPDATE;

  IF current_run.status <> 'running' THEN
    RAISE EXCEPTION 'calc run % is % and cannot be published', current_run.row_id, current_run.status
      USING ERRCODE = '23514';
  END IF;
  IF current_run.fence <> p_fence THEN
    RAISE EXCEPTION 'calc run % has fence %, not %', current_run.row_id, current_run.fence, p_fence
      USING ERRCODE = '40001';
  END IF;
  SELECT MAX(fence) INTO newest_fence
  FROM openbeatz_sync.ob_calc_run
  WHERE tenant_key = tenant AND fence_scope = current_run.fence_scope;
  IF current_run.fence < newest_fence THEN
    RAISE EXCEPTION 'calc run % is stale: fence % is behind %', current_run.row_id, current_run.fence, newest_fence
      USING ERRCODE = '40001';
  END IF;
  IF current_run.calc_version_code IS NULL THEN
    RAISE EXCEPTION 'calc run % has no calc version', current_run.row_id USING ERRCODE = '23514';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE gate_status <> 'passed')
  INTO partition_count, open_partition_count
  FROM openbeatz_sync.ob_calc_run_partition
  WHERE tenant_key = tenant AND calc_run_row_id = current_run.row_id;
  IF partition_count = 0 THEN
    RAISE EXCEPTION 'calc run % has no partitions to publish', current_run.row_id USING ERRCODE = '23514';
  END IF;
  IF open_partition_count > 0 THEN
    RAISE EXCEPTION 'calc run %: % partitions have not passed their gate', current_run.row_id, open_partition_count
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO blocking_failure_count
  FROM openbeatz_analytics.ob_quality_check_result AS result
  JOIN openbeatz_analytics.ob_quality_check AS check_definition
    ON check_definition.tenant_key = result.tenant_key AND check_definition.check_code = result.check_code
  WHERE result.tenant_key = tenant
    AND result.calc_run_row_id = current_run.row_id
    AND result.result = 'fail'
    AND check_definition.severity = 'blocking'
    AND check_definition.check_class IN ('quality_gate', 'privacy_gate');
  IF blocking_failure_count > 0 THEN
    RAISE EXCEPTION 'calc run %: % blocking quality checks failed', current_run.row_id, blocking_failure_count
      USING ERRCODE = '23514';
  END IF;

  -- Every active blocking gate must have been measured and passed. A missing result is as blocking as
  -- a failed one, and so is a gate that could not be measured. Reconciliation checks do not block
  -- publication (they block the finance release only). An edition-scoped gate must cover every built
  -- edition, either with its own result or with a result that is not tied to an edition.
  SELECT string_agg(check_definition.check_code, ', ' ORDER BY check_definition.check_code)
  INTO missing_gate_codes
  FROM openbeatz_analytics.ob_quality_check AS check_definition
  WHERE check_definition.tenant_key = tenant
    AND check_definition.status = 'active'
    AND check_definition.severity = 'blocking'
    AND check_definition.check_class IN ('quality_gate', 'privacy_gate')
    AND (
      NOT EXISTS (
        SELECT 1 FROM openbeatz_analytics.ob_quality_check_result AS result
        WHERE result.tenant_key = tenant AND result.calc_run_row_id = current_run.row_id
          AND result.check_code = check_definition.check_code
      )
      OR EXISTS (
        SELECT 1 FROM openbeatz_analytics.ob_quality_check_result AS result
        WHERE result.tenant_key = tenant AND result.calc_run_row_id = current_run.row_id
          AND result.check_code = check_definition.check_code
          AND result.result NOT IN ('pass', 'warn')
      )
      OR (
        check_definition.scope = 'edition'
        AND EXISTS (
          SELECT 1
          FROM openbeatz_sync.ob_calc_run_partition AS built
          WHERE built.tenant_key = tenant AND built.calc_run_row_id = current_run.row_id
            AND built.outcome = 'built'
            AND NOT EXISTS (
              SELECT 1 FROM openbeatz_analytics.ob_quality_check_result AS result
              WHERE result.tenant_key = tenant AND result.calc_run_row_id = current_run.row_id
                AND result.check_code = check_definition.check_code
                AND (result.edition_event_row_id IS NULL
                     OR result.edition_event_row_id = built.edition_event_row_id)
            )
        )
      )
    );
  IF missing_gate_codes IS NOT NULL THEN
    RAISE EXCEPTION 'calc run %: blocking gates without a passing result: %', current_run.row_id, missing_gate_codes
      USING ERRCODE = '23514';
  END IF;

  -- The gate status of a partition is written by the job itself, so the recorded row count is verified
  -- against the facts the run really holds, and no fact may carry another version than the pointer will name.
  FOR partition_row IN
    SELECT partition_definition.object_no, partition_definition.row_count, partition_definition.edition_event_row_id
    FROM openbeatz_sync.ob_calc_run_partition AS partition_definition
    WHERE partition_definition.tenant_key = tenant
      AND partition_definition.calc_run_row_id = current_run.row_id
      AND partition_definition.outcome = 'built'
  LOOP
    fact_table := CASE partition_row.object_no
      WHEN 50076 THEN 'ob_fact_sales_order'
      WHEN 50077 THEN 'ob_fact_ticket_line'
      WHEN 50078 THEN 'ob_fact_fee_line'
      WHEN 50079 THEN 'ob_fact_payment'
      WHEN 50080 THEN 'ob_fact_pos_line'
      WHEN 50081 THEN 'ob_fact_credit_movement'
      WHEN 50082 THEN 'ob_fact_checkin_event'
      WHEN 50083 THEN 'ob_fact_admission'
      WHEN 50084 THEN 'ob_fact_chip_session'
      ELSE NULL
    END;
    CONTINUE WHEN fact_table IS NULL;
    EXECUTE format(
      'SELECT count(*) FILTER (WHERE calc_version_code = $4), count(*) FILTER (WHERE calc_version_code <> $4)
         FROM openbeatz_analytics.%I
        WHERE tenant_key = $1 AND calc_run_row_id = $2 AND edition_event_row_id = $3',
      fact_table
    ) INTO fact_row_count, foreign_version_count
      USING tenant, current_run.row_id, partition_row.edition_event_row_id, current_run.calc_version_code;
    IF foreign_version_count > 0 THEN
      RAISE EXCEPTION 'calc run %: % rows of % carry another calc version than %',
        current_run.row_id, foreign_version_count, fact_table, current_run.calc_version_code
        USING ERRCODE = '23514';
    END IF;
    IF fact_row_count <> partition_row.row_count THEN
      RAISE EXCEPTION 'calc run %: partition % records % rows but the run holds % rows in %',
        current_run.row_id, partition_row.object_no, partition_row.row_count, fact_row_count, fact_table
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  publication_time := clock_timestamp();
  PERFORM set_config('openbeatz.publish_calc_run', current_run.row_id::text, true);

  INSERT INTO openbeatz_analytics.ob_calc_partition_current
    (tenant_key, object_no, calc_version_code, edition_event_row_id, calc_run_row_id, published_at)
  SELECT tenant, built_partition.object_no, current_run.calc_version_code,
         built_partition.edition_event_row_id, current_run.row_id, publication_time
  FROM openbeatz_sync.ob_calc_run_partition AS built_partition
  WHERE built_partition.tenant_key = tenant
    AND built_partition.calc_run_row_id = current_run.row_id
    AND built_partition.outcome = 'built'
  ON CONFLICT (tenant_key, object_no, calc_version_code, edition_event_row_id)
  DO UPDATE SET calc_run_row_id = EXCLUDED.calc_run_row_id, published_at = EXCLUDED.published_at;

  -- The customer snapshot (50015) is one partition per calculation version that names the edition the
  -- customers were profiled for. When that edition changes, the pointer of the earlier edition would keep
  -- the earlier run published next to this one, so it is retired here.
  DELETE FROM openbeatz_analytics.ob_calc_partition_current AS stale
  WHERE stale.tenant_key = tenant
    AND stale.object_no = 50015
    AND stale.calc_version_code = current_run.calc_version_code
    AND stale.calc_run_row_id <> current_run.row_id
    AND EXISTS (
      SELECT 1 FROM openbeatz_sync.ob_calc_run_partition AS built_partition
      WHERE built_partition.tenant_key = tenant
        AND built_partition.calc_run_row_id = current_run.row_id
        AND built_partition.outcome = 'built'
        AND built_partition.object_no = 50015)
    AND NOT EXISTS (
      SELECT 1 FROM openbeatz_sync.ob_calc_run_partition AS built_partition
      WHERE built_partition.tenant_key = tenant
        AND built_partition.calc_run_row_id = current_run.row_id
        AND built_partition.outcome = 'built'
        AND built_partition.object_no = 50015
        AND built_partition.edition_event_row_id = stale.edition_event_row_id);

  UPDATE openbeatz_sync.ob_calc_run
  SET status = 'published', finished_at = publication_time, published_at = publication_time
  WHERE tenant_key = tenant AND row_id = current_run.row_id;

  UPDATE openbeatz_sync.ob_calc_run AS earlier
  SET status = 'superseded'
  WHERE earlier.tenant_key = tenant
    AND earlier.fence_scope = current_run.fence_scope
    AND earlier.status = 'published'
    AND earlier.row_id <> current_run.row_id
    AND NOT EXISTS (
      SELECT 1 FROM openbeatz_analytics.ob_calc_partition_current AS pointer
      WHERE pointer.tenant_key = earlier.tenant_key AND pointer.calc_run_row_id = earlier.row_id
    );

  PERFORM set_config('openbeatz.publish_calc_run', '', true);
END;
$$;

--> statement-breakpoint
-- Removes the fact rows of a run that no pointer references. Superseded runs are the normal case;
-- failed and gate-failed runs leave rows behind as well and are cleaned the same way. A published run
-- keeps the partitions its pointers still name, but the facts of partitions a later run replaced
-- (the run is superseded only when no pointer is left) are orphans and are removed per partition:
-- only fact rows without a pointer to this run, version and edition are deleted.
CREATE OR REPLACE FUNCTION openbeatz_analytics.purge_calc_run(p_calc_run_row_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tenant TEXT := current_setting('app.tenant_key', true);
  run_status TEXT;
  fact_target RECORD;
  removed_row_count BIGINT;
  total_row_count BIGINT := 0;
BEGIN
  IF tenant IS NULL OR tenant = '' THEN
    RAISE EXCEPTION 'purge_calc_run requires app.tenant_key' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO run_status
  FROM openbeatz_sync.ob_calc_run
  WHERE tenant_key = tenant AND row_id = p_calc_run_row_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calc run % does not exist for the tenant', p_calc_run_row_id USING ERRCODE = '23503';
  END IF;
  IF run_status NOT IN ('published', 'superseded', 'failed', 'gates_failed') THEN
    RAISE EXCEPTION 'calc run % is % and cannot be purged', p_calc_run_row_id, run_status USING ERRCODE = '23514';
  END IF;
  IF run_status <> 'published' AND EXISTS (
    SELECT 1 FROM openbeatz_analytics.ob_calc_partition_current
    WHERE tenant_key = tenant AND calc_run_row_id = p_calc_run_row_id
  ) THEN
    RAISE EXCEPTION 'calc run % is still referenced by a partition pointer', p_calc_run_row_id
      USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('openbeatz.purge_calc_run', p_calc_run_row_id::text, true);
  FOR fact_target IN
    SELECT * FROM (VALUES
      ('ob_fact_sales_order', 50076), ('ob_fact_ticket_line', 50077), ('ob_fact_fee_line', 50078),
      ('ob_fact_payment', 50079), ('ob_fact_pos_line', 50080), ('ob_fact_credit_movement', 50081),
      ('ob_fact_checkin_event', 50082), ('ob_fact_admission', 50083), ('ob_fact_chip_session', 50084)
    ) AS target(table_name, object_no)
  LOOP
    EXECUTE format(
      'DELETE FROM openbeatz_analytics.%I AS fact
        WHERE fact.tenant_key = $1 AND fact.calc_run_row_id = $2
          AND NOT EXISTS (
            SELECT 1 FROM openbeatz_analytics.ob_calc_partition_current AS pointer
            WHERE pointer.tenant_key = fact.tenant_key AND pointer.calc_run_row_id = fact.calc_run_row_id
              AND pointer.object_no = $3 AND pointer.calc_version_code = fact.calc_version_code
              AND pointer.edition_event_row_id = fact.edition_event_row_id
          )',
      fact_target.table_name
    ) USING tenant, p_calc_run_row_id, fact_target.object_no;
    GET DIAGNOSTICS removed_row_count = ROW_COUNT;
    total_row_count := total_row_count + removed_row_count;
  END LOOP;
  PERFORM set_config('openbeatz.purge_calc_run', '', true);
  RETURN total_row_count;
END;
$$;

--> statement-breakpoint
-- Foundation data for one tenant: calendar, hours, amount types, quality catalog and the draft
-- version KPI-2026.1 with its segment map and KPI list. Idempotent; runs as the caller.
CREATE OR REPLACE FUNCTION openbeatz_analytics.seed_analytics_foundation(p_tenant_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  weekday_captions TEXT[] := ARRAY['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
BEGIN
  IF p_tenant_key IS NULL OR p_tenant_key = '' OR p_tenant_key IS DISTINCT FROM current_setting('app.tenant_key', true) THEN
    RAISE EXCEPTION 'seed_analytics_foundation requires app.tenant_key equal to the tenant' USING ERRCODE = '42501';
  END IF;

  INSERT INTO openbeatz_analytics.ob_dim_date
    (tenant_key, calendar_date, iso_year, iso_week, weekday_no, weekday_caption, month_no, quarter_no,
     is_weekend, is_public_holiday_by)
  SELECT p_tenant_key, calendar.day::date,
         EXTRACT(isoyear FROM calendar.day)::smallint,
         EXTRACT(week FROM calendar.day)::smallint,
         EXTRACT(isodow FROM calendar.day)::smallint,
         weekday_captions[EXTRACT(isodow FROM calendar.day)::integer],
         EXTRACT(month FROM calendar.day)::smallint,
         EXTRACT(quarter FROM calendar.day)::smallint,
         EXTRACT(isodow FROM calendar.day) >= 6,
         openbeatz_analytics.ob_is_public_holiday_by(calendar.day::date)
  FROM generate_series(date '2019-01-01', date '2031-12-31', interval '1 day') AS calendar(day)
  ON CONFLICT (tenant_key, calendar_date) DO NOTHING;

  INSERT INTO openbeatz_analytics.ob_dim_hour (tenant_key, hour_no, daypart_code, business_hour_no)
  SELECT p_tenant_key, clock_hour,
         CASE
           WHEN clock_hour BETWEEN 0 AND 4 THEN 'NIGHT'
           WHEN clock_hour BETWEEN 5 AND 10 THEN 'MORNING'
           WHEN clock_hour BETWEEN 11 AND 14 THEN 'MIDDAY'
           WHEN clock_hour BETWEEN 15 AND 17 THEN 'AFTERNOON'
           WHEN clock_hour BETWEEN 18 AND 21 THEN 'EVENING'
           ELSE 'LATE'
         END,
         ((clock_hour - 5 + 24) % 24) + 1
  FROM generate_series(0, 23) AS hours(clock_hour)
  ON CONFLICT (tenant_key, hour_no) DO NOTHING;

  INSERT INTO openbeatz.ob_amount_type
    (tenant_key, amount_type_code, source_system, unit, revenue_relevance, sign_rule, category_code, description)
  SELECT p_tenant_key, seed.amount_type_code, seed.source_system, seed.unit, seed.revenue_relevance,
         seed.sign_rule, seed.category_code, seed.description
  FROM (VALUES
    ('TICKET_REVENUE', 'ticketpay', 'EUR_CENT', 'revenue', 'positive', 'TICKET', 'Ticket price of a sold ticket'),
    ('CUSTOMER_FEE', 'ticketpay', 'EUR_CENT', 'revenue_ancillary', 'positive', 'TICKET', 'Fee charged to the customer per ticket'),
    ('DISCOUNT', 'ticketpay', 'EUR_CENT', 'revenue_reduction', 'negative', 'TICKET', 'Discount granted on an order'),
    ('ORDER_VOLUME', 'ticketpay', 'EUR_CENT', 'memo', 'positive', 'TICKET', 'Order amount, memo item without revenue effect'),
    ('RESALE_VOLUME', 'ticketpay', 'EUR_CENT', 'memo', 'positive', 'TICKET', 'Volume of a ticket resale, never revenue'),
    ('REPERSONALIZATION_FEE', 'ticketpay', 'EUR_CENT', 'revenue_ancillary', 'positive', 'TICKET', 'Fee for changing the ticket holder'),
    ('PROVIDER_FEE', 'ticketpay', 'EUR_CENT', 'expense', 'positive', 'TICKET', 'Fee charged by the ticketing provider'),
    ('TICKET_REFUND', 'ticketpay', 'EUR_CENT', 'revenue_reduction', 'negative', 'TICKET', 'Ticket price returned after cancellation'),
    ('VARIANCE_NO_DOCUMENT', 'ticketpay', 'EUR_CENT', 'memo', 'signed', 'TICKET', 'Difference without a source document'),
    ('PAYMENT_RECEIVED', 'ticketpay', 'EUR_CENT', 'passthrough', 'positive', 'PAYMENT', 'Payment received from the customer'),
    ('PAYMENT_REFUNDED', 'ticketpay', 'EUR_CENT', 'passthrough', 'negative', 'PAYMENT', 'Payment returned to the customer'),
    ('PAYMENT_DERIVED', 'ticketpay', 'EUR_CENT', 'memo', 'positive', 'PAYMENT', 'Payment derived from the order without a payment record'),
    ('POS_SALE', 'get', 'CREDIT_REAL', 'revenue', 'positive', 'POS', 'Point-of-sale line paid with real credits'),
    ('POS_RETURN', 'get', 'CREDIT_REAL', 'revenue_reduction', 'negative', 'POS', 'Point-of-sale return'),
    ('POS_DISCOUNT', 'get', 'CREDIT_REAL', 'revenue_reduction', 'negative', 'POS', 'Point-of-sale discount'),
    ('POS_DIRECT_MONEY', 'get', 'EUR_CENT', 'revenue', 'positive', 'POS', 'Point-of-sale line paid directly in money'),
    ('DEPOSIT_ISSUED', 'get', 'CREDIT_REAL', 'deposit', 'positive', 'POS', 'Deposit charged for returnable items'),
    ('DEPOSIT_RETURNED', 'get', 'CREDIT_REAL', 'deposit', 'negative', 'POS', 'Deposit paid back'),
    ('DEPOSIT_MEMO', 'get', 'CREDIT_REAL', 'memo', 'positive', 'POS', 'Deposit memo line without cash effect'),
    ('TIP', 'get', 'CREDIT_REAL', 'tip', 'positive', 'POS', 'Tip given at the point of sale'),
    ('TECHNICAL', 'get', 'CREDIT_REAL', 'memo', 'signed', 'POS', 'Technical booking without business meaning'),
    ('CREDIT_TOPUP_POS', 'get', 'CREDIT_REAL', 'liability', 'positive', 'CREDIT', 'Credit top-up at a point of sale'),
    ('CREDIT_PRELOAD_ONLINE', 'get', 'CREDIT_REAL', 'liability', 'positive', 'CREDIT', 'Credit preloaded online'),
    ('CREDIT_PRELOAD_TICKET', 'get', 'CREDIT_REAL', 'liability', 'positive', 'CREDIT', 'Credit preloaded with a ticket'),
    ('CREDIT_GIFT_AT_ENTRY', 'get', 'CREDIT_GIFT', 'liability', 'positive', 'CREDIT', 'Gift credit granted at entry'),
    ('CREDIT_API_CORRECTION', 'get', 'CREDIT_REAL', 'memo', 'signed', 'CREDIT', 'Credit correction posted through the interface'),
    ('CREDIT_TRANSFER', 'get', 'CREDIT_REAL', 'liability', 'signed', 'CREDIT', 'Credit moved between chips'),
    ('CREDIT_RESTORE', 'get', 'CREDIT_REAL', 'liability', 'signed', 'CREDIT', 'Credit restored after a chip exchange'),
    ('CREDIT_PAYOUT', 'get', 'CREDIT_REAL', 'liability', 'negative', 'CREDIT', 'Credit paid out to the customer'),
    ('VOUCHER_SOLD', 'ticketpay', 'EUR_CENT', 'liability', 'positive', 'OTHER', 'Voucher sold, liability until redeemed'),
    ('DONATION', 'ticketpay', 'EUR_CENT', 'passthrough', 'positive', 'OTHER', 'Donation collected for a third party')
  ) AS seed(amount_type_code, source_system, unit, revenue_relevance, sign_rule, category_code, description)
  ON CONFLICT (tenant_key, amount_type_code) DO NOTHING;

  INSERT INTO openbeatz_analytics.ob_quality_check
    (tenant_key, check_code, check_class, scope, severity, description, applies_to_job, status)
  SELECT p_tenant_key, seed.check_code, seed.check_class, seed.scope, seed.severity, seed.description,
         CASE WHEN seed.check_class = 'reconciliation' THEN 'reconciliation' ELSE 'quality_gate' END,
         'planned'
  FROM (VALUES
    ('Q-01', 'quality_gate', 'edition', 'blocking', 'Completeness: fact rows equal source rows per edition and resource, against the control totals'),
    ('Q-02', 'quality_gate', 'edition', 'blocking', 'Every fact row has an edition and no unknown reference'),
    ('Q-03', 'quality_gate', 'edition', 'blocking', 'Sold tickets and ticket revenue per edition for the active version'),
    ('Q-04', 'quality_gate', 'edition', 'blocking', 'Valid tickets: TicketPAY against GET, differences are listed'),
    ('Q-05', 'quality_gate', 'edition', 'blocking', 'Point of sale per project against the control totals'),
    ('Q-06', 'quality_gate', 'edition', 'blocking', 'Credit bridge and top-ups against the control totals'),
    ('Q-07', 'quality_gate', 'edition', 'blocking', 'Bridge between TicketPAY and GET without duplicates'),
    ('Q-08', 'quality_gate', 'edition', 'warning', 'Check-in agreement TicketPAY against GET of at least 99.5 percent'),
    ('Q-09', 'quality_gate', 'all', 'blocking', 'No unclassified sale kind, order or ticket status, channel, payment method or GET class'),
    ('Q-10', 'quality_gate', 'edition', 'blocking', 'Sum of every aggregate equals the sum of the facts'),
    ('Q-11', 'quality_gate', 'edition', 'warning', 'Business day boundary: share of point-of-sale transactions between 04:00 and 05:59'),
    ('Q-12', 'privacy_gate', 'all', 'blocking', 'Plain-text guard: no personal data pattern in analytics text columns'),
    ('Q-13', 'quality_gate', 'all', 'blocking', 'Idempotence: a second run with the same input leaves all partitions unchanged'),
    ('Q-14', 'quality_gate', 'edition', 'warning', 'Category resolved: unresolved only for technical lines'),
    ('Q-15', 'quality_gate', 'edition', 'warning', 'Add-on parents under invitation, resale and other non-purchase orders'),
    ('Q-16', 'quality_gate', 'edition', 'blocking', 'Lifecycle balance equals Q-03'),
    ('Q-17', 'quality_gate', 'edition', 'blocking', 'Cashless items per event kind equal Q-05 and Q-06'),
    ('Q-18', 'quality_gate', 'edition', 'blocking', 'Counter items reference an item of the same resource and edition'),
    ('Q-19', 'quality_gate', 'edition', 'blocking', 'Reference values per process for invitations, resale, repersonalization and cancellation'),
    ('Q-20', 'quality_gate', 'all', 'blocking', 'Identity run published over all editions without a protection breach'),
    ('Q-21', 'quality_gate', 'edition', 'blocking', 'Customer conservation: sums over customers equal sums over items'),
    ('Q-22', 'privacy_gate', 'all', 'blocking', 'No snapshot or segment for merged, blocked or erased customers'),
    ('Q-23', 'quality_gate', 'edition', 'warning', 'Plausibility of repeat buyers, returning visitors and rebuy rate'),
    ('Q-24', 'quality_gate', 'edition', 'warning', 'Report generator against views (acceptance)'),
    ('Q-25', 'privacy_gate', 'all', 'blocking', 'Minimum cell size in all customer views and cohort cells'),
    ('Q-26', 'quality_gate', 'edition', 'warning', 'Category drift in GET, compared over the canonical category'),
    ('Q-27', 'quality_gate', 'edition', 'blocking', 'Test and reference events appear in no measure'),
    ('Q-28', 'quality_gate', 'edition', 'warning', 'Assignment share per role and edition; conflicts between manual link and cluster'),
    ('Q-29', 'quality_gate', 'edition', 'warning', 'Share of cashless revenue attributable to persons of at least 94 percent'),
    ('Q-30', 'quality_gate', 'edition', 'blocking', 'Fact equals document per source record (from migration 0018)'),
    ('R-TP-01', 'reconciliation', 'edition', 'blocking', 'Order identity: order amount equals ticket prices plus fees minus discount'),
    ('R-TP-02', 'reconciliation', 'edition', 'blocking', 'Payment coverage per channel and month of at least 99.5 percent'),
    ('R-TP-03', 'reconciliation', 'edition', 'warning', 'Payment minus refund equals the expected amount'),
    ('R-TP-04', 'reconciliation', 'edition', 'blocking', 'Fee pairs complete and every fee kind released'),
    ('R-TP-05', 'reconciliation', 'edition', 'warning', 'Paid but not completed orders, listed'),
    ('R-TP-06', 'reconciliation', 'edition', 'warning', 'Refunds against cancellations'),
    ('R-GET-01', 'reconciliation', 'edition', 'blocking', 'Credit bridge equals zero'),
    ('R-GET-02', 'reconciliation', 'edition', 'blocking', 'Money equals credits for point-of-sale top-up and payout'),
    ('R-GET-03', 'reconciliation', 'edition', 'blocking', 'Header equals lines for Ok and Refunded'),
    ('R-GET-04', 'reconciliation', 'edition', 'warning', 'Negative session balances, listed'),
    ('R-GET-05', 'reconciliation', 'edition', 'blocking', 'Deposit returned does not exceed deposit issued in pieces'),
    ('R-X-04', 'reconciliation', 'edition', 'warning', 'Ticket value activation against GET ticket real credits')
  ) AS seed(check_code, check_class, scope, severity, description)
  ON CONFLICT (tenant_key, check_code) DO NOTHING;

  INSERT INTO openbeatz_analytics.ob_kpi_calc_version
    (tenant_key, calc_version_code, description, recency_thresholds, frequency_thresholds, monetary_thresholds_cents)
  VALUES (
    p_tenant_key, 'KPI-2026.1', 'Initial rules of the analytics lifecycle specification, awaiting approval',
    ARRAY[0, 1, 2, 3], ARRAY[5, 4, 3, 2], ARRAY[60000, 35000, 20000, 10000]::bigint[]
  )
  ON CONFLICT (tenant_key, calc_version_code) DO NOTHING;

  -- Children are added only while the version is still a draft (approved versions are frozen).
  INSERT INTO openbeatz_analytics.ob_kpi_calc_version_rfm_map (tenant_key, calc_version_code, line_no, rfm_pattern, segment_code)
  SELECT p_tenant_key, 'KPI-2026.1', seed.line_no, seed.rfm_pattern, seed.segment_code
  FROM (VALUES
    (1, '5[45][45]', 'CHAMPION'),
    (2, '[45][345][345]', 'LOYAL'),
    (3, '5[12].', 'NEW'),
    (4, '3[345].', 'AT_RISK'),
    (5, '2.[345]', 'CANT_LOSE'),
    (6, '2..', 'HIBERNATING'),
    (7, '1..', 'LOST'),
    (8, '...', 'OTHER')
  ) AS seed(line_no, rfm_pattern, segment_code)
  WHERE EXISTS (
    SELECT 1 FROM openbeatz_analytics.ob_kpi_calc_version AS version
    WHERE version.tenant_key = p_tenant_key AND version.calc_version_code = 'KPI-2026.1' AND version.status = 'draft'
  )
  ON CONFLICT (tenant_key, calc_version_code, line_no) DO NOTHING;

  INSERT INTO openbeatz_analytics.ob_kpi_definition
    (tenant_key, kpi_code, calc_version_code, caption, grain, unit, additive, source_view, status)
  SELECT p_tenant_key, seed.kpi_code, 'KPI-2026.1', seed.caption, seed.grain, seed.unit, seed.additive,
         seed.source_view, 'planned'
  FROM (VALUES
    ('T-SOLD', 'Sold tickets', 'edition', 'COUNT', 'full', 'v_fact_ticket_line'),
    ('T-REV', 'Ticket revenue', 'edition', 'EUR_CENT', 'full', 'v_fact_ticket_line'),
    ('T-VALID', 'Valid tickets', 'edition', 'COUNT', 'none', 'v_fact_ticket_line'),
    ('T-CANC-TKT', 'Cancelled tickets', 'edition', 'COUNT', 'full', 'v_fact_ticket_line'),
    ('T-RESALE-CNT', 'Resold tickets', 'edition', 'COUNT', 'full', 'v_fact_sales_order'),
    ('T-ADDON-ORD', 'Add-on orders', 'edition', 'COUNT', 'full', 'v_fact_sales_order'),
    ('O-MAIN-ORD', 'Main orders', 'edition', 'COUNT', 'none', 'v_fact_sales_order'),
    ('F-CUST-FEE', 'Customer fee', 'edition', 'EUR_CENT', 'full', 'v_fact_ticket_line'),
    ('F-DISCOUNT', 'Discount', 'edition', 'EUR_CENT', 'full', 'v_fact_ticket_line'),
    ('F-PROV-FEE', 'Provider fee', 'edition', 'EUR_CENT', 'full', 'v_fact_fee_line'),
    ('F-ORDER-VOL', 'Order volume (memo item)', 'edition', 'EUR_CENT', 'full', 'v_fact_sales_order'),
    ('P-PAY', 'Payments', 'edition', 'EUR_CENT', 'full', 'v_fact_payment'),
    ('P-REFUND', 'Refunds', 'edition', 'EUR_CENT', 'full', 'v_fact_payment'),
    ('A-CHECKIN-RATE', 'Check-in rate of valid admissions', 'edition', 'PERCENT', 'none', 'v_fact_admission'),
    ('A-DAILY-CHIPS', 'Distinct chips at the access control per festival day', 'edition_day', 'COUNT', 'none', 'v_fact_checkin_event'),
    ('G-POS-REV', 'Point-of-sale revenue', 'edition', 'CREDIT_REAL', 'full', 'v_fact_pos_line'),
    ('G-DEPOSIT', 'Deposit issued', 'edition', 'CREDIT_REAL', 'full', 'v_fact_pos_line'),
    ('G-TIP', 'Tips', 'edition', 'CREDIT_REAL', 'full', 'v_fact_pos_line'),
    ('G-RETURN', 'Point-of-sale returns', 'edition', 'CREDIT_REAL', 'full', 'v_fact_pos_line'),
    ('G-DISCOUNT', 'Point-of-sale discounts', 'edition', 'CREDIT_REAL', 'full', 'v_fact_pos_line'),
    ('G-TOPUP', 'Credit top-ups', 'edition', 'CREDIT_REAL', 'full', 'v_fact_credit_movement'),
    ('G-GIFT-ENTRY', 'Gift credit at entry', 'edition', 'CREDIT_GIFT', 'full', 'v_fact_credit_movement'),
    ('G-PAYOUT', 'Credit payouts', 'edition', 'CREDIT_REAL', 'full', 'v_fact_credit_movement'),
    ('G-CHIPS', 'Chips with a session', 'edition', 'COUNT', 'none', 'v_fact_chip_session')
  ) AS seed(kpi_code, caption, grain, unit, additive, source_view)
  WHERE EXISTS (
    SELECT 1 FROM openbeatz_analytics.ob_kpi_calc_version AS version
    WHERE version.tenant_key = p_tenant_key AND version.calc_version_code = 'KPI-2026.1' AND version.status = 'draft'
  )
  ON CONFLICT (tenant_key, kpi_code, calc_version_code) DO NOTHING;
END;
$$;
--> statement-breakpoint
-- Read views. The default view shows only the published partition of the default approved calc version;
-- the by_version view shows the published partition per calc version. Both are tenant filtered.
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_sales_order WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_sales_order AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50076
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_sales_order_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_sales_order AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50076
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_ticket_line WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_ticket_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50077
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_ticket_line_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_ticket_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50077
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_fee_line WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_fee_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50078
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_fee_line_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_fee_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50078
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_payment WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_payment AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50079
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_payment_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_payment AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50079
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_pos_line WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_pos_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50080
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_pos_line_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_pos_line AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50080
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_credit_movement WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_credit_movement AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50081
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_credit_movement_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_credit_movement AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50081
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_checkin_event WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_checkin_event AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50082
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_checkin_event_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_checkin_event AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50082
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_admission WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_admission AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50083
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_admission_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_admission AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50083
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_chip_session WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_chip_session AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50084
JOIN openbeatz_analytics.ob_kpi_calc_version AS calc_version
  ON calc_version.tenant_key = fact.tenant_key
 AND calc_version.calc_version_code = fact.calc_version_code
 AND calc_version.is_default
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
CREATE VIEW openbeatz_analytics.v_fact_chip_session_by_version WITH (security_barrier = true, security_invoker = false) AS
SELECT fact.*
FROM openbeatz_analytics.ob_fact_chip_session AS fact
JOIN openbeatz_analytics.ob_calc_partition_current AS current_partition
  ON current_partition.tenant_key = fact.tenant_key
 AND current_partition.calc_run_row_id = fact.calc_run_row_id
 AND current_partition.calc_version_code = fact.calc_version_code
 AND current_partition.edition_event_row_id = fact.edition_event_row_id
 AND current_partition.object_no = 50084
WHERE fact.tenant_key = current_setting('app.tenant_key', true);
--> statement-breakpoint
DO $$
DECLARE
  target_schema TEXT;
  target_table TEXT;
BEGIN
  FOR target_schema, target_table IN
    SELECT schema_name, table_name FROM (VALUES
      ('openbeatz', 'ob_amount_type'),
      ('openbeatz_analytics', 'ob_calc_partition_current'),
      ('openbeatz_sync', 'ob_calc_run'),
      ('openbeatz_sync', 'ob_calc_run_partition'),
      ('openbeatz_analytics', 'ob_dim_date'),
      ('openbeatz_analytics', 'ob_dim_hour'),
      ('openbeatz_analytics', 'ob_edition_data_coverage'),
      ('openbeatz_analytics', 'ob_fact_admission'),
      ('openbeatz_analytics', 'ob_fact_checkin_event'),
      ('openbeatz_analytics', 'ob_fact_chip_session'),
      ('openbeatz_analytics', 'ob_fact_credit_movement'),
      ('openbeatz_analytics', 'ob_fact_fee_line'),
      ('openbeatz_analytics', 'ob_fact_payment'),
      ('openbeatz_analytics', 'ob_fact_pos_line'),
      ('openbeatz_analytics', 'ob_fact_sales_order'),
      ('openbeatz_analytics', 'ob_fact_ticket_line'),
      ('openbeatz_analytics', 'ob_kpi_calc_version'),
      ('openbeatz_analytics', 'ob_kpi_calc_version_rfm_map'),
      ('openbeatz_analytics', 'ob_kpi_definition'),
      ('openbeatz_analytics', 'ob_quality_check'),
      ('openbeatz_analytics', 'ob_quality_check_result'),
      ('openbeatz_analytics', 'ob_source_control_total')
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
-- Seed the foundation data for tenants that already exist (new tenants call the seed function on onboarding).
-- The tenants are read while row level security is not forced: a table owner without BYPASSRLS
-- sees no row of a forced table while app.tenant_key is unset, and the loop would silently seed nothing.
-- Forcing is restored right after the tenant list has been collected.
ALTER TABLE openbeatz.ob_event NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE openbeatz.ob_customer NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE openbeatz_sync.ob_import_run NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TEMPORARY TABLE ob_analytics_existing_tenant AS
SELECT tenant_key FROM openbeatz.ob_event
UNION
SELECT tenant_key FROM openbeatz.ob_customer
UNION
SELECT tenant_key FROM openbeatz_sync.ob_import_run;
--> statement-breakpoint
ALTER TABLE openbeatz.ob_event FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE openbeatz.ob_customer FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE openbeatz_sync.ob_import_run FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
DECLARE
  existing_tenant TEXT;
  previous_tenant TEXT := current_setting('app.tenant_key', true);
BEGIN
  FOR existing_tenant IN SELECT tenant_key FROM ob_analytics_existing_tenant ORDER BY 1
  LOOP
    PERFORM set_config('app.tenant_key', existing_tenant, true);
    PERFORM openbeatz_analytics.seed_analytics_foundation(existing_tenant);
  END LOOP;
  PERFORM set_config('app.tenant_key', COALESCE(previous_tenant, ''), true);
END
$$;
--> statement-breakpoint
DROP TABLE ob_analytics_existing_tenant;
--> statement-breakpoint
-- Functions are callable by the job roles only; the publish and purge functions are the sole write path for
-- publication state. Grants to roles that do not exist yet are applied by bootstrap-roles.sql.
REVOKE ALL ON FUNCTION openbeatz_analytics.publish_calc_run(UUID, BIGINT) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION openbeatz_analytics.purge_calc_run(UUID) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION openbeatz_analytics.seed_analytics_foundation(TEXT) FROM PUBLIC;

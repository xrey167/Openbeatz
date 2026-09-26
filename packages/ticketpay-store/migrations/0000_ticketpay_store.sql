-- Independent TicketPAY Store foundation. This migration deliberately creates
-- no Odoo, GET, or existing analytics-store objects.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
--> statement-breakpoint
CREATE SCHEMA "ticketpay_analytics";
--> statement-breakpoint
CREATE SCHEMA "ticketpay_history";
--> statement-breakpoint
CREATE SCHEMA "ticketpay_ledger";
--> statement-breakpoint
CREATE SCHEMA "ticketpay";
--> statement-breakpoint
CREATE SCHEMA "ticketpay_sync";
--> statement-breakpoint
CREATE TABLE "ticketpay_analytics"."tp_campaign_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid,
	"campaign_row_id" uuid NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"sales" integer DEFAULT 0 NOT NULL,
	"conversion_rate" numeric,
	"revenue_cents" bigint,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "tp_campaign_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_campaign_daily_metric_tenant_date_campaign_unique" UNIQUE("tenant_key","metric_date","campaign_row_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_analytics"."tp_event_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid NOT NULL,
	"currency_code" text,
	"order_count" integer DEFAULT 0 NOT NULL,
	"ticket_issued_count" integer DEFAULT 0 NOT NULL,
	"ticket_cancelled_count" integer DEFAULT 0 NOT NULL,
	"check_in_count" integer DEFAULT 0 NOT NULL,
	"visitor_count" integer,
	"gross_amount_cents" bigint DEFAULT 0 NOT NULL,
	"fee_amount_cents" bigint DEFAULT 0 NOT NULL,
	"donation_amount_cents" bigint DEFAULT 0 NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "tp_event_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_event_daily_metric_tenant_date_event_currency_unique" UNIQUE("tenant_key","metric_date","event_row_id","currency_code")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_analytics"."tp_finance_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid,
	"currency_code" text NOT NULL,
	"source_gross_amount_cents" bigint DEFAULT 0 NOT NULL,
	"source_fee_amount_cents" bigint DEFAULT 0 NOT NULL,
	"source_donation_amount_cents" bigint DEFAULT 0 NOT NULL,
	"reconciled_amount_cents" bigint,
	"variance_amount_cents" bigint,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "tp_finance_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_finance_daily_metric_tenant_date_event_currency_unique" UNIQUE("tenant_key","metric_date","event_row_id","currency_code")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_analytics"."tp_product_daily_metric" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"metric_date" date NOT NULL,
	"event_row_id" uuid,
	"product_row_id" uuid NOT NULL,
	"currency_code" text,
	"sold_count" integer DEFAULT 0 NOT NULL,
	"cancelled_count" integer DEFAULT 0 NOT NULL,
	"checked_in_count" integer DEFAULT 0 NOT NULL,
	"gross_amount_cents" bigint DEFAULT 0 NOT NULL,
	"calculated_from_run_row_id" uuid NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "tp_product_daily_metric_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_product_daily_metric_tenant_date_product_currency_unique" UNIQUE("tenant_key","metric_date","product_row_id","currency_code")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_ledger"."tp_posting_group" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_revision_row_id" uuid NOT NULL,
	"event_row_id" uuid,
	"operation_kind" text NOT NULL,
	"is_opening_balance" boolean DEFAULT false NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_posting_group_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_posting_group_tenant_revision_operation_unique" UNIQUE("tenant_key","source_revision_row_id","operation_kind")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_ledger"."tp_posting_line" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"entry_no" bigint NOT NULL,
	"posting_group_row_id" uuid NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_revision_row_id" uuid NOT NULL,
	"event_row_id" uuid,
	"shop_row_id" uuid,
	"order_row_id" uuid,
	"transaction_row_id" uuid,
	"ticket_row_id" uuid,
	"product_row_id" uuid,
	"cancellation_row_id" uuid,
	"voucher_row_id" uuid,
	"donation_row_id" uuid,
	"fee_row_id" uuid,
	"posting_kind" text NOT NULL,
	"posting_leg" integer DEFAULT 1 NOT NULL,
	"ticket_delta" integer DEFAULT 0 NOT NULL,
	"holder_delta" integer DEFAULT 0 NOT NULL,
	"check_in_delta" integer DEFAULT 0 NOT NULL,
	"gross_amount_cents" bigint,
	"fee_amount_cents" bigint,
	"donation_amount_cents" bigint,
	"source_amount" numeric,
	"currency_code" text,
	"financial_status" text DEFAULT 'source_observed' NOT NULL,
	"reversal_of_row_id" uuid,
	"transfer_group_id" uuid,
	"effective_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_posting_line_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_posting_line_tenant_entry_unique" UNIQUE("tenant_key","entry_no"),
	CONSTRAINT "tp_posting_line_tenant_revision_kind_leg_unique" UNIQUE("tenant_key","source_revision_row_id","posting_kind","posting_leg")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_history"."tp_source_record" (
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
	CONSTRAINT "tp_source_record_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_source_record_tenant_resource_source_unique" UNIQUE("tenant_key","resource","source_id"),
	CONSTRAINT "tp_source_record_tenant_resource_hmac_unique" UNIQUE("tenant_key","resource","source_hmac")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_history"."tp_source_revision" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"sync_run_row_id" uuid NOT NULL,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone NOT NULL,
	"projection_hash" text NOT NULL,
	"projection" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_source_revision_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_source_revision_tenant_record_hash_unique" UNIQUE("tenant_key","source_record_row_id","projection_hash")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_sync"."tp_sync_run" (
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
	CONSTRAINT "tp_sync_run_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_sync_run_tenant_scope_fence_unique" UNIQUE("tenant_key","scope_row_id","fence")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_sync"."tp_resource_capability" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"resource" text NOT NULL,
	"import_enabled" boolean DEFAULT false NOT NULL,
	"contract_state" text DEFAULT 'unverified' NOT NULL,
	"last_validated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_resource_capability_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_resource_capability_tenant_resource_unique" UNIQUE("tenant_key","resource")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_sync"."tp_sync_cursor" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"resource" text NOT NULL,
	"event_source_id" text,
	"cursor_value" text,
	"last_source_updated_at" timestamp with time zone,
	"last_sync_run_row_id" uuid,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_sync_cursor_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_sync_cursor_tenant_resource_event_unique" UNIQUE("tenant_key","resource","event_source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay_sync"."tp_sync_scope" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"discovery_mode" text DEFAULT 'all_account_events' NOT NULL,
	"scope_hash" text NOT NULL,
	"active_resources" text[] NOT NULL,
	"discovered_at" timestamp with time zone NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tp_sync_scope_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_sync_scope_tenant_hash_unique" UNIQUE("tenant_key","scope_hash")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_campaign" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"name" text,
	"name_de" text,
	"name_en" text,
	"description" text,
	"campaign_link" text,
	"clicks" integer,
	"sales" integer,
	"conversion_rate" numeric,
	"average_cart" numeric,
	"average_cart_cents" bigint,
	"revenue" numeric,
	"revenue_cents" bigint,
	CONSTRAINT "tp_campaign_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_campaign_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_campaign_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_cancellation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"cancellation_type" text,
	"action" text,
	"related_source_id" text,
	"related_resource" text,
	"related_record_row_id" uuid,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "tp_cancellation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_cancellation_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_cancellation_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_donation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"order_source_id" text,
	"order_row_id" uuid,
	"status" text,
	"amount" numeric,
	"amount_cents" bigint,
	"currency_code" text,
	CONSTRAINT "tp_donation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_donation_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_donation_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_employee" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"status" text,
	"role" text,
	CONSTRAINT "tp_employee_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_employee_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_employee_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_event" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"name_de" text,
	"name_en" text,
	"status" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"location_name" text,
	"location_address" text,
	"homepage" text,
	"logo_url" text,
	CONSTRAINT "tp_event_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_event_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_event_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_fee" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"order_source_id" text,
	"order_row_id" uuid,
	"status" text,
	"fee_name" text,
	"fee_type" text,
	"amount" numeric,
	"amount_cents" bigint,
	"rate" numeric,
	"quantity" numeric,
	"volume_amount" numeric,
	"volume_amount_cents" bigint,
	"currency_code" text,
	"payout" boolean,
	"payout_completed" boolean,
	CONSTRAINT "tp_fee_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_fee_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_fee_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_product" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"product_type" text,
	"name_de" text,
	"name_en" text,
	"status" text,
	"amount" numeric,
	"amount_cents" bigint,
	"pos_amount" numeric,
	"pos_amount_cents" bigint,
	"customer_fees_cents" bigint,
	"webmaster_fees_cents" bigint,
	"vat_percentage" numeric,
	"article_group" jsonb,
	"article_variant" jsonb,
	"sales_start" timestamp with time zone,
	"sales_end" timestamp with time zone,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	CONSTRAINT "tp_product_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_product_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_product_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_shop" (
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
	"name_de" text,
	"name_en" text,
	"title" text,
	"city" text,
	"country" text,
	"country_code" text,
	"postal_code" text,
	"status" text,
	CONSTRAINT "tp_shop_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_shop_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_shop_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_shop_order" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"parent_order_source_id" text,
	"parent_order_row_id" uuid,
	"status" text,
	"paid" boolean,
	"channel" text,
	"amount" numeric,
	"amount_cents" bigint,
	"currency_code" text,
	"bill_number" text,
	CONSTRAINT "tp_shop_order_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_shop_order_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_shop_order_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_sold_article" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"order_source_id" text,
	"order_row_id" uuid,
	"product_source_id" text,
	"product_row_id" uuid,
	"status" text,
	"channel" text,
	"amount" numeric,
	"amount_cents" bigint,
	"currency_code" text,
	CONSTRAINT "tp_sold_article_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_sold_article_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_sold_article_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_ticket" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"order_source_id" text,
	"order_row_id" uuid,
	"product_source_id" text,
	"product_row_id" uuid,
	"status" text,
	"paid" boolean,
	"checked_in" boolean,
	"checked_out" boolean,
	"checked_in_at" timestamp with time zone,
	"checked_out_at" timestamp with time zone,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"ticket_type" text,
	"source_item_type" text,
	"amount" numeric,
	"amount_cents" bigint,
	"price" numeric,
	"price_cents" bigint,
	CONSTRAINT "tp_ticket_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_ticket_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_ticket_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_transaction" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"order_source_id" text,
	"order_row_id" uuid,
	"status" text,
	"country" text,
	"payment_handle" text,
	"payment_handle_type" text,
	"channel" text,
	"transaction_type" text,
	"payout" boolean,
	"payout_completed" boolean,
	"amount" numeric,
	"amount_cents" bigint,
	"currency_code" text,
	CONSTRAINT "tp_transaction_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_transaction_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_transaction_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_visitor_snapshot" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"metric_date" date,
	"today" integer,
	"yesterday" integer,
	"last_7_days" integer,
	"last_30_days" integer,
	"last_90_days" integer,
	"total" integer,
	CONSTRAINT "tp_visitor_snapshot_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_visitor_snapshot_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_visitor_snapshot_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
CREATE TABLE "ticketpay"."tp_voucher" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"event_source_id" text,
	"event_row_id" uuid,
	"shop_source_id" text,
	"shop_row_id" uuid,
	"status" text,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"balance" numeric,
	"balance_cents" bigint,
	"refund_amount" numeric,
	"refund_amount_cents" bigint,
	"currency_code" text,
	CONSTRAINT "tp_voucher_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_voucher_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "tp_voucher_tenant_source_id_unique" UNIQUE("tenant_key","source_id")
);
--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_campaign_daily_metric" ADD CONSTRAINT "tp_campaign_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_campaign_daily_metric" ADD CONSTRAINT "tp_campaign_daily_metric_campaign_tenant_fk" FOREIGN KEY ("tenant_key","campaign_row_id") REFERENCES "ticketpay"."tp_campaign"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_campaign_daily_metric" ADD CONSTRAINT "tp_campaign_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_event_daily_metric" ADD CONSTRAINT "tp_event_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_event_daily_metric" ADD CONSTRAINT "tp_event_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_finance_daily_metric" ADD CONSTRAINT "tp_finance_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_finance_daily_metric" ADD CONSTRAINT "tp_finance_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_product_daily_metric" ADD CONSTRAINT "tp_product_daily_metric_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_product_daily_metric" ADD CONSTRAINT "tp_product_daily_metric_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "ticketpay"."tp_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_product_daily_metric" ADD CONSTRAINT "tp_product_daily_metric_run_tenant_fk" FOREIGN KEY ("tenant_key","calculated_from_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_group" ADD CONSTRAINT "tp_posting_group_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_group" ADD CONSTRAINT "tp_posting_group_revision_tenant_fk" FOREIGN KEY ("tenant_key","source_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_group" ADD CONSTRAINT "tp_posting_group_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_group_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id") REFERENCES "ticketpay_ledger"."tp_posting_group"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_revision_tenant_fk" FOREIGN KEY ("tenant_key","source_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_transaction_tenant_fk" FOREIGN KEY ("tenant_key","transaction_row_id") REFERENCES "ticketpay"."tp_transaction"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_ticket_tenant_fk" FOREIGN KEY ("tenant_key","ticket_row_id") REFERENCES "ticketpay"."tp_ticket"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "ticketpay"."tp_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_cancellation_tenant_fk" FOREIGN KEY ("tenant_key","cancellation_row_id") REFERENCES "ticketpay"."tp_cancellation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_voucher_tenant_fk" FOREIGN KEY ("tenant_key","voucher_row_id") REFERENCES "ticketpay"."tp_voucher"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_donation_tenant_fk" FOREIGN KEY ("tenant_key","donation_row_id") REFERENCES "ticketpay"."tp_donation"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_fee_tenant_fk" FOREIGN KEY ("tenant_key","fee_row_id") REFERENCES "ticketpay"."tp_fee"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_reversal_tenant_fk" FOREIGN KEY ("tenant_key","reversal_of_row_id") REFERENCES "ticketpay_ledger"."tp_posting_line"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_record" ADD CONSTRAINT "tp_source_record_sync_run_tenant_fk" FOREIGN KEY ("tenant_key","last_sync_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_revision" ADD CONSTRAINT "tp_source_revision_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_revision" ADD CONSTRAINT "tp_source_revision_sync_run_tenant_fk" FOREIGN KEY ("tenant_key","sync_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_sync"."tp_sync_run" ADD CONSTRAINT "tp_sync_run_scope_tenant_fk" FOREIGN KEY ("tenant_key","scope_row_id") REFERENCES "ticketpay_sync"."tp_sync_scope"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_sync"."tp_sync_cursor" ADD CONSTRAINT "tp_sync_cursor_run_tenant_fk" FOREIGN KEY ("tenant_key","last_sync_run_row_id") REFERENCES "ticketpay_sync"."tp_sync_run"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_campaign" ADD CONSTRAINT "tp_campaign_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_campaign" ADD CONSTRAINT "tp_campaign_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_campaign" ADD CONSTRAINT "tp_campaign_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_cancellation" ADD CONSTRAINT "tp_cancellation_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_cancellation" ADD CONSTRAINT "tp_cancellation_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_cancellation" ADD CONSTRAINT "tp_cancellation_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_employee" ADD CONSTRAINT "tp_employee_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_employee" ADD CONSTRAINT "tp_employee_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_employee" ADD CONSTRAINT "tp_employee_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_event" ADD CONSTRAINT "tp_event_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_event" ADD CONSTRAINT "tp_event_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_event" ADD CONSTRAINT "tp_event_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" ADD CONSTRAINT "tp_product_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" ADD CONSTRAINT "tp_product_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" ADD CONSTRAINT "tp_product_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" ADD CONSTRAINT "tp_product_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop" ADD CONSTRAINT "tp_shop_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop" ADD CONSTRAINT "tp_shop_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_parent_tenant_fk" FOREIGN KEY ("tenant_key","parent_order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "ticketpay"."tp_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "ticketpay"."tp_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_order_tenant_fk" FOREIGN KEY ("tenant_key","order_row_id") REFERENCES "ticketpay"."tp_shop_order"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" ADD CONSTRAINT "tp_visitor_snapshot_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" ADD CONSTRAINT "tp_visitor_snapshot_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" ADD CONSTRAINT "tp_visitor_snapshot_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" ADD CONSTRAINT "tp_visitor_snapshot_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" ADD CONSTRAINT "tp_voucher_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" ADD CONSTRAINT "tp_voucher_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" ADD CONSTRAINT "tp_voucher_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" ADD CONSTRAINT "tp_voucher_shop_tenant_fk" FOREIGN KEY ("tenant_key","shop_row_id") REFERENCES "ticketpay"."tp_shop"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tp_event_daily_metric_tenant_event_date_idx" ON "ticketpay_analytics"."tp_event_daily_metric" USING btree ("tenant_key","event_row_id","metric_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_posting_group_tenant_effective_idx" ON "ticketpay_ledger"."tp_posting_group" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_posting_line_tenant_effective_idx" ON "ticketpay_ledger"."tp_posting_line" USING btree ("tenant_key","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_posting_line_tenant_ticket_effective_idx" ON "ticketpay_ledger"."tp_posting_line" USING btree ("tenant_key","ticket_row_id","effective_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_source_record_tenant_resource_seen_idx" ON "ticketpay_history"."tp_source_record" USING btree ("tenant_key","resource","last_observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_source_revision_tenant_record_observed_idx" ON "ticketpay_history"."tp_source_revision" USING btree ("tenant_key","source_record_row_id","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_sync_run_tenant_status_started_idx" ON "ticketpay_sync"."tp_sync_run" USING btree ("tenant_key","status","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_sync_scope_tenant_observed_idx" ON "ticketpay_sync"."tp_sync_scope" USING btree ("tenant_key","observed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_campaign_tenant_event_idx" ON "ticketpay"."tp_campaign" USING btree ("tenant_key","event_row_id");--> statement-breakpoint
CREATE INDEX "tp_cancellation_tenant_event_cancelled_idx" ON "ticketpay"."tp_cancellation" USING btree ("tenant_key","event_row_id","cancelled_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_event_tenant_start_idx" ON "ticketpay"."tp_event" USING btree ("tenant_key","starts_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_product_tenant_event_idx" ON "ticketpay"."tp_product" USING btree ("tenant_key","event_row_id");--> statement-breakpoint
CREATE INDEX "tp_shop_tenant_name_idx" ON "ticketpay"."tp_shop" USING btree ("tenant_key","name");--> statement-breakpoint
CREATE INDEX "tp_shop_order_tenant_event_created_idx" ON "ticketpay"."tp_shop_order" USING btree ("tenant_key","event_row_id","source_created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_ticket_tenant_event_checkin_idx" ON "ticketpay"."tp_ticket" USING btree ("tenant_key","event_row_id","checked_in_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_transaction_tenant_order_created_idx" ON "ticketpay"."tp_transaction" USING btree ("tenant_key","order_row_id","source_created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tp_visitor_snapshot_tenant_event_observed_idx" ON "ticketpay"."tp_visitor_snapshot" USING btree ("tenant_key","event_row_id","observed_at" DESC NULLS LAST);

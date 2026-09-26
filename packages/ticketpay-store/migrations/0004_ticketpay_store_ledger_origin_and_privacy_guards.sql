ALTER TABLE "ticketpay_ledger"."tp_posting_group" DROP CONSTRAINT "tp_posting_group_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_campaign" DROP CONSTRAINT "tp_campaign_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_cancellation" DROP CONSTRAINT "tp_cancellation_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" DROP CONSTRAINT "tp_donation_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_employee" DROP CONSTRAINT "tp_employee_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_event" DROP CONSTRAINT "tp_event_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" DROP CONSTRAINT "tp_fee_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" DROP CONSTRAINT "tp_product_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop" DROP CONSTRAINT "tp_shop_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" DROP CONSTRAINT "tp_shop_order_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" DROP CONSTRAINT "tp_sold_article_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" DROP CONSTRAINT "tp_ticket_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" DROP CONSTRAINT "tp_transaction_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" DROP CONSTRAINT "tp_visitor_snapshot_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" DROP CONSTRAINT "tp_voucher_source_revision_tenant_fk";
--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_revision" ADD COLUMN "changed_fields" text[] DEFAULT ARRAY[]::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_revision" ADD CONSTRAINT "tp_source_revision_tenant_row_record_unique" UNIQUE("tenant_key","row_id","source_record_row_id");--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_group" ADD CONSTRAINT "tp_posting_group_tenant_row_origin_unique" UNIQUE("tenant_key","row_id","source_record_row_id","source_revision_row_id");--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_group" ADD CONSTRAINT "tp_posting_group_revision_tenant_fk" FOREIGN KEY ("tenant_key","source_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay_ledger"."tp_posting_line" ADD CONSTRAINT "tp_posting_line_group_origin_tenant_fk" FOREIGN KEY ("tenant_key","posting_group_row_id","source_record_row_id","source_revision_row_id") REFERENCES "ticketpay_ledger"."tp_posting_group"("tenant_key","row_id","source_record_row_id","source_revision_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_campaign" ADD CONSTRAINT "tp_campaign_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_cancellation" ADD CONSTRAINT "tp_cancellation_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_donation" ADD CONSTRAINT "tp_donation_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_employee" ADD CONSTRAINT "tp_employee_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_event" ADD CONSTRAINT "tp_event_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_fee" ADD CONSTRAINT "tp_fee_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_product" ADD CONSTRAINT "tp_product_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop" ADD CONSTRAINT "tp_shop_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_sold_article" ADD CONSTRAINT "tp_sold_article_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD CONSTRAINT "tp_transaction_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_visitor_snapshot" ADD CONSTRAINT "tp_visitor_snapshot_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_voucher" ADD CONSTRAINT "tp_voucher_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "ticketpay_history"."tp_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Do not silently erase a payload or payment handle if this independent store
-- was populated before its first production release. The operator must use an
-- approved purge process; a fresh migration has only empty/default values.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM ticketpay_history.tp_source_revision
    WHERE projection <> '{}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Cannot remove tp_source_revision.projection while non-empty data exists; complete an approved purge first';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM ticketpay.tp_transaction
    WHERE payment_handle IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Cannot remove tp_transaction.payment_handle while data exists; complete an approved purge first';
  END IF;
END;
$$;
--> statement-breakpoint
ALTER TABLE "ticketpay_history"."tp_source_revision" DROP COLUMN "projection";--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" DROP COLUMN "payment_handle";--> statement-breakpoint

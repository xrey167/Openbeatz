ALTER TABLE "ticketpay"."tp_fee" ADD COLUMN "percentage" boolean;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "bill_number_hmac" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "payment_method_code" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "used_code_hmac" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "campaign_code" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "campaign_row_id" uuid;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD COLUMN "language_code" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "external_ticket_id_hmac" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "parent_ticket_source_id" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "parent_ticket_row_id" uuid;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "personalize" boolean;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "personalize_status" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "personalization_due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "ticket_name" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "original_price" numeric;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "original_price_cents" bigint;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "ticket_fee" numeric;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "ticket_fee_cents" bigint;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "vat_percentage" numeric;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_transaction" ADD COLUMN "payment_method_code" text;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" ADD CONSTRAINT "tp_shop_order_campaign_tenant_fk" FOREIGN KEY ("tenant_key","campaign_row_id") REFERENCES "ticketpay"."tp_campaign"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_parent_ticket_tenant_fk" FOREIGN KEY ("tenant_key","parent_ticket_row_id") REFERENCES "ticketpay"."tp_ticket"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tp_cancellation_tenant_related_source_idx" ON "ticketpay"."tp_cancellation" USING btree ("tenant_key","related_source_id");--> statement-breakpoint
CREATE INDEX "tp_fee_tenant_order_idx" ON "ticketpay"."tp_fee" USING btree ("tenant_key","order_row_id");--> statement-breakpoint
CREATE INDEX "tp_ticket_tenant_order_idx" ON "ticketpay"."tp_ticket" USING btree ("tenant_key","order_row_id");--> statement-breakpoint
CREATE INDEX "tp_ticket_tenant_parent_ticket_idx" ON "ticketpay"."tp_ticket" USING btree ("tenant_key","parent_ticket_row_id");--> statement-breakpoint
CREATE INDEX "tp_ticket_tenant_external_id_hmac_idx" ON "ticketpay"."tp_ticket" USING btree ("tenant_key","external_ticket_id_hmac");--> statement-breakpoint
-- Hand-written part (audit B5, B6, B7, H1, H2, H13, H15, H16, M2, M19).

-- 0001 forces row level security even for the table owner, and a migration
-- sets no app.tenant_key. Without lifting FORCE, every backfill UPDATE below
-- would silently touch 0 rows for an owner without BYPASSRLS (managed
-- PostgreSQL). FORCE is lifted only inside this migration's transaction
-- (same pattern as analytics-store 0002) and restored at the end. tp_ticket
-- is read by the cancellation backfill and needs the same treatment.
ALTER TABLE ticketpay.tp_shop_order NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_ticket NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_cancellation NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_campaign NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- B7: the column always held the translated payment method name, never a
-- handle type. The code itself goes to payment_method_code.
ALTER TABLE "ticketpay"."tp_transaction" RENAME COLUMN "payment_handle_type" TO "payment_method_label";--> statement-breakpoint

-- H1: invoice numbers are no longer stored in clear text. SQL cannot compute
-- the tenant HMAC (the secret lives only in the loader), so existing values
-- are discarded; the next import with mapping version 2 fills
-- bill_number_hmac from the API. Source revisions store hashes only.
UPDATE "ticketpay"."tp_shop_order" SET "bill_number" = NULL WHERE "bill_number" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_shop_order" DROP COLUMN "bill_number";--> statement-breakpoint

ALTER TABLE ticketpay.tp_shop_order
  ADD CONSTRAINT tp_shop_order_bill_number_hmac_format
  CHECK (bill_number_hmac IS NULL OR bill_number_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT tp_shop_order_used_code_hmac_format
  CHECK (used_code_hmac IS NULL OR used_code_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT tp_shop_order_payment_method_code_format
  CHECK (payment_method_code IS NULL OR payment_method_code ~ '^[A-Z]{2,8}$'),
  ADD CONSTRAINT tp_shop_order_language_code_format
  CHECK (language_code IS NULL OR language_code ~ '^[a-z]{2}$'),
  ADD CONSTRAINT tp_shop_order_campaign_code_valid
  CHECK (campaign_code IS NULL OR length(trim(campaign_code)) BETWEEN 1 AND 200);--> statement-breakpoint

ALTER TABLE ticketpay.tp_transaction
  ADD CONSTRAINT tp_transaction_payment_method_code_format
  CHECK (payment_method_code IS NULL OR payment_method_code ~ '^[A-Z]{2,8}$');--> statement-breakpoint

ALTER TABLE ticketpay.tp_ticket
  ADD CONSTRAINT tp_ticket_external_ticket_id_hmac_format
  CHECK (external_ticket_id_hmac IS NULL OR external_ticket_id_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT tp_ticket_parent_not_self
  CHECK (parent_ticket_source_id IS NULL OR parent_ticket_source_id <> source_id),
  ADD CONSTRAINT tp_ticket_channel_format
  CHECK (channel IS NULL OR channel ~ '^[a-z][a-z0-9_]{0,49}$'),
  ADD CONSTRAINT tp_ticket_personalize_status_format
  CHECK (personalize_status IS NULL OR personalize_status ~ '^[a-z][a-z0-9_]{0,49}$'),
  ADD CONSTRAINT tp_ticket_vat_percentage_range
  CHECK (vat_percentage IS NULL OR vat_percentage BETWEEN 0 AND 100);--> statement-breakpoint

-- Parent row ids (parent ticket, campaign, cancelled record) have no pair
-- CHECK: the loader writes the source id first and resolves (or clears) the
-- row id after every event, so a re-import must not fail in between.

-- B5: resolve the cancelled record per related_resource. The column has no
-- foreign key because it points to two tables; the loader repeats this after
-- every event.
UPDATE ticketpay.tp_cancellation AS c
   SET related_record_row_id = t.row_id
  FROM ticketpay.tp_ticket AS t
 WHERE c.related_resource = 'tickets'
   AND t.tenant_key = c.tenant_key
   AND t.source_id = c.related_source_id
   AND c.related_record_row_id IS DISTINCT FROM t.row_id;--> statement-breakpoint
UPDATE ticketpay.tp_cancellation AS c
   SET related_record_row_id = o.row_id
  FROM ticketpay.tp_shop_order AS o
 WHERE c.related_resource = 'shop_orders'
   AND o.tenant_key = c.tenant_key
   AND o.source_id = c.related_source_id
   AND c.related_record_row_id IS DISTINCT FROM o.row_id;--> statement-breakpoint

-- H16: TicketPAY reports campaign revenue (`revenue`, `sum_sales`) and the
-- average cart in cents. Mapping version 1 stored that cent value in the euro
-- column and multiplied it by 100 again for the cent column. Rows written by
-- version 1 with exactly that pattern are corrected in place and marked as
-- version 2; the next import rewrites them from the API anyway.
UPDATE ticketpay.tp_campaign
   SET revenue_cents = CASE
         WHEN revenue IS NOT NULL AND revenue_cents = round(revenue * 100) THEN round(revenue)::bigint
         ELSE revenue_cents
       END,
       revenue = CASE
         WHEN revenue IS NOT NULL AND revenue_cents = round(revenue * 100) THEN round(round(revenue) / 100, 2)
         ELSE revenue
       END,
       average_cart_cents = CASE
         WHEN average_cart IS NOT NULL AND average_cart_cents = round(average_cart * 100) THEN round(average_cart)::bigint
         ELSE average_cart_cents
       END,
       average_cart = CASE
         WHEN average_cart IS NOT NULL AND average_cart_cents = round(average_cart * 100) THEN round(round(average_cart) / 100, 2)
         ELSE average_cart
       END,
       mapping_version = 2
 WHERE mapping_version = 1
   AND (
     (revenue IS NOT NULL AND revenue_cents = round(revenue * 100))
     OR (average_cart IS NOT NULL AND average_cart_cents = round(average_cart * 100))
   );--> statement-breakpoint

ALTER TABLE ticketpay.tp_shop_order FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_ticket FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_cancellation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ticketpay.tp_campaign FORCE ROW LEVEL SECURITY;

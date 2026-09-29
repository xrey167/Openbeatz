ALTER TABLE "ticketpay"."tp_ticket" ADD COLUMN "barcode_hmac" text;--> statement-breakpoint
CREATE INDEX "tp_ticket_tenant_barcode_hmac_idx" ON "ticketpay"."tp_ticket" USING btree ("tenant_key","barcode_hmac");--> statement-breakpoint
ALTER TABLE "ticketpay"."tp_ticket" ADD CONSTRAINT "tp_ticket_barcode_hmac_format"
  CHECK (barcode_hmac IS NULL OR barcode_hmac ~ '^[a-f0-9]{64}$');

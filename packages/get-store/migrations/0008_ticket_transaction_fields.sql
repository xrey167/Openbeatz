-- Fail fast instead of queueing an ACCESS EXCLUSIVE lock request behind a running
-- loader (it would block every later reader). Applies to this transaction only.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD COLUMN "ticket_type_name_hmac" text;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD COLUMN "ticket_type_alias" text;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD COLUMN "has_company_name" boolean;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD COLUMN "real_credits" numeric;--> statement-breakpoint
ALTER TABLE "get"."get_ticket" ADD COLUMN "gift_credits" numeric;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD COLUMN "ticket_barcode_hmac" text;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD COLUMN "payment_name" text;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD COLUMN "payment_provider" text;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD COLUMN "payment_brand" text;--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD COLUMN "payment_variant" text;--> statement-breakpoint
CREATE INDEX "get_transaction_item_tenant_ticket_barcode_idx" ON "get"."get_transaction_item" USING btree ("tenant_key","ticket_barcode_hmac");--> statement-breakpoint
-- Hand-written part (audit H1, B7, M10, M15).

-- 0001 forces row level security even for the table owner, and a migration
-- sets no app.tenant_key. Without lifting FORCE, every backfill UPDATE below
-- would see 0 rows for an owner without BYPASSRLS (managed PostgreSQL) and the
-- following CHECKs would fail on the untouched rows. FORCE is lifted only
-- inside this migration's transaction (same pattern as analytics-store 0002)
-- and restored at the end of the hand-written part.
ALTER TABLE get.get_ticket NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_transaction_item NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- H1: `sourceName` of hand-made tickets names the staff member. Only the
-- integration name is kept; everything else becomes `manual`.
UPDATE get.get_ticket
   SET source_name = 'manual'
 WHERE source_name IS NOT NULL
   AND source_name <> 'manual'
   AND source_name !~ '^[A-Za-z]+Api_[0-9]+$';--> statement-breakpoint
ALTER TABLE get.get_ticket
  ADD CONSTRAINT get_ticket_source_name_valid
  CHECK (source_name IS NULL OR source_name = 'manual' OR source_name ~ '^[A-Za-z]+Api_[0-9]+$');--> statement-breakpoint

-- H1/M11: type names of tickets without integration origin can carry company
-- or person names. They are kept only for integration tickets; the loader
-- stores ticket_type_name_hmac for every ticket on the next import (SQL cannot
-- compute the tenant HMAC, so existing clear values are only removed).
UPDATE get.get_ticket
   SET ticket_type_name = NULL
 WHERE ticket_type_name IS NOT NULL
   AND (source_name IS NULL OR source_name !~ '^[A-Za-z]+Api_[0-9]+$');--> statement-breakpoint
ALTER TABLE get.get_ticket
  ADD CONSTRAINT get_ticket_type_name_integration_only
  CHECK (
    (ticket_type_name IS NULL AND ticket_type_alias IS NULL)
    OR source_name ~ '^[A-Za-z]+Api_[0-9]+$'
  ),
  ADD CONSTRAINT get_ticket_type_name_hmac_format
  CHECK (ticket_type_name_hmac IS NULL OR ticket_type_name_hmac ~ '^[a-f0-9]{64}$');--> statement-breakpoint

-- H1: the holder's company name becomes a flag.
UPDATE get.get_ticket
   SET has_company_name = (holder_company_name IS NOT NULL AND length(trim(holder_company_name)) > 0);--> statement-breakpoint
ALTER TABLE "get"."get_ticket" DROP COLUMN "holder_company_name";--> statement-breakpoint

-- H1: `productEan` of a TicketValidation position is the scanned ticket
-- barcode. It is stored only as HMAC in the shared `ticket-barcode` domain
-- (so it joins get_ticket.barcode_hmac and tp_ticket.barcode_hmac); existing
-- clear values are removed and come back as HMAC with the next import.
UPDATE get.get_transaction_item
   SET product_ean = NULL
 WHERE item_type = 'TicketValidation' AND product_ean IS NOT NULL;--> statement-breakpoint
ALTER TABLE get.get_transaction_item
  ADD CONSTRAINT get_transaction_item_ticket_barcode_hmac_format
  CHECK (ticket_barcode_hmac IS NULL OR ticket_barcode_hmac ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT get_transaction_item_validation_without_ean
  CHECK (item_type <> 'TicketValidation' OR product_ean IS NULL),
  ADD CONSTRAINT get_transaction_item_barcode_only_on_validation
  CHECK (ticket_barcode_hmac IS NULL OR item_type = 'TicketValidation');--> statement-breakpoint

-- H1: chip swaps and money transfers carry chip numbers in their position
-- name (e.g. "…, <tag> -> <tag>"). Chip numbers are identifiers of a person's
-- wristband and are replaced by a placeholder. Only these position types are
-- touched, so EAN or article numbers in the names of other positions survive.
-- The loader uses the same list (TAG_NUMBER_ITEM_TYPES).
UPDATE get.get_transaction_item
   SET name = regexp_replace(name, '\m[0-9A-Fa-f]{12,20}\M', '[tag]', 'g')
 WHERE item_type IN ('MoneyTransfer', 'TagRestoreToNewTagDest', 'TagRestoreToNewTagSrc')
   AND name ~ '\m[0-9A-Fa-f]{12,20}\M';--> statement-breakpoint
ALTER TABLE get.get_transaction_item
  ADD CONSTRAINT get_transaction_item_name_without_tag_number
  CHECK (
    name IS NULL
    OR item_type NOT IN ('MoneyTransfer', 'TagRestoreToNewTagDest', 'TagRestoreToNewTagSrc')
    OR name !~ '\m[0-9A-Fa-f]{12,20}\M'
  );--> statement-breakpoint

-- H1: a clear product_ean is kept only where it identifies a product
-- (SellProduct, TopupProduct: GTIN or PLU of a good). Every other position
-- type, including types GET adds later, stores no clear EAN; the loader uses
-- the same list (PRODUCT_EAN_ITEM_TYPES).
UPDATE get.get_transaction_item
   SET product_ean = NULL
 WHERE product_ean IS NOT NULL
   AND item_type NOT IN ('SellProduct', 'TopupProduct');--> statement-breakpoint
ALTER TABLE get.get_transaction_item
  ADD CONSTRAINT get_transaction_item_product_ean_types
  CHECK (product_ean IS NULL OR item_type IN ('SellProduct', 'TopupProduct'));--> statement-breakpoint

ALTER TABLE get.get_ticket FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_transaction_item FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- B7: payment method of a transaction; short labels only.
ALTER TABLE get.get_transaction
  ADD CONSTRAINT get_transaction_payment_fields_valid
  CHECK (
    (payment_name IS NULL OR length(payment_name) BETWEEN 1 AND 100)
    AND (payment_provider IS NULL OR length(payment_provider) BETWEEN 1 AND 100)
    AND (payment_brand IS NULL OR length(payment_brand) BETWEEN 1 AND 100)
    AND (payment_variant IS NULL OR length(payment_variant) BETWEEN 1 AND 100)
  );

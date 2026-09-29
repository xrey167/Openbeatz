ALTER TABLE "get"."get_product_variant" ALTER COLUMN "enable_field_query" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ALTER COLUMN "is_default" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD COLUMN "product_key" text;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD COLUMN "derivation" text DEFAULT 'provider' NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD COLUMN "variant_key" text;--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD COLUMN "derivation" text DEFAULT 'provider' NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD COLUMN "derivation" text DEFAULT 'provider' NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD COLUMN "derivation" text DEFAULT 'provider' NOT NULL;--> statement-breakpoint
ALTER TABLE "get"."get_product" ADD CONSTRAINT "get_product_derivation_check"
  CHECK (derivation IN ('provider', 'transaction_items'));--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD CONSTRAINT "get_product_variant_derivation_check"
  CHECK (derivation IN ('provider', 'transaction_items'));--> statement-breakpoint
ALTER TABLE "get"."get_product_variant" ADD CONSTRAINT "get_product_variant_provider_flags_check"
  CHECK (derivation <> 'provider' OR (enable_field_query IS NOT NULL AND is_default IS NOT NULL));--> statement-breakpoint
ALTER TABLE "get"."get_site" ADD CONSTRAINT "get_site_derivation_check"
  CHECK (derivation IN ('provider', 'transactions'));--> statement-breakpoint
ALTER TABLE "get"."get_unit" ADD CONSTRAINT "get_unit_derivation_check"
  CHECK (derivation IN ('provider', 'transactions'));

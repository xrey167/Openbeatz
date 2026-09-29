CREATE TABLE "get"."get_transaction_item" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"source_record_row_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"last_revision_row_id" uuid NOT NULL,
	"source_created_at" timestamp with time zone,
	"source_updated_at" timestamp with time zone,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"mapping_version" integer DEFAULT 1 NOT NULL,
	"transaction_source_id" text NOT NULL,
	"transaction_row_id" uuid NOT NULL,
	"item_ordinal" integer NOT NULL,
	"item_type" text NOT NULL,
	"product_source_id" text,
	"product_row_id" uuid,
	"product_variant_source_id" text,
	"product_variant_row_id" uuid,
	"product_key" text,
	"product_variant_key" text,
	"product_ean" text,
	"name" text,
	"item_count" numeric,
	"item_total_credits_gross" numeric,
	"item_real_credits_gross" numeric,
	"item_gift_credits_gross" numeric,
	"item_currency_value_gross" numeric,
	"tax_rate" numeric,
	"tax_rate_name" text,
	"accounting_category_source_id" text,
	"accounting_category_row_id" uuid,
	"accounting_category_name" text,
	CONSTRAINT "get_transaction_item_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "get_transaction_item_tenant_source_record_unique" UNIQUE("tenant_key","source_record_row_id"),
	CONSTRAINT "get_transaction_item_tenant_source_id_unique" UNIQUE("tenant_key","source_id"),
	CONSTRAINT "get_transaction_item_tenant_parent_ordinal_unique" UNIQUE("tenant_key","transaction_row_id","item_ordinal")
);
--> statement-breakpoint
ALTER TABLE "get"."get_transaction" ADD COLUMN "tag_session_hmac" text;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_source_record_tenant_fk" FOREIGN KEY ("tenant_key","source_record_row_id") REFERENCES "get_history"."get_source_record"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_source_revision_tenant_fk" FOREIGN KEY ("tenant_key","last_revision_row_id","source_record_row_id") REFERENCES "get_history"."get_source_revision"("tenant_key","row_id","source_record_row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_parent_tenant_fk" FOREIGN KEY ("tenant_key","transaction_row_id") REFERENCES "get"."get_transaction"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_product_tenant_fk" FOREIGN KEY ("tenant_key","product_row_id") REFERENCES "get"."get_product"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_variant_tenant_fk" FOREIGN KEY ("tenant_key","product_variant_row_id") REFERENCES "get"."get_product_variant"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_transaction_item" ADD CONSTRAINT "get_transaction_item_accounting_category_tenant_fk" FOREIGN KEY ("tenant_key","accounting_category_row_id") REFERENCES "get"."get_accounting_category"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "get_transaction_item_tenant_product_idx" ON "get"."get_transaction_item" USING btree ("tenant_key","product_row_id");--> statement-breakpoint
CREATE INDEX "get_transaction_tenant_tag_session_idx" ON "get"."get_transaction" USING btree ("tenant_key","tag_session_hmac");
--> statement-breakpoint

-- Transaction positions are a documented GET resource (`FinanceModel`).
ALTER TABLE get_sync.get_resource_capability
  DROP CONSTRAINT get_resource_capability_resource_valid,
  ADD CONSTRAINT get_resource_capability_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'transaction_items', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews'));

ALTER TABLE get_sync.get_sync_cursor
  DROP CONSTRAINT get_sync_cursor_resource_valid,
  ADD CONSTRAINT get_sync_cursor_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'transaction_items', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews'));

ALTER TABLE get_history.get_source_record
  DROP CONSTRAINT get_source_record_resource_valid,
  ADD CONSTRAINT get_source_record_resource_valid
  CHECK (resource IN ('projects', 'sites', 'areas', 'companies', 'units', 'fields', 'product_lists', 'products', 'product_variants', 'accounting_categories', 'tickets', 'transactions', 'transaction_items', 'tax_rates', 'tag_assignments', 'tag_blacklists', 'tag_changes', 'tag_change_items', 'ticket_changes', 'ticket_change_items', 'ticket_change_applies', 'work_time_stamps', 'work_times', 'ticket_validations', 'tag_states', 'tag_overviews'));

ALTER TABLE get.get_transaction
  ADD CONSTRAINT get_transaction_tag_session_hmac_valid
  CHECK (tag_session_hmac IS NULL OR tag_session_hmac ~ '^[a-f0-9]{64}$');

ALTER TABLE get.get_transaction_item
  ADD CONSTRAINT get_transaction_item_ordinal_valid CHECK (item_ordinal >= 0),
  ADD CONSTRAINT get_transaction_item_type_valid CHECK (length(trim(item_type)) BETWEEN 1 AND 100),
  ADD CONSTRAINT get_transaction_item_source_id_valid CHECK (length(trim(source_id)) BETWEEN 1 AND 500),
  ADD CONSTRAINT get_transaction_item_product_pair_valid
  CHECK (product_row_id IS NULL OR product_source_id IS NOT NULL),
  ADD CONSTRAINT get_transaction_item_variant_pair_valid
  CHECK (product_variant_row_id IS NULL OR product_variant_source_id IS NOT NULL);

ALTER TABLE get.get_transaction_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE get.get_transaction_item FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON get.get_transaction_item
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));

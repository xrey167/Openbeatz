CREATE TABLE "get"."get_tax_rate_project" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"tax_rate_row_id" uuid NOT NULL,
	"project_row_id" uuid NOT NULL,
	"tax_rate_source_id" text NOT NULL,
	"project_source_id" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "get_tax_rate_project_tenant_pair_unique" UNIQUE("tenant_key","tax_rate_row_id","project_row_id")
);
--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" DROP CONSTRAINT "get_tax_rate_project_tenant_fk";
--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate_project" ADD CONSTRAINT "get_tax_rate_project_rate_tenant_fk" FOREIGN KEY ("tenant_key","tax_rate_row_id") REFERENCES "get"."get_tax_rate"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate_project" ADD CONSTRAINT "get_tax_rate_project_project_tenant_fk" FOREIGN KEY ("tenant_key","project_row_id") REFERENCES "get"."get_project"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "get_tax_rate_project_tenant_project_idx" ON "get"."get_tax_rate_project" USING btree ("tenant_key","project_row_id");--> statement-breakpoint
-- Keep the project each existing rate was last loaded for before the column goes away.
INSERT INTO "get"."get_tax_rate_project" ("tenant_key", "tax_rate_row_id", "project_row_id", "tax_rate_source_id", "project_source_id")
SELECT "tenant_key", "row_id", "project_row_id", "source_id", "project_source_id" FROM "get"."get_tax_rate"
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" DROP COLUMN "project_source_id";--> statement-breakpoint
ALTER TABLE "get"."get_tax_rate" DROP COLUMN "project_row_id";--> statement-breakpoint
ALTER TABLE get.get_tax_rate_project ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_tax_rate_project FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON get.get_tax_rate_project
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));

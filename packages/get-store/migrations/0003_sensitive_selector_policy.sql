ALTER TABLE "get_sync"."get_resource_capability" ADD COLUMN "selector_policy_reference" text;
--> statement-breakpoint
ALTER TABLE get_sync.get_resource_capability
  ADD CONSTRAINT get_resource_capability_sensitive_selector_valid
  CHECK (
    NOT import_enabled
    OR resource NOT IN ('tag_states', 'tag_overviews')
    OR NULLIF(trim(selector_policy_reference), '') IS NOT NULL
  );

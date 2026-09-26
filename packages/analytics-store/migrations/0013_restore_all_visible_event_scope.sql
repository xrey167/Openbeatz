-- Restore TicketPAY V1's account-wide discovery policy after the temporary
-- allowlist default from 0012. Existing policy rows retain their recorded event
-- scope so audit history continues to describe what each past cycle covered.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

ALTER TABLE analytics.tp_scope_policy
  ALTER COLUMN event_scope SET DEFAULT 'all_visible_events';

-- The writer still has no direct locator-table privilege. Schema USAGE is the
-- minimum additional privilege PostgreSQL needs to resolve its already-granted
-- fixed SECURITY DEFINER locator-upsert function during cycle publication.
GRANT USAGE ON SCHEMA security TO analytics_writer;

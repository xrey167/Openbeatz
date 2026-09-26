-- Record the narrower event scope now enforced by the analytics sync runtime.
-- Discovery may enumerate event metadata, but detail resources are fetched only
-- for configured event IDs. Preserve historical all-account scope records.
ALTER TABLE analytics.tp_scope_policy
  DROP CONSTRAINT IF EXISTS tp_scope_policy_event_scope_check;

ALTER TABLE analytics.tp_scope_policy
  ADD CONSTRAINT tp_scope_policy_event_scope_check
  CHECK (event_scope IN ('all_visible_events', 'allowlisted_events'));

ALTER TABLE analytics.tp_scope_policy
  ALTER COLUMN event_scope SET DEFAULT 'allowlisted_events';

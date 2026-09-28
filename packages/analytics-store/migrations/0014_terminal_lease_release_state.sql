-- A terminal sync cycle releases its fence without deleting the durable lease
-- row. The original active-lease constraint rejected an expiry timestamp equal
-- to renewed_at, which rolled back publish/fail transactions. Keep active and
-- explicitly released rows disjoint so a successor can acquire immediately.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

ALTER TABLE analytics.tp_sync_lease
  ADD COLUMN released_at TIMESTAMPTZ;

ALTER TABLE analytics.tp_sync_lease
  DROP CONSTRAINT tp_sync_lease_check;

ALTER TABLE analytics.tp_sync_lease
  ADD CONSTRAINT tp_sync_lease_active_or_released_check
  CHECK (
    (released_at IS NULL AND leased_until > renewed_at)
    OR (
      released_at IS NOT NULL
      AND leased_until = released_at
    )
  );

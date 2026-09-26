-- Bind every server-side session to the credential epoch that created it.
-- Reset revocation runs as a fresh statement in its transaction, but this
-- equality remains a fail-closed guard for any session inserted after a reset
-- statement has taken its original MVCC snapshot.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

ALTER TABLE security.session
  ADD COLUMN auth_epoch BIGINT NOT NULL DEFAULT 1
    CHECK (auth_epoch >= 1);

COMMENT ON COLUMN security.session.auth_epoch IS
  'Credential epoch copied at atomic login completion; session lookup requires equality with security.account.';

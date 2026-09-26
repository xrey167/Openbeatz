-- A password verification deliberately runs outside a PostgreSQL transaction
-- because Argon2id is CPU/memory intensive. This monotonic account epoch
-- makes its final completion safe: a password reset increments it before
-- commit, so a login verified against an older hash cannot insert a session.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

ALTER TABLE security.account
  ADD COLUMN auth_epoch BIGINT NOT NULL DEFAULT 1
    CHECK (auth_epoch >= 1);

COMMENT ON COLUMN security.account.auth_epoch IS
  'Monotonic credential epoch checked during atomic local-password login completion.';

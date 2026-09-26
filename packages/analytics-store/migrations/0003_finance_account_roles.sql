-- Explicit application roles for the standalone Analytics API.
--
-- Self-registration is intentionally fixed to `reader`.  A deployment
-- operator promotes an account through the documented, audited operational
-- process; the public API contains no role-management endpoint.
-- Transaction ownership belongs to Drizzle or to the Compose bootstrap runner.

ALTER TABLE security.account
  ADD COLUMN role TEXT NOT NULL DEFAULT 'reader'
    CHECK (role IN ('reader', 'operator', 'finance', 'system'));

CREATE INDEX security_account_tenant_role_idx
  ON security.account (tenant_key, role);

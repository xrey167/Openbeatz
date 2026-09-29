# TicketPAY Analytics Admin API

This package starts the standalone JSON API for the PostgreSQL TicketPAY analytics store. It composes only the local-password host, PostgreSQL admin ports, and SMTP delivery. It does not connect to Odoo, GET, or TicketPAY.

Run the database migrations before starting the process, then use the package binary:

```powershell
pnpm --filter @openbeatz/analytics-admin-api build
pnpm --filter @openbeatz/analytics-admin-api start
```

The process binds to `127.0.0.1:3001` by default. Put it behind a TLS-terminating reverse proxy and set the public HTTPS URL used in email links.

## Required deployment variables

| Variable                          | Meaning                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `ANALYTICS_ADMIN_DATABASE_URL`    | PostgreSQL URL for the dedicated admin-API database role. Do not reuse the sync writer credential. |
| `ANALYTICS_TENANT_KEY`            | Tenant selected through transaction-local PostgreSQL RLS context.                                  |
| `ANALYTICS_ADMIN_SMTP_HOST`       | SMTP server host.                                                                                  |
| `ANALYTICS_ADMIN_SMTP_FROM`       | Sender address for verification and reset mail.                                                    |
| `ANALYTICS_ADMIN_PUBLIC_BASE_URL` | Public HTTPS base URL for verification and reset links.                                            |

Optional settings are `ANALYTICS_ADMIN_PORT`, `ANALYTICS_ADMIN_BIND_HOST`, `ANALYTICS_ADMIN_SMTP_PORT` (default `587`), `ANALYTICS_ADMIN_SMTP_SECURE` (default `false`), `ANALYTICS_ADMIN_SMTP_USER`, and `ANALYTICS_ADMIN_SMTP_PASSWORD`. SMTP credentials must be supplied together. The remaining rate-limit and session settings use the `ANALYTICS_ADMIN_` prefix and are validated at startup. `ANALYTICS_ADMIN_EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS` defaults to `60`; it is enforced in PostgreSQL, so it applies across API instances.

## Test seam for password hashing

`AnalyticsAdminApiOptions.passwordHasher` (`PasswordHasherPort` with `hash` and `verify`) replaces the default memory-hard argon2id hasher. It exists only for tests that do not exercise hashing itself; the process binary never sets it.

## Verification recovery and password resets

`POST /v1/auth/verification/resend` accepts an email address and always returns `202 {"status":"accepted"}` for valid input. It only replaces a pending account's verification token after the persisted resend cooldown; unknown, verified, disabled, and cooldown-limited addresses use the same response. This lets a user recover after a transient SMTP failure without exposing account existence. Tokens are stored only as digests and a replacement invalidates its predecessor.

A successful password reset is one PostgreSQL transaction: it consumes the reset token, writes the new Argon2id hash, increments the account's monotonic credential epoch, clears the login lockout, then revokes every existing session in a second statement with a fresh PostgreSQL snapshot before commit. Password verification occurs outside that transaction, so successful login completion atomically rechecks the epoch and current active, verified, unlocked account state while clearing the failure state and inserting the session. Each session also stores its creation epoch and lookup requires it to equal the account epoch. Together, those controls prevent a reset from leaving a session minted from an old hash, including when the reset and login contend on the account row.

`LIVE_RAW_DETAILS_ENABLED` defaults to `false`. A `true` value is accepted only
when the deployment also supplies all of the following through its secret
manager: `ANALYTICS_LIVE_PROXY_DATABASE_URL` (a distinct login that can enter
`analytics_live_proxy`), `TICKETPAY_API_KEY`, `TICKETPAY_ANALYTICS_HMAC_SECRET`,
`ANALYTICS_LIVE_LOCATOR_KEY`, `ANALYTICS_LIVE_LOCATOR_KEY_VERSION`, and the
non-secret `LIVE_RAW_DETAILS_APPROVAL_REFERENCE`. The reference must identify
the signed data-owner, privacy, fraud, and operations approval described in the
operations runbook. Startup rejects missing dependencies, a malformed AES-256
key, reused admin/proxy credentials, or a missing approval reference.

When enabled, `GET /v1/events/:eventUuid/live/:resource/:subjectHmac` accepts
only the fixed `orders`, `transactions`, `tickets`, `cancellations`,
`vouchers`, `donations`, and `fees` resources. It resolves a published,
tenant-bound encrypted locator through the dedicated PostgreSQL role, fetches
one matching TicketPAY export record, returns `Cache-Control: no-store`, and
audits the account/resource/HMAC/outcome/correlation without logging the raw
response or locator.

Startup failures are emitted as JSON containing only an event and error class. Connection strings, credentials, tokens, and SMTP recipient data are never written by this CLI.

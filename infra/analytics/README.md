# Local TicketPAY analytics PostgreSQL

This Compose environment runs PostgreSQL 16 for the standalone TicketPAY
analytics store. It neither imports data nor connects to Odoo or GET.

## New local volume

1. Copy `.env.example` to `.env` and replace the local development password.
2. From the repository root, run:

   ```powershell
   docker compose --env-file infra/analytics/.env -f infra/analytics/compose.yml up -d
   ```

3. Wait for the health check, then verify that every current migration was
   recorded:

   ```powershell
   docker compose --env-file infra/analytics/.env -f infra/analytics/compose.yml exec postgres sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY created_at"'
   ```

On a **new, empty volume** the init hook first creates the `NOLOGIN` group
roles from `bootstrap-roles.sql`. It then derives every root-level `000N_*.sql`
file from `packages/analytics-store/migrations/meta/_journal.json`, opens one
outer PostgreSQL transaction for the entire derived chain, and records the same
SHA-256/timestamp pair used by Drizzle inside that transaction. The completion
marker is inserted last before `COMMIT`; until that commit succeeds, the health
check remains unhealthy and no partial migration chain is reported as ready.
If any migration fails, PostgreSQL rolls back the entire chain, including its
Drizzle records and the completion marker.
Consequently, running Drizzle later against that database does not replay the
already initialized migration set.

The hook aborts instead of silently creating a partial store if a SQL file is
not journaled, a journal entry has no file, or a migration declares its own
`BEGIN`/`COMMIT`. It runs only during PostgreSQL's first initialization; it is
not an upgrade mechanism for an existing volume.

## Existing database and upgrades

Run `infra/analytics/bootstrap-roles.sql` once as a cluster administrator,
passing the dedicated schema-migration owner explicitly. The Compose init hook
passes `POSTGRES_USER` automatically; for a manually managed database use:

```powershell
psql "$env:ANALYTICS_MIGRATIONS_DATABASE_URL" `
  -v ON_ERROR_STOP=1 `
  -v analytics_migration_owner=analytics_owner `
  -f infra/analytics/bootstrap-roles.sql
```

The script itself also enables `ON_ERROR_STOP`, validates every pre-existing
`analytics_*` group role before reusing it, and rejects an unsafe role or an
unexpected `analytics_locator_guard` membership instead of repairing it
silently. Remediate such a role through the approved database-role process,
then rerun the bootstrap; do not weaken the checks or grant a runtime group to
the guard role.

The migration owner receives membership in the non-login
`analytics_locator_guard` role solely so migration `0005` can transfer the
ownership of its narrow functions. That membership is `SET`-only: it has no
automatic inheritance and no delegation option. It is not a runtime grant.
Then apply upgrades with a dedicated database-owner connection, never with
`analytics_writer`, `analytics_reader`, `analytics_admin_api`, or
`analytics_live_proxy`:

```powershell
$env:ANALYTICS_MIGRATIONS_DATABASE_URL = 'postgresql://analytics_owner:local-secret@127.0.0.1:5434/openbeatz_analytics'
pnpm --filter @openbeatz/analytics-store migrate
```

`ANALYTICS_MIGRATIONS_DATABASE_URL` is intentionally separate from runtime
application URLs. Its role owns schema changes, the `drizzle` metadata schema,
extensions and grants. Store it in the deployment secret manager, not in a
committed file.

Before creating a new migration or starting a clean Compose database, run the
non-live structural check:

```powershell
node infra/analytics/validate-migration-layout.mjs
```

Add a migration as a journaled `000N_descriptive_name.sql` file with no explicit
transaction statements; Drizzle and the Compose hook own its transaction. The
validation command rejects missing journal entries, duplicate/out-of-order
timestamps and hard-coded Compose migration lists.

The current journal baseline is:

- `0001_ticketpay_analytics_store`: analytics/security schemas, the 17
  approved TicketPAY tables, tenant RLS and reporting views;
- `0002_admin_auth_state`: local-account verification, reset, lockout and CSRF
  state; and
- `0003_finance_account_roles`: explicit `reader`, `operator`, `finance` and
  `system` account roles for the guarded finance workflow.
- `0004_finance_provider_observed_and_permissions`: provider-observed finance
  aggregation and least-privilege reporting permissions; and
- `0005_live_ticketpay_locator_guard`: encrypted TicketPAY locator functions
  owned by a non-login guard role, with direct locator-table access revoked
  from runtime roles;
- `0006_ingest_projection_page_identity`: one logical provider-page identity
  per cycle/resource/page; and
- `0007_reporting_health_and_retention`: reporting freshness metadata and
  owner-only redacted staging retention; and
- `0008_finance_period_observed`: tenant-scoped aggregation of published daily
  provider observations for immutable reconciliation periods; and
- `0009_publish_staged_source_locators`: encrypted locator envelopes staged
  with each ingestion page and promoted only atomically with published facts.
- `0010_auth_epoch_login_completion`: a monotonic credential epoch that makes
  Argon2id login completion and session creation atomic with the current
  active, verified, unlocked account state.
- `0011_session_auth_epoch_revocation`: binds each session to its credential
  epoch and makes reset revocation use a fresh PostgreSQL statement snapshot.
- `0012_allowlisted_ticketpay_event_scope`: records the temporary, historical
  allowlisted event-scope default while retaining prior all-visible scope rows;
  and
- `0013_restore_all_visible_event_scope`: restores the V1 all-visible-events
  default without rewriting history and grants the writer only the schema usage
  required to resolve its fixed locator-publication function; and
- `0014_terminal_lease_release_state`: represents a terminally released lease
  separately from an active lease so publish/fail transactions can commit and
  a successor can acquire the durable lease immediately.

## Least-privilege runtime logins

The database owner used by `ANALYTICS_MIGRATIONS_DATABASE_URL` is not an
application identity. After the group roles exist, provision one new login per
process with the reviewed scripts below. They must be run against a database
dedicated to this store; the hardening step revokes implicit `PUBLIC` database
access and therefore must not be run against a shared database.

```powershell
psql "$env:ANALYTICS_MIGRATIONS_DATABASE_URL" `
  -v analytics_database=openbeatz_analytics `
  -f infra/analytics/harden-database-access.sql

psql "$env:ANALYTICS_MIGRATIONS_DATABASE_URL" `
  -v analytics_database=openbeatz_analytics `
  -v analytics_application_login=ticketpay_sync `
  -v analytics_application_role=analytics_writer `
  -f infra/analytics/provision-application-login.sql
```

The provisioning script prompts for the password without echoing it. It
rejects existing logins, unapproved group roles and unsafe role names; it
creates a `LOGIN` role with no superuser, ownership, DDL, replication or RLS
bypass capability and grants exactly one runtime group. Repeat it with
`analytics_reader` for a reporting-only client or `analytics_admin_api` for the
admin API. To enable live details after the documented approval, invoke it with
`analytics_application_role=analytics_live_proxy` **and** a non-secret
`analytics_live_approval_reference` matching
`LIVE_RAW_DETAILS_APPROVAL_REFERENCE`; the script rejects that role without the
reference.

No runtime login may receive the migration-owner URL, membership in the owner
role, `CREATE`, `DELETE`, `BYPASSRLS`, or a second application group. The
writer can stage and publish through its allowed tables; the reader can only
read reporting views after its tenant transaction is set.

V1 is deployed as **one dedicated analytics database and one set of runtime
logins per tenant**. `app.tenant_key` is a scoped application context, not a
substitute for a shared-database tenant identity. Do not reuse a Writer,
Reader, Admin-API or Live-Proxy login for a second tenant. A future shared
multi-tenant deployment requires an explicit database-login-to-tenant binding
and PostgreSQL integration tests before it is supported.

## Terminal staging retention

`analytics.tp_ingest_projection` holds only redacted, strict page projections.
It is not an API or product deletion surface. When the documented retention
period passes, only the migration owner can run the audited, tenant-specific
purge for rows belonging to terminal cycles. It never deletes facts, snapshots,
source locators, accounts, sessions or finance records.

Use an approved operations ticket, a past cutoff and the SHA-256 of the exact
versioned maintenance script:

```powershell
$scriptDigest = (Get-FileHash infra/analytics/purge-terminal-ingest-projections.sql -Algorithm SHA256).Hash.ToLowerInvariant()
psql "$env:ANALYTICS_MIGRATIONS_DATABASE_URL" `
  -v analytics_tenant_key=openbeatz `
  -v analytics_retention_before=2026-08-01T00:00:00Z `
  -v analytics_ticket_reference=OPS-1234 `
  -v analytics_maintenance_script_sha256=$scriptDigest `
  -f infra/analytics/purge-terminal-ingest-projections.sql
```

The routine checks its caller is its migration owner, sets the tenant locally,
deletes only terminal-cycle staging rows, and appends the cutoff, count, ticket,
script digest, invoking login and owner to `security.maintenance_audit`.
Application roles have neither `DELETE` nor `EXECUTE` on that routine.

## Runtime secret inventory

The local Compose `.env` is only for the PostgreSQL container bootstrap. Do
**not** put application or TicketPAY secrets in it: `env_file` would expose
them to that database container. Inject the following variable names directly
into the separately deployed process, using the secret manager. This is an
inventory of names, intentionally without values.

| Process      | Required variables                                                                                                                                  |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync service | `ANALYTICS_DATABASE_URL`, `ANALYTICS_TENANT_KEY`, `ANALYTICS_SYNC_HOLDER_ID`, `TICKETPAY_API_KEY`, `TICKETPAY_ANALYTICS_HMAC_SECRET`                |
| Admin API    | `ANALYTICS_ADMIN_DATABASE_URL`, `ANALYTICS_TENANT_KEY`, `ANALYTICS_ADMIN_SMTP_HOST`, `ANALYTICS_ADMIN_SMTP_FROM`, `ANALYTICS_ADMIN_PUBLIC_BASE_URL` |

The sync service additionally accepts its documented `ANALYTICS_SYNC_*` and
`TICKETPAY_*` timeout/retry settings. The admin API additionally accepts its
documented `ANALYTICS_ADMIN_*` rate-limit/session and SMTP settings; if
`ANALYTICS_ADMIN_SMTP_USER` is set, `ANALYTICS_ADMIN_SMTP_PASSWORD` must be set
as well.

`LIVE_RAW_DETAILS_ENABLED` remains `false` for ordinary deployments. A
deliberate `true` requires a separate process injection of
`ANALYTICS_LIVE_PROXY_DATABASE_URL`, `TICKETPAY_API_KEY`,
`TICKETPAY_ANALYTICS_HMAC_SECRET`, `ANALYTICS_LIVE_LOCATOR_KEY`,
`ANALYTICS_LIVE_LOCATOR_KEY_VERSION`, and the non-secret
`LIVE_RAW_DETAILS_APPROVAL_REFERENCE`. The proxy URL must use a distinct login
that can `SET LOCAL ROLE analytics_live_proxy`; startup rejects a missing
dependency, a malformed AES-256 key, a reused admin credential, or a missing
approval reference. Keep all of those values out of the Compose `.env` file.
The active sync values `ANALYTICS_SOURCE_LOCATOR_KEY` and
`ANALYTICS_SOURCE_LOCATOR_KEY_VERSION` must contain the **same AES-256 key and
version** as `ANALYTICS_LIVE_LOCATOR_KEY` and
`ANALYTICS_LIVE_LOCATOR_KEY_VERSION`; otherwise the live proxy safely rejects
the encrypted locator. Rotate them together, retaining the previous live key
only for the documented overlap.

Production login roles are created outside this repository and granted only the
intended group membership. Every application transaction touching tenant data
must issue `SET LOCAL app.tenant_key = '<tenant>'`; reader access is limited to
tenant-filtered views.

# TicketPAY sync scope

The sync discovers every TicketPAY event visible to its account credential.
Every successfully discovered event, including an event that becomes visible
after an earlier cycle, is included automatically in the next complete cycle;
there is no event-ID allowlist runtime setting. If discovery is incomplete,
capped, or fails, the cycle is marked non-complete and is not published as an
account-wide view.

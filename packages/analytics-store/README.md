# `@openbeatz/analytics-store`

The package owns PostgreSQL contracts, raw SQL migrations, reporting views and
the fenced PostgreSQL adapter for the TicketPAY analytics store. It deliberately
does not own TicketPAY HTTP access, synchronization scheduling or Odoo
integration.

## Store boundary

- `src/index.ts` exports Zod-backed public contracts, writer/reader ports and
  `createPostgresAnalyticsStore({ connectionString })`. The factory creates a
  `pg` pool plus Drizzle node-postgres adapter; its returned store has
  `close()` for orderly shutdown. Tenant identity is intentionally supplied on
  every operation rather than being process-global.
- `src/postgres.ts` acquires a durable fenced lease, stages only strict
  allowlisted projections, and changes published facts only in the final
  transaction. It refuses the intentionally disabled `sold_articles` and
  `employees` resources.
- The journaled SQL files in `migrations/` create the 17 approved TicketPAY
  tables, technical cycle/cursor tables, security tables, tenant RLS policies
  and reporting views. Each migration deliberately has no `BEGIN`/`COMMIT`:
  Drizzle and the Compose bootstrap hook supply the atomic transaction.
- `analytics.tp_ingest_projection` keeps only strict, redacted projection rows
  until their fenced cycle is published; it rejects known person- or
  credential-oriented field names at the database boundary.
- Resumability uses the staged `source_updated_at` watermark with a ten-minute
  source overlap. `analytics.tp_sync_cursor` is promoted only by the final
  publication transaction. Its `cursor_value` column is intentionally unused
  in V1: it is reserved for a future reviewed, encrypted opaque-provider-cursor
  design and must not be treated as a resumable page token.
- Source response bodies and TicketPAY customer fields have no persistence
  column. Sensitive source locators are AES-GCM material only in
  `security.secure_source_locator`.

The SQL is intentionally PostgreSQL-specific and is executed through Drizzle's
migration runner. Before applying it, run
`infra/analytics/bootstrap-roles.sql` as a database administrator. Set
`ANALYTICS_MIGRATIONS_DATABASE_URL` to a dedicated database-owner connection
and run `pnpm --filter @openbeatz/analytics-store migrate`; do not use a
runtime Writer, Reader, Admin API or Live Proxy credential for DDL. The local
Compose profile at `infra/analytics/compose.yml` wires this order automatically
for a new volume and writes Drizzle-compatible metadata to
`drizzle.__drizzle_migrations`.

Run `node infra/analytics/validate-migration-layout.mjs` before adding a
migration or initializing a new Compose volume. It proves that every SQL file
and the Drizzle journal agree, and that Compose derives the complete set rather
than a manually maintained subset.

`analytics_reader` has no grant on base analytics tables; it can read only the
tenant-filtered views. `analytics_writer`, `analytics_admin_api` and
`analytics_live_proxy` are separate `NOLOGIN` group roles. Every application
transaction must set `app.tenant_key` with `SET LOCAL` before touching a table
or view.

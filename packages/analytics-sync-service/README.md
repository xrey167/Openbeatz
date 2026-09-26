# TicketPAY analytics sync

This process reads TicketPAY exports and publishes only strict, tenant-scoped
analytics projections into PostgreSQL. It does not write to Odoo and does not
post accounting entries.

## Account-wide event discovery

Each cycle discovers every Event visible to the configured TicketPAY account,
then imports its event metadata and all enabled event-scoped resources. No
event allowlist is configured: newly visible events are included automatically
on the next cycle, and historic visible events are treated the same way.

Provider discovery runs before the lease-backed PostgreSQL cycle, so a slow
discovery cannot expire a held database lease. A successful or terminal
discovery starts its cycle with the provider-declared and actually discovered
event counts. An ambiguous export cap or incomplete pagination is terminal and
is not published. If discovery itself throws, the service creates only a short
terminal cycle with `event_discovery_failed`; it writes no page or cursor.
Because cursors are promoted only by a successful publish, these terminal
paths cannot advance a source watermark or expose a partial account view.

## Required runtime settings

The host must provide:

- `ANALYTICS_DATABASE_URL`: PostgreSQL connection URL for the `analytics_writer`
  runtime role;
- `ANALYTICS_TENANT_KEY` and `ANALYTICS_SYNC_HOLDER_ID`;
- `TICKETPAY_API_KEY`;
- `TICKETPAY_ANALYTICS_HMAC_SECRET`.

The CLI loads the repository-root `.env` when launched from the repository or
this package, without overriding variables already injected by the host. Keep
database passwords and provider credentials out of committed files. The
analytics PostgreSQL schema must be migrated before the first run.

Commands (from the repository root):

```powershell
pnpm --filter @openbeatz/analytics-sync-service doctor
pnpm --filter @openbeatz/analytics-sync-service sync:once
pnpm --filter @openbeatz/analytics-sync-service daemon
```

Use `doctor` first. `sync:once` performs one read-only provider pull followed
by a PostgreSQL publish; `daemon` repeats that cycle at the configured
interval. Neither command creates or updates Odoo contacts, products, vendor
bills, or general-ledger entries.

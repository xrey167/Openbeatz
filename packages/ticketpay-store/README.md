# TicketPAY Store

`@openbeatz/ticketpay-store` is a standalone PostgreSQL 16 data model for
TicketPAY. It has no foreign key, package dependency, migration dependency, or
checkpoint dependency on Odoo, GET, `@openbeatz/analytics-store`, or the
existing source-sync service.

## Layers

| PostgreSQL schema     | Responsibility                                                             |
| --------------------- | -------------------------------------------------------------------------- |
| `ticketpay`           | Current, typed mirror of every known TicketPAY export resource.            |
| `ticketpay_history`   | Provider identity and immutable, allowlisted revision history.             |
| `ticketpay_ledger`    | Append-only Navision-style movement entries and posting groups.            |
| `ticketpay_analytics` | Independently refreshable daily metrics and protected reader views.        |
| `ticketpay_sync`      | Account-wide discovery scope, run state, resource capability, and cursors. |

The physical source tables are `tp_shop`, `tp_event`, `tp_product`,
`tp_campaign`, `tp_shop_order`, `tp_transaction`, `tp_ticket`,
`tp_sold_article`, `tp_cancellation`, `tp_visitor_snapshot`, `tp_employee`,
`tp_voucher`, `tp_donation`, and `tp_fee`.

All relationships use a tenant-safe composite foreign key. If TicketPAY does
not prove a relationship, the corresponding foreign key stays `NULL`; the
store preserves the source ID but never guesses an order, ticket, or product
link. `sold_articles` and `employees` have physical tables but should remain
disabled in `ticketpay_sync.tp_resource_capability` until a real payload has
been contract-validated.

## Postings

`ticketpay_ledger.tp_posting_line` is append-only. Its `entry_no` is generated
by PostgreSQL, while `posting_kind`, deltas, amounts, references, effective
time, and observation time make it usable as a movement ledger:

- ticket issue, check-in/out, cancellation, and later verified transfer events;
- order/payment/transaction observations;
- fee, donation, voucher, and sold-article movements;
- corrections and explicit reversal entries.

The first import uses `opening_balance`; it must not manufacture historical
issue or transfer events from a current TicketPAY state. Financial values are
classified as `source_observed`, `awaiting_reconciliation`, `reconciled`, or
`variance` rather than being called accounting postings automatically.

## Analytics and access

The independent daily metric tables are:

- `tp_event_daily_metric`
- `tp_product_daily_metric`
- `tp_campaign_daily_metric`
- `tp_finance_daily_metric`
- `tp_finance_reconciliation`

The migration installs the controlled virtual tables
`v_ticketpay_event_overview`, `v_ticketpay_finance_daily`,
`v_ticketpay_finance_report`, and `v_ticketpay_ticket_lifecycle_day`. All
physical tables have RLS enabled and forced; every caller must set
`SET LOCAL app.tenant_key = '<tenant>'` in its transaction. With no tenant
set, RLS exposes no rows.

Run the migrations against PostgreSQL 16 or newer:

```powershell
$env:TICKETPAY_STORE_MIGRATIONS_DATABASE_URL = "postgresql://..."
pnpm --filter @openbeatz/ticketpay-store migrate
```

Then run `bootstrap-roles.sql` once with a PostgreSQL administrator. It creates
the independent `ticketpay_store_writer` and `ticketpay_store_reader` roles;
the reader can query only the four analytics views. Both database roles remain
server-side roles. The application process must set `app.tenant_key` only after
it has resolved the caller's authorized tenant.

The model purposefully excludes QR/barcode values, voucher codes, payment
handles, customer e-mail addresses, and arbitrary raw provider payloads. If
those values are ever needed, expose them behind a separate audited live-detail
service rather than adding them to this mirror by accident.

The only barcode-derived value is `tp_ticket.barcode_hmac` (migration 0006): a
tenant-keyed HMAC of the barcode, computed with the same secret and domain as
`get.get_ticket.barcode_hmac`. It lets both stores be joined per ticket without
storing the barcode itself; the column only accepts 64 lowercase hex digits.

`ticketpay_history.tp_source_revision` therefore keeps a revision hash and the
names of changed allowlisted fields, rather than a mutable JSON dump of a
TicketPAY response.

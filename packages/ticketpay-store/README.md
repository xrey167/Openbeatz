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

The model purposefully excludes QR/barcode values, voucher and promotion codes,
invoice numbers, free-form payment handles, customer e-mail addresses, and
arbitrary raw provider payloads. If
those values are ever needed, expose them behind a separate audited live-detail
service rather than adding them to this mirror by accident.

The only barcode-derived value is `tp_ticket.barcode_hmac` (migration 0006): a
tenant-keyed HMAC of the barcode, computed with the same secret and domain as
`get.get_ticket.barcode_hmac`. It lets both stores be joined per ticket without
storing the barcode itself; the column only accepts 64 lowercase hex digits.

## Commercial fields (migration 0007, mapping version 2)

Migration `0007_ticketpay_store_order_ticket_commercial_fields` closes the
audit gaps B5, B6, B7, H1, H2, H13, H15, H16 and M2:

| Table             | New columns                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tp_shop_order`   | `payment_method_code` (`payment_method` as delivered, two to eight upper-case letters, e.g. `STDCC`, `KLPL`), `used_code_hmac` (domain `promo-code`, trimmed and upper-cased), `bill_number_hmac` (domain `bill-number`), `campaign_code` (at most 200 characters, longer values are dropped), `campaign_row_id` (only when exactly one campaign of the event matches), `language_code` (ISO 639-1) |
| `tp_ticket`       | `parent_ticket_source_id`/`parent_ticket_row_id` (predecessor of a re-personalized or resold ticket), `channel`, `personalize`, `personalize_status`, `personalization_due`, `ticket_name`, `original_price(_cents)`, `ticket_fee(_cents)`, `vat_percentage`, `external_ticket_id_hmac` (= `get.get_ticket.external_id_hmac`)                                                                       |
| `tp_transaction`  | `payment_method_code` (from `payment_handle`, code-shaped values only); `payment_handle_type` is renamed to `payment_method_label` (the translated name)                                                                                                                                                                                                                                            |
| `tp_fee`          | `percentage` (whether `rate` is a percentage)                                                                                                                                                                                                                                                                                                                                                       |
| `tp_cancellation` | `related_record_row_id` is now resolved per `related_resource` (ticket or order)                                                                                                                                                                                                                                                                                                                    |

New indexes: `(tenant_key, order_row_id)` on `tp_ticket` and `tp_fee`
(`tp_transaction` already has `tp_transaction_tenant_order_created_idx` with
the same leading columns), `(tenant_key, related_source_id)` on
`tp_cancellation`, `(tenant_key, parent_ticket_row_id)` and
`(tenant_key, external_ticket_id_hmac)` on `tp_ticket`.

Backfills with existing data:

- `bill_number` is dropped. SQL cannot compute the tenant HMAC (the secret
  lives only in the loader), so existing invoice numbers are discarded; the
  next import with mapping version 2 fills `bill_number_hmac`.
- `tp_cancellation.related_record_row_id` is resolved for tickets and orders.
- Campaign amounts (audit H16): TicketPAY reports `revenue`, `sum_sales` and
  `average_cart` in cents. Rows that mapping version 1 wrote (cent value in the
  euro column, cents × 100 in the cent column) are corrected in place and set
  to `mapping_version = 2`.
- Payment codes, redeemed codes, the ticket line and the new ticket amounts
  are not in the store yet; they arrive with the re-import.

Parent row ids (`parent_ticket_row_id`, `campaign_row_id`,
`related_record_row_id`) have no pair check: the loader writes the source id
first and resolves or clears the row id after every event.

**Upgrading a store with data.** Stop every loader process first, or bring it
to mapping version 2: an old loader still writes `bill_number` and
`payment_handle_type`, which no longer exist, and its order and payment rows
would be missing (counted as `rejected`). Let a running load finish; a free
lock is not enough. Apply the migrations in one transaction (the migrator, or
`psql -v ON_ERROR_STOP=1 --single-transaction -f …`). The backfills lift
`FORCE ROW LEVEL SECURITY` on `tp_shop_order`, `tp_ticket`, `tp_cancellation`
and `tp_campaign` only inside that transaction and restore it at the end, so
they also work for a table owner without `BYPASSRLS` (managed PostgreSQL).
Then re-import with mapping version 2.

`ticketpay_history.tp_source_revision` therefore keeps a revision hash and the
names of changed allowlisted fields, rather than a mutable JSON dump of a
TicketPAY response.

# TicketPAY local data model and import proposal

**Status:** proposal for a future local OpenBeatz/Odoo instance; not deployed.
**Discovery date:** 2026-09-25.
**Source:** live TicketPAY export API using the locally configured API key.

## What was checked

Each of the 14 documented export routes was requested with `per_page=1`. The
probe inspected the response envelope, provider-reported total, and field names
and JSON types of at most the first row. It did not write response bodies to the
repository or print field values. Order, ticket, voucher, and cancellation
responses can contain personal or credential-like values; those values were
not retained.

| Export         | API-reported rows | Probe result                                                                         |
| -------------- | ----------------: | ------------------------------------------------------------------------------------ |
| Shops          |                 1 | HTTP 200; shop metadata fields present                                               |
| Events         |                 8 | HTTP 200; nullable `name_en`, `homepage`, `logo_url` observed                        |
| Products       |             1,669 | HTTP 200; price, fee, VAT, validity, event/shop fields present                       |
| Shop orders    |            10,000 | HTTP 200; contains direct customer PII and payment/order fields                      |
| Transactions   |            10,000 | HTTP 200; amount, payment handle, payout state, order/event/shop references          |
| Tickets        |            10,000 | HTTP 200; contains customer PII, ticket/barcode/QR values, check-in and price fields |
| Sold articles  |                 0 | HTTP 200; no row available to inspect                                                |
| Cancellations  |               131 | HTTP 200; action, type, related ID, event, operator reference/name                   |
| Shop visitors  |                 2 | HTTP 200; event-scoped visitor-count windows                                         |
| Employees      |                 0 | HTTP 200; no row available to inspect                                                |
| Vouchers       |               254 | HTTP 200; contains email, voucher code/PIN and balance/refund fields                 |
| Paid donations |                15 | HTTP 200; amount, status, event/shop/order references and a name field               |
| Fees           |            10,000 | HTTP 200; amount, fee name/type/rate/quantity and payout state                       |
| Campaigns      |               384 | HTTP 200; clicks, sales, conversion, average cart and campaign link                  |

These are response `total` values, not proof that a large export is complete.
The repeated value `10,000` must be checked against pagination and any TicketPAY
export cap before using it as a final row count. The live sample was intentionally
one row per endpoint, not a full historical data download. `sold_articles` and
`employees` returned no rows, so their record schemas remain unverified.

Official reference pages: [TicketPAY API authentication](https://apidocs.ticketpay.de/),
[events](https://apidocs.ticketpay.de/events),
[shops](https://apidocs.ticketpay.de/shops),
[products](https://apidocs.ticketpay.de/products),
[orders](https://apidocs.ticketpay.de/orders),
[transactions](https://apidocs.ticketpay.de/transactions),
[tickets](https://apidocs.ticketpay.de/tickets),
[cancellations](https://apidocs.ticketpay.de/cancellations).

## Recommended local storage boundary

Use PostgreSQL for the local analytics store. Keep TicketPAY data in a
source-owned schema and do not turn it into Odoo accounting, sale orders, native
contacts, or native inventory without a separately approved business mapping.
Store only an allowlisted projection; never persist arbitrary TicketPAY JSON as
the normal analytics model. Retain page checkpoints and schema-version metadata
so interrupted imports resume after the last committed page.

All tables should carry `tenant_key`, `source_system` (`ticketpay`),
`source_id` (where safe), `source_updated_at`, `observed_at`, and
`mapping_version`. Unique keys should include tenant and source resource, for
example `(tenant_key, source_system, source_id)`. Store source timestamps in
UTC. Use nullable external-ID relationships where TicketPAY omits a parent; do
not guess a missing event, order, product, shop, or person link.

### Master data and dimensions

| Proposed table / local model                       | TicketPAY source | Fields to retain                                                                                                                                                                  | Rules                                                                                                                                                                            |
| -------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tp_shop_dim` / `openbeatz.ticketpay.shop`         | `shops`          | ID, name, localized title, city, country, postal code, created/updated timestamps                                                                                                 | Do not copy contact email, phone, fax, or full street address into the analytics mart. Keep the endpoint's PII-rich original in TicketPAY only.                                  |
| `tp_event_dim` / `openbeatz.ticketpay.event`       | `events`         | ID, shop ID, localized names, status, start/end, venue name/address, created/updated timestamps                                                                                   | Website/image URLs are optional display metadata; validate HTTPS and strip query/fragment before storage. Nullable text is valid.                                                |
| `tp_product_dim` / `openbeatz.ticketpay.product`   | `products`       | ID, event/shop IDs, localized names, product type/status, article group/variant identifiers and labels, list/POS amount cents when explicit, fees, VAT, sale and validity windows | Keep TicketPAY product separate from Odoo stock/accounting products. List price is not recognized revenue. Support object or JSON-string group values until schema is confirmed. |
| `tp_campaign_dim` / `openbeatz.ticketpay.campaign` | `campaigns`      | ID, event ID, name, description if non-personal, created/updated timestamps                                                                                                       | Strip URL query/fragment and credentials from `campaign_link`; preserve only approved attribution keys.                                                                          |

### Analytical facts and snapshots

| Proposed table / local model                                     | TicketPAY source | Safe analytical projection                                                                                                                                       | Important limit                                                                                                                                                                                      |
| ---------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tp_order_fact` / `openbeatz.ticketpay.order.fact`               | `shop_orders`    | Opaque order key, event/shop IDs, created/updated time, status, explicit `paid`, channel, amount cents, currency if supplied                                     | Exclude name, email, phone, birthday, address, customer IP, free-text answers, ticket URL, voucher code and customer IDs. Do not create Odoo contacts from this table.                               |
| `tp_transaction_fact` / `openbeatz.ticketpay.transaction.fact`   | `transactions`   | Opaque transaction key, event/shop/order IDs, timestamps, provider amount, payment-handle category, channel, transaction type, payout flags, country             | Currency was not present in the live sample. Keep amount as source decimal with currency unknown; do not label it revenue or payout without reconciliation.                                          |
| `tp_ticket_fact` / `openbeatz.ticketpay.ticket.fact`             | `tickets`        | HMAC-pseudonymous ticket key, event/order/product IDs, status, validity, paid, checked-in/out, ticket type, source item type, price fields if explicitly present | Exclude ticket/barcode/QR values, ticket links, names, email, phone, birthday/age, street/city, seat, team/person data, and answers. No currency was observed for ticket prices.                     |
| `tp_cancellation_fact` / `openbeatz.ticketpay.cancellation.fact` | `cancellations`  | Opaque cancellation key, event ID, related record key, type, action, timestamps                                                                                  | Exclude operator name/ID. Do not convert `action=refund` into a refund amount: this export sample had no monetary amount. Treat free-form reason as untrusted text and do not retain it in the mart. |
| `tp_visitor_snapshot` / `openbeatz.ticketpay.visitor.snapshot`   | `shop_visitors`  | Event ID, observed time, today/yesterday/7/30/90-day/total counters                                                                                              | Preserve each API response as a timestamped snapshot; the windows overlap and must not be summed together.                                                                                           |
| `tp_voucher_snapshot` / `openbeatz.ticketpay.voucher.snapshot`   | `vouchers`       | For V1, aggregate by event/shop/status/validity day; counts and balance/refund sums only where units and currency are verified                                   | Do not store voucher code, PIN, email, IBAN, account-owner name or per-voucher lookup links. Do not equate outstanding balance with accounting liability until finance signs off.                    |
| `tp_donation_fact` / `openbeatz.ticketpay.donation.fact`         | `paid_donations` | Opaque donation key, event/shop/order IDs, status, amount and timestamps                                                                                         | Exclude `name`; retain separate from ticket revenue. Do not post to accounting or describe as recognized revenue until reconciled.                                                                   |
| `tp_fee_fact` / `openbeatz.ticketpay.fee.fact`                   | `fees`           | Opaque fee key, event/shop/order IDs, fee name/type, amount, rate, quantity, volume amount, payout flag, timestamps                                              | Currency and whether each amount is expense, deduction, or settlement component must be verified; no accounting posting.                                                                             |
| `tp_sold_article_fact` / `openbeatz.ticketpay.sold-article.fact` | `sold_articles`  | Define after at least one real row and official field contract are available                                                                                     | Current account returned zero rows; do not infer a schema from product/order fields.                                                                                                                 |
| `tp_employee_summary`                                            | `employees`      | No person-level table in V1; optionally persist approved aggregate headcount only                                                                                | Current account returned zero rows and no schema was verified. Never import employee profiles by default.                                                                                            |

For source IDs attached to sensitive exports (orders, tickets, vouchers,
cancellations, donations, fees), use an HMAC with a locally held key for the
analytics key and join key; do not use an unhashed, globally reusable identifier
as a public dashboard key. Keep any reversible identity mapping out of the
analytics store.

## Suggested configuration

```yaml
ticketpay:
  base_url: https://tnapi.ticketpay.de
  auth_secret_ref: local-secret-store://ticketpay/api-key
  sync:
    mode: bounded_incremental
    page_size: 100
    max_pages_per_run: 10
    overlap_minutes: 10
    commit_checkpoint_after_page: true
    discover_event_ids: true
    event_scope: all_visible_events
  resources:
    shops: { enabled: true, target: tp_shop_dim, pii: exclude_contact_fields }
    events: { enabled: true, target: tp_event_dim }
    products: { enabled: true, target: tp_product_dim }
    orders: { enabled: true, target: tp_order_fact, pii: allowlist_only }
    transactions: { enabled: true, target: tp_transaction_fact, currency: unresolved }
    tickets: { enabled: true, target: tp_ticket_fact, identity: hmac, pii: exclude }
    sold_articles: { enabled: true, target: deferred_until_schema_verified }
    cancellations: { enabled: true, target: tp_cancellation_fact, operator_identity: exclude }
    shop_visitors: { enabled: true, target: tp_visitor_snapshot, preserve_snapshots: true }
    employees: { enabled: false, target: none }
    vouchers: { enabled: true, target: tp_voucher_snapshot, mode: aggregate_only }
    donations: { enabled: true, target: tp_donation_fact, donor_identity: exclude }
    fees: { enabled: true, target: tp_fee_fact, accounting: disabled }
    campaigns: { enabled: true, target: tp_campaign_dim, snapshot_metrics: true }
  privacy:
    persist_provider_raw_payloads: false
    persist_personal_data: false
    hmac_secret_ref: local-secret-store://ticketpay/pseudonymization-key
    log_provider_values: false
    analytics_retention: 13_months
    audit_retention: 90_days
```

The configuration is illustrative. `discover_event_ids: true` means fetch and
checkpoint the account's event index first, then scope child exports to those
IDs; it does not mean an unfiltered download of every child endpoint. The local
deployment must have an explicit admin setting for `event_scope` and resource
permissions before the first data sync.

## Import and display flow

1. Preflight checks the TicketPAY key, endpoint access, page/count consistency,
   Odoo addon schema, local free disk/database budget, and enabled resources.
2. Fetch event and shop dimensions, preserving provider IDs as source keys.
3. Fetch event-scoped product and campaign dimensions.
4. Fetch bounded pages of facts per event/resource using `updated_iso` with an
   overlap window when supported. Deduplicate by scoped source key plus source
   update/version; commit the cursor only after the page is stored.
5. Store visitor, campaign, voucher and other changing aggregates as dated
   snapshots rather than overwriting history.
6. Build local views by event, shop, product, day, status, channel, payout state,
   check-in state, cancellation action, fee type, donation amount, and voucher
   balance bucket. Show source timestamp, event scope and whether money fields
   have verified currency semantics.

## Open questions / gates before a full local load

- Confirm that “all visible events” is the desired local scope, or provide an
  event allowlist. Event discovery showed 8 visible events.
- Ask TicketPAY to confirm whether `total=10,000` is a hard export cap for
  orders, transactions, tickets, and fees; otherwise detect missing pages and
  reconcile totals by event/time window.
- Verify monetary units and currency for transactions, fees, donations, tickets,
  and vouchers. Only fields explicitly named `*_cents` are safe to normalize to
  cents before verification.
- Verify `sold_articles` and `employees` schemas when those exports contain a
  row.
- Approve local retention, access roles, HMAC key handling, backup encryption,
  and deletion behavior for person-adjacent facts before production data load.
- Build/install the models in the chosen local Odoo version and test upgrade,
  pagination recovery, and permissions. This proposal does not change the
  existing Odoo import or write live data.

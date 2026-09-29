# TicketPAY client

Typed, read-only access to TicketPAY export resources.

## Package structure

```text
src/
├── api/        Endpoint groups and the public TicketPAY API facade
├── models/     Validated response schemas and public domain types
├── transport/  Authentication, HTTP, timeout and retry behavior
└── index.ts    Stable public exports only
```

OpenBeatz uses this same layout for source-system clients: endpoint logic does
not contain Odoo mapping rules, and model validation occurs before integration
workflows receive data.

## Usage

```ts
import { createTicketpayClient } from "@openbeatz/ticketpay-client";

const ticketpay = createTicketpayClient({
  apiKey: process.env.TICKETPAY_API_KEY ?? ""
});

for await (const order of ticketpay.orders.iterate({
  filterBy: "updated_iso",
  from: "2026-09-23T10:00:00+00:00",
  eventId: 12345,
  perPage: 100
})) {
  // Send the validated order to the integration workflow.
}
```

The API key is sent unchanged in the `Authorization` header. Store it in a
server-side secret manager or runtime environment variable; never expose it to
browser code.

## Resources

The client supports the documented TicketPAY export resources:

- shops, events, products, orders, transactions and tickets
- sold articles, cancellations, shop visitors and employees
- vouchers, paid donations, fees and campaigns

Each resource provides `list()` for one TicketPAY page, `iterate()` for a
complete filtered export, and `downloadCsv()` for the provider-supplied CSV
representation. Pages expose `total`, `page`, `size` and `nextPage`.
`iterate()` accepts an optional `page` to resume a prior export; every method
also accepts an optional second `{ signal }` argument for cancellation.

```ts
const controller = new AbortController();
const csv = await ticketpay.orders.downloadCsv(
  { eventId: 12345, filterBy: "updated_iso" },
  { signal: controller.signal }
);
```

## Complete exports and the 10 000-record cap

TicketPAY reports at most `total = 10000` and refuses offset pages beyond its
export limit with HTTP 502 (10 000 rows for orders and transactions, 50 000 for
tickets and fees, where later pages also repeat records). A page with
`total = 10000` therefore sets `capped: true`, and `iterate()` raises a
`ValidationError` instead of returning a silently truncated export.

`iterateAll()` reads a complete export: it splits the period into
`filter_by=created_iso` windows (both bounds inclusive, whole seconds) until
every window reports fewer than 10 000 records, reads the windows oldest first
and yields each record once. A window that returns a full page or reports more
rows than it delivered is split further, the distinct row count of each window
is checked against the reported total, records are deduplicated by id across
windows, and a window of identical timestamps that cannot be split raises an
error instead of truncating the export. `minWindowMs` is floored at one second.

```ts
for await (const ticket of ticketpay.tickets.iterateAll(
  { eventId: 118605 },
  { from: "2025-07-01T00:00:00Z", onWindow: ({ from, to, total }) => log(from, to, total) }
)) {
  // every ticket of the event, even beyond 10 000
}
```

For Open Beatz 2026 this returns 29 710 orders, 53 888 tickets, 16 426
transactions and 126 969 fees (checked on 28 September 2026); the plain paged
export stops at 10 000.

## Field names

The schemas follow the TicketPAY documentation and the live export: tickets
carry `barcode_value` (identical to `qrcode_value` and `ticketnumber`) and the
sold product as `source_item_id`/`source_item_type`; orders carry the buyer
address as `mail` and `sso_user_id` is `null` for guest checkouts;
transactions carry `payment_handle_translated`, `reference` and `payout_done`;
fees may have `shop_order_id: null`; the shop `title` is localized
(`{ de: "…" }`). Older names (`barcode`, `email`, `payment_handle_type`,
`payout_completed`) remain optional for compatibility.

Commercial fields are typed as well: orders carry `payment_method` (code such
as `STDCC`, `KLPL`, `KLPN`, `TPEOB`), `used_code`, `campaign`, `language`,
`bill_number`, `parent_id` and `channel` (`shop`, `manager`, `addon`,
`personalization_payment`, `resale_payment`); tickets carry `parent_id` (the
predecessor of a re-personalized or resold ticket), `channel`, `personalize`,
`personalize_status` (`closed`, `auto_closed`, `open`, `not_necessary`),
`personalization_due`, `ticket_name`, `original_price`, `ticket_fee` and
`vat_percentage`; `transaction.payment_handle` is the payment method code.
Units: `price`, `original_price`, order `amount` and fee `amount` are euro
decimals. `ticket_fee` is, according to the live data, already delivered in
**cents** (the model comment that says euros is wrong; see
`docs/openbeatz-source-resolution-audit.md`, section 6.1). Consumers must not
multiply it by 100 again.
Campaign `revenue`, `sum_sales` and `average_cart` are **cents**, not euros.
Enum-like values stay strings, so a new provider value does not break an
export.

## Reliability

Responses are validated before they are returned. Network failures, timeouts,
HTTP 408, HTTP 429 and 5xx responses are retried with exponential backoff for
JSON and CSV exports alike; `Retry-After` is honored as delta seconds or as an
HTTP date and capped at `retry.maxDelayMs`. Authentication, authorization,
invalid JSON and validation errors are not retried. A caller abort is not
retried and also ends a pending wait between two attempts immediately.

Filters are validated locally before a request is sent: a page size above 500,
a non-positive page, a `from`/`to` value without a UTC offset or a malformed
e-mail filter raise a `ValidationError` instead of producing a differently
interpreted export. `iterate()` raises a `ValidationError` when TicketPAY does
not advance to the next page, so a provider that ignores `page` cannot cause an
endless loop.

Unknown fields from TicketPAY are preserved so the integration can audit API
additions without losing raw source values. The ticket `barcode` is typed
because it is the source-proven bridge to a GET ticket; it is sensitive and
must be HMAC-pseudonymized before it is stored.

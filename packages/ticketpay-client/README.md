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

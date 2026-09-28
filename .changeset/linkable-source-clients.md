---
"@openbeatz/get-client": minor
"@openbeatz/ticketpay-client": minor
---

Prepare both source clients for the unified customer → TicketPAY → GET model.
GET: send transaction and tag-assignment filters only to their own endpoints,
validate filters and the page limit before a request, add streaming iterators
for sites, product-list products, tickets, tag assignments, ticket validations
and chip-session transactions, and stop on a repeated cursor. TicketPAY: one
shared retry loop for JSON and CSV exports that honors HTTP-date `Retry-After`
and stops immediately on a caller abort, local filter validation, a guard
against non-advancing pages, and a typed ticket `barcode` bridge key.

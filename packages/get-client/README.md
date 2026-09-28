# GET client

Typed GET API boundary. It validates source payloads, deliberately contains no
Odoo mapping, and keeps read and write capabilities separate.

## Structure

```text
src/api/        GET endpoint facade and resource groups
src/models/     validated GET response schemas and public types
src/transport/  bearer authentication and HTTP error boundary
src/index.ts    stable public exports
```

## API

```ts
import { createGetClient } from "@openbeatz/get-client";

const get = createGetClient({ bearerToken: process.env.GET_TOKEN ?? "" });
const projects = await get.projects.list({ limit: 100 });
```

`projects` groups project-related resources such as sites, areas, companies,
products, tickets and transactions. `list()` returns a validated page;
resource iterators yield validated source records and can resume from a supplied
cursor. Pass an `AbortSignal` in page requests to cancel a running export.

Streaming iterators exist for projects, sites, product-list products, tickets,
transactions, tag assignments, ticket validations and the transactions of one
chip session (`tags.iterateTransactions(projectId, tagNr, sessionCounter)`).
For any other paginated resource, use
`get.iteratePages(resource.list, { limit, cursor })`; it streams items without
accumulating the whole export and carries the cursor into every following page.
Every iterator raises a `ValidationError` when GET hands out a cursor that was
already read, so a provider fault cannot loop forever.

Each endpoint sends only its own documented filters: transaction filters
(`siteIds`, `unitIds`, `transactionItemTypes`, `receivedFrom`, `receivedUntil`)
and the tag-assignment filter `externalTicketId`. Filters and the page `limit`
(1–500) are validated before the request; an invalid value rejects with a
`ValidationError` instead of being dropped silently.

The chain from a TicketPAY sale to GET cashless activity is:

```ts
// GET ticket.externalId (written by the TicketPAY → GET ticket push)
// → tag assignment of type TicketScan → chip session → its transactions
for await (const assignment of get.projects.tagAssignments.iterate(projectId, {
  limit: 100,
  externalTicketId: getTicket.externalId
})) {
  // assignment.type === "TicketScan", assignment.tagSession identifies the chip session
}
```

Ticket reads type `ticketTypeAlias` (for TicketPAY tickets a copy of the
TicketPAY product name) and the ticket's `realCredits`/`giftCredits`;
transactions type `payment` (`name`, `provider`, `brand`, `variant`). The
`productEan` of a `TicketValidation` position is the scanned ticket's barcode
and is as sensitive as `ticket.barcode`. `genderSchema` accepts the live value
`Unspecified` besides the four documented values.

## Explicit write access

The default `createGetClient` surface is read-only. Use the separately named
factory only in a trusted server-side integration that intentionally holds a
GET key with write permissions:

```ts
import { createGetMutationClient } from "@openbeatz/get-client";

const mutations = createGetMutationClient({ bearerToken: process.env.GET_WRITE_TOKEN ?? "" });
await mutations.tickets.upsert(projectId, {
  barcode: "TP-123",
  externalId: "order-123",
  sourceName: "TicketPAY",
  ticketTypeAlias: "Weekend",
  allowedVisits: 1
});
```

The mutation client exposes documented ticket, site, area, field, product,
variant, tag blacklist, tag change, payout and transaction-refund operations.
Mutations are never retried automatically, including when a server returns a
transient error. Callers must provide their own idempotency and reconciliation
policy for state-changing operations.

Authentication uses a bearer token. HTTP/network errors are represented by
`GetApiError`; reads retry transient errors with bounded exponential backoff,
while timeouts and caller aborts have distinct behavior. API data is validated
before callers receive it. GET-to-Odoo transformations belong in
`@openbeatz/get-to-odoo`.

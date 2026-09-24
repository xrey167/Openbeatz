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

For any paginated resource without its own convenience iterator, use
`get.iteratePages(resource.list, { limit, cursor })`; it streams items without
accumulating the whole export and carries the cursor into every following page.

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

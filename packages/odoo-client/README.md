# Odoo client

Typed Odoo JSON-RPC boundary. It exposes Odoo endpoints and standard Odoo services; source-to-Odoo transformations remain workflow concerns.

The package also exposes a transport-neutral automation layer: use JSON-RPC for existing Odoo
installations, JSON-2 with an API key for Odoo 19, and keep native MCP sessions in
`@openbeatz/odoo-mcp`.

For explicit Odoo web-controller integrations, use the `/http` subpath. It is a fixed-origin,
bounded transport: it rejects caller-managed cookies, redirects, oversized responses, and routes
that escape the configured Odoo origin. It currently supports JSON controller bodies; traditional
HTML form, multipart upload, and streamed-download endpoints are intentionally not represented by
this API yet.

## Structure

```text
src/api/        JSON-RPC client, model services and Odoo domain services
src/models/     public Odoo value, domain and capability contracts
src/transport/  authentication, timeout, retry and error contracts
src/index.ts    stable public exports
```

## API

```ts
import { createOdooClient } from "@openbeatz/odoo-client";

const odoo = createOdooClient({ url, database, login, credential });
const partners = await odoo.partners.searchRead([], ["name", "email"]);
```

`OdooClient` provides JSON-RPC authentication, generic `models` operations and named services for common Odoo models. Requests can be configured with `requestTimeoutMs` and `retryPolicy`; failures surface as `OdooApiError`. Mapping and external-identity handling belong to `@openbeatz/odoo-workflows`; GET-to-Odoo and TicketPAY-to-Odoo mappings live in their respective workflow packages.

## Odoo 19 JSON-2 and automation

`OdooJson2Transport` uses a scoped Odoo API key and accepts named arguments only. It intentionally
does not silently fall back to JSON-RPC.

```ts
import { createOdooJson2Transport, OdooActionExecutor, OdooCommand } from "@openbeatz/odoo-client";

const transport = createOdooJson2Transport({
  url: "https://odoo.example.com",
  apiKey: process.env.ODOO_API_KEY!,
  database: "production"
});

const actions = new OdooActionExecutor({
  allowedActions: ["sale.confirm"]
});
await actions.execute(transport, {
  type: "sale.confirm",
  ids: [42],
  idempotencyKey: "sales-order-42-confirm"
});

const tagCommands = [OdooCommand.link(7), OdooCommand.set([7, 9])];
```

`OdooHookRunner` provides non-mutating request lifecycle hooks. `afterResponse` and `onError` are
strictly observational: a failing observer is reported through `onHookError` and cannot turn a
completed Odoo request into a failure or replace the original transport error. `beforeRequest` is
the sole guard hook and may reject before network I/O.

`OdooReactionDispatcher` claims an event before invoking any reaction, tracks each successfully
completed reaction under that lease, and releases the lease after a failure so only unfinished
reactions can be retried. Leases are renewed while a reaction or action is running. The in-memory
stores are process-local and suitable only for tests or local development. Production must supply a
durable `OdooEventStore` and pass a shared `OdooActionIdempotencyStore` through
`OdooActionExecutor` options. Their `claim`, `renew`, `complete`, `release`, and event reaction
completion operations must be atomic (for example, a database transaction or conditional Redis
lease). A completed action key is rejected without calling Odoo; a failed action releases its key
for a later retry. Actions are intentionally fixed, policy-gated mappings instead of a general
AI-accessible method executor.

## Runtime validation

Public Odoo models expose parsers and type guards for validating data received across a runtime
boundary. In particular, `parseOdooDomain()` and `isOdooDomain()` accept only Odoo scalar values,
arrays of scalars, or Odoo field objects in a domain term; values such as `undefined` and functions
are rejected before a JSON-RPC request is made.

Generic operation arguments use the same strict JSON boundary: `parseOdooOperationRequest()` and
`isOdooOperationRequest()` reject functions, symbols, `undefined`, `BigInt`, non-finite numbers,
class instances, excessively deep/large values, and cycles rather than serializing a different
request from the one that was validated.

```ts
import { isOdooDomain, parseOdooDomain } from "@openbeatz/odoo-client";

const domain = [["email", "=", "ada@example.test"]];
if (isOdooDomain(domain)) {
  const validatedDomain = parseOdooDomain(domain);
  await odoo.partners.searchRead(validatedDomain, ["name", "email"]);
}
```

## Odoo web sessions and CSRF

Use an in-memory, origin-scoped `OdooSessionCookieJar` only for an explicit web session. It never
accepts `Domain` cookies, is not persistent, and bounds both the cookie count and the potential
`Cookie` header size. Keep the jar and credentials in process memory or a managed secret boundary;
never serialize the jar or put session cookies in caller-provided headers. Captured cookies without
an explicit `Path` inherit the issuing response route's directory, and matching cookies are emitted
most-specific-path first.

```ts
import {
  createOdooHttpClient,
  OdooSessionCookieJar,
  OdooWebSessionClient
} from "@openbeatz/odoo-client/http";

const session = new OdooSessionCookieJar({
  origin: "https://odoo.example.test",
  maxCookies: 20,
  maxCookieHeaderBytes: 4096
});
const http = createOdooHttpClient({
  baseUrl: "https://odoo.example.test",
  session
});
const webSession = new OdooWebSessionClient(http);
await webSession.authenticate({
  database: "staging",
  login: process.env.ODOO_LOGIN!,
  password: process.env.ODOO_PASSWORD!
});
```

`OdooWebSessionClient` wraps Odoo's JSON-RPC `/web/session/authenticate`,
`/web/session/get_session_info`, and `/web/session/destroy` endpoints. Authentication records any
session cookies only when the HTTP runtime exposes response `getSetCookie()` (Node's built-in fetch
does); browser adapters must provide that capability deliberately. The server is the authority on
the returned session state, so callers must handle a `uid: null` response as an unsuccessful or
identity-challenged login.

CSRF is opt-in per request. Supply a caller-owned `csrfTokenProvider` and set `csrf: true`; the
client validates the provider's token, rejects caller-supplied `csrf_token` values, and injects the
token only into an object JSON body. Do not log the provider result or place it in a general-purpose
request object.

# Odoo client

Typed Odoo JSON-RPC boundary. It exposes Odoo endpoints and standard Odoo services; source-to-Odoo transformations remain workflow concerns.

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

## Runtime validation

Public Odoo models expose parsers and type guards for validating data received across a runtime
boundary. In particular, `parseOdooDomain()` and `isOdooDomain()` accept only Odoo scalar values,
arrays of scalars, or Odoo field objects in a domain term; values such as `undefined` and functions
are rejected before a JSON-RPC request is made.

```ts
import { isOdooDomain, parseOdooDomain } from "@openbeatz/odoo-client";

const domain = [["email", "=", "ada@example.test"]];
if (isOdooDomain(domain)) {
  const validatedDomain = parseOdooDomain(domain);
  await odoo.partners.searchRead(validatedDomain, ["name", "email"]);
}
```

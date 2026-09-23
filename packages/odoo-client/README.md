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

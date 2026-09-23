# GET client

Typed GET API boundary. It validates source payloads and deliberately contains no Odoo mapping.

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

`projects` groups project-related resources such as sites, areas, companies, products, tickets and transactions. `list()` returns a validated page; resource iterators yield validated source records. Import `@openbeatz/get-client/models` or `/transport` only when a narrower surface is needed.

Authentication uses a bearer token. HTTP/network errors are represented by `GetApiError`; API data is validated before callers receive it. GET-to-Odoo transformations belong in `@openbeatz/get-to-odoo`.

# GET-to-Odoo workflows

The integration boundary for GET source data and Odoo target operations.

## Structure

```text
src/workflows/  GET-to-Odoo mapping and synchronization orchestration
src/index.ts    stable public exports
```

## API

```ts
import { GetToOdooSync } from "@openbeatz/get-to-odoo";

const result = await sync.syncProject(project, correlationId);
```

`GetToOdooSync` consumes an already validated `GetProject`, resolves durable external-ID mappings, invokes the supplied Odoo partner upsert and records audit events. GET endpoint access remains in `@openbeatz/get-client`; no HTTP client implementation belongs here.

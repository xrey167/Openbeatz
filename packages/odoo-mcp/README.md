# Odoo MCP adapters

`@openbeatz/odoo-mcp` provides both MCP tool calling and ordinary TypeScript calls for Odoo.

## Connect to Odoo's native MCP server

Use this when Odoo has the `mcp_server` module from the supplied specification installed. The client talks directly to Odoo's Streamable HTTP `/mcp` endpoint; it does not require a local bridge.

```ts
import { createOdooMcpClient } from "@openbeatz/odoo-mcp";

const mcp = createOdooMcpClient({
  url: "https://odoo.example.com",
  bearerToken: process.env.ODOO_MCP_TOKEN,
  database: "openbeatz" // required only for header-routed multi-database deployments
});

await mcp.initialize({ name: "openbeatz", version: "0.1.0" });
const tools = await mcp.listTools();
const partners = await mcp.callTool("search_records", {
  model: "res.partner",
  fields: ["name", "email"],
  limit: 10
});
```

## Expose an existing Odoo client as MCP tools

Use the server adapter for stdio-only clients or when OpenBeatz owns the Odoo credential. The policy is an extra allow-list, while Odoo ACLs still apply to every request.

```ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createOdooClient } from "@openbeatz/odoo-client";
import { createOdooMcpServer } from "@openbeatz/odoo-mcp";

const odoo = createOdooClient({ url, database, login, credential });
const server = createOdooMcpServer(odoo, {
  policy: {
    models: ["res.partner", "product.product"],
    allowCreate: true,
    allowWrite: true
  }
});
await server.connect(new StdioServerTransport());
```

The server always exposes read/search and field-metadata tools. Create, update, delete and arbitrary model methods are opt-in. `odoo_call_model_method` requires `allowModelMethods`; use `allowedModelMethods` to restrict it further.

For normal, non-MCP application code, use the same operations directly:

```ts
import { createOdooToolService } from "@openbeatz/odoo-mcp";

const tools = createOdooToolService(odoo, { models: ["res.partner"], allowCreate: true });
const result = await tools.callTool("odoo_create_record", {
  model: "res.partner",
  values: { name: "Ada Lovelace", email: "ada@example.test" }
});
```

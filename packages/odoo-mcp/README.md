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

## Run the production HTTP bridge

The package includes a stateless Streamable HTTP MCP bridge for deployments that own an
Odoo integration credential. Build it from the repository root:

```bash
docker build -t openbeatz-odoo-mcp .
docker run --env-file deploy/odoo-mcp/.env.example -p 3000:3000 openbeatz-odoo-mcp
```

Configure real values through the platform secret manager rather than an env file. The bridge
validates all configuration at startup and fails closed. Required secret values are
`ODOO_CREDENTIAL` and `MCP_GATEWAY_BEARER_TOKEN`; `ODOO_MCP_POLICY_JSON` is required
configuration and must define at least one exact allowed model. Put TLS, network access controls,
and private access to `/healthz`, `/readyz`, and `/metrics` at the ingress layer.

`POST /mcp` requires `Authorization: Bearer <MCP_GATEWAY_BEARER_TOKEN>`. For a zero-downtime
gateway-token rotation, deploy a new current token while retaining the old token in
`MCP_GATEWAY_PREVIOUS_BEARER_TOKEN`, migrate callers, then remove the previous token in a second
rolling deployment. Rotate the Odoo API credential in the secret manager, deploy the new value,
verify readiness and smoke coverage, then revoke the old Odoo credential.

The bridge writes structured JSON logs without request bodies, credentials, or Odoo response
payloads. Its Prometheus endpoint exports request outcome, failure-kind, authorization-failure,
and readiness metrics; example alert rules are in `deploy/odoo-mcp/alerts.yaml`.

## Operations and support

- An unhealthy `/readyz` means the bridge cannot authenticate to Odoo. Check the secret version,
  database routing, outbound network/TLS, and the least-privilege Odoo account before restarting.
- Elevated `authorization_failures_total` means callers have stale or invalid gateway tokens;
  inspect only request metadata, rotate according to the sequence above, and never paste tokens in
  logs or tickets.
- Elevated `failures_total{kind="timeout"}` points to upstream latency or an overly aggressive
  `ODOO_REQUEST_TIMEOUT_MS`; investigate Odoo and network telemetry before increasing the limit.
- Roll back by redeploying the previous immutable image and prior secret version. Confirm `/readyz`,
  protected staging smoke, and the policy allow-list before restoring caller traffic.

The protected `odoo-staging` GitHub environment runs the manual/nightly smoke workflow. It owns
native MCP URL/token/database, bridge URL/token, and an optional controllable delay-proxy URL.
The staging database must contain isolated sentinel data and least-privilege identities; never run
the workflow with production credentials.

For normal, non-MCP application code, use the same operations directly:

```ts
import { createOdooToolService } from "@openbeatz/odoo-mcp";

const tools = createOdooToolService(odoo, { models: ["res.partner"], allowCreate: true });
const result = await tools.callTool("odoo_create_record", {
  model: "res.partner",
  values: { name: "Ada Lovelace", email: "ada@example.test" }
});
```

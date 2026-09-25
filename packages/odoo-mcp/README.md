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

## Demo-safe native MCP check

For a live presentation, the probe does only the MCP handshake and `tools/list`. It never calls a
tool, reads a record, or performs an Odoo mutation. It prints a redacted JSON report containing the
endpoint origin, negotiated protocol, server identity, and tool names—not credentials, session IDs,
descriptions, request bodies, or business data.

Keep the MCP-only API key in the secret manager. The command expects `OPENBEATZ_ODOO_MCP_URL` and
`OPENBEATZ_ODOO_MCP_TOKEN`; it temporarily also accepts the existing
`OpenBeatz_AI_Bot_API_KEY_MCP` variable to make the current bot deployment compatible.

```powershell
$env:OPENBEATZ_ODOO_MCP_URL = "https://openbeatz.odoo.com"
node --env-file=.env packages/odoo-mcp/dist/mcp-live-probe-cli.js
```

Build first with `pnpm --filter @openbeatz/odoo-mcp build`, or use
`pnpm --filter @openbeatz/odoo-mcp live-probe` after placing the two standard variables in the
process environment or secret manager.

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

## AI-safe tools, resources, and policy

The bridge additionally exposes `odoo_get_current_context`, `odoo_list_models`,
`odoo_list_resource_templates`, and `odoo_aggregate_records`. Models are listed from the
gateway policy only; the bridge never enumerates Odoo's unrestricted model catalog. Chatter
posting (`odoo_post_message`) requires the explicit `post_message` model operation. Model
methods require both `allowModelMethods: true` and an explicit per-model or legacy method
allow-list. ORM CRUD, metadata, private/web methods, server-action execution, and scheduler
methods remain blocked even if listed.

The server registers policy-enforced read-only resources:

- `odoo://models/{model}/records/{id}`
- `odoo://models/{model}/search?domain={json}&limit={number}&offset={number}`
- `odoo://models/{model}/count?domain={json}`
- `odoo://models/{model}/fields`

Binary fields and attachments use `odoo://models/{model}/records/{id}/binary/{field}` and
`odoo://attachments/{id}` respectively, but are not registered unless that model enables the
`binary` operation and `attachment.enabled`. Configure an explicit byte ceiling and MIME allow-list
for any such model. Treat returned Odoo text, HTML, URLs, chatter, and binary payloads as untrusted
data; the bridge does not execute, fetch, or follow returned content.

`modelPolicies` narrows the legacy `models`/write flags by model, operation, read/write field,
allowed business method, record/group/result limit, and attachment rules. Secret-like field names
(`password`, `secret`, `token`, API/access/private keys, and credentials) are always redacted from
tool and resource output. Omitted read fields use a bounded smart selection; result and query depth
budgets prevent an agent from causing unbounded scans or payloads. `requestBudget` adds a process-local
per-caller request-rate and concurrency guard; configure platform-wide rate limiting at the ingress
as well.

## Run the production HTTP bridge

The package includes a stateless Streamable HTTP MCP bridge for deployments that own an
Odoo integration credential. Build it from the repository root:

```bash
docker build -t openbeatz-odoo-mcp .
docker run --env-file deploy/odoo-mcp/.env.example -p 3000:3000 openbeatz-odoo-mcp
```

Configure real values through the platform secret manager rather than an env file. The bridge
validates all configuration at startup and fails closed. Required secret values are
`ODOO_CREDENTIAL`; `ODOO_MCP_POLICY_JSON` is required configuration and must define at least one
exact allowed model. For normal operation, configure `OIDC_ISSUER`, a dedicated `OIDC_AUDIENCE`
such as `odoo-mcp`, and one or more space-separated `OIDC_REQUIRED_SCOPES` such as
`odoo-mcp.invoke`. Put TLS, network access controls, and private access to `/healthz`, `/readyz`,
and `/metrics` at the ingress layer.

`POST /mcp` verifies `Authorization: Bearer <OIDC access token>` locally against the issuer JWKS;
it requires the configured audience and every required scope. Configure a distinct confidential
Keycloak client for every calling service and add an audience mapper for `odoo-mcp`. The bridge
returns `401` for absent/invalid tokens and `403` with a standards-compatible bearer challenge for
valid tokens missing a required scope.

`MCP_GATEWAY_BEARER_TOKEN` remains available only for an explicit zero-downtime migration. Deploy
OIDC configuration alongside the current static token, migrate callers, then remove the static
token (and any `MCP_GATEWAY_PREVIOUS_BEARER_TOKEN`) in a later deployment. Rotate the Odoo API
credential in the secret manager, deploy the new value, verify readiness and smoke coverage, then
revoke the old Odoo credential.

The bridge writes structured JSON logs without request bodies, credentials, or Odoo response
payloads. Its Prometheus endpoint exports request outcome, failure-kind, authorization-failure,
readiness, bounded MCP-method, and policy-rejection metrics; example alert rules are in
`deploy/odoo-mcp/alerts.yaml`. Do not add model names, field names, tool arguments, response data,
or bearer-token material to metrics labels or logs.

## Operations and support

- An unhealthy `/readyz` means the bridge cannot authenticate to Odoo. Check the secret version,
  database routing, outbound network/TLS, and the least-privilege Odoo account before restarting.
- Elevated `authorization_failures_total` means callers have stale or invalid gateway tokens;
  inspect only request metadata, rotate according to the sequence above, and never paste tokens in
  logs or tickets.
- Elevated `failures_total{kind="timeout"}` points to upstream latency or an overly aggressive
  `ODOO_REQUEST_TIMEOUT_MS`; investigate Odoo and network telemetry before increasing the limit.
- Elevated `policy_rejections_total{kind="request_budget"}` means an agent or caller exceeded a
  configured safety budget. Investigate the caller by deployment-side identity metadata, then tune
  policy or ingress limits; never recover identity from logged bearer tokens.
- A denied field, model, method, attachment, or MIME type is an intentional fail-closed result. Add
  the smallest scoped policy rule after a data-owner review, deploy it gradually, verify staging, and
  roll it back by restoring the prior policy secret.
- Roll back by redeploying the previous immutable image and prior secret version. Confirm `/readyz`,
  protected staging smoke, and the policy allow-list before restoring caller traffic.

The protected `odoo-staging` GitHub environment runs the manual/nightly smoke workflow. Configure
these environment secrets before enabling it:

- `ODOO_NATIVE_MCP_URL`, `ODOO_NATIVE_MCP_TOKEN`, and `ODOO_SMOKE_DATABASE` for the native Odoo
  baseline check.
- `ODOO_MCP_BRIDGE_URL` for the deployed OpenBeatz bridge.
- `OIDC_ISSUER`, `ODOO_MCP_SMOKE_CLIENT_ID`, and `ODOO_MCP_SMOKE_CLIENT_SECRET` for the bridge's
  confidential service client. The workflow deliberately does not supply a static bridge token.
- `ODOO_SMOKE_POLICY_MODEL` and `ODOO_SMOKE_DELAY_PROXY_URL` when the corresponding optional
  aggregate and timeout checks are deployed.

Create the smoke client as a confidential Keycloak client with service accounts enabled. Assign
only `odoo-mcp.invoke`, and use a client-scope audience mapper so its access tokens contain
`aud: odoo-mcp`. Do not use production credentials: the staging database must contain isolated
sentinel data and least-privilege identities.

For normal, non-MCP application code, use the same operations directly:

```ts
import { createOdooToolService } from "@openbeatz/odoo-mcp";

const tools = createOdooToolService(odoo, { models: ["res.partner"], allowCreate: true });
const result = await tools.callTool("odoo_create_record", {
  model: "res.partner",
  values: { name: "Ada Lovelace", email: "ada@example.test" }
});
```

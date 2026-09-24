# OpenBeatz Analytics Gateway

This service hosts two read-only Streamable HTTP MCP endpoints:

- `POST /mcp/get`
- `POST /mcp/ticketpay`

Both require a bearer access token issued by `OIDC_ISSUER`, for `OIDC_AUDIENCE`, with `analytics.read` by default. Tool-level PII details additionally require the scopes enforced by the source MCP packages. Provider credentials stay in the gateway process environment and are never returned by the tools.

Configure deployment secrets and explicit resource allow-lists through environment variables:

```text
PORT=3000
BIND_HOST=0.0.0.0
OIDC_ISSUER=https://identity.example/realms/openbeatz
OIDC_AUDIENCE=openbeatz-analytics
OIDC_REQUIRED_SCOPES=analytics.read
GET_API_TOKEN=<deployment secret>
GET_API_BASE_URL=https://get.example/api
ANALYTICS_GET_POLICY_JSON={"tenantId":"openbeatz","allowedProjectIds":["project-1"],"maxRecords":100}
TICKETPAY_API_KEY=<deployment secret>
ANALYTICS_TICKETPAY_POLICY_JSON={"tenantId":"openbeatz","allowedEventIds":[123],"maxRecords":100}
```

Start with `pnpm --filter @openbeatz/analytics-gateway build` and then `node packages/analytics-gateway/dist/cli.js`. Do not commit a populated environment file. Odoo obtains an access token from the connected administrator's encrypted OAuth connection and calls the configured source endpoint server-side; it never forwards the token through browser JavaScript.

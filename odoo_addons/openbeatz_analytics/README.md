# OpenBeatz Analytics

The admin-only Odoo 19 sidecar stores one complete point-in-time aggregate snapshot per source,
scope, metric, and calendar day, and makes bounded live queries to the GET and TicketPAY MCP
endpoints. Daily snapshots are fetched by a scheduled job using an active administrator's own
`openbeatz_analytics` OIDC connection; interactive requests use the current administrator's
individual connection. Browser code never receives OAuth access tokens or provider credentials.
The provider MCP tools expose bounded aggregates and non-PII record summaries. An exact detail is
requested only on explicit user action and only when the current user's OAuth grant contains both
`analytics.pii` and `analytics.admin`.

## Live-query setup

1. Install `openbeatz_ai_oauth` and then `openbeatz_analytics`.
2. Configure the OpenBeatz Analytics OAuth provider with the OIDC issuer's public client ID,
   authorization/token/UserInfo endpoints, and scopes `openid analytics.read`. Register
   `<web.base.url>/openbeatz/ai/oauth/callback` as the exact redirect URI. Grant `analytics.pii`
   and `analytics.admin` only to accounts explicitly approved for direct PII-detail MCP tools.
3. Set the OIDC provider to Active after verifying the issuer, audience, `tenant_id` claim, and
   required `analytics.read` scope. The host must validate the issuer and audience and bind its
   source policy tenant to the token's `tenant_id`.
4. Configure Odoo system parameters `openbeatz_analytics.get_mcp_endpoint` and
   `openbeatz_analytics.ticketpay_mcp_endpoint` as HTTPS URLs ending in `/mcp/get` and
   `/mcp/ticketpay`. The existing OAuth addon requires their host to be present in
   `openbeatz_ai_oauth.allowed_mcp_hosts`.
5. Each administrator connects their own account in the Analytics sidecar. Tokens remain encrypted
   in Odoo and are refreshed server-side. GET and TicketPAY API credentials remain in the gateway
   deployment secret store.

The sidecar's Analysis tab compares the two most recent snapshots deterministically; it does not
call a cloud model or claim causal explanations. Snapshot values are captured-at-time counts/totals,
not event-day attribution. Configure and validate the daily source cron in an Odoo 19 staging
instance before relying on its refresh cadence. Saved report files remain access-protected Odoo
attachments exposed through the Analytics Reports action; direct integration with the optional
Documents application depends on whether that app is installed in the target deployment.

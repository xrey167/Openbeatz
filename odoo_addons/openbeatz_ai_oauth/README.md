# OpenBeatz OAuth AI

This Odoo 19 On-Premise addon adds per-user OAuth Authorization Code + PKCE connections and a
strict Streamable-HTTP MCP client for OpenBeatz campaign assistance. It stores encrypted OAuth
tokens only in Odoo, never in browser storage or AI-provider configuration fields.

## Required deployment configuration

1. Install `openbeatz_ai_oauth` after `openbeatz_marketing_workspace`.
2. Inject a Fernet key through the deployment secret manager as the runtime environment variable
   `OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY`. Generate it with `Fernet.generate_key()`; do not put
   it in source control, an Odoo system parameter, or a business record.
3. Set `openbeatz_ai_oauth.allowed_mcp_hosts` to the comma-separated HTTPS hosts of the OpenBeatz
   MCP agents. Provider records cannot be activated until their MCP host is allowlisted.
4. Configure each provider's public OAuth client ID, exact authorization/token, UserInfo, revocation,
   OIDC issuer, and HTTPS JWKS endpoints, scopes, and Streamable-HTTP MCP endpoint. The scopes must include
   `openid`; the provider must issue RS256-signed ID tokens and numeric `expires_in` values. Register the exact
   callback URL `<web.base.url>/openbeatz/ai/oauth/callback` at the provider.
5. Use `Staging` for administrator-only OAuth verification. Set a provider to `healthy` and then `Active` only after its OAuth and MCP contract passes staging verification. `Disabled` providers cannot start OAuth.

The MCP server must provide `tools/call` for `openbeatz.agent.respond`. Its
`result.structuredContent` must contain `text`, may include `sources`, and may suggest only
`prepare_audience`. The addon sends only the Campaign Studio aggregate context returned by the
server-authorized workbench method.

For local integration development, run `node scripts/openbeatz-ai-reference-agent.mjs` with
`OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON` set to a JSON map from provider code to its HTTPS
UserInfo endpoint. The reference agent validates each delegated bearer token through that endpoint,
does not accept a static token, and can emit JSON or SSE via
`OPENBEATZ_AI_REFERENCE_RESPONSE_TRANSPORT=sse`.

## Native Odoo AI gate

This addon does not patch Odoo Core. `get_native_agent_compatibility()` reports `compatible` only
when the installed Enterprise AI module exposes the verified `_openbeatz_oauth_dispatch` addon
hook. Until the precise deployed Odoo build exposes that hook, native agent replacement remains
fail-closed; Campaign Studio assistance continues to use the same OAuth dispatcher directly.

Do not configure an Odoo AI Default Prompt for campaign records as a workaround. Odoo documents
that Default Prompts send the full record context, including field values, to the native agent;
that violates this addon’s aggregate-only campaign data boundary. Native use is permitted only
after a verified addon hook builds and transfers the same server-authorized aggregate context as
Campaign Studio. See [Odoo AI Default Prompts](https://www.odoo.com/documentation/19.0/applications/productivity/ai/default_prompts.html).

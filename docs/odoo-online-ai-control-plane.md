# Odoo Online AI Control Plane

This runbook implements OAuth-based campaign assistance while `openbeatz.odoo.com` remains Odoo Online. It does not install a custom addon, alter Odoo's native AI provider, or put provider credentials in Odoo.

## Required external deployment

Deploy `@openbeatz/odoo-saas-control-plane` behind a controlled HTTPS domain. Its production composition must provide durable implementations of `OdooIdentityDirectory`, `ProviderConnectionStore`, `ProviderTokenSecretStore`, `OAuthTransactionStore`, `SignalIdempotencyStore`, and `AuditSink`. The in-memory implementations exported by the package exist only for tests and local development.

Expose `POST /v1/webhooks/odoo/<random-secret>` only for the Studio signal. It accepts a bounded JSON signal and places it on the injected durable queue; a worker invokes `processOdooSaasWebhookSignal()` separately. The Connect Portal uses `POST` and `DELETE` on `/v1/oauth/connections/<provider-code>`; providers return to `GET /v1/oauth/callback/<provider-code>`. Corporate OIDC protects the POST and DELETE routes.

- Use the corporate OIDC issuer to authenticate the Connect Portal. Bind the immutable OIDC subject to one Odoo user ID and login through an administrator-controlled identity directory.
- Put the Odoo JSON-2 bot key, provider OAuth client secrets, connection access/refresh tokens, and Studio webhook URLs in a managed secret store. Never place them in `ir.config_parameter`, a Studio field, repository configuration, browser storage, logs, or traces.
- Configure an HTTPS callback URL per provider at `https://<control-plane>/v1/oauth/callback/<provider-code>`. The package starts OAuth with Authorization Code + PKCE and stores state, nonce, and verifier only in the short-lived transaction store.
- Configure only healthy providers. A provider needs a public client ID, HTTPS authorization/token/UserInfo endpoints, capability list, scope list, priority, and a tested revoke endpoint when revocation is supported.

## Odoo Online preflight

1. Verify that the Odoo subscription permits JSON-2. Create a dedicated bot user with the smallest available rights and a short-lived, scoped API key. The external API applies the bot's normal Odoo ACLs and record rules.
2. In Studio, create the admin-only `x_openbeatz_ai_request` model with `x_openbeatz_capability`, `x_openbeatz_mailing_id`, `x_openbeatz_status`, `x_openbeatz_proposal`, `x_openbeatz_evidence`, `x_openbeatz_provider`, and `x_openbeatz_correlation_id`. Do not add token, prompt, recipient, or attachment fields.
3. Configure the control-plane policy with exactly the aggregate `mailing.mailing` fields approved by Marketing. Do not include contact, recipient, attachment, message-body, or arbitrary relational fields.
4. Create an outgoing Studio automation only for a request moving to `queued`. It sends `{ eventId, model: "x_openbeatz_ai_request", recordId, version }` to a unique HTTPS control-plane webhook URL. Treat that URL as a secret and rotate it from the external secret manager when needed.
5. The control plane reads the request and campaign through JSON-2, stores an evidential proposal, and sets status to `proposed`. Users approve any subsequent business change manually in Odoo; this package intentionally has no automatic business-action endpoint.

`ir.config_parameter` may hold only a non-secret enable flag such as `openbeatz.ai.enabled`. It is not an environment-variable mechanism or a secret manager.

## Staging acceptance

- Test each Studio webhook against a duplicated database, then verify replay returns `duplicate` without another agent or Odoo write.
- Verify a mapped admin with a valid OAuth provider gets a proposal containing only the approved aggregate fields; a user without a mapping or connection gets no proposal.
- Verify provider timeout/failure chooses a later healthy, scoped connection and records the fallback without credentials, prompts, or model answers in audit metadata.
- Verify the bot cannot read unlisted fields or write anything beyond the proposal/status fields. Rotate the bot key and provider connection once before production rollout.

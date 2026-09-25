# Odoo Online AI Control Plane

This runbook implements OAuth-based campaign assistance while `openbeatz.odoo.com` remains Odoo Online. It does not install a custom addon, alter Odoo's native AI provider, or put provider credentials in Odoo.

## Required external deployment

Deploy `@openbeatz/odoo-saas-control-plane` behind a controlled HTTPS domain. The package includes an executable runtime (`openbeatz-odoo-saas-control-plane`) backed by a WAL-mode SQLite store: identity mapping, non-secret connection metadata, OAuth state, idempotency leases, queue, and audit events are durable. Provider tokens are AES-256-GCM encrypted with a 32-byte data key supplied by a `ControlPlaneDataKeyProvider`; the database contains only ciphertext and the non-secret key ID. The in-memory implementations exported by the package exist only for tests and local development.

Expose `POST /v1/webhooks/odoo/<random-secret>` only for the Studio signal. It accepts a bounded JSON signal and places it on the durable queue; the bounded worker processes it separately. The Connect Portal uses `POST` and `DELETE` on `/v1/oauth/connections/<provider-code>`; providers return to `GET /v1/oauth/callback/<provider-code>`. Corporate OIDC protects the POST and DELETE routes. `GET /healthz` is a non-sensitive liveness check.

- Use `https://identity.openbeatz.de/realms/openbeatz` as the Connect Portal's OIDC issuer. Configure the portal audience to match `OPENBEATZ_OIDC_AUDIENCE` and ensure the realm issues access tokens with that audience. Bind the immutable OIDC subject to one Odoo user ID and login through an administrator-controlled identity directory.
- Put the Odoo JSON-2 bot key, provider OAuth client secrets, connection access/refresh tokens, and Studio webhook URLs in a managed secret store. Never place them in `ir.config_parameter`, a Studio field, repository configuration, browser storage, logs, or traces.
- Configure an HTTPS callback URL per provider at `https://<control-plane>/v1/oauth/callback/<provider-code>`. The package starts OAuth with Authorization Code + PKCE and stores state, nonce, and verifier only in the short-lived transaction store.
- Configure only healthy providers. A provider needs a public client ID, HTTPS authorization/token/UserInfo endpoints, capability list, scope list, priority, and a tested revoke endpoint when revocation is supported.
- The agent endpoint is an explicit HTTPS hostname allow-list. The control plane calls only MCP `tools/call` with `openbeatz.agent.respond`, protocol version `2025-06-18`, a correlation ID, the approved aggregate context, and the user's OAuth bearer token. The agent result must be a bounded structured response with proposal text, HTTPS evidence links, and descriptive suggested actions; it has no Odoo write or generic ORM interface.

### Runtime configuration

Resolve every secret from the deployment's secret manager into this process at start-up; no value below belongs in Odoo. The runtime rejects incomplete or inconsistent configuration without logging values.

Use [the non-secret environment template](odoo-online-ai-control-plane.env.example) as the deployment checklist. Replace its placeholders only in the deployment platform's secret manager; it must never become a resolved tracked `.env` file.

| Variable                                                          | Purpose                                                                                                                                                                            |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENBEATZ_ODOO_URL`, `OPENBEATZ_ODOO_DATABASE`                   | Odoo Online JSON-2 origin and optional database name.                                                                                                                              |
| `OPENBEATZ_ODOO_BOT_API_KEY`                                      | Minimal-rights Odoo bot transport identity; never a model-provider key.                                                                                                            |
| `OPENBEATZ_OIDC_ISSUER`, `OPENBEATZ_OIDC_AUDIENCE`                | Corporate OIDC verification for the Connect Portal.                                                                                                                                |
| `OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET`                              | Random, per-automation webhook path secret.                                                                                                                                        |
| `OPENBEATZ_AI_STORAGE_PATH`                                       | Persistent encrypted-volume SQLite location.                                                                                                                                       |
| `OPENBEATZ_AI_DATA_KEY_ID`, `OPENBEATZ_AI_DATA_KEY_BASE64`        | Secret-manager-supplied AES-256 key identity and 32-byte base64url key. Keep retired keys available in a custom key-provider until old tokens are re-encrypted or revoked.         |
| `OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON`                             | Administrator-maintained array of `{ oidcSubject, odooUserId, odooLogin }`; this is the only allowed OIDC-to-Odoo association and is not user-editable through the Connect Portal. |
| `OPENBEATZ_AI_PROVIDERS_JSON`                                     | Non-secret allow-listed provider registry and OAuth/OIDC metadata.                                                                                                                 |
| `OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON`                       | Provider OAuth client secrets, keyed exactly by configured provider code.                                                                                                          |
| `OPENBEATZ_AI_ODOO_POLICY_JSON`                                   | Fixed aggregate campaign field list and custom-request field names.                                                                                                                |
| `OPENBEATZ_AI_AGENT_ENDPOINT`, `OPENBEATZ_AI_AGENT_ALLOWED_HOSTS` | External MCP agent HTTPS URL and comma-separated hostname allow-list.                                                                                                              |

`PORT`, `BIND_HOST`, `OPENBEATZ_AI_MAX_WEBHOOK_BYTES`, `OPENBEATZ_AI_WORKER_POLL_MS`, `OPENBEATZ_AI_WORKER_BATCH_SIZE`, and `OPENBEATZ_AI_WORKER_LEASE_MS` are operational limits. TLS terminates before this process; do not expose the unencrypted listener directly to the Internet.

## Odoo Online preflight

1. Verify that the Odoo subscription permits JSON-2. Create a dedicated bot user with the smallest available rights and a short-lived, scoped API key. The external API applies the bot's normal Odoo ACLs and record rules.
2. In Studio, create the admin-only `x_openbeatz_ai_request` model. On the current `openbeatz.odoo.com` database, Studio generated these verified technical names: `x_studio_capability`, `x_studio_mailing`, `x_studio_status`, `x_studio_approval_status`, `x_studio_proposal`, `x_studio_evidence`, `x_studio_suggested_actions`, `x_studio_provider`, and `x_studio_correlation_id`. Copy the actual names from **Technisch → Datenbankstruktur → Felder** into `OPENBEATZ_AI_ODOO_POLICY_JSON`; labels are not API names. Use selection values `queued`/`proposed` for processing status and `pending`/`approved`/`rejected` for approval status. `x_studio_suggested_actions` is a JSON text field shown for review only. Do not add token, prompt, recipient, or attachment fields. The live inspection also found an unintended duplicate `x_studio_many2one_1` relation; remove it before enabling the webhook.

   For the live `mailing.mailing` model, use only the verified scalar context fields `state`, `mailing_type`, `total`, `sent`, `delivered`, `opened`, `clicked`, and `bounced`. The model has no `name` field; its `subject` is message content and must not be passed to the external agent. The environment example uses this exact aggregate-only allowlist.

3. Configure the control-plane policy with exactly the aggregate `mailing.mailing` fields approved by Marketing. Do not include contact, recipient, attachment, message-body, arbitrary relational fields, or identity references such as `*_id`, `*_ids`, and `*_uid`. Every value sent to the agent must be a scalar campaign metadata or aggregate value; nested Odoo values fail closed.
4. Create an outgoing Studio automation only for a request moving to `queued`. It sends `{ eventId, model: "x_openbeatz_ai_request", recordId, version }` to a unique HTTPS control-plane webhook URL. Treat that URL as a secret and rotate it from the external secret manager when needed.
5. The control plane reads the request and campaign through JSON-2, stores an evidential proposal, and sets processing status to `proposed` and approval status to `pending`. Users approve or reject any subsequent business change manually in Odoo; this package intentionally has no automatic business-action endpoint.

`ir.config_parameter` may hold only a non-secret enable flag such as `openbeatz.ai.enabled`. It is not an environment-variable mechanism or a secret manager.

## Staging acceptance

- Test each Studio webhook against a duplicated database, then verify replay returns `duplicate` without another agent or Odoo write.
- Verify a mapped admin with a valid OAuth provider gets a proposal containing only the approved aggregate fields; a user without a mapping or connection gets no proposal.
- Verify provider timeout/failure chooses a later healthy, scoped connection and records the fallback without credentials, prompts, or model answers in audit metadata.
- Verify the bot cannot read unlisted fields or write anything beyond the proposal/status fields. Rotate the bot key and provider connection once before production rollout.
- Verify a successful request writes `proposed` plus `pending`, while the external agent's suggested actions remain text for a human reviewer and never invoke an Odoo endpoint.

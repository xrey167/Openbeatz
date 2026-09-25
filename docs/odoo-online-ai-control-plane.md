# Odoo Online AI Control Plane

This runbook implements OAuth-based campaign assistance while `openbeatz.odoo.com` remains Odoo Online. It does not install a custom addon, alter Odoo's native AI provider, or put provider credentials in Odoo.

## Presentation-ready local demo

For a reliable presentation, begin with the verified native Odoo MCP check, then use the package's
deterministic local control-plane demo. The live check proves only the authenticated Odoo MCP
boundary; the local demo proves routing, aggregate-only context, provider selection, proposal
write shape, audit path, and webhook replay protection without placing provider credentials or
business data in the presentation.

From this repository on Windows, the shortest repeatable walkthrough is:

```powershell
.\scripts\run-odoo-online-ai-demo.ps1
```

It builds the two packages, takes the existing MCP-only bot credential from the untracked `.env`,
and injects the reviewed, non-secret OpenBeatz Studio policy only for that process. It performs the
same read-only live checks described below, followed by the deterministic local demo. It does not
read a real record, call an AI provider, or mutate Odoo. The script defaults to
`https://openbeatz.odoo.com`; use `-OdooUrl` or `-EnvironmentFile` only when intentionally
demonstrating another tenant or an alternate secret-manager export.

```powershell
$env:OPENBEATZ_ODOO_MCP_URL = "https://openbeatz.odoo.com"
node --env-file=.env packages/odoo-mcp/dist/mcp-live-probe-cli.js
```

The MCP check performs only `initialize` and `tools/list`; it never calls a tool, reads a record,
or mutates Odoo. Its redacted report confirms the Odoo origin, protocol, server metadata, and tool
inventory. The current Odoo Online tenant returned MCP `2025-11-25`, server `Odoo 1.0.0`, and 13
tools on 2026-09-25. Some native tools are generic read/write tools, so they are **not** exposed
directly to the external agent.

The Control Plane's `native-mcp` transport constrains those native tools to three operations: read
the exact request fields, read the approved aggregate campaign fields, and write the reviewable
proposal fields. Every other model, field, method, or write shape fails before an MCP tool call.
If Odoo were to return an additional field despite a fixed field request, the transport rejects the
entire response before it reaches the Control Plane or external agent.
This application-level allowlist does not reduce the permissions of a stolen bot credential. The
current bot still has full `mailing.mailing` CRUD through **E-Mail-Marketing / Benutzer**; therefore
the live tenant is suitable for the read-only demonstration below, but **not** for deploying the
Control Plane with that credential. Restrict the bot's Odoo ACLs and repeat the live preflight first.
Select it with `OPENBEATZ_ODOO_TRANSPORT=native-mcp` and an MCP-only bot key in
`OPENBEATZ_ODOO_MCP_TOKEN`; JSON-2 remains an optional alternative for verified Custom-plan
deployments.

On the deployment host, run the stricter Control-Plane check after the transport policy has been
injected from the secret manager:

```powershell
pnpm --filter @openbeatz/odoo-saas-control-plane native-mcp-live-preflight
```

It requires the two native tools used by the runtime and sends exactly two fixed `ai_tool_search`
calls: one for `x_openbeatz_ai_request` and one for `mailing.mailing`, both with `id = 0`. Odoo
identifiers are positive, so neither can retrieve a record. The report confirms
`requiredToolsAvailable`, `emptyRequestRead`, and `emptyCampaignRead`; it never calls the native
update tool. Proposal-write permission remains a staging acceptance test on a duplicated database,
never a production preflight mutation.

```powershell
pnpm --filter @openbeatz/odoo-saas-control-plane demo
```

The command must print a JSON report with all of the following values before a presentation:

- `networkCalls: 0` — no live system or provider was contacted.
- `webhook.firstDelivery: "processed"` and `webhook.replayDelivery: "duplicate"` — the same
  Studio signal is safe to replay.
- `context.containsRecipients: false` and `context.containsContent: false` — only the approved
  aggregate campaign fields were visible to the simulated agent.
- `odoo.status: "proposed"` and `odoo.approvalStatus: "pending"` — the result remains a draft
  requiring a human Odoo approval; no business action can run automatically.
- `provider.accessTokenExposed: false` and `audit.containsSecrets: false` — the demonstration
  never prints a token or stores one in the report.

Then show the already-configured **OpenBeatz AI Request** menu in Odoo Online. Its admin-only
form contains exactly the fields `Capability`, `Proposal`, `Evidence`, `Provider`, `Correlation
ID`, `Suggested Actions`, `Status`, `Approval Status`, and `Mailing`. The existing
[DEMO request](https://openbeatz.odoo.com/odoo/action-1280/1) is now linked to an unsent
[DEMO OB27 mailing](https://openbeatz.odoo.com/odoo/email-marketing/1). The mailing has no
selected mailing list and zero aggregate metrics. The request stays `proposed` / `pending`;
neither a webhook nor a provider ran for this live fixture. Do not set a request to `queued`
during the presentation until the external deployment and its Studio webhook have been configured;
the local demo is the safe, repeatable way to demonstrate the full control flow now.

### Suggested 5-minute sequence

1. Open the Odoo request form and explain that it is administrator-only and that no recipient,
   prompt, token, or attachment fields exist.
2. Run the local demo command. Point out the redacted context field list and idempotent replay.
3. Explain that a real `queued` request will only create a `proposed`/`pending` draft; a person
   must review it in Odoo before any downstream campaign action.
4. Show this runbook's external deployment checklist rather than entering any credentials live.

This separates a smooth product walkthrough from the separate production credential and hosting
setup. It is intentionally not a simulated OAuth consent screen and must not be represented as a
live provider connection.

## Offline deployment preflight

Before the strict preflight, use the safe configuration inventory on a candidate deployment host:

```powershell
pnpm --filter @openbeatz/odoo-saas-control-plane configuration-status
```

It reports only configuration section state, the selected Odoo transport, missing environment
variable **names**, and malformed JSON variable names. It never prints a secret, endpoint value,
identity mapping, or policy content, and it makes no network request. Exit code `0` means the
required variable shape is present; exit code `2` tells an operator to complete the listed sections.
`ready_for_preflight` is deliberately not a credential or provider acceptance result — run the
strict offline preflight next.

Once the deployment platform has injected its real environment variables from the secret manager,
run the following command **on that deployment host** before starting the service:

```powershell
pnpm --filter @openbeatz/odoo-saas-control-plane preflight
```

It validates the entire runtime configuration—including provider/secret correspondence, the
32-byte encryption key, the Studio policy, and agent allow-list—without opening the SQLite store
or calling Odoo, OIDC, an OAuth provider, or MCP. Its JSON report contains only public origins,
counts, capability metadata, operational limits, the selected Odoo transport, and boolean
"configured" indicators. It never prints a bot key, webhook secret, client secret, encryption key,
provider token, or OIDC subject.

## Required external deployment

Deploy `@openbeatz/odoo-saas-control-plane` behind a controlled HTTPS domain. The package includes an executable runtime (`openbeatz-odoo-saas-control-plane`) backed by a WAL-mode SQLite store: identity mapping, non-secret connection metadata, OAuth state, idempotency leases, queue, and audit events are durable. Provider tokens are AES-256-GCM encrypted with a 32-byte data key supplied by a `ControlPlaneDataKeyProvider`; the database contains only ciphertext and the non-secret key ID. The in-memory implementations exported by the package exist only for tests and local development.

Expose `POST /v1/webhooks/odoo/<random-secret>` only for the Studio signal. It accepts a bounded JSON signal and places it on the durable queue; the bounded worker processes it separately. The Connect Portal uses `POST` and `DELETE` on `/v1/oauth/connections/<provider-code>`; providers return to `GET /v1/oauth/callback/<provider-code>`. Corporate OIDC protects the POST and DELETE routes. `GET /healthz` is a non-sensitive liveness check.

- Use `https://identity.openbeatz.de/realms/openbeatz` as the Connect Portal's OIDC issuer. Configure the portal audience to match `OPENBEATZ_OIDC_AUDIENCE` and ensure the realm issues access tokens with that audience. Bind the immutable OIDC subject to one Odoo user ID and login through an administrator-controlled identity directory.
- Put the Odoo JSON-2 bot key, provider OAuth client secrets, connection access/refresh tokens, and Studio webhook URLs in a managed secret store. Never place them in `ir.config_parameter`, a Studio field, repository configuration, browser storage, logs, or traces.
- Configure an HTTPS callback URL per provider at `https://<control-plane>/v1/oauth/callback/<provider-code>`. The package starts OAuth with Authorization Code + PKCE and stores state, nonce, and verifier only in the short-lived transaction store.
- Configure only healthy providers. A provider needs a public client ID, HTTPS authorization/token/UserInfo endpoints, capability list, scope list, priority, and a tested revoke endpoint when revocation is supported.
- The agent endpoint is an explicit HTTPS hostname allow-list. The control plane calls only MCP `tools/call` with `openbeatz.agent.respond`, protocol version `2025-06-18`, a correlation ID, the approved aggregate context, and the user's OAuth bearer token. The agent result must be a bounded structured response with proposal text, HTTPS evidence links, and descriptive suggested actions; it has no Odoo write or generic ORM interface.

  Every agent invocation opens a fresh Streamable-HTTP MCP session with the same user OAuth bearer
  token: `initialize`, `notifications/initialized`, then the sole `openbeatz.agent.respond` tool
  call. A session is never shared across users or provider tokens. The client preserves a
  server-issued MCP session ID only within that one invocation and rejects malformed JSON-RPC or
  SSE responses before a proposal can be written to Odoo.

### Runtime configuration

Resolve every secret from the deployment's secret manager into this process at start-up; no value below belongs in Odoo. The runtime rejects incomplete or inconsistent configuration without logging values.

Use [the non-secret environment template](odoo-online-ai-control-plane.env.example) as the deployment checklist. Replace its placeholders only in the deployment platform's secret manager; it must never become a resolved tracked `.env` file.

| Variable                                                          | Purpose                                                                                                                                                                            |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENBEATZ_ODOO_URL`, `OPENBEATZ_ODOO_DATABASE`                   | Odoo Online transport origin and optional database name.                                                                                                                           |
| `OPENBEATZ_ODOO_TRANSPORT`                                        | `native-mcp` for the Odoo MCP route, or `json2` only on a verified Custom-plan JSON-2 deployment.                                                                                  |
| `OPENBEATZ_ODOO_MCP_TOKEN`                                        | Minimal-rights MCP-only bot identity for `native-mcp`; never a model-provider key.                                                                                                 |
| `OPENBEATZ_ODOO_BOT_API_KEY`                                      | Minimal-rights bot transport identity only when `OPENBEATZ_ODOO_TRANSPORT=json2`.                                                                                                  |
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

### Linux systemd reference deployment

`infra/systemd/openbeatz-odoo-saas-control-plane.service` is the reference unit for a
self-managed Linux host. Install the built package under `/opt/openbeatz/odoo-saas-control-plane`,
create a dedicated `openbeatz-ai` system user/group, and make the installation root-owned and
read-only to that account. Provision `/etc/openbeatz/odoo-ai-control-plane.env` from the secret
manager as `root:root` with mode `0600`. Do not add a resolved environment file to Git, Odoo,
Studio, browser storage, logs, or traces.

Create `/var/lib/openbeatz-ai` as `openbeatz-ai:openbeatz-ai` with mode `0700`; it is the only
writable service path and holds the encrypted SQLite store. Install the unit under
`/etc/systemd/system/`, then execute:

```sh
systemctl daemon-reload
systemctl enable --now openbeatz-odoo-saas-control-plane
systemctl status openbeatz-odoo-saas-control-plane
journalctl -u openbeatz-odoo-saas-control-plane
```

The unit executes the redacted offline preflight before every start, restarts only on failure,
and sends SIGTERM with a 30-second graceful-stop window. A reverse proxy terminates HTTPS and
routes only the explicitly documented webhook, OAuth, and health paths to the local listener.
Use `GET /healthz` for process liveness and `GET /readyz` for readiness after durable identity
initialization; both endpoints return only a status word and never probe or disclose Odoo,
provider, agent, or secret-manager details.

Failed Studio work is retained durably and retried with a bounded exponential delay (one second,
then doubling up to five minutes). The queue migration is backward compatible with stores created
before retry scheduling existed: their outstanding work remains immediately eligible after the
first upgraded start. This prevents a missing OAuth connection, provider outage, or agent timeout
from producing a tight worker loop while preserving at-least-once delivery.

`infra/nginx/openbeatz-odoo-saas-control-plane.conf` is the matching Nginx reference. Replace its
placeholder hostname and certificate paths, validate it with `nginx -t`, then enable it only after
the systemd service reports `ready` on loopback. The configuration proxies exactly `/healthz`,
`/readyz`, the capability-style Studio webhook URL, OAuth callbacks, and authenticated connection
routes; every other external path is a proxy-level `404`. It keeps the Node listener private on
`127.0.0.1:3000`, enforces TLS 1.2+, a 16 KiB request limit, no-store responses, and bounded
upstream timeouts.

## Odoo Online preflight

1. Prefer the verified native MCP route. Create a dedicated bot user with the smallest available rights and a short-lived MCP-only API key. The external API applies the bot's normal Odoo ACLs and record rules. JSON-2 remains an optional alternative only when the Odoo subscription permits it.

   **Bot-key procedure.** A newly invited bot must first accept the Odoo invitation and establish its own database login; re-send the invitation if it is still shown as _Invited_. Do not use an administrator's browser session or API key as a substitute. Sign in as the bot, then open **Preferences → Account Security → New API Key**. Use an identifying description such as `OpenBeatz AI Control Plane JSON-2`, select a duration no longer than Odoo's three-month maximum, and schedule a rotation before it expires. Odoo displays the value only once. Copy it directly into the external secret manager, never into Odoo, Studio, browser storage, shell history, repository files, logs, or chat. Revoke the old key only after the newly injected key has passed the live preflight.

   Once the MCP key is injected only into the external secret environment, run:

   ```sh
   $env:OPENBEATZ_ODOO_MCP_URL = "https://openbeatz.odoo.com"
   node --env-file=.env packages/odoo-mcp/dist/mcp-live-probe-cli.js
   ```

   This performs only the native MCP handshake and tool inventory; it sends no record IDs,
   campaign values, recipient data, prompts, attachments, or mutations and prints only a redacted
   readiness report. It is intentionally separate from the offline deployment preflight, so
   provider/OIDC/webhook configuration is not needed just to validate the newly created Odoo Bot key.

   After the exact Studio policy is also present in the secret environment, run
   `pnpm --filter @openbeatz/odoo-saas-control-plane native-mcp-live-preflight`. It adds the
   runtime's fixed, data-free request search while still performing no mutation. Do not treat its
   success as a write-authorisation test; perform that only in the duplicated-database staging
   acceptance flow.

   If the deployment uses the optional JSON-2 transport, inject its separate bot API key as
   `OPENBEATZ_ODOO_BOT_API_KEY` and run
   `pnpm --filter @openbeatz/odoo-saas-control-plane live-preflight`. This probes Odoo 19's public
   `has_access` method on **empty recordsets** for request read/write and campaign read. It also
   requires request create/delete and campaign create/write/delete to be denied before validating
   the configured Studio field names, types, relations, and proposal-target writability with
   `fields_get`. It reads no business record and performs no write. On 25 September 2026, this
   stricter probe failed with `odoo_json2_excessive_permission` against `openbeatz.odoo.com`:
   the existing bot's **E-Mail-Marketing / Benutzer** group grants full create/read/write/delete on
   `mailing.mailing`. The Odoo user access-rights view confirms this exact ACL
   (`access.mailing.mailing.mm.user`); do not use that bot key for production assistance. Give the
   dedicated bot a read-only `mailing.mailing` grant without the standard full-CRUD marketing role,
   retain only read/write on `x_openbeatz_ai_request`, and rerun the preflight. Do not change the
   standard role for human marketing users. Model-level access and editable field metadata still
   do **not** prove a proposal write will pass every record rule or automation; that remains a
   duplicated-database acceptance test. This check covers only the two named models, not the bot's
   entire Odoo account or every model reachable with its key.

   If JSON-2 reports `odoo_json2_endpoint_not_found`, do not assume the key is bad or that the
   subscription is the only cause: HTTP 404 can also mean that a specific model or method is not
   exposed. Verify the requested `/json/2/<model>/<method>` route and the database's `/doc` page
   before changing credentials. Odoo documents external API access as a Custom-plan feature; it is
   unavailable on One App Free and Standard plans.

2. In Studio, create the admin-only `x_openbeatz_ai_request` model. On the current `openbeatz.odoo.com` database, Studio generated these verified technical names: `x_studio_capability`, `x_studio_mailing`, `x_studio_status`, `x_studio_approval_status`, `x_studio_proposal`, `x_studio_evidence`, `x_studio_suggested_actions`, `x_studio_provider`, and `x_studio_correlation_id`. Copy the actual names from **Technisch → Datenbankstruktur → Felder** into `OPENBEATZ_AI_ODOO_POLICY_JSON`; labels are not API names. Use selection values `queued`/`proposed` for processing status and `pending`/`approved`/`rejected` for approval status. `x_studio_suggested_actions` is a JSON text field shown for review only. Do not add token, prompt, recipient, or attachment fields. The accidental `x_studio_many2one_1` relation and duplicate form components were removed from the current live model; keep them absent before enabling a webhook.

   For the live `mailing.mailing` model, use only the verified scalar context fields `state`, `mailing_type`, `total`, `sent`, `delivered`, `opened`, `clicked`, and `bounced`. The model has no `name` field; its `subject` is message content and must not be passed to the external agent. The environment example uses this exact aggregate-only allowlist.

3. Configure the control-plane policy with exactly the aggregate `mailing.mailing` fields approved by Marketing. Do not include contact, recipient, attachment, message-body, arbitrary relational fields, or identity references such as `*_id`, `*_ids`, and `*_uid`. Every value sent to the agent must be a scalar campaign metadata or aggregate value; nested Odoo values fail closed.
4. Create an outgoing Studio automation only for a request moving to `queued`. It sends `{ eventId, model: "x_openbeatz_ai_request", recordId, version }` to a unique HTTPS control-plane webhook URL. Treat that URL as a secret and rotate it from the external secret manager when needed.
5. The control plane reads the request and campaign through the selected fixed-purpose transport,
   stores an evidential proposal, and sets processing status to `proposed` and approval status to
   `pending`. Users approve or reject any subsequent business change manually in Odoo; this package
   intentionally has no automatic business-action endpoint.

`ir.config_parameter` may hold only a non-secret enable flag such as `openbeatz.ai.enabled`. It is not an environment-variable mechanism or a secret manager.

## Staging acceptance

- Test each Studio webhook against a duplicated database, then verify replay returns `duplicate` without another agent or Odoo write.
- Verify a mapped admin with a valid OAuth provider gets a proposal containing only the approved aggregate fields; a user without a mapping or connection gets no proposal.
- Verify provider timeout/failure chooses a later healthy, scoped connection and records the fallback without credentials, prompts, or model answers in audit metadata.
- Verify the bot cannot read unlisted fields or write anything beyond the proposal/status fields. Rotate the bot key and provider connection once before production rollout.
- Verify a successful request writes `proposed` plus `pending`, while the external agent's suggested actions remain text for a human reviewer and never invoke an Odoo endpoint.

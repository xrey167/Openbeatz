# OpenBeatz integrations

TypeScript monorepo for independently versioned OpenBeatz integration packages.

## Package conventions

External API client packages use the same boundary-oriented layout:

```text
src/api/        Fachlich gruppierte Endpoint-Klassen; keine Odoo-Mappings
src/models/     Validierte Quellmodelle und öffentliche TypeScript-Typen
src/transport/  Authentifizierung, Timeouts, Fehler und Retries
src/index.ts    Ausschließlich stabile öffentliche Exporte
```

Cross-system transformations are deliberately not client responsibilities.
`@openbeatz/get-to-odoo` and `@openbeatz/ticketpay-to-odoo` own their respective workflows in `src/workflows/`. `integration-core` is the documented exception: it supplies shared contracts rather than an external endpoint API.

## Packages

| Package                        | Responsibility                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `@openbeatz/integration-core`  | Contracts for pagination, validation, errors, audit events and external-ID mappings. |
| `@openbeatz/ticketpay-client`  | Typed TicketPAY API boundary.                                                        |
| `@openbeatz/get-client`        | Typed GET API boundary.                                                              |
| `@openbeatz/odoo-client`       | Typed Odoo API boundary.                                                             |
| `@openbeatz/odoo-mcp`          | Native Odoo MCP client and policy-controlled MCP tool server adapter.                |
| `@openbeatz/sso-client`        | Typed SSO API boundary.                                                              |
| `@openbeatz/ticketpay-to-odoo` | TicketPAY-to-Odoo synchronisation orchestration.                                     |
| `@openbeatz/get-to-odoo`       | GET-to-Odoo synchronisation orchestration.                                           |
| `@openbeatz/asana-client`      | Typed, read-only Asana source boundary for workspace migration.                      |
| `@openbeatz/dropbox-client`    | Typed, read-only Dropbox source boundary for workspace migration.                    |
| `@openbeatz/asana-to-odoo`     | Audited, idempotent Asana project and task migration workflow.                       |
| `@openbeatz/dropbox-to-odoo`   | Audited, idempotent Dropbox folder and document migration workflow.                  |

## Commands

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Create a release note with `pnpm changeset`; version packages with `pnpm version-packages`.

## Local Odoo demo check

The repository can verify an Odoo 19 JSON-2 API key from the local shell without
persisting it in a file. The check performs one bounded, read-only
`res.partner/search_read` call, prints no Odoo records, and never prints the
API key or request headers.

```powershell
$env:ODOO_URL = "https://your-demo.odoo.com"
$env:ODOO_DATABASE = "your-demo-database"
$env:ODOO_API_KEY_RPC = "paste-a-new-demo-key-here"
pnpm smoke:odoo-demo
```

Use a dedicated least-privilege demo user and a fresh API key. Do not add the
key to `.env`, commit it, or paste it into tickets or chat. The key must permit
the `rpc` scope and read access to `res.partner`; the exact access rights still
apply. A failed `401` or `403` usually means the key, database routing, scope,
or Odoo access rights need adjustment.

When a specific Odoo deployment has an installed and verified native `/mcp`
endpoint, prefer the direct local client path over running a second bridge. The
native check initializes MCP and lists tools, but reports only the tool count:

```powershell
$env:ODOO_URL = "https://openbeatz.odoo.com"
$env:ODOO_API_KEY_MCP = "paste-a-new-demo-mcp-key-here"
# Set this only when your Odoo deployment needs explicit database routing.
$env:ODOO_DATABASE = "openbeatz"
pnpm smoke:odoo-native-mcp
```

Odoo Online cannot host arbitrary custom modules, and an Odoo version alone
does not establish that an `/mcp` endpoint is available. For Odoo Online/SaaS,
use the JSON-2 smoke check or the local bridge unless the provider and the
specific instance confirm that a native MCP module is installed and supported.
The bridge remains useful when OpenBeatz must apply its separate policy,
service-to-service OIDC, or a single integration credential in front of Odoo.

To run the OpenBeatz HTTP MCP bridge on `localhost`, use the PowerShell helper.
It prompts for the Odoo URL, database, login, Odoo API key, and a temporary
local bearer token. Both secrets stay only in the helper process and are not
echoed, written to disk, or retained after the bridge stops:

```powershell
.\scripts\start-odoo-demo-bridge.ps1
```

The helper starts a read-only bridge at `http://127.0.0.1:3000/mcp` and binds it
to loopback only. The default policy exposes `res.partner` read/search tools;
pass an explicit minimal list when another test model is needed:

```powershell
.\scripts\start-odoo-demo-bridge.ps1 -AllowedModel res.partner,product.template
```

For non-interactive shells, set the same variables and start the cross-platform
launcher. OIDC is intentionally not required for this isolated developer path:

```powershell
$env:PORT = "3000"
$env:BIND_HOST = "127.0.0.1"
$env:ODOO_URL = "https://your-demo.odoo.com"
$env:ODOO_DATABASE = "your-demo-database"
$env:ODOO_LOGIN = "integration-demo@example.test"
$env:ODOO_CREDENTIAL = "a-new-demo-api-key"
$env:MCP_GATEWAY_BEARER_TOKEN = "a-new-local-token-with-at-least-32-characters"
$env:ODOO_MCP_POLICY_JSON = '{"models":["res.partner"],"allowCreate":false,"allowWrite":false,"allowDelete":false,"allowModelMethods":false}'
pnpm dev:odoo-demo-bridge
```

This starts only the bridge locally; it does not deploy anything and it does
not make the Odoo demo local. The disposable addon test stack under
`infra/odoo-test` additionally requires Docker Compose, which is not bundled
with this repository.

# OpenBeatz integrations

TypeScript monorepo for independently versioned OpenBeatz integration packages.

## Runtime

Use Node.js 24 (`.nvmrc`). `@openbeatz/analytics-admin-api` hashes passwords with
`crypto.argon2`, which exists from Node.js 24.7 onward; under Node.js 22 its host
tests fail with HTTP 500 because the hash function is missing. The host accepts an
optional `passwordHasher` (`PasswordHasherPort`) only as a test seam so tests that
do not exercise hashing avoid the slow argon2id cost; production omits it.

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

## Odoo OB26 data

The source-backed distinction between analytic positions, procurement products,
GET/TicketPAY ticket products, and the missing 2026 budget allocations is
documented in [the OB26 product catalog guide](docs/odoo-ob26-product-catalog.md).
It records the real item/supplier leads and the evidence still required before
creating product or budget import files.

For an immediate Odoo Online presentation, use the
[five-minute OB26 demo runbook](docs/odoo-ob26-demo-runbook.md) and the separate, clearly marked
fictitious budget and draft-document walkthrough in the
[OB26 budget operating guide](docs/odoo-ob26-budget-operation.md#live-presentation-fixture-25-september-2026).
It shows a live EUR 250 plan value and a draft purchase request and bill with
manually checked demo analytic assignments. The real `Hackschnitzel` product
proposes the real OB26 analytic accounts through its distribution rule; the
demo documents were deliberately redirected to isolated demo accounts. This
does **not** prove commitments or posted actuals, and it does not replace
approved 2026 amounts.

## Local Odoo demo check

The repository can verify an Odoo 19 JSON-2 API key from the local shell without
persisting it in a file. The check performs one bounded, read-only
`res.partner/search_read` call, prints no Odoo records, and never prints the
API key or request headers.

```powershell
$env:ODOO_URL = "https://openbeatz.odoo.com"
# Set ODOO_DATABASE only if this Odoo host requires explicit database routing.
# $env:ODOO_DATABASE = "your-demo-database"
$secureKey = Read-Host -Prompt "Odoo JSON-2 API key" -AsSecureString
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $env:ODOO_API_KEY_RPC = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
  pnpm smoke:odoo-demo
  if ($LASTEXITCODE -ne 0) { throw "The Odoo JSON-2 smoke check failed." }
  pnpm audit:odoo-ob26
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
  Remove-Item Env:ODOO_API_KEY_RPC -ErrorAction SilentlyContinue
}
```

For the live OpenBeatz Festival 2026 configuration, this runs the read-only
OB26 audit after the analytic plans, budgets, products, and distribution rules
are set up. It reports structural counts and incomplete prerequisites without
printing product/customer records or credentials. The audit prefers native
Odoo MCP when `ODOO_API_KEY_MCP` or the existing
`OpenBeatz_AI_Bot_API_KEY_MCP` is available, and falls back to JSON-2 when only
an RPC key is configured. It loads `.env` for this audit command; the separate
JSON-2 smoke check above uses the temporary environment variable. Odoo Online
normally routes a single database by host; provide `ODOO_DATABASE` only when
the deployment requires explicit routing.

The audit deliberately reports a draft budget, missing supplier terms, archived
product distribution rules, and missing source prerequisites as incomplete; it
never invents budget values or writes records to Odoo. It checks the 213
position-to-area budget mappings and whether project, cost area, and cost
position are mandatory on purchase orders and vendor bills. It excludes archived
placeholder products from the active catalog, but separately counts
distribution rules still pointing to archived variants. It also checks the
known merchandise-account mismatch on mixed-nature cost categories, including
payroll, fixed assets, and under-year costs. A cleared warning is not accounting
approval. The current live
catalog includes the SKU-free goods product `Hackschnitzel`, but it has no
confirmed supplier terms. Budget positions are not automatically products: only
orderable goods and services belong in the procurement catalog. A verified
GET/TicketPAY catalog is still needed before creating ticket products or
customer orders. The audit only counts supplier-role contacts and does not
retrieve or print their names. It exits with code `2` when the audit completed
but setup is incomplete, and code `1` for connection/configuration or response
errors. The MCP account needs read access to the analytic plans/accounts and
applicability rules, budget lines, products, suppliers, distribution models, and
model metadata used by this audit. See the
[OB26 budget operating workflow](docs/odoo-ob26-budget-operation.md) before
booking real documents.

Its GET readiness field follows the source-sync service's current contract:
`OPENBEATZ_GET_PROJECT_CATALOG_MODE=all` and a token are required. This mode
reads the complete GET project catalog before selecting current/upcoming
projects, not an OB26-only allowlist. The audit only checks configuration; it
does not authorize or start that account-wide retrieval.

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
$secureKey = Read-Host -Prompt "Odoo MCP API key" -AsSecureString
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $env:ODOO_API_KEY_MCP = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
  # Set ODOO_DATABASE only if this Odoo deployment needs explicit database routing.
  pnpm smoke:odoo-native-mcp
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
  Remove-Item Env:ODOO_API_KEY_MCP -ErrorAction SilentlyContinue
}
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

For non-interactive shells, resolve the same variables directly from your
secret manager and start the cross-platform launcher. Do not place their values
literally in terminal history or repository files. OIDC is intentionally not
required for this isolated developer path:

```powershell
$env:PORT = "3000"
$env:BIND_HOST = "127.0.0.1"
$env:ODOO_URL = "https://your-demo.odoo.com"
$env:ODOO_DATABASE = "your-demo-database"
$env:ODOO_LOGIN = "integration-demo@example.test"
$env:ODOO_CREDENTIAL = "<resolve-from-secret-manager>"
$env:MCP_GATEWAY_BEARER_TOKEN = "<resolve-from-secret-manager>"
$env:ODOO_MCP_POLICY_JSON = '{"models":["res.partner"],"allowCreate":false,"allowWrite":false,"allowDelete":false,"allowModelMethods":false}'
pnpm dev:odoo-demo-bridge
```

This starts only the bridge locally; it does not deploy anything and it does
not make the Odoo demo local. The disposable addon test stack under
`infra/odoo-test` additionally requires Docker Compose, which is not bundled
with this repository.

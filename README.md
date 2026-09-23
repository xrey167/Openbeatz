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

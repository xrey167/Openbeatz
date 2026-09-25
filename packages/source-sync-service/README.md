# OpenBeatz source sync service

Bounded, resumable GET and TicketPAY reads mapped through the existing Odoo marketing ingestion service. Events, source products, and explicitly paid TicketPAY orders are stored as read-only marketing source records, linked to their source event and (when a stable SSO identity exists) the matched Odoo contact. They are not promoted to native products, sale orders, invoices, or accounting entries; that promotion requires separate reviewed mapping rules. The service detects Odoo 15–18 and routes through the legacy JSON-RPC client, and selects JSON-2 for Odoo 19. This transport support does **not** yet make the addons compatible across those releases: their manifests currently target 19.0, so source-sync preflight currently rejects Odoo 15–18 and permits addon-contract checks only on Odoo 19. End-to-end support remains subject to verification in the target deployment.

## Hosting compatibility

This package is not deployable against the current `openbeatz.odoo.com` Odoo Online database: its required `openbeatz.marketing.ingestion` and `openbeatz.marketing.sync.checkpoint` models are provided by a custom addon, and Odoo Online does not support installing custom addons. The live database was checked on 2026-09-25; the checkpoint model is absent. Use Odoo.sh or a self-hosted Odoo deployment for this adapter, or implement a separate Odoo Online path using only supported Studio/native models. Do not run the sync service against Odoo Online as configured below.

## Configure

Copy `.env.example` into the runtime's secret-injection mechanism. Do not commit the resulting file or put credentials in source control or chat. Configure Odoo and at least one provider. TicketPAY requires an explicit event allowlist. GET reads the complete project catalog when configured, then sends only projects that have not yet ended to Odoo (including upcoming events).

- GET catalog retrieval is intentionally account-wide. Set `OPENBEATZ_GET_PROJECT_CATALOG_MODE=all` together with `OPENBEATZ_GET_BEARER_TOKEN`; the service refuses GET credentials without this explicit mode. `doctor` makes a bounded one-page access probe; each sync run scans all pages and resumes from its Odoo checkpoint. Projects must have valid ordered `beginDate`/`endDate`, and are forwarded only when `endDate` is today or later.
- TicketPAY uses `TICKETPAY_EVENT_IDS_JSON` with event IDs. Each event is processed in order as events, products, and orders; child records must match the selected event.
- Legacy Odoo 15–18 JSON-RPC additionally requires `OPENBEATZ_ODOO_DATABASE` and `OPENBEATZ_ODOO_LOGIN`; Odoo 19 JSON-2 uses the API key and optional database header. Unknown Odoo versions fail closed.

The published GET API has no project-by-ID master lookup, so full-catalog retrieval is how this service discovers project IDs and date windows. The full catalog is read from GET; only current/upcoming projects are passed to the Odoo mapper. Unset `OPENBEATZ_GET_BEARER_TOKEN` to run the service in TicketPAY-only mode.

The service does not read TicketPAY transactions, tickets, check-ins, campaigns, or financial revenue. Listed product prices are handled only according to the existing mapping workflow. Token persistence and provider writes are out of scope; both provider clients are read-only.

## Run

```powershell
pnpm --filter @openbeatz/source-sync-service build
pnpm --filter @openbeatz/source-sync-service run doctor
pnpm --filter @openbeatz/source-sync-service run sync:once
pnpm --filter @openbeatz/source-sync-service run daemon
```

`doctor` makes bounded read-only provider probes and checks Odoo checkpoint access without creating a checkpoint. Before either provider probes or a sync pass, the service verifies the installed marketing addon's source-sync contract version (`1`) and integrator access to the checkpoint model; an incompatible or missing custom addon therefore stops the run before provider data is fetched. `sync:once` performs one page-bounded pass per configured scope. `daemon` repeats bounded passes at `OPENBEATZ_SOURCE_SYNC_POLL_INTERVAL_MS`, defaulting to five minutes. SIGINT/SIGTERM stops the loop and aborts active provider reads; any already-started Odoo request is allowed to finish or hit its 15-second timeout.

## Linux systemd

`infra/systemd/openbeatz-source-sync.service` is the reference unit. Install the built package under `/opt/openbeatz/source-sync-service`, create a dedicated `openbeatz-source-sync` system user/group, and make the package directory root-owned and read-only to that account. Provision `/etc/openbeatz/source-sync.env` from the deployment secret manager with owner `root:root` and mode `0600`; do not copy filled secrets into the repository. Install the unit as `/etc/systemd/system/openbeatz-source-sync.service`, then run `systemctl daemon-reload`, `systemctl enable --now openbeatz-source-sync`, and check `systemctl status openbeatz-source-sync` plus `journalctl -u openbeatz-source-sync`. The unit uses `SIGTERM` and a 30-second stop window for graceful shutdown.

For Windows, the CLI remains usable as a foreground process. Task Scheduler can launch recurring bounded runs, but it is not equivalent to a continuously running service; use a managed Windows service wrapper if a daemon lifecycle is required. Inject credentials through the host's approved secret mechanism and grant the service identity read-only access to the installation.

## Safety and state

GET projects and TicketPAY event/product/order pages are bounded by `OPENBEATZ_SOURCE_SYNC_PAGE_SIZE` and `OPENBEATZ_SOURCE_SYNC_MAX_PAGES`. Odoo stores durable cursors and distributed leases in its marketing checkpoint model. A page cursor advances only after every eligible row in that page maps successfully. A partial page remains resumable; repeated rows rely on stable provider identity and the Odoo ingestion idempotency/version contract.

The Odoo API key must belong to a least-privilege integration user with access to the marketing ingestion and checkpoint models. JSON logs intentionally omit credentials, provider payloads, customer details, and raw source record IDs; correlation IDs use short hashes. On a compatible Odoo.sh or self-hosted target, run `doctor`, then a reviewed single pass with the narrowest possible allowlists. JSON-2 API access alone does not make this addon-dependent service compatible with Odoo Online.

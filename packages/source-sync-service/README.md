# OpenBeatz source sync service

Bounded, resumable GET and TicketPAY reads mapped through the existing Odoo marketing ingestion service. Events, source products, and explicitly paid TicketPAY orders are stored as read-only marketing source records, linked to their source event and (when a stable SSO identity exists) the matched Odoo contact. They are not promoted to native products, sale orders, invoices, or accounting entries; that promotion requires separate reviewed mapping rules. The service is designed for Odoo 19 JSON-2 and requires the `openbeatz_marketing_core` addon plus an integration user in its marketing-integrator group.

## Hosting compatibility

This package is not deployable against the current `openbeatz.odoo.com` Odoo Online database: its required `openbeatz.marketing.ingestion` and `openbeatz.marketing.sync.checkpoint` models are provided by a custom addon, and Odoo Online does not support installing custom addons. The live database was checked on 2026-09-25; the checkpoint model is absent. Use Odoo.sh or a self-hosted Odoo deployment for this adapter, or implement a separate Odoo Online path using only supported Studio/native models. Do not run the sync service against Odoo Online as configured below.

## Configure

Copy `.env.example` into the runtime's secret-injection mechanism. Do not commit the resulting file or put credentials in source control or chat. Configure Odoo and at least one provider. Every source requires an explicit allowlist:

- GET uses `OPENBEATZ_GET_PROJECT_IDS_JSON` with project UUIDs.
- TicketPAY uses `TICKETPAY_EVENT_IDS_JSON` with event IDs. Each event is processed in order as events, products, and orders; child records must match the selected event.

The service does not read TicketPAY transactions, tickets, check-ins, campaigns, or financial revenue. Listed product prices are handled only according to the existing mapping workflow. Token persistence and provider writes are out of scope; both provider clients are read-only.

## Run

```powershell
pnpm --filter @openbeatz/source-sync-service build
pnpm --filter @openbeatz/source-sync-service run doctor
pnpm --filter @openbeatz/source-sync-service run sync:once
pnpm --filter @openbeatz/source-sync-service run daemon
```

`doctor` makes bounded read-only provider probes and checks Odoo checkpoint access without creating a checkpoint. `sync:once` performs one page-bounded pass per configured scope. `daemon` repeats bounded passes at `OPENBEATZ_SOURCE_SYNC_POLL_INTERVAL_MS`, defaulting to five minutes. SIGINT/SIGTERM stops the loop and aborts active provider reads; any already-started Odoo request is allowed to finish or hit its 15-second timeout.

## Safety and state

GET projects and TicketPAY event/product/order pages are bounded by `OPENBEATZ_SOURCE_SYNC_PAGE_SIZE` and `OPENBEATZ_SOURCE_SYNC_MAX_PAGES`. Odoo stores durable cursors and distributed leases in its marketing checkpoint model. A page cursor advances only after every eligible row in that page maps successfully. A partial page remains resumable; repeated rows rely on stable provider identity and the Odoo ingestion idempotency/version contract.

The Odoo API key must belong to a least-privilege integration user with access to the marketing ingestion and checkpoint models. JSON logs intentionally omit credentials, provider payloads, customer details, and raw source record IDs; correlation IDs use short hashes. On a compatible Odoo.sh or self-hosted target, run `doctor`, then a reviewed single pass with the narrowest possible allowlists. JSON-2 API access alone does not make this addon-dependent service compatible with Odoo Online.

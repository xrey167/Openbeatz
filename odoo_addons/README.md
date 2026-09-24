# OpenBeatz Odoo Addons

Add this directory to Odoo's `addons_path`, update the Apps list and install in dependency order:

1. `openbeatz_marketing_core`
2. `openbeatz_event_marketing`
3. `openbeatz_marketing_campaigns`
4. `openbeatz_marketing_forms`
5. `openbeatz_marketing_workspace`
6. `openbeatz_ai_oauth` (optional OAuth AI and Campaign Studio assistance)

Assign the service account only the **OpenBeatz / Marketing Integrator** group and use an Odoo API key with the documented bearer-authenticated JSON-RPC endpoint. No public unauthenticated ingestion endpoint is provided.

## Production controls

Before approving a campaign, create exactly one active **Delivery Policy** for its channel and purpose. Missing policies are fail-closed: `disabled` blocks all delivery, `odoo_mailing` allows only an approved broadcast through a `res.partner` Odoo mailing, and `external_outbox` creates only OpenBeatz outbox work. Do not use `mailing.contact` or mailing lists for OpenBeatz campaigns.

Set `openbeatz_marketing_forms.tracking_hmac_secret` as a protected `ir.config_parameter` before issuing tracking URLs. The `openbeatz.marketing.tracking.token` service issues 30-day tokens by default (90-day maximum). Public forms ignore raw `utm_*` request values; only a valid, unexpired token linked to an approved campaign creates attribution.

When upgrading to `19.0.1.3.0`, the migration creates deterministic legacy consent-text versions, preserves available submission snapshots, disables incomplete forms, and records the outcome under **Form Migration Audit** and **Form Migration Review**. Legacy website-form consent without immutable text evidence is deliberately marked `legacy_unverified` and blocked for delivery. Existing campaign approvals and pending deliveries are invalidated and must be prepared and approved again.

The external sender has read-only ORM access to the outbox. It must claim a delivery through `POST /openbeatz/marketing/delivery/claim` and report the provider result through `POST /openbeatz/marketing/delivery/result`; both endpoints use the existing bearer authentication. A result must include the same `worker_id` and authenticated integrator that created the claim. Direct state updates are rejected.

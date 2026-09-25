# JUNE to Odoo parity register

**Scope:** OpenBeatz marketing replacement on Odoo 19 with custom addons on Odoo.sh or a self-hosted instance.

This register distinguishes an intentional architectural decision from a feature gap. Odoo is the canonical system for profiles, consent, communications, and the marketing projection of GET/TicketPAY data. It must not reproduce JUNE as a second generic customer database.

The live JUNE inventory remains authoritative for migration scope. The starter checklist in **OpenBeatz Marketing → JUNE Replacement Readiness** creates the ten evidence areas below as unresolved cutover blockers; it does not assert that any JUNE capability is active or already migrated.

## Decision matrix

| Capability | JUNE experience | Odoo 19 / current OpenBeatz state | Decision | Release gate |
| --- | --- | --- | --- | --- |
| Contact and organization master | Flexible Data Platform databases can be read/written through an API. | `res.partner` is the sole profile and organization master; External Identity, review queue, and merge audit exist in `openbeatz_marketing_core`. | Intentional Odoo core model plus custom identity layer. | P0: verify mappings with real exports. |
| Consent and suppression | Contact databases can hold consent-related data. | Append-only Consent Ledger, evidence status, unsubscribe, suppression and fail-closed delivery gate are implemented. | Custom core foundation. | P0: migrate only provable consents and test DOI/withdrawal. |
| Generic data databases | JUNE exposes freely modelled data databases and an interactive API. | Source facts are held as tightly scoped source records and marketing engagements, not a second arbitrary customer-data platform. | Deliberately not equivalent. Add a model only after a specific business data domain is approved. | Inventory decision for every active JUNE database. |
| Email campaigns, templates, audience | JUNE has campaign-oriented marketing workflows. | Odoo Email Marketing plus revisioned OpenBeatz campaign/audience approval and delivery policy. | Odoo standard plus OpenBeatz controls. | P1: rebuild and accept three representative campaigns. |
| Segmentation | JUNE lists and data attributes feed campaigns and automations. | Consent-aware segments and event-engagement facts exist; complete GET/TicketPAY fact coverage is still partial. | Odoo configuration plus integration. | P0 source reconciliation, then P1 segment acceptance. |
| A/B tests | JUNE campaign inventory must show whether experiments are used. | Odoo has campaign and mailing tools, but no OpenBeatz-specific A/B evidence layer has been accepted. | Configure Odoo when the Inventory proves active use; otherwise retire. | Inventory gate. |
| Standard web forms | JUNE forms write directly to the selected database. | Odoo Website Forms can create configured records; OpenBeatz adds consent snapshots, signed attribution, CSRF, and anti-abuse controls. | Odoo standard plus OpenBeatz controls. | P1: representative form acceptance. |
| Conditional multi-step forms | JUNE provides a visual drag-and-drop editor, live landing-page/WhatsApp preview, conditions, screens, prefill, hidden fields, multilingual messages, themes, and embed publishing. | Odoo standard forms are record-creation blocks/iframes; the current addon intentionally does not claim conditional multi-step or cross-channel parity. | P2 custom form engine only if active use is evidenced. | Form inventory, UX prototype, consent and abuse E2E tests. |
| Landing-page authoring | JUNE forms inherit sitemap styles and can be embedded or rendered in its editor. | Odoo Website provides page editing and basic forms, but not the same connected multi-channel form editor. | Odoo standard for simple landing pages; P2 only for proven form-editor needs. | Marketing acceptance on representative pages. |
| WhatsApp templates and inbox | JUNE can publish forms into WhatsApp flows from the same builder. | Odoo Enterprise WhatsApp supports WABA templates, variables, sending/receiving, and Discuss conversations. No OpenBeatz WABA, template, opt-in, or handover operation is configured yet. | Odoo standard for template messaging; P2 for interactive journeys/forms. | WABA, opt-in, template, inbox, and fallback operating acceptance. |
| Cross-channel journeys | JUNE offers a visual workflow builder over lists and data activity. | Odoo Studio can trigger timed rules, emails, SMS, webhooks, and template WhatsApp messages; the current implementation does not provide a shared visual journey/state-machine editor. | P2 custom journey orchestration only if the Inventory proves it is business-critical. | Journey state, consent, error and human-handover E2E tests. |
| Event communications | JUNE can automate from data/list activity. | Odoo Events supports scheduled communications around registrations and event timing. OpenBeatz engagement supports purchase, cancellation, check-in and event lifecycle facts, but source projections are incomplete. | Odoo standard plus integration. | P0 source semantics; P1 purchase/cancellation/check-in acceptance. |
| RFM and customer scoring | JUNE documents RFM analysis in its Automation module. | No versioned OpenBeatz RFM job exists. | P2 custom analytics, only after the source facts and business definition are accepted. | Reproducible score from test orders and explained boundaries. |
| Bounce and reply work | JUNE documents an IMAP inbox with replies and soft/hard bounces for its contact databases. | Delivery events, suppression, provider-webhook receipts and alerts exist in the model. ESP/SMTP, DNS authentication, reply routing, monitoring, and incident runbook are not production-confirmed. | P0 operational integration, not a UI-only feature. | Bounce/reply/timeout/retry/alert roundtrip. |
| Attribution and reporting | JUNE campaign and reporting assets must be inventoried. | OpenBeatz has signed campaign attribution and event facts, but complete revenue projection and marketing dashboards remain partial. | P1 reporting; do not infer revenue from product list prices or free-form statuses. | Click-to-ticket-purchase reconciliation with stated attribution limits. |

## Main usability gaps to validate before P2

1. **One form editor instead of several Odoo surfaces.** JUNE's form editor combines visual hierarchy, form logic, data-field binding, landing-page preview, and WhatsApp preview. Odoo's standard form blocks solve straightforward data collection but do not eliminate context switching for complex forms. The P2 decision is a dedicated OpenBeatz form editor or a consciously smaller supported form scope.

2. **Journey visibility.** Odoo rules are capable building blocks, but a marketing user may not get JUNE's single visual journey overview, wait steps, branch explanations, and per-contact state. A P2 journey state machine must show the current state, consent decision, next action, failure, and human handover in the profile.

3. **Data model flexibility versus control.** JUNE makes arbitrary databases approachable to marketers. OpenBeatz intentionally favours an explicit schema and auditable source projection. The Inventory must identify where that control creates a genuine operating burden before adding a generic-data UI.

4. **Delivery operations.** A polished campaign editor does not substitute for an operations view covering provider health, bounces, replies, suppression, rate limits, and incidents. The current data model is a base; the production delivery runbook and monitoring are P0 gates.

5. **Migration transparency.** Native Odoo has no JUNE replacement checklist. The OpenBeatz Inventory and Readiness dashboard fill this gap by keeping unknown scope, pending decisions, and cutover blockers visible to Marketing, Operations, and Data Steward roles.

## Evidence sources

- [JUNE Data Platform database controls and IMAP inbox](https://knowledge.juneapp.com/de/articles/13560475-funktionen-und-steuerung-einzelner-datenbanken)
- [JUNE Forms](https://knowledge.juneapp.com/de/articles/14046407-june-forms-profi-formulare-fur-landingpages-und-whatsapp-flows)
- [JUNE Automation collection](https://knowledge.juneapp.com/de/collections/18193614-automation)
- [Odoo 19 Website Forms](https://www.odoo.com/documentation/19.0/applications/websites/website/web_design/building_blocks/forms.html)
- [Odoo 19 Studio automated actions](https://www.odoo.com/documentation/19.0/applications/studio/automated_actions.html)
- [Odoo 19 Events](https://www.odoo.com/documentation/19.0/applications/marketing/events/create_events.html)
- [Odoo 19 WhatsApp](https://www.odoo.com/documentation/19.0/applications/productivity/whatsapp.html)

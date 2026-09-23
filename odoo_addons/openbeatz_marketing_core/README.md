# OpenBeatz Marketing Core

Install this addon before `openbeatz_event_marketing`. It owns canonical profile identity, consent evidence, ingestion audit trails and manual identity review.

The authenticated JSON-RPC endpoint is `/openbeatz/marketing/ingest` and accepts `{ "event": { ... } }` in its `params` object. Authenticate the integration user with an Odoo API key using `Authorization: bearer <key>`; that user requires the **OpenBeatz / Marketing Integrator** group. The request contract is deliberately versioned by `versionOrHash` and contains `source`, `entityType`, `externalId`, `occurredAt`, `correlationId`, `payloadReference` and `data`.

No raw payload is persisted by this addon. Store any source blob in the controlled integration service and send only its protected reference.

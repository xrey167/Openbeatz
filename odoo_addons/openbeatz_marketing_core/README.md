# OpenBeatz Marketing Core

Install this addon before `openbeatz_event_marketing`. It owns canonical profile identity, consent evidence, ingestion audit trails and manual identity review.

The authenticated JSON-RPC endpoint is `/openbeatz/marketing/ingest` and accepts `{ "event": { ... } }` in its `params` object. Authenticate the integration user with an Odoo API key using `Authorization: bearer <key>`; that user requires the **OpenBeatz / Marketing Integrator** group. The request contract is deliberately versioned by `versionOrHash` and contains `source`, `entityType`, `externalId`, `occurredAt`, `correlationId`, `payloadReference` and `data`.

No raw payload is persisted by this addon. Store any source blob in the controlled integration service and send only its protected reference.

## GET and TicketPAY source records

The integrator may project dated GET/TicketPAY event definitions, product definitions and explicitly paid TicketPAY orders into **Marketing → Source Records**. These read-only records preserve source IDs, event links, source product type/barcode/listed amount, and a stable Odoo contact link only when the source supplies its stable SSO contact identity. Unpaid orders are not ingested; source orders without an explicit paid flag are rejected. Source-listed product amounts remain clearly labeled source amounts and are never posted as product prices, revenue, invoices, sale orders or analytic-budget actuals. Native sales/accounting mapping needs an additional reviewed rule set and source line-item/payment data.

## Delivery-provider webhooks

The provider-neutral ingress endpoint is:

```text
POST /openbeatz/marketing/delivery/webhook/<provider-code>
```

A Marketing Manager creates an active **Delivery Provider** record. A system
administrator sets its secret outside the business record, as the system parameter
`openbeatz_marketing.delivery_webhook_secret.<provider-code>`. Missing secrets,
unknown/inactive providers, invalid signatures, old timestamps and rate-limit
violations fail closed.

An ESP-specific adapter must send UTF-8 JSON in this envelope; the adapter must
not send a trusted `source` or `entityType`, because Odoo fixes these to the
configured provider code and `delivery`:

```json
{
  "event": {
    "externalId": "esp-event-123",
    "occurredAt": "2026-09-24 12:00:00",
    "correlationId": "transport-correlation-123",
    "versionOrHash": "sha256:original-event",
    "payloadReference": "vault://esp/events/123",
    "data": {
      "channel": "email",
      "eventType": "hard_bounce",
      "partnerIdentity": {
        "source": "ticketpay",
        "entityType": "contact",
        "externalId": "customer-42"
      },
      "messageReference": "provider-message-id"
    }
  }
}
```

The adapter signs the raw request body with `HMAC-SHA256(secret,
"<unix-epoch-seconds>.<raw-body>")` and sends the headers
`X-OpenBeatz-Timestamp` and `X-OpenBeatz-Signature: sha256=<hex>`. Odoo stores
only the body hash, processing receipt and canonical Sync Run; provider payloads
remain in the protected external vault. A duplicate signed body is an idempotent
replay. Provider timeout bursts and rate-limit denials create visible Delivery
Alerts for Marketing Operations.

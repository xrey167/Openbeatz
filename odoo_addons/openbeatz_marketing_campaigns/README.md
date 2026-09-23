# OpenBeatz Marketing Campaigns

This P1 addon provides dynamic event segments, auditable campaign audience snapshots and a manager approval gate. It does not use `mailing.contact` as a profile store: each snapshot is a list of `res.partner` records evaluated against the canonical consent and suppression checks at preparation time.

Approved campaigns have a unique token-like campaign code and UTM triple. TicketPAY or GET purchase events can include `data.campaignCode`; an approved campaign then receives one idempotent last-touch attribution per purchase engagement. Link-click tracking and provider-specific dispatch stay at the transport boundary.

For campaigns in **Event Triggered** mode, every matching approved purchase, cancellation or check-in produces one consent-checked outbox record. The external delivery service is allowed to move only queued records to `dispatched` or `failed`; blocked records are never dispatchable.

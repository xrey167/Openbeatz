# OpenBeatz Event Marketing

This addon extends the core ingestion service with purchase, cancellation, check-in, event lifecycle and product engagements. Each event must include a `data.partnerIdentity` object whose external identity already resolves to `res.partner`; unresolved profiles are sent to the core review queue rather than guessed or created from ticket data.

`eventIdentity` and `productIdentity` are optional. When their mappings already exist, the addon links native `event.event` and `product.product` records while retaining the external identifiers for reconciliation.

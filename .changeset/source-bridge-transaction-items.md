---
"@openbeatz/get-client": minor
"@openbeatz/get-store": minor
"@openbeatz/openbeatz-store": minor
"@openbeatz/customer-journey": minor
---

Add the TicketPAY-to-GET ticket bridge and GET transaction positions.
The GET client validates the documented `TransactionModel` fields `finances`,
`tagSession`, `payment` and `ticketValidations`. The GET store mirrors positions
in `get.get_transaction_item` and keeps the chip session as an HMAC. The
OpenBeatz store adds `openbeatz_link.ob_source_bridge` (TicketPAY ticket → GET
ticket, HMAC keys only, one active partner, evidence for manual links) and lets
postings use masters proven across an active bridge. The customer journey shows
every position and can assign project transactions by `tagSession`.

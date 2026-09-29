---
"@openbeatz/customer-journey": minor
---

Add a read-only customer journey report. With the stored TicketPAY and GET keys
it loads orders, tickets, products and payments, matches every TicketPAY ticket
to a GET ticket (barcode, then TicketPAY-sourced `externalId`), follows the tag
assignment to the chip session and loads its cashless transactions. The result
lists each match decision with its reason and the source records, masked by
default, as text or JSON (`pnpm customer-journey report`).

---
"@openbeatz/ticketpay-store": patch
"@openbeatz/get-store": patch
"@openbeatz/source-store-loader": patch
"@openbeatz/ticketpay-to-analytics": patch
---

Make the source-store backfills work for a table owner without BYPASSRLS: TicketPAY
store 0007 and GET store 0008 lift FORCE ROW LEVEL SECURITY only for their backfills
and restore it. Chip numbers are scrubbed only in chip positions, so EAN and article
numbers in other position names survive; a clear product EAN is kept only for
SellProduct and TopupProduct (CHECK and verify check). Payment method codes are
checked as delivered (two to eight upper-case letters) in the loader, the store and
analytics. Overlong campaign values are dropped instead of losing the order. The
plain-text guard also knows company, contact and staff names, invoice numbers and
redeemed codes.

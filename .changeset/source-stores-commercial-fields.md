---
"@openbeatz/ticketpay-client": minor
"@openbeatz/get-client": minor
"@openbeatz/ticketpay-store": minor
"@openbeatz/get-store": minor
"@openbeatz/source-store-loader": minor
"@openbeatz/ticketpay-to-analytics": patch
---

Complete the source stores and remove plain text (audit B5, B6, B7, H1, H2, H16).
TicketPAY store migration 0007 adds payment method, redeemed-code and invoice HMACs,
campaign and language to orders, the ticket line (predecessor ticket), channel,
personalization, original price, ticket fee and VAT to tickets, the payment method
code to transactions (`payment_handle_type` is now `payment_method_label`), the fee
percentage flag, parent indexes and resolved cancellations; it drops clear invoice
numbers and fixes the campaign cents. GET store migration 0008 keeps validation
barcodes only as HMAC, hides chip numbers in position names, restricts ticket source
and type names, replaces the holder company name by a flag and adds transaction
payment fields and ticket credits. The loader writes mapping version 2, resolves
parent links per event and on abort, guards against plain text, and verifies
completeness, links and campaign plausibility per event. Analytics takes campaign
revenue and average cart as cents.

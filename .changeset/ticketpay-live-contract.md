---
"@openbeatz/ticketpay-client": minor
"@openbeatz/get-client": patch
"@openbeatz/ticketpay-to-analytics": patch
"@openbeatz/ticketpay-to-odoo": patch
"@openbeatz/source-sync-service": patch
"@openbeatz/customer-journey": patch
---

Align both source clients with the documented and live provider contracts.
TicketPAY: add `iterateAll()`, which reads complete exports in `created_iso`
windows because the API caps `total` at 10 000 and refuses deeper pages; flag
capped pages and refuse to silently truncate them; accept `mail`, `null`
`sso_user_id`, `null` fee orders, the localized shop title, `barcode_value`,
`source_item_id`, `payment_handle_translated`, `payout_done` and the campaign
`count_*` counters. GET: accept every `null` the OpenAPI contract allows and
free-form e-mail and gender values. Downstream mappers use the documented
field names, and the Odoo export sync fails instead of completing a capped
export.

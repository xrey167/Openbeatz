---
"@openbeatz/openbeatz-store": minor
"@openbeatz/identity-resolution": patch
---

Add the customer card (migration `0011_customer_card.sql`) per the customer
card specification: processing purposes, the attribute catalog, postal areas,
observation attributes and consent source signals in the identity schema, the
append-only attribute ledger (filled only from an identity resolution run
through `derive_customer_attribute_candidates`), the Odoo link, consent
projection, engagement entries, privacy requests and KPI snapshot tables, all
with forced row-level security. Customers get guarded privacy fields and a
neutral display name. `execute_privacy_request` and `build_access_report`
replace direct erase calls; `bootstrap-roles.sql` adds the profile writer,
consent projector, segment admin, marketing reader and privacy officer roles,
revokes ledger writes and the erase functions from the store writer and adds
the `v_customer_*` views. The identity resolution store test now erases through
a privacy request.

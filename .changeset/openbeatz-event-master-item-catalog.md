---
"@openbeatz/openbeatz-store": minor
"@openbeatz/identity-resolution": patch
---

Add the OpenBeatz event master and item catalog. Migration `0007_event_master`
extends `ob_event` with festival, edition year and code, event kind, venue,
time zone and presale window and adds festivals (50021), venues (50022),
event days (50023) and event references (50024) with a GiST exclusion per
external id and validity window; event links may be `rule_verified` with
`rule:` evidence. Migration `0008_item_catalog` extends `ob_item` (item code,
category, posting groups, unit, Odoo sync level, `review` status) and adds
variants, references, categories, attributes, mapping rules, the review list,
source category mappings, sales prices, package components, price phases,
allotments, units, issue types and the posting groups and matrices
(50031–50039, 50041–50046, 50055–50060) with forced RLS and tenant-safe keys.
Posting lines resolve items separately (`item_resolution`) and may prove fee
and GET system items through an active item reference. `seedReferenceCatalog`
writes the reference catalogs (units, groups, issue types, category tree,
attributes, VAT matrix). The identity-resolution store test applies all
migrations from the journal.

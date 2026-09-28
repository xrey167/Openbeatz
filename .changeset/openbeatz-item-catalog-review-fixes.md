---
"@openbeatz/openbeatz-store": patch
---

Harden the item catalog migration after review. `0008_item_catalog` now
parks items that exist before the migration in the technical leaf `TEC-UNK`
(blocked posting groups, unit mapped from the old `base_unit`, variant
`STANDARD`, status `review`) instead of failing on the new mandatory columns.
Posting lines on the reference path state the source key they were resolved
from (`item_reference_key_no`, `item_reference_key_qualifier`), and the
reference must carry exactly that key. Item source links require a reference
type that fits the linked resource; TicketPAY fees and vouchers are never
source verified. `resolve_general_posting_setup` ignores unreleased rows,
price phases re-derive their days before the festival when event days or the
time zone change, and GET ticket-type keys are stored as masked names without
chip ids or e-mail addresses.

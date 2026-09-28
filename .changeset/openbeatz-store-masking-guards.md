---
"@openbeatz/openbeatz-store": patch
---

Mask the remaining free-text columns of the item catalog: name snapshots on
item references and review qualifiers reject e-mail addresses and chip ids, and
review observed metrics are limited to a fixed list of numeric keys (DB check
and Zod contract). Migration 0008 also keeps its ledger backfill working under
forced row level security and serializes package share allocations.

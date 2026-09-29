---
"@openbeatz/identity-resolution": minor
"@openbeatz/openbeatz-store": minor
---

Add SSO-less customer matching. The new `@openbeatz/identity-resolution`
package normalizes TicketPAY and GET person data (names, e-mail, birth date,
phone, address), builds domain-separated HMAC keys with its own identity
secret, applies the exact multi-attribute rules R0–R12 with key statistics,
clusters with union-find under the guards G1–G9, keeps a review queue, attaches
SSO accounts and maps clusters to customers (create, keep, merge, split). Its
CLI reads TicketPAY orders and tickets and GET tickets and tag assignments,
persists into the OpenBeatz Store and prints aggregates only.

The OpenBeatz Store migration `0006_identity_resolution.sql` adds the
restricted `openbeatz_identity` schema (observations, keys, key stats, the
append-only decision log, cannot-links, clusters, members, merge log),
`ob_customer_identity`, merged customers, `rule_verified` customer links and
postings, the `sso:users` source resource and the identity reader views.

G5 counts admission tickets only (item kind, product lists or product name)
and compares them per canonical event. Full rebuilds supersede observations
the input no longer yields (`--partial` keeps them), manual and rejected links
survive rule runs, and GDPR erasure (`erase_customer`, `erase_observation`)
deletes identity keys and is respected by later runs.

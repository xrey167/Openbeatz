---
"@openbeatz/openbeatz-projector": minor
"@openbeatz/openbeatz-store": minor
---

Add `@openbeatz/openbeatz-projector` (stage 3 of the source resolution audit):
a fenced, idempotent CLI that projects the TicketPAY and GET stores into the
OpenBeatz Store — source records with observations and relations (order,
item, event, ticket, transaction, tag_session), ticket bridges over barcode
and external id with event and contradiction checks, the event master
(festival, editions OB22–OB27, test event, event days, references, event
links) and the item catalog (reference catalogs, the checked OB26 articles
with references, links, prices and price phases, system articles, draft
`auto_link` rules and the review list). Migration `0009_multi_hop_links` adds
the relation kind `tag_session`, the chip session table (50111), a
whitelisted multi-hop `has_master_link` (at most 4 hops, bridge as a hop,
tiers including `rule_verified`) and the event consistency of bridged tickets.

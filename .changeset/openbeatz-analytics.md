---
"@openbeatz/openbeatz-analytics": minor
---

Add the analytics job `openbeatz_analytics`, the single computation site after
migrations 0010 and 0011. It reads the canonical OpenBeatz Store tables, the
TicketPAY store and the identity resolution result and computes the sales
order and ticket line facts (tickets sold in total, by category and additional
articles by article per edition), the customer event statistics and KPI
snapshots (lifetime value, RFM, lifecycle stage), cohorts, life story
timelines and the segments of the JUNE segmentations with the minimum cell
size applied. Facts, statistics and snapshots are written under a calc run and
published only through `publish_calc_run` after the quality gates passed; an
identical result is recorded as an `unchanged` run. A CLI (`--env-file`,
`--dry-run`) and a DB-backed test with synthetic data are included.

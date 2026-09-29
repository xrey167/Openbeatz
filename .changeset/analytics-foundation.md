---
"@openbeatz/openbeatz-store": minor
---

Add the analytics foundation (migration `0010_analytics_foundation.sql`). It
introduces KPI calc versions with RFM maps and KPI definitions, quality checks
with append-only results, source control totals, edition data coverage, the calc
run ledger with per-scope fencing and partitions, the nine analytics fact tables
(objects 50076 to 50084) with per-statement run guards, the dimensions and
metric tables, and the gated `publish_calc_run` and `purge_calc_run` functions.
Published facts are read through `v_fact_*` views (default version) and
`v_fact_*_by_version` views. `bootstrap-roles.sql` adds the analytics job,
analytics reader and report reader roles. New zod contracts cover calc
versions, runs, partitions and quality results.

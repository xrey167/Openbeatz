# OpenBeatz Analytics

`@openbeatz/openbeatz-analytics` is the single computation site of the
OpenBeatz analytics ("openbeatz_analytics", customer card and analytics
lifecycle specification). It reads the canonical OpenBeatz Store tables, the
TicketPAY store and the identity resolution result and writes only ids, codes,
counts and amounts, no personal data.

## What it computes

- **Facts** per edition: `ob_fact_sales_order` and `ob_fact_ticket_line`
  (sale kind, sold flag, category, additional articles by article).
  Tickets sold in total, by category and additional articles by article are
  reported per edition in the run result.
- **Customer objects**: `ob_customer_event_stat` per customer and edition and
  `ob_customer_kpi_snapshot` (lifetime value and CLV band, RFM scores and
  segment, lifecycle stage, participation).
- **Cohorts**, **life story timelines** and **segments** (parity with the JUNE
  segmentations, spec 6.2). They are part of the run result; the store has no
  tables for them yet.

Rules follow the KPI calculation version (default `KPI-2026.1`), which must be
approved in `ob_kpi_calc_version`.

## Gated publication

1. Everything is computed and checked in memory. The catalogue checks
   `Q-01`, `Q-02`, `Q-03`, `Q-09`, `Q-12`, `Q-13`, `Q-16`, `Q-20`, `Q-21`, `Q-22`,
   `Q-25` and `Q-27` are evaluated; every other catalogue check is written as
   `not_measurable`.
2. A calc run (`job_code = publish`) is created and committed, because the
   fence is only visible after the insert. Facts, statistics, snapshots,
   partitions and quality results are then written under it.
3. `publish_calc_run` moves the current pointers only if all partitions passed
   and no blocking check failed; otherwise the run ends as `gates_failed` and
   the previous result stays current.
4. If every partition hash equals the published one, the run is recorded as
   `unchanged` without new rows. The customer partition hash includes the
   as-of dependent columns (lifecycle change, recency, retention), so a run on
   another day is republished; `as_of` of an unchanged result stays that of the
   last content change.
5. `Q-13` computes the partitions a second time and compares the hashes.
   `Q-20` requires a published identity run and no cluster that breaks a
   protection rule (G1, G5) in `v_openbeatz_identity_quality`.

## CLI

```
openbeatz-analytics --env-file .env [--calc-version KPI-2026.1] [--as-of 2026-03-01T00:00:00Z] [--retention-years 3] [--dry-run]
```

Exit code 0 on success, 2 when the gates failed, 1 on an error.

Environment: `TICKETPAY_STORE_DATABASE_URL`, `OPENBEATZ_STORE_DATABASE_URL`,
`OPENBEATZ_STORE_TENANT_KEY` (default `openbeatz`), optional
`OPENBEATZ_ANALYTICS_READ_ROLE` (`openbeatz_store_writer`, identity read),
`OPENBEATZ_ANALYTICS_TICKETPAY_ROLE` (`ticketpay_store_writer`, TicketPAY read),
`OPENBEATZ_ANALYTICS_FACT_ROLE` (`openbeatz_analytics_job`),
`OPENBEATZ_ANALYTICS_CUSTOMER_ROLE` (`openbeatz_profile_writer`),
`OPENBEATZ_ANALYTICS_CALC_VERSION` and `OPENBEATZ_ANALYTICS_RETENTION_YEARS`.
Without roles the connection user is used.

## Limits

- Facts from GET and attendance are not covered; attendance is not measurable.
- Segments that need contact, consent or attribute data are reported as not
  evaluated; `test_item` and `carryover_2020` attributes are not derived.
- `Q-16` is an approximation; `Q-20` does not check the identity coverage per
  edition.
- The retention default of 3 years is an assumption.
- The reads of the two stores are not one consistent snapshot.

## Test

`analytics.db.test.ts` runs against PostgreSQL 16 with fresh databases and
synthetic data. Set `OPENBEATZ_ANALYTICS_TEST_DATABASE_URL` to a connection that
may create databases; without it the suite is skipped.

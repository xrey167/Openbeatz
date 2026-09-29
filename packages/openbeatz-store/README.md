# OpenBeatz Store

`@openbeatz/openbeatz-store` is the independent canonical PostgreSQL 16
database for OpenBeatz. It brings together redacted, validated projections
from the separate GET Store and TicketPAY Store without sharing migrations,
foreign keys, database credentials, or checkpoint ownership with either one.

```text
GET Store                         TicketPAY Store
  current mirror + history          current mirror + history
          │                                  │
          └── strict projection adapters ───┘
                           │
                 ob_source_record
                 ob_source_observation
                 ob_source_relation
                           │
     verified source link / reviewed manual link
                           │
         ob_customer · ob_item · ob_event
                           │
                  ob_posting_line
                           │
      customer/item/event/finance analytics views
```

## Database layers

| PostgreSQL schema     | Responsibility                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `openbeatz`           | Canonical `ob_customer`, `ob_item`, and `ob_event` master data with the event master and item catalog. |
| `openbeatz_link`      | Stable pseudonymous source records, revision observations, and reviewed source links.                  |
| `openbeatz_ledger`    | One append-only, Navision-style movement ledger across both providers.                                 |
| `openbeatz_analytics` | Independently refreshable combined and source-specific daily metrics plus reader views.                |
| `openbeatz_sync`      | Import runs, capability gates, and source cursors for GET, TicketPAY, and combined calculation.        |

The model has no `get_*` or `ticketpay_*` foreign key. A source adapter copies
only a strict projection, including its source-record HMAC, source-revision
hash, source resource, timestamps, and mapping version. This makes the store
self-hostable and lets a source store be restored or upgraded independently.

## Master data and dependencies

`ob_customer`, `ob_item`, and `ob_event` each receive their own OpenBeatz
number. An external primary key never becomes a canonical master key.

| Canonical master | Source records eligible for `source_verified` link                                | Important rule                                                                                                                                                         |
| ---------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer         | `get:companies`, `sso:users`, SSO-carrying orders                                 | Other TicketPAY and GET person records get `rule_verified` links from the identity resolution, or a reviewed manual link with evidence.                                |
| Item             | `get:products`, `get:product_variants`, `ticketpay:products`, `get:position_keys` | GET positions reach their product via `get:transaction_items` → `get:products`; fees and GET system positions are proven by a 50032 item reference (migration `0008`). |
| Event            | `get:projects`, `ticketpay:events`                                                | A GET project and TicketPAY event may belong to one canonical event only via an explicit link.                                                                         |

Source links have `source_verified` and `manual_verified` methods;
customer links also `rule_verified` (migration `0006`), event and item links
since migrations `0007` and `0008` (evidence `rule:…`). Manual links require
an evidence reference. There is no fuzzy matching. For customers,
`rule_verified` means exact multi-attribute equality of HMAC keys with a stored
decision: the link must name an active
`openbeatz_identity.ob_identity_cluster_member` of the same customer
(`evidence_reference = identity-member:<uuid>`). For items it means a
deterministic source key matched by an approved rule (see below). It never
satisfies a `source_verified` posting. Active links are unique per source
record and tenant, so one live source record cannot silently point to two
canonical masters.

`ob_source_relation` is the explicit dependency layer inside a single provider:
for example, a TicketPAY ticket may have a source-verified relation to a
TicketPAY product, and a GET transaction to its GET project. It may never span
GET and TicketPAY directly; that is reserved for `ob_source_bridge` below.
A posting may use a canonical customer, item, or event only if its source
record has a direct active master link, an active source relation to a record
with that link, or an active ticket bridge to such a record. This is enforced
again by a database trigger, not merely by the importing code.

`ob_source_bridge` is the single, controlled exception to the no-cross-system
rule. It links a `ticketpay:tickets` record to the `get:tickets` record issued
for it, proven by the same `barcode_hmac` or `external_ticket_id_hmac` on both
sides (migration `0005_source_bridge.sql`):

- a trigger allows only that resource pair and keeps every active bridge of a
  ticket pointing at exactly one ticket of the other system;
- the key must be a SHA-256 HMAC, never a raw barcode or id;
- `manual_verified` bridges require an evidence reference, as all manual links do;
- the posting trigger accepts a customer, item or event proven on the bridged
  ticket (direct link or one source-internal relation), with the same method
  rules: a `source_verified` posting needs a `source_verified` bridge and link.

This gives the chain customer → TicketPAY ticket → GET ticket → tag assignment
→ transaction → transaction position (`get:transaction_items` → `get:products`)
without any fuzzy join.

## Identity resolution (migration 0006)

`@openbeatz/identity-resolution` fills a restricted schema
`openbeatz_identity` (see `docs/openbeatz-identity-resolution-spec.md`):

| No.   | Table                                           | Content                                            |
| ----- | ----------------------------------------------- | -------------------------------------------------- |
| 50011 | `openbeatz.ob_customer_identity`                | verified SSO identity per customer (HMAC only)     |
| 50018 | `openbeatz_identity.ob_identity_edge`           | match candidates and decisions, append-only        |
| 50019 | `openbeatz_identity.ob_customer_merge_log`      | merge, split, SSO attach/split, erase, append-only |
| 50061 | `openbeatz_identity.ob_identity_observation`    | one person mention per source record and role      |
| 50062 | `openbeatz_identity.ob_identity_key`            | domain-separated HMAC keys (never raw values)      |
| 50063 | `openbeatz_identity.ob_identity_key_stat`       | e-mail/phone key statistics per run                |
| 50064 | `openbeatz_identity.ob_identity_cannot_link`    | pairs that must never share a customer             |
| 50065 | `openbeatz_identity.ob_identity_cluster`        | cluster per generation, mapped to one customer     |
| 50066 | `openbeatz_identity.ob_identity_cluster_member` | members; the evidence of `rule_verified` links     |

`ob_customer` gains `status = 'merged'` with `merged_into_row_id`; postings
are never re-pointed and `v_openbeatz_customer_resolved` resolves the chain.
`sso:users` is a new source resource, `rule_verified` a new posting
resolution. Triggers keep observations role-consistent, the decision log
append-only (only supersession and one review decision may change) and the
merge log and cannot-links immutable. Readers get no grant on
`openbeatz_identity`; they read `v_openbeatz_identity_review_queue`,
`v_openbeatz_customer_identity`, `v_openbeatz_customer_journey`,
`v_openbeatz_identity_quality` and `v_openbeatz_customer_resolved`.
GDPR erasure uses `openbeatz_identity.erase_customer(uuid)` and
`openbeatz_identity.erase_observation(uuid)` (tenant-scoped `SECURITY DEFINER`).
Since migration 0011 the writer no longer holds `EXECUTE`; erasure runs through
`openbeatz.execute_privacy_request(uuid)` as `openbeatz_privacy_officer`:
observations become `erased` and their keys are deleted. Retiring a customer link (superseded, rejected) is always allowed;
only active claims are validated against their source resource.

## Customer card (migration 0011)

Adds the customer card per `docs/openbeatz-customer-card-spec.md`: the
attribute catalog (50006), processing purposes (50005), postal areas (50009),
the append-only attribute ledger (50012, filled only from an identity
resolution run through `openbeatz_identity.derive_customer_attribute_candidates`),
observation attributes (50067), consent source signals (50068), the Odoo link
(50069), consent projection (50013), engagement entries (50070), privacy
requests (50014) and the KPI snapshot and event statistic tables (50015,
50016, created minimally). `ob_customer` gains guarded privacy fields (status
`restricted` and `erased`, objections, blocked scope); triggers allow changes
only inside a privacy request. Display names of persons stay neutral
(`Kunde <number>`); no plain personal data is stored. The tables use forced
row-level security. `openbeatz.execute_privacy_request(uuid)` (erasure,
restriction, lifting, objections) and `openbeatz.build_access_report(bigint)`
run as `openbeatz_privacy_officer`. New roles: `openbeatz_profile_writer`,
`openbeatz_consent_projector`, `openbeatz_segment_admin`,
`openbeatz_marketing_reader`, `openbeatz_privacy_officer`. Views:
`v_customer_card` (marketing), `v_customer_card_restricted`,
`v_customer_attribute_current`, `_conflict`, `_contact_point`,
`_consent_current`, `_reachability_preview`, `_engagement_current`,
`v_customer_kpi_latest` and `v_customer_edition_timeline`. Not yet
implemented: segment tables, KPI history and explain views, cohort views, the
retention purge and the KPI fact tables 50100 to 50121.

## Event master (migration 0007)

`docs/openbeatz-customer-segment-event-item-plan.md` §3 and
`docs/openbeatz-article-structure-plan.md` §3.2 (audit gap H4, M18, N4):

| No.   | Table                               | Content                                                                                  |
| ----- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| 50020 | `openbeatz.ob_event` (extension)    | `event_kind`, `festival_code`, `edition_year`, `edition_code`, venue, time zone, presale |
| 50021 | `openbeatz.ob_festival`             | festival brand (e.g. `OPENBEATZ`) with default venue                                     |
| 50022 | `openbeatz.ob_venue`                | business address, coordinates for distance bands; maintained manually                    |
| 50023 | `openbeatz.ob_event_day`            | festival days `DO`/`FR`/`SA`/`SO` plus `ANREISE`/`ABREISE`, `day_no` from the first day  |
| 50024 | `openbeatz_link.ob_event_reference` | TicketPAY event/shop, GET project and Odoo IDs per event, role, validity and link method |

- A `festival_edition` needs festival, year and edition code; every other kind
  (`test`, `side_event`, `other`) has no festival. One edition per festival and
  year; `edition_code` is unique per tenant.
- Event days keep their ISO weekday and one anchor date per event.
- An external ID points to exactly one event per validity window (GiST
  exclusion with `btree_gist`); at most one primary reference per event, system
  and role; `test` references belong to test events only (and vice versa).
- `rule_verified` references and event source links need evidence starting
  with `rule:` (for example the GET ticket source-name suffix);
  `manual_verified` needs evidence. Event and project IDs are not personal data.

## Item catalog (migration 0008)

`docs/openbeatz-article-structure-plan.md` §3 to §5 (audit gap H5, H12, M11):
one item master across TicketPAY, GET, Odoo and all editions.

| No.          | Table                                                               | Content                                                                                               |
| ------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 50030        | `openbeatz.ob_item` (extension)                                     | `item_code` (`AR-…`, automatic `AR-G000123`), category, posting groups, unit, Odoo sync level, status |
| 50031        | `openbeatz.ob_item_variant`                                         | finance-neutral variants (area, day, size …); `STANDARD` for items without variant attributes         |
| 50032        | `openbeatz_link.ob_item_reference`                                  | source key → item/variant per edition with issue type and method                                      |
| 50033        | `openbeatz.ob_item_category`                                        | category tree by accounting nature (ERL, GEB, DUR, MIN, TEC)                                          |
| 50034, 50035 | `openbeatz.ob_item_attribute`, `ob_item_attribute_value`            | attributes with closed value lists                                                                    |
| 50036        | `openbeatz_link.ob_item_mapping_rule`                               | versioned mapping rules, four-eyes release                                                            |
| 50037        | `openbeatz_link.ob_item_mapping_review`                             | review list (number series AP), one open entry per source key and reason                              |
| 50038        | `openbeatz_link.ob_source_category_map`                             | TicketPAY article group id, GET accounting category, item type, fee type → category                   |
| 50039        | `openbeatz.ob_item_variant_attribute`                               | attribute values of a variant; combinations unique per item                                           |
| 50041        | `openbeatz.ob_item_sales_price`                                     | list prices per variant, edition, channel, issue type and price stage (never revenue)                 |
| 50042        | `openbeatz.ob_item_package_component`                               | package split (fixed amount, share, standalone price)                                                 |
| 50043        | `openbeatz.ob_price_phase`                                          | phase n of N, derived relative position and phase class (FRUEHBUCHER … TAGESKASSE)                    |
| 50044        | `openbeatz.ob_allotment`                                            | allotments per edition (planned manually)                                                             |
| 50045, 50046 | `openbeatz.ob_unit_of_measure`, `ob_issue_type`                     | units; issue types with default business and VAT business groups                                      |
| 50055–50058  | `openbeatz_ledger.ob_*_posting_group`                               | product, VAT product, business and VAT business posting groups                                        |
| 50059, 50060 | `openbeatz_ledger.ob_general_posting_setup`, `ob_vat_posting_setup` | posting matrix (released edition row before released default) and VAT matrix, released by accounting  |

Rules enforced by the database:

- Items hang on leaf categories; `admission` only under `ERL-EIN` (not
  `ERL-EIN-BER`, `ERL-EIN-AKK`), which keeps guard G5 of the identity
  resolution sound. Only packages are edition-bound.
- At commit, every item has at least one variant; `STANDARD` is the only
  variant of an item without variant attributes; attribute combinations are
  unique per item.
- `sale_allowed = true` or `status = 'active'` only with released posting
  groups and at least one released row of each matrix. New items start in
  `review`. Approved rows name approver and time.
- References are source keys only: GET product keys are UUIDs (a barcode from
  `product_ean` is rejected), TicketPAY ids are numbers, no e-mail address.
  One proposed or active reference per key, qualifier and edition.
  `rule_verified` only for deterministic keys (fee type with sign, voucher
  pool, donation, GET system key, item type), from an approved `auto_link`
  rule, with evidence exactly `rule:<rule_code>@<version>`. Name, group and
  ticket-type rules only propose (`rule_proposed`); confirmations are
  `manual_verified`. Approved rules are frozen.
- `ob_item_source_link` gains `rule_verified`, `item_variant_row_id` and
  `item_reference_row_id` (a link repeats item, variant and method of its
  active reference, the reference type must fit the resource of the linked
  record, and rule-verified links require it). TicketPAY fees and vouchers are
  linked rule or manually verified, never source verified.
- `ob_posting_line` gains `item_resolution` next to `relation_resolution`
  (customer and event) plus variant, unit, issue type, business group, group
  and category snapshots, price phase class, sales price, item reference,
  `applies_to_posting_line_row_id` and `value_reason_code`. A line with a known
  event and an unknown item is valid. The item is proven by a source link
  (direct, relation or bridge; a named variant must match) or by an active
  item reference whose method, reference type, edition and source record fit
  the fact and whose `reference_no`/`reference_qualifier` equal the source key
  the line states in `item_reference_key_no`/`item_reference_key_qualifier`
  (required exactly with a reference), so fee and GET system lines need no
  link per line. The projector sets that key from the fact; the store only
  holds HMACs of source records and cannot re-derive it.
- `resolve_general_posting_setup` uses released rows only: a draft edition row
  never replaces the released default.
- `days_before_festival_start` of a price phase is re-derived when the
  festival days or the time zone of its edition change.
- GET ticket types are stored as masked names (account and holder names are
  replaced by the projector). Ticket-type and manual reference keys, review
  keys and review labels must not contain e-mail addresses or chip ids; keys
  never appear in error messages.
- Items that exist before 0008 are parked per tenant in the technical leaf
  `TEC-UNK` with the groups `TECHNISCH`/`UST-OFFEN` (blocked, never
  released), a unit mapped from the old `base_unit` (fallback `STUECK`), the
  variant `STANDARD` and status `review`; stage 3 re-assigns them.

`seedReferenceCatalog(client, tenantKey)` (see `src/reference-data.ts`) writes
the reference catalogs without source relation for one tenant, idempotently:
units, posting groups (status `pruefung`), issue types, the category tree with
defaults and Odoo paths, attributes with the value lists named in the plan and
the VAT matrix. Items, variants, references, rules, events and prices come
from the source data (stage 3). Reader views: `v_openbeatz_item_catalog`,
`v_openbeatz_item_category_tree`, `v_openbeatz_item_variant`,
`v_openbeatz_item_sales_price`, `v_openbeatz_item_mapping_review`,
`v_openbeatz_posting_setup`, `v_openbeatz_event_reference`,
`v_openbeatz_event_day`; `v_openbeatz_event_overview`,
`v_openbeatz_item_activity` and `v_openbeatz_movement_day` are extended at the
end.

The SQL cases run against PostgreSQL 16 when
`OPENBEATZ_STORE_TEST_DATABASE_URL` points to an empty scratch database
(`src/catalog.db.test.ts`, synthetic data only). `src/legacy-items.db.test.ts`
uses the same connection to create and drop its own database and applies 0008
over synthetic items written under 0000–0007.

## Multi-hop links and chip sessions (migration 0009)

- Relation kind `tag_session`: a GET transaction relates to the primary tag
  assignment of its chip session (only `get:transactions` →
  `get:tag_assignments`).
- `openbeatz.ob_chip_session` (50111): one GET tag session per project with
  its primary assignment, GET ticket, bridged TicketPAY ticket and counts
  (session HMAC only; `v_openbeatz_chip_session` shows no key).
- `has_master_link` checks paths from the whitelist
  `openbeatz_link.master_link_path_steps()`: at most 4 active hops over
  relations of the listed kinds and the ticket bridge (either direction), the
  proving link may sit on any record of the path. Tiers
  (`link_path_tier_ok`): `source_verified` needs only source-verified hops and
  link, `manual_verified` at least one manual element and no rule link,
  `rule_verified` any verified link over source- or manually verified hops.
  Paths: ticket/fee/payment → order; GET position → transaction → project
  (event); GET position → transaction → chip session → GET ticket →
  TicketPAY ticket; GET transaction → … → TicketPAY order; tag assignment and
  GET ticket → TicketPAY ticket → order; plus the one-hop rule of the master
  kind.
- Bridged tickets must belong to the same canonical event: checked when a
  bridge, an event link or an event relation is written.

`src/multi-hop.db.test.ts` creates its own scratch database from
`OPENBEATZ_STORE_TEST_DATABASE_URL`. The records are written by
`@openbeatz/openbeatz-projector`.

## Analytics foundation (migration 0010)

Migration `0010_analytics_foundation.sql` implements the storage layer of
`docs/openbeatz-analytics-lifecycle-spec.md`: KPI calc versions with RFM maps
and KPI definitions, quality checks and append-only results, source control
totals, edition data coverage, the calc run ledger (`openbeatz_sync.ob_calc_run`
with per-scope fencing and `ob_calc_run_partition`), the nine fact tables
(objects 50076 to 50084), the dimensions `ob_dim_date` and `ob_dim_hour`, and
the metric and reconciliation tables. All tables carry `tenant_key` and forced
row level security.

- Runs are never deleted. The fence is assigned by a trigger and only the
  newest fence of a scope may publish.
- `publish_calc_run(run, fence)` is the only way to move partition pointers and
  set `published`/`superseded`. It requires every partition gate to be passed
  and no failed blocking quality-gate or privacy-gate result. Reconciliation
  checks do not block it.
- Facts are immutable. Inserts are checked per statement against a running run
  with the matching version and a current fence. `purge_calc_run(run)` is the
  only delete path (superseded, failed or gate-failed runs without pointers).
- Approved and retired calc versions and their children are frozen.
- Readers use the views `v_fact_<name>` (default version, published pointers
  only) and `v_fact_<name>_by_version`. `bootstrap-roles.sql` adds the roles
  `openbeatz_analytics_job`, `openbeatz_analytics_reader` and
  `openbeatz_report_reader` and removes the direct fact writes of
  `openbeatz_store_writer`.
- `seed_analytics_foundation(tenant)` seeds the draft version `KPI-2026.1`,
  the RFM maps, planned KPI definitions and planned quality checks. It is
  idempotent.
- Helpers: `ob_business_date` (business day cutoff 05:00), `ob_score_desc`,
  `ob_score_asc`, `ob_mask_count`, `ob_is_public_holiday_by`.

`src/analytics-foundation.db.test.ts` creates its own scratch database from
`OPENBEATZ_STORE_TEST_DATABASE_URL`, like the multi-hop suite.

## Movements, postings, and analytics

`openbeatz_ledger.ob_posting_line` is append-only and receives its `entry_no`
from PostgreSQL. Each line records its GET/TicketPAY resource, observation,
relationship resolution, optional canonical master links, quantity/ticket/
validation/credit deltas, source amount, and only a verified normalized cent
amount. First imports use `opening_balance`; they must not recreate past sales,
ticket transfers, or check-ins from a snapshot.

Available posting kinds cover GET project/company/product/ticket/transaction,
tag/validation/work-time movements and TicketPAY order, ticket, transfer,
check-in, sold article, donation, fee, and voucher movements. A source fact
can be posted before it has a customer, item, or event link. This preserves
auditability without creating false joins.

Financial fields use `source_observed`, `awaiting_reconciliation`,
`reconciled`, and `variance`. They are reporting values, not accounting
postings or a general-ledger integration. GET currency values remain
source-only unless a verified currency normalization is present; they are not
silently combined with TicketPAY cent values.

Reader roles query only controlled local SQL views:

- `v_openbeatz_customer_overview`
- `v_openbeatz_item_activity`
- `v_openbeatz_event_overview`
- `v_openbeatz_finance_report`
- `v_openbeatz_movement_day`
- `v_openbeatz_sync_health`

All physical tables use forced PostgreSQL RLS. The server must set
`SET LOCAL app.tenant_key = '<authorized tenant>'` inside each transaction.
With no tenant context, no data is visible. `bootstrap-roles.sql` installs the
independent writer and reader roles; a browser must never receive either role.

Run migrations on PostgreSQL 16 or newer:

```powershell
$env:OPENBEATZ_STORE_MIGRATIONS_DATABASE_URL = "postgresql://..."
pnpm --filter @openbeatz/openbeatz-store migrate
```

Then run `bootstrap-roles.sql` once with a PostgreSQL administrator.

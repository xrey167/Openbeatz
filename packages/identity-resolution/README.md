# Identity Resolution

`@openbeatz/identity-resolution` builds one customer per natural person across
TicketPAY and GET without SSO. It implements
[`docs/openbeatz-identity-resolution-spec.md`](../../docs/openbeatz-identity-resolution-spec.md)
and writes into the OpenBeatz Store (`@openbeatz/openbeatz-store`, migration
`0006_identity_resolution.sql`).

```text
TicketPAY orders ─ buyer ─┐
TicketPAY tickets ─ holder ┤   normalize (v1) → HMAC keys → key stats → rules R0–R12
GET tickets ─ get_holder ──┤   → guarded union-find (G1–G9) → review queue
GET tag assignments ─ chip ┤   → customer mapping (create / keep / merge / split)
SSO accounts ─ sso_account ┘   → ob_customer · ob_customer_source_link · merge log
```

## Principles

- **Structure is exact, identity is a separate decision.** Order → ticket →
  GET ticket → chip stays structural (`ob_source_relation`, `ob_source_bridge`).
  Identity only decides which _observations_ are the same person.
- **No fuzzy auto links.** Auto decisions use exact equality of composite HMAC
  keys (`person-email-name:v1`, `person-email-given-dob:v1`,
  `person-name-dob-mobile:v1`, R6 only after the precision audit). Phonetic,
  typo, swap and name+DOB signals only create review items.
- **No PII in the store.** Every key is `HMAC-SHA256(identity secret,
tenant ∥ domain ∥ parts)` with the normalizer version in the domain. The
  identity secret (`OPENBEATZ_IDENTITY_HMAC_SECRET`) must differ from the
  source-record secret. Normalized values live only in memory during a run.
- **Tiers.** `rule_verified` links need an active cluster member as evidence
  and never satisfy a `source_verified` posting. SSO (`source_verified`) and
  reviewer or claim decisions (`manual_verified`) always win.

## Modules

| Module            | Spec           | Content                                                                                                                          |
| ----------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `normalize.ts`    | §2             | text, German folding, names (titles, particles, placeholders, Kölner Phonetik), e-mail, birth date, phone, country, zip, address |
| `keys.ts`         | §2.10, §5.2    | identity domains, HMAC, key builder (auto, review, stat, guard keys)                                                             |
| `observations.ts` | §1, §2.9       | observations per role, inherited-holder guard, e-mail suppression, GET copy drift, chip context, per-event DOB sentinels         |
| `rules.ts`        | §3, §4.1       | key statistics (`shared`, `group`, `hot`), hash-join blocking, rule table R0–R12, R14 counting                                   |
| `cluster.ts`      | §4.2–4.3, §6.2 | seeds, phase 1 (R2, R7), phase 2 (R4 < R3 < R5 < R6), guards G1–G9, SSO login attach                                             |
| `mapping.ts`      | §5.7           | customer create / keep / merge (SSO holder, then lowest number) / split, merge log                                               |
| `engine.ts`       | §4.2           | full deterministic rebuild, carried review decisions, R11 after clustering, review-queue pruning, edge diff                      |
| `persist.ts`      | §5             | source records and revisions, observations, keys, key stats, edges, cannot-links, customers, clusters, links, SSO identities     |
| `review.ts`       | §4.3, §6       | review decisions (reject → cannot-link), SSO claim flow, calibration on SSO ground truth                                         |
| `metrics.ts`      | §7.3           | aggregates only                                                                                                                  |
| `cli.ts`          |                | reads TicketPAY and GET, runs, persists and prints the aggregates                                                                |

## Tables (OpenBeatz Store, migration 0006)

| No.   | Table                                           | Purpose                                             |
| ----- | ----------------------------------------------- | --------------------------------------------------- |
| 50011 | `openbeatz.ob_customer_identity`                | verified SSO identity per customer (HMAC only)      |
| 50018 | `openbeatz_identity.ob_identity_edge`           | match candidates and decisions (append-only)        |
| 50019 | `openbeatz_identity.ob_customer_merge_log`      | merge, split, SSO attach/split, erase (append-only) |
| 50061 | `openbeatz_identity.ob_identity_observation`    | one observation per source record and role          |
| 50062 | `openbeatz_identity.ob_identity_key`            | HMAC keys of an observation                         |
| 50063 | `openbeatz_identity.ob_identity_key_stat`       | e-mail/phone key statistics, rewritten per run      |
| 50064 | `openbeatz_identity.ob_identity_cannot_link`    | pairs that must never share a customer              |
| 50065 | `openbeatz_identity.ob_identity_cluster`        | clusters per generation with their customer         |
| 50066 | `openbeatz_identity.ob_identity_cluster_member` | cluster members; evidence of `rule_verified` links  |

Reader views: `v_openbeatz_identity_review_queue`, `v_openbeatz_customer_identity`,
`v_openbeatz_customer_journey`, `v_openbeatz_identity_quality`,
`v_openbeatz_customer_resolved` (merged customers resolve to their survivor,
so nothing is double-counted and postings are never re-pointed).

Customer links keep the loader's source-record HMAC
(`HMAC(store secret, tenant ∥ source:<system>:<resource> ∥ id)`), so a
customer's orders, tickets, GET tickets and chip sessions join
`ticketpay_history.tp_source_record` / `get_history.get_source_record` and the
mirror rows by `source_hmac` for lifetime analytics.

## Usage

```dotenv
OPENBEATZ_STORE_DATABASE_URL=postgresql://...
OPENBEATZ_STORE_TENANT_KEY=openbeatz
OPENBEATZ_STORE_HMAC_SECRET=<same secret as the source-store loader>
OPENBEATZ_IDENTITY_HMAC_SECRET=<a different secret, at least 32 characters>
TICKETPAY_API_KEY=...
TICKETPAY_EVENT_IDS_JSON=[118605]
TICKETPAY_EXPORT_FROM=2019-01-01T00:00:00Z
OPENBEATZ_GET_BEARER_TOKEN=...
OPENBEATZ_GET_PROJECT_IDS_JSON=["110b2730-762f-4858-9758-e7c267ae0189"]
# optional
OPENBEATZ_IDENTITY_PERSONALIZED_STATUSES_JSON=["closed","auto_closed"]
OPENBEATZ_IDENTITY_FESTIVAL_DOMAINS_JSON=["openbeatz.de"]
OPENBEATZ_IDENTITY_DISPOSABLE_DOMAINS_JSON=[]
OPENBEATZ_IDENTITY_HOTLINES_JSON=[]
OPENBEATZ_IDENTITY_R6_AUTO=false
# G5 (event concurrency) counts admission tickets only; see "Admission tickets" below
OPENBEATZ_IDENTITY_ADMISSION_PRODUCT_IDS_JSON=[]
OPENBEATZ_IDENTITY_NON_ADMISSION_PRODUCT_IDS_JSON=[]
```

```bash
pnpm --filter @openbeatz/identity-resolution build
node packages/identity-resolution/dist/cli.cjs --env-file .env --dry-run   # nothing written
node packages/identity-resolution/dist/cli.cjs --env-file .env
node packages/identity-resolution/dist/cli.cjs --env-file .env --partial   # narrower window, see below
```

Every run is a **full rebuild**: an active observation that the input no
longer yields (record gone, personalization removed, person data deleted in
the source) is superseded together with the customer link the matcher wrote
for it. Run with the full `TICKETPAY_EXPORT_FROM` window. `--partial` is for a
deliberately narrower input; it keeps such observations and only reports them.

Links the matcher did not write (manual links, other source-verified links,
`identity_role IS NULL`) are never touched by a run, and a link a human set to
`rejected` is never reactivated for the same customer and record.

The CLI prints aggregates only (§7.3): observations per role and event, fill
rates, quality flags, key statistics, pairs per rule and decision, R6 shadow
auto, guard hits, cluster-size histogram, conflicts (must be 0; exit code 2
otherwise), review-queue size and customers as a range. It never prints a
name, e-mail, phone number, birth date, source id or key HMAC. A run is one
transaction under an advisory lock and is idempotent: an unchanged input
creates no observation, edge, cluster, link or merge-log row.

The live OB26 data answers Q1: `personalize_status` is `closed` (49 296
tickets), `not_necessary` (2 344), `auto_closed` (1 546) or `open` (702).
`closed` and `auto_closed` carry holder data and are the default; for
`closed` tickets the holder differs from the buyer in about 40 % of cases.
The GET `dateOfBirth` format and the SSO fill rate (0 of 29 710 OB26 orders)
remain to be confirmed in the dry run (Q2, Q3).

### Admission tickets (G5)

G5 blocks two different admission tickets checked in or chipped at the same
event in one cluster. A camping, parking, locker or upgrade ticket is not an
admission. The product of a ticket (TicketPAY `source_item_id` / `product_id`
/ `article_id`, GET `ticketTypeId`) decides, in this order:

1. `OPENBEATZ_IDENTITY_ADMISSION_PRODUCT_IDS_JSON`: if set, only these products;
2. the `ob_item.item_kind` of the product's item link in the store
   (`ticketpay:products`, `admission` or not);
3. `OPENBEATZ_IDENTITY_NON_ADMISSION_PRODUCT_IDS_JSON`;
4. the product name (camping, parking, locker, upgrade, shuttle, voucher, …
   are not admissions; everything else is).

Admissions are compared per canonical event: a TicketPAY event and a GET
project linked to the same `ob_event` (manual event links) share one bucket,
so a box-office chip and an online ticket of the same festival are compared.
Unlinked events stay per source event.

### GDPR erasure

Erasure goes through two tenant-scoped `SECURITY DEFINER` functions. Since
migration 0011 neither the writer nor any other job role may call them
directly; the privacy officer runs an erasure request that calls them:

```sql
SET LOCAL ROLE openbeatz_privacy_officer;
SELECT set_config('app.tenant_key', 'openbeatz', true);
-- an ob_privacy_request row with request_kind 'erasure' for the customer exists
SELECT openbeatz.execute_privacy_request('<privacy request row id>');
```

The request erases the customer and all customers merged into it
(`openbeatz_identity.erase_customer`) and additionally deletes the card data
(attribute entries, engagement, KPI rows) and neutralizes the consent
projection. `openbeatz_identity.erase_observation` (a single source record and
role) is used internally the same way.

All revisions of the record and role become `erased`, their key rows (single
attribute HMACs are personal data) and matching key statistics are deleted,
cluster memberships and matcher links are superseded, SSO identities of the
customer are superseded, and `erase_customer` writes an `erase` merge-log
entry. The matcher reads the erased records on every run and never observes
them again, even when TicketPAY or GET still return them. Erase the data in
the source systems as well. Key rows of merely superseded revisions stay
(pseudonymous, needed for no decision); purge them after the retention period
with `erase_observation` if required.

## Tests

`pnpm test` runs the normalizer details and spec cases T1–T25 in memory. The
SQL cases (T21–T23, persistence round trip, RLS, grants, triggers) run when
`OPENBEATZ_IDENTITY_TEST_DATABASE_URL` points at an empty PostgreSQL 16
database; the test applies migrations 0000–0006 and `bootstrap-roles.sql`.

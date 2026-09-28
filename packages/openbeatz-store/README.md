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

| PostgreSQL schema     | Responsibility                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| `openbeatz`           | Canonical `ob_customer`, `ob_item`, and `ob_event` master data.                                 |
| `openbeatz_link`      | Stable pseudonymous source records, revision observations, and reviewed source links.           |
| `openbeatz_ledger`    | One append-only, Navision-style movement ledger across both providers.                          |
| `openbeatz_analytics` | Independently refreshable combined and source-specific daily metrics plus reader views.         |
| `openbeatz_sync`      | Import runs, capability gates, and source cursors for GET, TicketPAY, and combined calculation. |

The model has no `get_*` or `ticketpay_*` foreign key. A source adapter copies
only a strict projection, including its source-record HMAC, source-revision
hash, source resource, timestamps, and mapping version. This makes the store
self-hostable and lets a source store be restored or upgraded independently.

## Master data and dependencies

`ob_customer`, `ob_item`, and `ob_event` each receive their own OpenBeatz
number. An external primary key never becomes a canonical master key.

| Canonical master | Source records eligible for `source_verified` link           | Important rule                                                                                                                          |
| ---------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Customer         | `get:companies`, `sso:users`, SSO-carrying orders            | Other TicketPAY and GET person records get `rule_verified` links from the identity resolution, or a reviewed manual link with evidence. |
| Item             | `get:products`, `get:product_variants`, `ticketpay:products` | A GET transaction has no validated product-line relation, so an item/revenue link must not be inferred.                                 |
| Event            | `get:projects`, `ticketpay:events`                           | A GET project and TicketPAY event may belong to one canonical event only via an explicit link.                                          |

Source links have `source_verified` and `manual_verified` methods, and
customer links also `rule_verified` (migration `0006`). Manual links require
an evidence reference. There is no fuzzy matching; `rule_verified` means exact
multi-attribute equality of HMAC keys with a stored decision: the link must
name an active `openbeatz_identity.ob_identity_cluster_member` of the same
customer (`evidence_reference = identity-member:<uuid>`), and it never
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
`openbeatz_identity.erase_observation(uuid)` (tenant-scoped `SECURITY DEFINER`,
`EXECUTE` granted to the writer): observations become `erased` and their keys
are deleted. Retiring a customer link (superseded, rejected) is always allowed;
only active claims are validated against their source resource.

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

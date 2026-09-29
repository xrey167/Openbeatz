# GET Store

`@openbeatz/get-store` is an independently deployable PostgreSQL 16 data
model for GET. It has no foreign keys, migrations, or checkpoint ownership in
common with Odoo, TicketPAY, `@openbeatz/analytics-store`, or the legacy
source-sync service.

## Layers

| PostgreSQL schema | Responsibility                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `get`             | Current typed mirror of every contract-backed GET response and its normalized child collections. |
| `get_history`     | Provider identity plus immutable, allowlisted revision history.                                  |
| `get_ledger`      | Append-only Navision-style operational and financial-observation movements.                      |
| `get_analytics`   | Independently refreshable daily metrics and protected reader views.                              |
| `get_sync`        | Restricted project scope, run state, resource capability, and cursors.                           |

## Physical GET mirror

The `get` schema contains 26 physical current-mirror tables:

- Core: `get_project`, `get_site`, `get_area`, `get_company`, `get_unit`, and `get_field`
- Catalogue: `get_product_list`, `get_product`, `get_product_variant`, `get_accounting_category`, and `get_tax_rate`
- Transactions and access: `get_ticket`, `get_transaction`, `get_transaction_item`, `get_tag_assignment`, `get_tag_blacklist`, `get_tag_change`, `get_tag_change_item`, `get_ticket_change`, `get_ticket_change_item`, `get_ticket_change_apply`, `get_ticket_validation`, `get_tag_state`, and `get_tag_overview`
- Workforce: `get_work_time_stamp` and `get_work_time`

Every table has a technical UUID, tenant key, source record/revision relation,
provider source ID, source update timestamp, observation timestamp, and
mapping version. A direct relationship is an actual tenant-safe foreign key
only when it is carried by the validated GET contract or by the endpoint's
project-scoped request path. Missing parents remain unresolved; neither names,
e-mail addresses, dates, nor a product label may create a guessed join.

### Ticket and transaction fields without plain text (migration 0008)

Migration `0008_ticket_transaction_fields` (audit H1, B7, M10, M15):

- `get_transaction_item.ticket_barcode_hmac`: a `TicketValidation`
  position's `productEan` is the scanned ticket's barcode. It is stored only as
  HMAC in the shared `ticket-barcode` domain (equal to
  `get_ticket.barcode_hmac` and `ticketpay.tp_ticket.barcode_hmac`), and
  `product_ean` stays `NULL` for validations (CHECK
  `get_transaction_item_validation_without_ean`, index
  `get_transaction_item_tenant_ticket_barcode_idx`).
- A clear `product_ean` is kept only for `SellProduct` and `TopupProduct`,
  where it is the GTIN or PLU of a good and carries no personal data (audit
  H1, decision in section 5.3). Every other position type, including types
  GET adds later, stores no clear EAN (CHECK
  `get_transaction_item_product_ean_types`). `get_product` keeps `ean_hmac`.
- Chip numbers in the names of chip positions (`MoneyTransfer`,
  `TagRestoreToNewTagDest`, `TagRestoreToNewTagSrc`) are replaced by `[tag]`;
  CHECK `get_transaction_item_name_without_tag_number` covers these types only,
  so EAN or article numbers in other position names stay intact.
- `get_transaction.payment_name`, `payment_provider`, `payment_brand`,
  `payment_variant` from the transaction's `payment`.
- `get_ticket.source_name` is an integration name (`<Name>Api_<id>`) or
  `manual` (CHECK `get_ticket_source_name_valid`).
- `get_ticket.ticket_type_name` and the new `ticket_type_alias` are kept only
  for tickets with integration origin; hand-made tickets can carry company or
  person names in their type. Every ticket gets `ticket_type_name_hmac`
  (domain `ticket-type-name`).
- `holder_company_name` became `has_company_name` (boolean).
- `real_credits`, `gift_credits` of the ticket.

Backfills with existing data: staff names in `source_name` become `manual`,
type names of hand-made tickets are removed, the company flag is derived
before the column is dropped, clear barcodes of validations are removed and
chip numbers in names are replaced. HMACs (barcode of validations, type name)
cannot be computed in SQL and arrive with the re-import (mapping version 2).

**Upgrading a store with data.** Stop every loader process first, or bring it
to mapping version 2: an old loader writes columns that no longer exist or
values the new CHECKs reject, and those rows would be missing (counted as
`rejected`). Let a running load finish; a free lock is not enough. Apply the
migrations in one transaction (the migrator, or
`psql -v ON_ERROR_STOP=1 --single-transaction -f …`). The backfills lift
`FORCE ROW LEVEL SECURITY` on the tables they read or update (0007:
`get_tax_rate`; 0008: `get_ticket`, `get_transaction_item`) only inside that
transaction and restore it at the end, so they also work for a table owner
without `BYPASSRLS` (managed PostgreSQL). A migration sets no
`app.tenant_key`; without this a backfill would see 0 rows under forced RLS.
Each of these migrations sets `lock_timeout = '10s'` for its transaction, so it
fails instead of queueing behind a running loader. Then re-import with mapping
version 2.

A store that applied the old 0007 as such an owner copied no tax-rate links
before the project column was dropped. Migration 0009 repairs it forward-only:
a tenant with one project gets every link back exactly; for a tenant with
several projects the lost column cannot be recovered, 0009 raises a WARNING with
the number of unlinked rates, and the next load links them (the loader reads the
tax rates of every project on each load). On a healthy store 0009 changes
nothing.

### Tax rates across projects (migration 0007)

GET tax rates belong to the account: every project returns the same rate ids.
`get_tax_rate` therefore has no project column. `get_tax_rate_project` records
each project whose tax-rate endpoint returned a rate, with first and last
sighting. Before 0007 each load moved the rate to the last loaded project.

### Master data derived from movements (migration 0006)

Some GET keys see no units, sites, product lists or products: the OB26 key
returns empty lists for all of them. Every transaction still carries the GET
ids and names of its unit and site, and every position carries its product id,
variant id, product key, EAN, tax rate and accounting category. The loader
therefore rebuilds `get_unit`, `get_site`, `get_product` and
`get_product_variant` from the mirrored movements, using the provider's own
ids, so positions and transactions resolve their parents without any name
matching.

Each of these tables has a `derivation` column:

| Value                | Meaning                                                |
| -------------------- | ------------------------------------------------------ |
| `provider` (default) | read from the GET master-data endpoint                 |
| `transactions`       | unit or site rebuilt from `get_transaction`            |
| `transaction_items`  | product or variant rebuilt from `get_transaction_item` |

The latest observed name wins. A derived site has status `Unknown`. A derived
product's type follows its positions (`SellProduct` → `Debit`,
`TopupProduct` → `Credit`), and the EAN is stored only as `ean_hmac`. Derived
variants leave `enable_field_query`, `is_default` and the price empty because
positions do not carry them; the database requires those flags only for
provider rows. A derived row never overwrites a provider row.

`get_tag_state` and `get_tag_overview` are physical tables because their
response contracts exist, but their capability is disabled by default: GET
does not provide a safe account-wide directory for them. An importer may only
enable them when it has a documented, authorized tag/session selector. The
database additionally requires a non-empty
`get_sync.get_resource_capability.selector_policy_reference` before either
resource can be imported; raw tag selectors do not go into the store.

## Privacy and movements

The mirror deliberately excludes contact e-mail addresses, postal addresses,
names of ticket/tag holders, raw barcodes, raw tag/session numbers, request
payloads, error text, free-form tag data, invoice URLs, and arbitrary GET JSON.
Where a stable operational match is needed, it stores a domain-separated HMAC.
The source history keeps a revision hash and changed field names, never a raw
provider response.

`get_ledger.get_posting_line` is append-only and gets its `entry_no` from
PostgreSQL. It can represent opening balances, ticket observations and
cancellations, transactions, tag accreditation and revocation, access
validation/reversal, tag/ticket changes, and work-time movements. First
imports must use `opening_balance`; they must not manufacture historical issue,
payment, or tag-change dates from a snapshot.

Transaction positions come from the documented GET OpenAPI contract
(`TransactionModel.finances`, schema `FinanceModel`, published at
`https://api.get.systems/spec/projects/openapiv3.json`). Each position becomes
one `get_transaction_item` row with its item type, count, credit amounts, tax
rate and accounting category. Product, variant and accounting category are
joined only through their GET ids (`productId`, `productVariantId`,
`accountingCategoryId`); an unknown id leaves the relation empty instead of
matching by name. The chip session of a transaction is stored as
`get_transaction.tag_session_hmac`, the same domain-separated HMAC as
`get_tag_assignment.tag_session_hmac`, so cashless activity can be traced to a
scanned ticket without storing the raw tag number.

Financial fields are always observations, classified as `source_observed`,
`awaiting_reconciliation`, `reconciled`, or `variance`. They are not booking
entries for a general ledger. The manually evidenced reconciliation table is
`get_analytics.get_finance_reconciliation`.

## Scope, analytics, and access

GET collection must use a pre-restricted project allowlist. A broad GET project
list followed by in-process filtering is prohibited by the sync-scope contract
and database check. The sync writer must record the request policy in
`get_sync.get_sync_scope.restricted_fetch_verified`.

Reader roles receive only these local views:

- `v_get_project_overview`
- `v_get_finance_daily`
- `v_get_ticket_lifecycle_day`
- `v_get_workforce_day`
- `v_get_sync_health`

All physical tables have forced RLS. The application must set
`SET LOCAL app.tenant_key = '<authorized tenant>'` inside every transaction;
without it, no rows are visible. `bootstrap-roles.sql` creates independent
`get_store_writer` and `get_store_reader` roles; browser users never receive
database credentials.

Run migrations on PostgreSQL 16 or newer:

```powershell
$env:GET_STORE_MIGRATIONS_DATABASE_URL = "postgresql://..."
pnpm --filter @openbeatz/get-store migrate
```

Then execute `bootstrap-roles.sql` once with a PostgreSQL administrator.

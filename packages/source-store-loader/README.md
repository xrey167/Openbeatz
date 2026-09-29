# Source Store Loader

`@openbeatz/source-store-loader` fills the independent `@openbeatz/ticketpay-store`
and `@openbeatz/get-store` databases from the live APIs and then checks that
everything arrived.

## What it writes

Every provider record becomes three rows in one statement: the provider
identity (`*_source_record`, keyed by source id and an HMAC), an immutable
revision keyed by the projection hash (`*_source_revision`) and the current
mirror row. Re-importing unchanged data creates no new revision. Each run is
recorded in `*_sync_scope`, `*_sync_run` and `*_resource_capability`.

- **TicketPAY** (`ticketpay.*`): shops, events, products, campaigns, orders,
  tickets, transactions, fees, cancellations, vouchers and visitor snapshots.
  Exports are read with `iterateAll()` in `created_iso` windows, so the
  provider's 10 000-record cap does not truncate them.
- **GET** (`get.*`): the configured projects, accounting categories, tax rates,
  tickets, tag assignments, transactions and their positions
  (`get_transaction_item`).

Only allowlisted columns are stored. Names, e-mail, phone, postal and IP
addresses, birth dates, barcodes, tag numbers, receipt numbers, voucher codes,
PINs, IBANs and ticket links never reach the stores. Matching keys are
domain-separated HMACs; the barcode and external-ticket-id domains are shared
by both loaders, so the same barcode produces the same HMAC in both stores.

Redeemed codes (`promo-code`), invoice numbers (`bill-number`), ticket
barcodes of GET validations and type names of hand-made GET tickets
(`ticket-type-name`) are HMACs as well; chip numbers in the names of GET chip
positions (money transfers, chip swaps) become `[tag]`. A clear product EAN is
kept only for `SellProduct` and `TopupProduct` positions. Payment method codes
are taken as delivered (two to eight upper-case letters); anything else, such
as a payment reference, is dropped. Campaign values longer than 200
characters are dropped instead of losing the order.

**Plain-text guard.** Every projected row is compared with the personal and
secret values of its provider record (e-mail, names, street, barcodes,
receipt and chip numbers, company and contact names, staff names, invoice
numbers, redeemed codes). A column that still contains one of them is emptied
before it is written and counted per `table.column`; the verification then
fails. Values are never printed.

A record the database rejects (constraint, missing parent) is rolled back to a
savepoint and counted with the constraint name; the rest of the batch
continues and the run ends as `partial`. Records read before a provider error
or an abort are still written.

## Mapping version 2

Every row the loader writes carries `mapping_version = 2` (records, revisions,
mirror rows, scope and run). Version 2 adds the commercial TicketPAY fields
(payment method code, redeemed code, campaign, language, ticket line,
personalization, original price, ticket fee, VAT, fee percentage), the GET
payment fields and ticket credits, and fixes the campaign amounts (audit H16):
TicketPAY reports `revenue`, `sum_sales` and `average_cart` in cents, so
`revenue_cents = revenue_cents ?? sum_sales ?? revenue` (rounded) and
`revenue = revenue_cents / 100`; `average_cart` likewise. After migrating the
stores, re-import all events and projects so every row is rewritten.

## Parent links

Optional parent links are resolved after every TicketPAY event and every GET
project, once more across all events at the end, and also when a run aborts
(in `finally`), so a broken history run leaves no unlinked rows behind. A
link whose source id disappeared is cleared. Besides the foreign keys this
covers the predecessor ticket (`parent_ticket_row_id`), the cancelled record
of a cancellation (`related_record_row_id`, per `related_resource`) and the
campaign of an order (only when exactly one campaign of the same event
matches `campaign_code` by id, link slug or name).

## Verification

After loading, the tool prints counts and ratios only:

- API records read versus rows written and rows present per mirror table,
  and per TicketPAY event and GET project (completeness per event);
- the sum of TicketPAY order amounts and GET real credits, API versus store;
- foreign-key resolution (ticket → order/product/event/predecessor, payment →
  order, cancellation → cancelled record, tag assignment → GET ticket,
  position → accounting category) and, per event, a check that no link is
  open although its parent is loaded;
- per event: campaign revenue ≤ paid order volume (H16), paid orders with a
  payment method code, shop orders whose amount equals Σ (price + ticket fee). Known defect: the
  loader still multiplies `ticket_fee` (already cents) by 100, so this check
  matches only 0 to 5 percent until the loader is fixed. The composition of
  `amount_cents` is documented in `docs/openbeatz-source-resolution-audit.md`
  (section 6.1);
- the plain-text guard over the stores: e-mail addresses in any text column,
  clear ticket barcodes of GET validations, clear EANs on position types
  without product, chip numbers in chip positions and chip-like numbers in
  other position names,
  staff names as ticket source, type names of hand-made tickets;
- bridge coverage measured from both stores (barcode and external-id HMAC),
  independent of what the run read; "nicht gemessen" without the TicketPAY
  store and without TicketPAY data in the run.

It exits with code 2 when a check fails.

## Usage

```dotenv
OPENBEATZ_STORE_TENANT_KEY=openbeatz
OPENBEATZ_STORE_HMAC_SECRET=<at least 32 random characters>
TICKETPAY_API_KEY=...
TICKETPAY_STORE_DATABASE_URL=postgresql://...
TICKETPAY_EVENT_IDS_JSON=[118605]
TICKETPAY_EXPORT_FROM=2024-01-01T00:00:00Z   # optional, default: two years back
OPENBEATZ_GET_BEARER_TOKEN=...
GET_STORE_DATABASE_URL=postgresql://...
OPENBEATZ_GET_PROJECT_IDS_JSON=["110b2730-762f-4858-9758-e7c267ae0189"]
```

```bash
pnpm --filter @openbeatz/source-store-loader build
node packages/source-store-loader/dist/cli.cjs --env-file .env            # both stores
node packages/source-store-loader/dist/cli.cjs --env-file .env --only-get
```

`--derive-get` reads no API: it rebuilds GET units, sites, products and
product variants from the transactions and positions already in the GET store
(see the GET store README). A full GET load runs the same step at its end.

```bash
node packages/source-store-loader/dist/cli.cjs --env-file .env --only-get --derive-get
```

Run the store migrations first (`pnpm --filter @openbeatz/ticketpay-store migrate`,
`pnpm --filter @openbeatz/get-store migrate`). Stop loaders of mapping version
1 before, and let running loads finish (see the store READMEs).

The PostgreSQL round-trip test (`src/store.test.ts`: migrations with rows of
mapping version 1, backfills run as a table owner without superuser or
`BYPASSRLS`, load with synthetic records, verification) runs
when `SOURCE_STORE_TEST_DATABASE_URL` points to an empty scratch database.

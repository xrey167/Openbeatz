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

A record the database rejects (constraint, missing parent) is rolled back to a
savepoint and counted with the constraint name; the rest of the batch
continues and the run ends as `partial`.

## Verification

After loading, the tool prints counts and ratios only:

- API records read versus rows written and rows present per mirror table;
- the sum of TicketPAY order amounts and GET real credits, API versus store;
- foreign-key resolution (ticket → order/product/event, payment → order,
  tag assignment → GET ticket, position → accounting category);
- bridge coverage: GET tickets from TicketPAY whose barcode HMAC equals a
  loaded TicketPAY ticket, and chip sessions that have transactions.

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
`pnpm --filter @openbeatz/get-store migrate`).

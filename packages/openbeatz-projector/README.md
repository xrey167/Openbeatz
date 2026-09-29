# OpenBeatz Projector

`@openbeatz/openbeatz-projector` projects the independent TicketPAY and GET
source stores into the canonical OpenBeatz Store (audit B1, B4; plan T-30 to
T-33). It reads the stores through their own connections (no dblink, no API
call) and writes only HMACs, source ids of events and products, codes and
counts — no personal data.

## Jobs (fixed order)

1. **`source_projection`** (T-30): every row of both source stores becomes an
   `ob_source_record` (HMAC = the loader's `hmac("source:<system>:<resource>", id)`,
   re-computed for every row; a mismatch stops the run because the secret
   differs) with one `ob_source_observation` per source revision. Relations
   inside one system: `order` (ticket, fee, payment → order; add-on order →
   parent order), `item` (ticket → product, GET position → product or derived
   position key, variant → product), `event` (→ TicketPAY event / GET
   project), `ticket` (successor → predecessor, tag assignment → GET ticket,
   cancellation → ticket), `transaction` (GET position → transaction) and
   `tag_session` (GET transaction → primary tag assignment of its chip
   session). Derived records `get:position_keys` (one per project, product
   key and variant key of positions without product id, audit H12) and the
   chip sessions (50111 `ob_chip_session`) are written here as well. A
   relation whose parent is not loaded is counted as unresolved; a changed
   parent supersedes the old relation.
2. **`bridge`** (T-31): TicketPAY ticket ↔ GET ticket over `barcode_hmac` and
   `external_ticket_id_hmac` (the second key only if the TicketPAY store has
   ticketpay-store 0007). A key must identify exactly one ticket per side, the
   GET source name suffix must be the TicketPAY event (M1), and pairs whose
   two keys point at different partners are refused (M2). Chip sessions get
   the bridged TicketPAY ticket.
3. **`event_master`** (T-32): festival `OPENBEATZ`, venue, editions OB22–OB27
   from the seed (segment plan §3.3; TicketPAY 109885 is a secondary reference
   of OB25, 108756 the test event `TEST-2024`), event days from the primary
   TicketPAY event plus arrival/departure days from the ticket validity
   (≥ 0.5 % of the tickets), event references with evidence and event links.
   A GET project is linked `source_verified` to the edition whose TicketPAY
   event most of its ticket copies name (`sourceName` suffix).
4. **`item_catalog`** (T-33): reference catalogs of stage 2
   (`seedReferenceCatalog`), the 20 OB26 articles with 66 variants from
   `data/article-mapping/ob26-ticketpay-products.csv` (references and product
   links `manual_verified`, evidence `doc:docs/openbeatz-article-structure-plan.md#4.2`),
   sales prices and price phases, the package components, system articles
   (fees, voucher, donation, deposit, security deposit, tip, top-up, credit
   correction, payout, preloaded credit, gift credit, discounts, deposit
   return header, accreditation, on-site entitlement) and the category
   presets (50038). Deterministic keys (fee type with sign, GET product key
   with variant key, GET position type, voucher pool) get `auto_link` rules as
   drafts: their references stay `rule_proposed` with a review entry until
   the accounting approves the rule (four-eyes, `approved_by` ≠
   `openbeatz-projector`); the next run turns them `rule_verified` and closes
   the review entry. Everything else — other editions, OB26 products outside
   the checked file, GET products, GET ticket types — only becomes a proposal
   in the review list (50037). GET type names outside the known list are
   stored only as `[Konto] Manager` or `[Typname maskiert]`.

Every job is idempotent: a rerun on unchanged sources writes no row.

### Fence

The projector reads the newest finished sync run of each source store and
refuses to start while a loader run is `running` (`--ignore-running-sync`
overrides). The source projection writes one `ob_import_run` per system and
source fence; a rerun on the same fence reuses the published run.

### Identity (not part of the projector)

`@openbeatz/identity-resolution` needs the TicketPAY and GET APIs (it reads
identity attributes that never reach the stores). Run it after the projector,
because its customer links point at the projected source records and its
observations name the canonical events:

```bash
node packages/openbeatz-projector/dist/cli.cjs --env-file .env
node packages/identity-resolution/dist/cli.cjs --env-file .env   # uses the same OPENBEATZ_STORE_HMAC_SECRET
```

With the customers linked (buyer on `ticketpay:shop_orders`, holder on
`ticketpay:tickets`, chip user on `get:tag_assignments`) the multi-hop check
of migration 0009 proves the customer of GET transactions and positions.

## Usage

```dotenv
TICKETPAY_STORE_DATABASE_URL=postgresql://...
GET_STORE_DATABASE_URL=postgresql://...
OPENBEATZ_STORE_DATABASE_URL=postgresql://...
OPENBEATZ_STORE_TENANT_KEY=openbeatz
OPENBEATZ_STORE_HMAC_SECRET=<the loader's secret, at least 32 characters>
OPENBEATZ_STORE_WRITER_ROLE=openbeatz_store_writer   # optional SET ROLE
OPENBEATZ_PROJECTOR_BATCH_SIZE=5000                  # optional
OPENBEATZ_ARTICLE_MAPPING_CSV=data/article-mapping/ob26-ticketpay-products.csv  # optional
```

```bash
pnpm --filter @openbeatz/openbeatz-projector build
node packages/openbeatz-projector/dist/cli.cjs --env-file .env
node packages/openbeatz-projector/dist/cli.cjs --env-file .env --jobs event_master,item_catalog
```

The output lists row counts per table, link rates, chip sessions, item
references and the review list per reason — never a key, HMAC or name.

Approving a deterministic rule (by someone other than the projector):

```sql
UPDATE openbeatz_link.ob_item_mapping_rule
   SET status = 'approved', approved_by = '<approver>', approved_at = now()
 WHERE tenant_key = 'openbeatz' AND rule_code = 'TPF-01' AND status = 'draft';
```

## Tests

Unit tests run without a database. `projector.db.test.ts` creates three
fresh databases (TicketPAY, GET and OpenBeatz Store with all migrations),
loads synthetic rows through the loader's `upsertMirrorRow`, runs all jobs,
checks relations, bridges, events, catalog and review list, reruns for
idempotency and approves two rules. Set `OPENBEATZ_PROJECTOR_TEST_DATABASE_URL`
to a connection that may create databases.

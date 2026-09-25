# OB26 product catalog

## Keep products separate from analytic positions

The 213 OB26 analytic positions describe where a cost or revenue belongs. They
are not 213 purchasable products. Odoo products should represent repeatable
goods, rentals, or services from a real supplier catalogue or quote. Keep the
analytic area and position on the purchase or sales line so the actual order
can be reported against both budget dimensions.

Do not use an analytic reference such as `OB26-26-02-005` as an article number.
Only put a supplier SKU in the product's internal reference when a source
catalogue or invoice provides that SKU.

## Candidates evidenced by the budget source

`Budgetplanung Blanko.xlsx` names several suppliers, but its detailed line
amounts and supplier product numbers are blank. These are sourcing leads, not
an Odoo import list. Names such as `Gesamt` are placeholders in the source,
not supplier records.

| Analytic reference | Source position                                               | Supplier text in source | Catalog decision                                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OB26-26-02-005`   | Material & Anschaffungen – Hackschnitzel                      | Heinl                   | An active goods product named `Hackschnitzel` exists in Odoo without a fabricated SKU. Its supplier terms are still empty. Verify supplier, purchase unit, tax, and any real supplier SKU before issuing a purchase order. Do not classify it as a service. |
| `OB26-26-02-002`   | Material & Anschaffungen – Einlassbändchen                    | Get                     | Likely a physical good, but confirm the vendor and exact item/SKU from the order or invoice.                                                                                                                                                                |
| `OB26-26-02-003`   | Material & Anschaffungen – Funkgeräte                         | Eventures               | Rental versus purchase is not stated. Keep out of the import until the contract confirms it.                                                                                                                                                                |
| `OB26-26-02-004`   | Material & Anschaffungen – Getränke Mitarbeiter, Pfandverlust | Gesamt                  | Mixed beverage purchases and deposit loss; split the goods from any deposit/expense treatment using actual documents.                                                                                                                                       |
| `OB26-26-02-006`   | Material & Anschaffungen – Heizöl Stromaggregate & Maschinen  | Rosa                    | Fuel is a good, but the combined budget label is not a product SKU. Split only from the supplier's actual fuel catalogue/invoice.                                                                                                                           |
| `OB26-26-01-007`   | Produktion – Möbel                                            | Gesamt                  | Purchase versus rental is not stated. Confirm the source document before creating a product.                                                                                                                                                                |
| `OB26-26-01-010`   | Produktion – Stapler & Maschinen                              | Gesamt                  | Purchase versus rental is not stated. Confirm the source document before creating a product.                                                                                                                                                                |
| `OB26-26-11-005`   | Backstage Bar – Mehrwegbecher                                 | CupCycle GmbH           | Confirm purchase, rental, and deposit handling from the supplier terms; do not infer the commercial model from the name.                                                                                                                                    |
| `OB26-26-11-008`   | Backstage Bar – Reinigung Polster                             | Textilpflege Maier      | Service; use a service product only if recurring purchasing/reporting needs a reusable product record.                                                                                                                                                      |
| `OB26-26-11-009`   | Backstage Bar – Security                                      | Empire                  | Service; use a service product only if recurring purchasing/reporting needs a reusable product record.                                                                                                                                                      |

The analytic reference links this review to the cost structure; it is not a
product code. Confirm all supplier names against `res.partner` before linking
products to suppliers.

Live Odoo JSON-2 verification on 25 September 2026 found one active
festival-specific purchasing product, `Hackschnitzel` (goods, no internal
reference), and its product-specific analytic distribution model. That rule
assigns 100% each to `OB26-FESTIVAL`, `OB26-AREA-02`, and `OB26-26-02-005`.
It preselects the correct OB26 project, area, and position for this product;
the purchaser must still check the distribution on each document line. Do not
reuse this year-specific rule for OB27 without reviewing the event mapping.

## Separate procurement and ticket sales

Procurement products and ticket products are different catalogs:

- Procurement goods, equipment rental, and event services belong on purchase
  orders/vendor bills and use the cost-area and cost-position distribution.
- GET/TicketPAY ticket types belong to the sales catalog only after their real
  source event, product ID, localized name, currency, and sale terms have been
  read and validated. Preserve the provider ID as the external identity. A
  listed ticket price is not recognized revenue and a paid-order engagement is
  not an Odoo invoice.
- Link an order to an existing customer only through a verified provider
  identity. Do not merge contacts from similar names or unverified email
  addresses.

The GET/TicketPAY marketing workflows stage source products and paid-order
engagements separately; they do not create native `sale.order`, invoices, or
accounting entries. For the demonstration, a separate, non-saleable Odoo
ticket catalog has now been loaded: 20 templates and 125 variants in
`OpenBeatz / Ticketkatalog`. Nineteen templates were imported from the reviewed
OB26 item structure; the earlier `Hubschrauberrundflug` pilot makes up the
twentieth. Sale and purchase are disabled and prices remain zero. The variants
use the normalized internal references in the source mapping; 119 changed
references were saved and re-read from Odoo, with no missing or mismatched
records. This is a structural staging catalog, not an enabled TicketPAY sales
integration.

The live TicketPAY product export was read on 25 September 2026 using the
existing integration credential. A separate one-record schema/volume probe
confirmed the order and ticket resources include personal fields; no full
customer/order dataset was downloaded or stored. It identifies
Open Beatz Festival 2026 as event `118605` (206 products, all expired or
stopped) and Open Beatz Festival 2027 as event `125447` (330 products, 165
marked active). Of the 165 active OB27 products, 14 already had an elapsed
`sales_end`; provider status alone is therefore not a saleability check.
These are provider product/price-stage records, not 536 Odoo articles to
create. The prepared [TicketPAY OB27 article reconciliation workbook](../outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096/TicketPAY_OB27_Artikelabgleich.xlsx)
contains all 330 OB27 product rows, candidate catalog mappings and confidence
labels (291 high, 29 medium, 10 review). It contains no customer/order PII and
does not write TicketPAY IDs into Odoo. Currency and GET cross-references,
exact tax treatment, and all medium/review mappings must be confirmed before
prices or sales are enabled. TicketPAY cent amounts remain source values, not
Odoo prices or recognized revenue.

## Budget evidence and import gate

The provided `Budgetplanung Blanko.xlsx` has a single entered budget amount of
EUR 1,100,000 on the `Unterjährig Kosten` section row. That row's year heading
is 2025. The 213 detailed positions do not contain allocatable budget amounts.
The separate Odoo budget export is for 2026, so the 2025 amount must not be
copied into the 2026 budget or distributed across the positions.

Before preparing an article or budget import, obtain:

1. The current supplier/item catalogue or supplier invoices/quotes, including
   SKU, exact description, purchase unit, tax treatment, and whether equipment
   is bought or rented.
2. A verified GET-to-TicketPAY event/product crosswalk and the source currency
   and sale terms. TicketPAY event and product IDs and current status are now
   readable, but OB26 is historical and OB27's price stages need review.
3. The approved 2026 budget values by area and analytic position, plus a
   decision on whether the 2025 `Unterjährig Kosten` amount is still relevant.
4. The actual supplier and customer records that should be matched in Odoo.

The 213 zero-valued 2026 budget lines already present in Odoo provide the
position structure, not an approved financial plan. Do not reimport them or
replace their zeroes with invented figures. Do not import the older 152-product
workbook or prices inferred from budget labels. Enter 2026 plan values only
after budget approval; follow the [OB26 budget operating workflow](odoo-ob26-budget-operation.md)
for later purchase orders, bills, and the live analysis report.

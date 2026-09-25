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

| Analytic reference | Source position                                               | Supplier text in source | Catalog decision                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OB26-26-02-005`   | Material & Anschaffungen – Hackschnitzel                      | Heinl                   | Clearly a purchased good. Create a goods/consumable product only after confirming the supplier record, sales unit, tax, and real SKU if available. Do not classify it as a service. |
| `OB26-26-02-002`   | Material & Anschaffungen – Einlassbändchen                    | Get                     | Likely a physical good, but confirm the vendor and exact item/SKU from the order or invoice.                                                                                        |
| `OB26-26-02-003`   | Material & Anschaffungen – Funkgeräte                         | Eventures               | Rental versus purchase is not stated. Keep out of the import until the contract confirms it.                                                                                        |
| `OB26-26-02-004`   | Material & Anschaffungen – Getränke Mitarbeiter, Pfandverlust | Gesamt                  | Mixed beverage purchases and deposit loss; split the goods from any deposit/expense treatment using actual documents.                                                               |
| `OB26-26-02-006`   | Material & Anschaffungen – Heizöl Stromaggregate & Maschinen  | Rosa                    | Fuel is a good, but the combined budget label is not a product SKU. Split only from the supplier's actual fuel catalogue/invoice.                                                   |
| `OB26-26-01-007`   | Produktion – Möbel                                            | Gesamt                  | Purchase versus rental is not stated. Confirm the source document before creating a product.                                                                                        |
| `OB26-26-01-010`   | Produktion – Stapler & Maschinen                              | Gesamt                  | Purchase versus rental is not stated. Confirm the source document before creating a product.                                                                                        |
| `OB26-26-11-005`   | Backstage Bar – Mehrwegbecher                                 | CupCycle GmbH           | Confirm purchase, rental, and deposit handling from the supplier terms; do not infer the commercial model from the name.                                                            |
| `OB26-26-11-008`   | Backstage Bar – Reinigung Polster                             | Textilpflege Maier      | Service; use a service product only if recurring purchasing/reporting needs a reusable product record.                                                                              |
| `OB26-26-11-009`   | Backstage Bar – Security                                      | Empire                  | Service; use a service product only if recurring purchasing/reporting needs a reusable product record.                                                                              |

The analytic reference links this review to the cost structure; it is not a
product code. Confirm all supplier names against `res.partner` before linking
products to suppliers.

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

The current GET/TicketPAY workflows stage source products and paid-order
engagements in marketing ingestion. They do not create native
`product.template`, `sale.order`, invoices, or accounting entries. The local
Odoo export includes `Weekend Ticket`, but that record alone does not establish
the real ticket catalog or its GET/TicketPAY mapping.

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
2. GET and TicketPAY product exports for the OB26 event, including stable
   product and event IDs, currency, and current sale status.
3. The approved 2026 budget values by area and analytic position, plus a
   decision on whether the 2025 `Unterjährig Kosten` amount is still relevant.
4. The actual supplier and customer records that should be matched in Odoo.

Until then, import the analytic structure only. Do not import the older
152-product workbook, zero-valued budget lines, or prices inferred from budget
labels.

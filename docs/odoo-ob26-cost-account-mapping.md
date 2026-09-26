# OB26 cost-side general-ledger mapping

This is the cost-account decision guide for the OB26 analytic budget. It is
not a posted accounting policy, tax opinion, or instruction to create new
general-ledger accounts. Review account choices against the current supplier
document and the company's approved chart of accounts. The account/category
baseline below was read from the Odoo-native MCP on 25 September 2026; the
fresh audit on 26 September 2026 is summarized here. No account default was
changed.

## Live cost-side status (26 September 2026)

The fresh `pnpm audit:odoo-ob26` read-only audit confirms that the 213 analytic
positions and all three analytic dimensions are present on all 213 budget
lines. Amounts are present on 167 lines; the budget is still Draft. The cost
structure is therefore ready for planning/reporting, but it is not yet an
approved budget and no posted cost actuals were established by this audit.

The chart already has the broad and specialist accounts listed below; the
current issue is not a missing set of 213 position accounts. Six broad
purchase categories still prefill account 3400 and require accounting-owner
review. The substantive active procurement example, `Hackschnitzel`, already
has a coherent goods/19% input-tax setup for an invoice whose actual evidence
supports that treatment. No safe default can be assigned to the other cost
positions without supplier, payroll, contract, or asset information.

The audit remains intentionally **incomplete** until those category defaults
are reviewed, the festival budget is approved/opened, and supplier terms and
real cost-document workflow are tested. Do not read the Draft budget's planned
amounts as actual expenditure: only posted cost-bearing documents with the
correct analytic distribution feed the actual side of the report.

## Two dimensions, two different questions

- The analytic project, area, and position answer **where does this belong in
  the festival plan?** They drive the OB26 budget report.
- The general-ledger account answers **what kind of expense or asset is this?**
  It drives the financial statements and tax/accounting treatment.

Therefore, do not create one G/L account for each of the 213 OB26 positions.
Keep the 213 position structure analytic. A single budget position may receive
entries against different G/L accounts if the actual document contains
different types of cost. Conversely, the same G/L expense account may be
analytically assigned to many OB26 positions.

## Current chart/category baseline

The live chart already contains suitable broad cost accounts, including:

| Account            | Existing Odoo label (API locale)                                                     | Use only when the source document supports it                                                                               |
| ------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 3100               | Purchased services                                                                   | General purchased-services account; the chart also has tax-specific 3106 (19%), 3108 (7%), and 3109 (no input tax).         |
| 3400               | Cost of merchandise, 19% input tax                                                   | Goods where both the merchandise account and applicable 19% input-tax mapping are right; not a universal materials account. |
| 4600               | Advertising expenses                                                                 | Advertising/marketing services and media spend                                                                              |
| 3170 / 3175        | Purchased services (rent/lease for movable / immovable property)                     | Actual rentals/leases; not equipment purchases.                                                                             |
| 4100 / 4110        | Wages and salaries / Wages                                                           | Payroll expense mapping, subject to payroll-provider/accountant setup.                                                      |
| 4130 / 4141 / 4144 | Statutory social security / Other social security / Marginal part-time contributions | Relevant employer payroll costs, not wage-tax liabilities.                                                                  |
| 4190 / 4195 / 4199 | Casual labour / marginal part-time wages / flat-rate tax on casual labour wages      | Only for the matching employment/payroll case.                                                                              |
| 4210               | Rent (immovable property)                                                            | Rent for land/building under the company's policy; distinguish it from 3175.                                                |
| 4250               | Cleaning                                                                             | Actual cleaning service                                                                                                     |
| 4360               | Insurance premiums                                                                   | Insurance cost; check whether a more specific account applies.                                                              |

The live account forms were also checked read-only on 26 September 2026:
account 3400 is an active `Aufwand` account with standard tax `19% I (Einkauf)`
and the P&L tag `5-Materialaufwand`; it currently has a zero balance. Account
3100 is also `Aufwand` with the same P&L tag, but has no standard tax configured.
This confirms that choosing 3400 can affect tax defaults as well as expense
classification. Do not use it as a catch-all for a mixed purchase category.

The latest read-only live check of `product.category.property_account_expense_categ_id`
confirmed these defaults: `Beschaffung / Dienstleistungen`, `Creativ Produktion`,
and `Künstler` point to 3100; `Marketing` and `Creativ Marketing` point to
4600; and `Personal`, `Anschaffungen / Abschreibungen`, `Unterjährig Kosten`,
`Weiterberechnungen Ausgaben`, `Bühnen`, and `Infrastruktur` point to 3400.
`Material & Anschaffungen` and `Backstage Bar` also point to 3400. This is a
useful starting split only where a category is semantically narrow. It is not
safe as an automatic default for payroll, fixed assets, rent, fuel, deposits,
reimbursements, or mixed purchase orders.

A fresh read-only product check on 26 September found five active templates
with `purchase_ok`; only `Hackschnitzel` is a substantive OB26 cost product,
and it is under `Material & Anschaffungen`. None of those five templates is in
the six broad categories listed above. Thus their 3400 values are a **future
catalog-control risk**, not evidence that a current OB26 purchase product is
being misclassified today. The Odoo category tree has no finer cost
subcategories under those six areas yet. Keep new products in those categories
on hold until their goods/service/asset nature and tax treatment are known; do
not create 213 products just to mirror the analytic budget positions.

The sales-category check needs both account properties interpreted together.
`Verkauf / Einnahmen`, `Verkauf / Einnahmen Weiterberechnungen`, and the ticket
catalog categories inherit expense account 3400, but their income-account
default is already `Erlöse 19 % USt`. Because the ticket products are not
purchasable, the expense default alone is not a ticket-sales defect. The sale
tax is a separate product setting and must match each source item's treatment;
the income-account label does not prove the correct VAT rate.

## Historical source data and cost-case priorities

The supplied `OB26.csv` contains 1,035 rows dated 5 August 2025 through
8 September 2026 and 42 category labels. It has date, value date, category,
counterparty, and payment purpose columns, but **no transaction amount column**.
The purpose text sometimes contains invoice or receipt amounts, but that is not
a complete or consistent ledger and must not be totalled into historical actuals.
The 2025 `Budgetplanung Blanko.xlsx` has one EUR 1,100,000 budget/rest-budget
anchor under `Unterjährig Kosten`, but no populated position-level cost plan.
Neither source supports assigning confirmed euro actuals or approved forecast
amounts to the 213 current positions.

The transaction-category row counts do help prioritize the cost workflow:

| Source category group                                               | Rows | Account treatment to establish                                                                                                  |
| ------------------------------------------------------------------- | ---: | ------------------------------------------------------------------------------------------------------------------------------- |
| Social-media ads (459) + CRM (41)                                   |  500 | Keep ad spend on advertising only when the vendor line is ad/media. Review CRM subscriptions separately as software/service.    |
| Salaries (166) + payroll (2)                                        |  168 | Payroll journals and wage/social-cost accounts, not goods account 3400 or an employee-expense reimbursement.                    |
| Insurance                                                           |   35 | Insurance account 4360 where the policy supports it; keep deposits/fees separate.                                               |
| Vehicle costs                                                       |   31 | Split fuel, repairs, insurance, rental, and vehicle purchase by the underlying document.                                        |
| Bank fees                                                           |   31 | Bank reconciliation to 4970 plus the `Unterjährig Kosten / Bankgebühren` analytic position; bank journal is not yet configured. |
| Consumables/small purchases                                         |   17 | Goods account only where the invoice tax and expensing treatment support it.                                                    |
| Production, stage, materials, services, rent, and other cost labels |  101 | Classify each actual supplier line as goods, service, rental, asset, payroll, or balance-sheet item.                            |
| Ticketing and other income categories                               |  152 | Excluded from cost totals; these records do not validate the current sales-category account defaults.                           |

Counts are transactions, not spend amounts or supplier counts. In particular,
the 41 CRM records show why a single `Marketing` -> 4600 default is too broad:
media buying and CRM software are different cost cases even though they sit in
one festival-area tree. Preserve separate analytic positions and assign the
G/L account from the supplier invoice or contract.

### Category-default cleanup before real purchasing

The current product categories mirror festival departments/areas, while an
expense account should classify the accounting nature of the purchased line.
That mismatch makes the current defaults unsafe for automatic posting. In
particular, `Personal`, `Anschaffungen / Abschreibungen`, `Unterjährig Kosten`,
`Weiterberechnungen Ausgaben`, `Bühnen`, and `Infrastruktur` are too broad to
default every product or bill line to merchandise account 3400. Do not use the
category name alone to make the account decision.

These six live defaults are now surfaced by `pnpm audit:odoo-ob26` as
`cost_category_account_review` while they still point to the known
`3400 Wareneingang 19 % Vorsteuer` default. The check is specific to that
observed mismatch: its disappearance does not certify that a replacement
account is correct. An accountant must confirm the treatment and review the
actual catalog/bill population. The audit intentionally warns instead of
silently clearing or replacing defaults: either change could alter the account
selected for unrelated company purchases.

The safer target is to keep the OB26 analytic project/area/position hierarchy
as the planning dimension, and make purchasable products inherit an accounting
category based on their actual nature. For the currently verified chart, the
starting candidates are:

| Accounting nature of the line                            | Candidate existing account          | Apply only after checking                                                                |
| -------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Merchandise/goods with 19% deductible input VAT          | 3400                                | The invoice really has 19% deductible VAT and the purchase is expensed, not capitalized. |
| Purchased service with 19% deductible input VAT          | 3106                                | It is a service and the invoice/tax policy supports 19% deductible VAT.                  |
| Purchased service with 7% deductible input VAT           | 3108                                | It is a service and the invoice/tax policy supports 7% deductible VAT.                   |
| Purchased service without deductible input VAT           | 3109                                | Non-deductible/no-input-tax treatment is actually correct.                               |
| Advertising/media                                        | 4600                                | The spend is advertising, not sponsorship, hospitality, barter, or a bundled activation. |
| Movable / immovable rental                               | 3170 / 3175 or 4210                 | The contract and company policy identify the rented asset/property and account.          |
| Payroll, fixed assets, deposits, taxes, or mixed charges | No blanket product-category default | Use payroll, asset, balance-sheet, tax, or split-line treatment as applicable.           |

Until that separation is configured and verified, retain the existing records
but treat the broad-category expense accounts as **prefills requiring review**.
Do not bulk-clear or replace them during live operations: removing a default
could expose an unrelated company fallback, while replacing it could silently
misclassify future bills. First identify which products and vendor bills
actually use each category, then change a small controlled set and validate the
resulting journal items in a clearly marked draft before any real posting.

The live product `Hackschnitzel` is confirmed as `Güter` (`type=consu`),
purchase-enabled and not sale-enabled, in `Material & Anschaffungen`. Its
product-level expense account is blank, so it inherits category account 3400
`Wareneingang 19 % Vorsteuer`; its purchase tax is `19% I` (tax record 25,
19%, purchase tax). That is coherent for the current example when the real
supplier document carries 19% deductible input tax and the goods are expensed
rather than capitalized. It is not a universal goods/materials default.
Accounts 3106 and 3400 carry the 19% purchase tax default; 3108 carries the 7%
purchase tax default; 3100 and 3109 have no account-level purchase tax. For each
real bill, Odoo's actual product tax, account tax defaults, vendor document, and
company tax policy must agree; analytic dimensions do not choose the tax.

The latest live product read found five active templates with `purchase_ok`:
`Hackschnitzel`, the generic `Abrechnen` item, and the sales/settlement items
`Anzahlung`, `Fälligen Betrag begleichen`, and `Trinkgelder`. Only
`Hackschnitzel` is currently a substantive non-saleable goods purchase item.
The three settlement/sales items are outside this cost-side setup and were not
changed. This is not yet a usable supplier catalogue for the OB26 cost plan.

The source files do not support a more exact historical account map. In
`Budgetplanung Blanko.xlsx`, the EUR 1.1 million value appears as a single
`Unterjährig Kosten` / `Restbudget`-related planning anchor; the detailed
position rows do not contain supplier-level budget or actual values. The
`OB26.csv` file has 1,035 dated rows from 5 August 2025 through 8 September
2026 and contains date, value date, category, name, and payment-purpose
columns, but no amount, debit/credit, or balance column. Its category counts
can show activity frequency, not cost totals or tax/account treatment. Do not
use either source as proof of booked G/L actuals or as a basis for fabricating
vendor prices, VAT treatment, or a posting rule.

The CSV does help prioritize which cost cases to configure and test first.
These are **transaction-row counts, not amounts or final account assignments**:

| Source category                                              |    Rows | First configuration/test focus                                                                                            |
| ------------------------------------------------------------ | ------: | ------------------------------------------------------------------------------------------------------------------------- |
| Marketing – Social-Media-Werbeanzeigen                       |     459 | Verify advertising account 4600 and separate campaign/media invoices from bundled agency services.                        |
| Unterjährige Kosten – Gehälter                               |     166 | Payroll journal mapping first; distinguish wages, employer contributions, wage-tax liabilities, and casual/minijob cases. |
| Unterjährige Kosten – Versicherungen                         |      35 | Match account to insured property/policy; 4360 is only a broad candidate.                                                 |
| Unterjährige Kosten – Bankgebühren                           |      31 | Account 4970; reconcile manually to the statement and assign the OB26 analytic position.                                  |
| Unterjährige Kosten – KFZ Kosten                             |      31 | Split fuel, repair, insurance, rental, and purchase treatment rather than use one vehicle account.                        |
| Material – Verbrauchsmaterial & Kleinere Anschaffungen       |      17 | Separate consumed goods from durable assets and check VAT per invoice.                                                    |
| Unterjährige Kosten – Büromiete / Infrastruktur – Lagerpacht | 12 / 12 | Confirm property/contract nature before choosing 4210 versus the relevant lease/service account.                          |

These seven groups are the recommended first accounting-owner review and
draft-document test set. The CSV's missing amount column means it cannot show
their spend ranking in EUR.

## Cost-position handling

| Position type / examples                                                    | Treatment                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Goods: Hackschnitzel, wristbands, printed consumables                       | Use the approved goods/consumption expense account; 3400 is currently the broad default but is labelled for 19% input tax. Confirm tax rate, capitalization, and deposit treatment from the document.                                                                          |
| External services: security, cleaning, cashless, design, artist performance | Use the approved services account/tax combination only if the invoice is genuinely a service. The chart has general and tax-specific service accounts; contract/rental and artist tax rules remain with accounting.                                                            |
| Advertising: paid social, radio, outdoor advertising, media                 | 4600 is the current advertising default; partnerships, hospitality, barter, and event activations need case-by-case review.                                                                                                                                                    |
| Personnel: wages, casual staff, wage tax, insurance                         | Do not use the inherited goods account. Split payroll expense, employer social costs, wage-tax liabilities, and insurance. Accounts 4100/4110, 4130, 4141/4144, and 4190/4195/4199 exist for relevant payroll expense cases; use requires payroll-provider/accountant mapping. |
| Rent / lease: site, storage, office, equipment                              | Distinguish immovable property from movable equipment and purchase from rental; candidate accounts 3170, 3175, and 4210 have different scope. Do not default all to one rent account.                                                                                          |
| Assets / depreciation: terrain, office equipment, decor                     | A purchase may be a fixed asset rather than immediate expense. Determine capitalization threshold and depreciation schedule before choosing an account.                                                                                                                        |
| Insurance, fees, interest, legal/tax advice, fuel, repairs                  | Use the corresponding existing specialist expense account where the invoice supports it. Do not map the whole `Unterjährig Kosten` area to one account.                                                                                                                        |
| Refundable deposits, Pfand, recoverable damages, recharges                  | Determine whether each component is an expense, receivable, liability, or recharge before posting. Split mixed invoices into separate lines.                                                                                                                                   |
| `Sonstiges` / `Puffer`                                                      | Never use as an automatic account decision. Resolve the document nature before posting.                                                                                                                                                                                        |

## Position-level candidates from the OB26 list

These are account candidates for future product defaults or bill-line review.
They are **not** import instructions and do not replace the invoice, contract,
payroll export, or accountant's mapping.

| OB26 position(s)                                                                                                                      | Existing account candidate(s)                                                                                         | Decision needed before use                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `Dienstleistungen – Entrümpelung & Reinigung`; `Backstage Bar – Reinigung Polster`                                                    | 4250 Cleaning                                                                                                         | Use only for a cleaning service; separate disposal/waste charges if invoiced as distinct services.                        |
| `Dienstleistungen – Internetanschluss`; `Unterjährig Kosten – Mobilfunk & Festnetzanschluss`                                          | 4925 Fax and Internet expenses; 4920 Telephone                                                                        | Select by the actual service on the invoice.                                                                              |
| `Marketing – Außenwerbung`, `Druckprodukte`, `Radio`, `Social Media Werbeanzeigen`, `Performance Marketing`, `Presse & Magazine`      | 4600 Advertising expenses                                                                                             | Candidate for actual advertising/media spend; sponsorship/partnership, hospitality, goodies, and activations need review. |
| `Personal – Personal Manager Löhne`; `Unterjährig Kosten – Gehälter Gesamtbrutto`                                                     | 4100 Wages and salaries                                                                                               | Confirm payroll journal mapping.                                                                                          |
| `Personal – Personal Aushilfen Löhne`; `Unterjährig Kosten – Aushilfsmitarbeiter`                                                     | 4190 Casual labour wages or 4195 Wages for marginal part-time work                                                    | Employment type determines the account; use payroll configuration.                                                        |
| `Personal – Lohnsteuer`                                                                                                               | No expense-account default proposed                                                                                   | Wage tax is generally a payroll liability/withholding, not wages expense; follow the payroll posting.                     |
| `Dienstleistungen – Versicherungen`; `Personal – Versicherung`; `Backstage Bar – Versicherung`; `Unterjährig Kosten – Versicherungen` | 4360 Insurance premiums; specific accounts such as 4366 building insurance or 4520 motor vehicle insurance also exist | Use policy type and insured object; split mixed insurance statements if needed.                                           |
| `Unterjährig Kosten – Büromaterial`                                                                                                   | 4930 Office supplies                                                                                                  | Use for office consumables, not capital equipment.                                                                        |
| `Unterjährig Kosten – Büromiete`; `Infrastruktur – Geländepacht`; `Infrastruktur – Lagerpacht`                                        | 4210 Rent (immovable property) or 3175 Purchased services (rent/lease for immovable property)                         | Determine lease type and apply the company's rent-account policy.                                                         |
| `Material & Anschaffungen – Heizöl Stromaggregate & Maschinen`                                                                        | 3090 Fuels (production), with 3091/3092 tax-specific variants                                                         | Confirm the fuel, tax treatment, and account mapping from the supplier invoice.                                           |
| `Produktion – Festival Fahrzeuge`; `Unterjährig Kosten – KFZ Kosten`                                                                  | 4500 Vehicle expenses and specific vehicle accounts exist                                                             | Split tax, insurance, fuel, repairs, rent, and purchase; do not use one account for all vehicle costs.                    |
| `Unterjährig Kosten – Anwalt, Bußgeld & Gerichtskosten`                                                                               | 4950 Legal and consulting expenses; 4396/4397 late-filing penalties and administrative fines                          | Split legal advice from fines/court charges; deductibility and exact treatment require accounting review.                 |
| `Unterjährig Kosten – Steuerberater`                                                                                                  | 4950 Legal and consulting expenses                                                                                    | Candidate for tax-advisory service; verify the current chart policy.                                                      |
| `Bühnen – Kran`, `Gerüst`, `Laser`, `Technik`; `Produktion – Möbel`, `Stapler & Maschinen`                                            | 3170 Purchased services (rent/lease for movable property) only if rented                                              | Confirm purchase vs rental vs service bundle; bought equipment may need fixed-asset treatment.                            |
| `Anschaffungen / Abschreibungen – Geländeanschaffungen`, `Büroanschaffungen`, `Decor`; `Infrastruktur – Geländeinvestitionen`         | No expense account proposed                                                                                           | Check capitalization threshold and asset/depreciation setup before posting.                                               |
| `Unterjährig Kosten – Bankgebühren`, `Zinsen`                                                                                         | 4970 Incidental monetary transaction costs; 2100 Interest and similar expenses                                        | Separate bank/payment charges (4970) from interest (2100); verify the transaction against the statement.                  |

### Bank-fee reconciliation

Odoo 19 reconciliation models can create a counterpart line with both a G/L
account and an analytic distribution. The intended OB26 manual case is:

- Account: 4970 Incidental monetary transaction costs.
- Analytic distribution: `OB26-FESTIVAL` + `OB26-AREA-12` Unterjährig Kosten
  - `OB26-26-12-003` Unterjährig Kosten – Bankgebühren.
- Mode: **manual**, not automatic. Apply it only to a statement transaction
  verified as a bank/payment fee; do not auto-match by an unverified label.

The live Accounting dashboard currently offers bank connection but has no
configured bank journal/transaction stream. Thus the fee account and analytic
target are verified, but the reconciliation model has not yet been saved or
tested. Create it after the actual bank journal is configured, then verify
the generated counterpart line before reconciling a real statement. See Odoo's
[analytic distribution models](https://www.odoo.com/documentation/19.0/applications/finance/accounting/reporting/analytic_accounting.html)
and [reconciliation models](https://www.odoo.com/documentation/19.0/applications/finance/accounting/bank/reconciliation_models.html).

## Required checks for each purchase/bill line

1. Keep the analytic distribution on the document line: Festival project,
   matching cost area, and matching cost position (each at 100% in its own
   analytic plan).
2. Select the G/L account using the actual item/service and the company's
   existing bookkeeping policy. Do not derive a tax rate, asset treatment, or
   account from a budget label or supplier name alone.
3. Split a supplier invoice into separate lines when goods, services, rent,
   payroll-like charges, deposits, or recharges have different accounting
   treatment, while keeping each line on the correct analytic position.
4. Check taxes from the invoice and tax setup. The analytic position does not
   determine VAT treatment.
5. Review the account, tax, and analytic dimensions before posting. Drafts and
   RFQs do not prove that the posted amount will land correctly in the budget
   report.

## Remaining setup gate

The imported OB26 labels do not provide supplier SKUs, contract type, asset
versus expense decisions, tax treatment, or payroll mapping. Accordingly,
there is not enough evidence to assign one safe G/L account to every analytic
position or to add 213 new accounts. Keep the broad category defaults as
prefills only; add product-specific accounts when a real catalogue/quote or
invoice establishes the product's accounting nature. Payroll, fixed assets,
deposits, artist tax treatment, and the company's statutory chart mapping need
the responsible accountant's confirmation before any live posting.

The full purchasing and budget workflow is documented in
[`odoo-ob26-budget-operation.md`](odoo-ob26-budget-operation.md).

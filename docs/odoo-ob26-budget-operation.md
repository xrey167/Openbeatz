# OB26 budget and document workflow

This describes the intended Odoo 19 workflow for one annual festival. It is an
operating guide, not proof that a real purchase order or vendor bill has been
posted. The live structure was inspected on 2026-09-25; recheck it after
configuration changes.

## Structure and current gate

- `Projektplan` contains the festival project account `OB26-FESTIVAL`.
- `Kostenbereiche` contains the 16 OB26 areas (`OB26-AREA-01` through `-16`).
- `Kostenpositionen` contains 213 detailed positions (`OB26-26-xx-yyy`).
- `Festivalbudget OB26 2026` contains 213 budget lines, each intended to combine
  the festival project, one area, and one position. The currently viewed budget
  is in **Entwurf** and its lines are zero. This does not represent an approved
  plan. The read-only `pnpm audit:odoo-ob26` checks the mapping and coverage.
- All three plans currently have **Erforderlich** applicability rows for
  **Bestellung** and **Lieferantenrechnung**, with an otherwise optional default.
  These rules apply broadly to those document types; review the effect on
  non-festival purchasing before daily adoption.

Do not open the zero-valued budget merely to make the report appear complete.
First obtain approved 2026 amounts and verify the budget period. Draft values
or a 2025 total are not a substitute. The budget owner can then set the plan
amounts on the existing lines and open the budget after approval.

## Booking a real cost

1. On each purchase-order line, choose the actual orderable product if one
   exists. The budget position itself is not a product. Set or verify the
   analytic distribution to **100% festival project + 100% matching cost area +
   100% matching cost position**. For example, a genuine Hackschnitzel order
   belongs to `OB26-FESTIVAL`, `OB26-AREA-02`, and `OB26-26-02-005`. Do not
   assume that a product's default distribution is correct for every order.
2. Confirm the order only after checking vendor, real amount, taxes, period,
   and analytic distribution. A confirmed but not yet billed order contributes
   to the budget's **Gebunden/Committed** amount.
3. When the vendor bill arrives, create it from the order or match it to the
   order where possible. Verify **each bill line** against its actual budget
   position, especially if a bill combines several positions or does not use a
   product. Set the same three analytic dimensions manually where no safe
   product-specific rule exists. A posted bill contributes to
   **Erreicht/Achieved**; the remaining uninvoiced commitment must not be added
   a second time to the achieved amount.
4. For a direct bill without a purchase order, classify each bill line to the
   correct area and position before posting. If the position is genuinely
   unknown, stop and clarify it; do not select a plausible-looking default.
   Corrections to a posted bill require the accounting team's normal reversal
   or draft-correction process, not a silent budget edit.

The three required-plan rules prevent completely unallocated purchase/bill
lines, but they do not prove that the **chosen** area and position match. The
budget owner must review that semantic match on each document. Existing
product-specific distribution models can prefill it, not replace review.

## Live presentation fixture (25 September 2026)

The Odoo Online trial contains a deliberately separate, visibly fictitious
[DEMO – nicht echt – OB26 Hackschnitzel Budgettest](https://openbeatz.odoo.com/odoo/analytic-budgets/11).
It is **Open**, has one line for `DEMO-OB26-FESTIVAL` /
`DEMO-OB26-AREA-MATERIAL` / `DEMO-OB26-POS-HACKSCHNITZEL`, and has an
illustrative **EUR 250** plan amount. These three analytic accounts are
separate from the real OB26 accounts. This is not an approved OB26 value;
the 213 real festival budget lines remain unchanged and their budget remains
in Draft.

The matching [purchase request P00002](https://openbeatz.odoo.com/odoo/purchase/2)
and [vendor bill draft](https://openbeatz.odoo.com/odoo/vendor-bills/1) use an
internal contact called `DEMO – nicht echt / interner Testlieferant`, the goods
product `Hackschnitzel`, and a fictitious EUR 100 net amount (EUR 119 with the
currently selected 19% tax). Both are **Draft**, and neither has been sent,
confirmed, posted, or paid. The product initially proposed the **real** OB26
analytic accounts. Each line was therefore reviewed and manually changed to
the three isolated demo accounts, then saved and reopened to verify persistence.
The two drafts are independent; the bill was not generated from P00002.

Open the [Budgetbericht](https://openbeatz.odoo.com/odoo/budget-report), select
the personal favorite `DEMO – OB26 Budgetstand Hackschnitzel` in the search
menu (it is not the default), then expand
`[DEMO-OB26-AREA-MATERIAL] DEMO – nicht echt – Material`, and choose
`Kostenpositionen` to see `[DEMO-OB26-POS-HACKSCHNITZEL]`. On 25 September
the Demo column showed **EUR 250** in the planned columns, **EUR 0 Gebunden**,
and **EUR 0 Erreicht**. The draft documents did not change the last two
figures. A write-back test changed the demo line from EUR 200 to EUR 250,
saved it, reopened the budget, and verified EUR 250 in the live report.
The report itself is a read view, not an Excel-like plan editor. In this tenant,
an **Open** budget line was read-only: select **Auf Entwurf zurücksetzen**,
edit the amount directly in the budget line, save, and select **Offen** again.
Then refresh the report. This status-change workflow is less convenient than
spreadsheet editing and should be reviewed with the budget owner before daily
use; do not silently revise approved real budgets.

The fixture now has separate demo accounts in **all three** analytic plans,
but it is still in the live company's purchasing and accounting system.
Confirming P00002 or posting its independent bill would create consequential
business records; neither action has been performed. An accounting owner must
take over any controlled posting/reversal test. Never send the fictitious
request, generate a real receipt, or pay the fictitious bill. For the current
presentation, show the three draft forms and the live plan-value drilldown,
and describe the commitment/actual transition as unverified.

## Current analysis for the planner

Use **Buchhaltung → Berichtswesen → Budgetbericht** and select the OB26 budget,
the project, and the relevant area or position. The native report is the
up-to-date view of plan, committed, and achieved amounts once the budget is
open and the source documents are confirmed/posted in the budget period. Group
by **Kostenbereiche** and then **Kostenpositionen** to see the hierarchy; drill
into a position to inspect its underlying entries. A report export or Odoo
spreadsheet is a view of these values, not a write-back editor for plan amounts.

For a less technical planner, keep the 213 existing budget lines as the
single place to edit planned amounts. Edit the `Budgetbetrag` on the line and
reopen the report to verify the change. In the tested Odoo Online tenant, an
Open budget first had to be reset to Draft, edited and saved, then opened again;
do this only within an agreed plan-approval process. If bulk editing is needed, first test
an export/reimport on a few existing lines using stable Odoo record identifiers
and the tenant's actual import field mapping; never import a fresh 213-row file
that would create duplicate budget lines. Maintain an approval record for plan
revisions rather than altering posted actuals.

Odoo's **Committed** figure includes achieved values plus confirmed purchase
orders that have not been billed; **Achieved** comes from confirmed accounting
entries. The report is only as current as the Odoo documents and analytic
distributions entered. It does not infer a budget position from an uploaded PDF
or from a supplier name.

## Acceptance test with a real document

When an authorized OB26 order and later its bill are available, check the
same position at four points: approved plan; order confirmed; bill posted;
bill corrected or credited if applicable. Capture the budget report value and
drill-down at each step. Verify that the commitment rises on order confirmation,
the achieved amount rises on bill posting, and the remaining commitment is
reduced accordingly. Until this evidence exists, the end-to-end financial
workflow is **configured but not live-smoke-tested**. Never post a fictitious
festival expense solely for a demo.

See the official Odoo 19 [analytic accounting](https://www.odoo.com/documentation/19.0/applications/finance/accounting/reporting/analytic_accounting.html)
and [analytic budget](https://www.odoo.com/documentation/19.0/applications/finance/accounting/reporting/budget.html)
documentation for the underlying Odoo behavior.

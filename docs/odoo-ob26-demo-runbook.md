# OB26: five-minute Odoo demonstration

Verified in the OpenBeatz Odoo Online trial on 25 September 2026. The trial UI
showed 12 days remaining on that date; check availability before presenting.
This is a safe walkthrough of planning and document classification, **not** a
claim that a real festival bill has been posted or that GET/TicketPAY data is
already flowing into Odoo.

1. Open the [Budgetbericht](https://openbeatz.odoo.com/odoo/budget-report).
   In the search menu under **Favoriten**, select the saved personal view
   `DEMO – OB26 Budgetstand Hackschnitzel` (it is not the default). In the
   `DEMO – nicht echt – OB26 Hackschnitzel Budgettest` column, expand
   `[DEMO-OB26-AREA-MATERIAL] DEMO – nicht echt – Material` and choose
   `Kostenpositionen`. The `[DEMO-OB26-POS-HACKSCHNITZEL]` row shows EUR 250
   in the planned columns, EUR 0 `Gebunden`, and EUR 0 `Erreicht`. The
   unrelated real `Festivalbudget OB26 2026` remains in Draft. Its 167 cost
   lines now contain provisional estimates totaling EUR 1.1 million, while
   46 revenue lines remain at zero. These values are not approved.
2. Open the [fictitious budget](https://openbeatz.odoo.com/odoo/analytic-budgets/11).
   Show its single line: project `DEMO-OB26-FESTIVAL`, area
   `DEMO-OB26-AREA-MATERIAL`, position `DEMO-OB26-POS-HACKSCHNITZEL`. These
   are separate demo analytic accounts (see [project](https://openbeatz.odoo.com/odoo/analytic-accounts/1213),
   [area](https://openbeatz.odoo.com/odoo/analytic-accounts/1214), and
   [position](https://openbeatz.odoo.com/odoo/analytic-accounts/1215)). The
   EUR 250 plan amount is illustrative, not an approved 2026 forecast.
3. Open the unsent [purchase request P00002](https://openbeatz.odoo.com/odoo/purchase/2)
   and the unposted [vendor bill](https://openbeatz.odoo.com/odoo/vendor-bills/1).
   Both are marked `DEMO – nicht echt`, use an internal fictitious supplier,
   and contain one `Hackschnitzel` line for EUR 100 net. Opening each line
   shows the three **manually verified and assigned demo** analytic
   dimensions. The product originally proposed the real OB26 dimensions;
   this is exactly why each document line must be reviewed. The drafts leave
   the report's committed and achieved figures at zero. The purchase request
   and bill are independent drafts, **not a linked order-to-bill chain**.
4. If the audience asks how a planner adjusts a figure, use only the demo
   budget: **Auf Entwurf zurücksetzen** → click the amount in the single
   budget line → save → **Offen** → refresh the budget report. This path was
   tested by changing EUR 200 to EUR 250 and verifying the new report value.
   The pivot is read-only; editing it does not write a plan value back.
5. For the marketing handoff, open the live
   [DEMO AI request](https://openbeatz.odoo.com/odoo/action-1280/1). Its `Mailing` field now
   points to the [DEMO OB27 mailing](https://openbeatz.odoo.com/odoo/email-marketing/1).
   The mailing is a **Draft**, has no selected mailing list, and has zero aggregate recipients or
   delivery metrics; its subject says `NICHT SENDEN`. The request remains `proposed` / `pending`,
   not `queued`, so this is a safe linkage demonstration, not a live AI-provider or webhook run.
   The actual `OdooSaasCampaignGateway` read path loaded the linked request and the mailing's
   approved aggregate fields through the RPC bot on 25 September 2026 without accessing
   recipient or message content; the live probe blocked writes.
6. For a separate, entirely local marketing/AI demonstration, run
   `pnpm --filter @openbeatz/odoo-saas-control-plane demo` in the repository.
   Its parsed report shows a processed webhook, a deduplicated replay, a
   proposed Odoo write awaiting approval, and `networkCalls: 0`. State
   explicitly that this command does **not** call the live Odoo tenant or a
   provider.

Do not confirm, email, receive, post, or pay these fictitious documents in the
live company. Although their analytic accounts are now isolated, a confirmed
purchase or posted bill would still alter this tenant's purchasing/accounting
records, and these independent drafts do not prove the order-to-bill flow.
Demonstrating the actual `Gebunden → Erreicht` transition requires the
accounting owner to perform and reverse a controlled test, or an authorized
real order and matched bill. Approved 2026 amounts and an explicit decision
about account-wide GET catalog retrieval are still separate prerequisites.
TicketPAY event/product access was verified on 25 September 2026. A one-record
schema/volume probe showed that order and ticket exports contain buyer and
ticket-holder personal fields; no full customer/order dataset was downloaded,
persisted, or sent to Odoo, and no source-to-Odoo sales/accounting sync was run.
The current addon-dependent source sync cannot be deployed to this Odoo Online
database; it needs Odoo.sh/self-hosting or a separate SaaS-compatible path.

The product-category hierarchy for festival procurement and ticket sales is
present. Analytic applicability is now configured and live-verified: Ticketkatalog
sales orders and customer invoices require the `Project Plan`, `Kostenbereiche`,
and `Kostenpositionen` dimensions, scoped to `OpenBeatz / Ticketkatalog`.
Procurement orders and vendor bills retain their existing mandatory analytic
dimensions. This is a guardrail only; it does not enable ticket sales, set
prices/taxes/revenue accounts, import buyers, or prove the live revenue posting
workflow. The live **purchase-product** list still has five entries, of which
`Hackschnitzel` is the sole festival-specific purchasable item. It is configured
as **Güter**, not as a service. Separately, the non-saleable ticket staging
catalog now has **20 templates and 125 variants**; all remain non-saleable
(`sale_ok = false`) and at zero price. The 119 intended variant-reference corrections have been
saved and verified against all 119 Odoo records. The prepared
[TicketPAY reconciliation workbook](../outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096/TicketPAY_OB27_Artikelabgleich.xlsx)
contains 330 OB27 source products, but no TicketPAY customers or orders were
fetched and no source-to-Odoo order or accounting sync is active. The workbook
marks 10 mappings for review; price currency and tax treatment also need
confirmation before activating sales.
The workbook now also suggests `OB26-26-15-023` for 220 paid-ticket product
stages and `OB26-26-15-024` for 14 free-ticket stages; 96 other product stages
stay without an Erlösposition pending business review. These are mapping
suggestions only, not approved revenue plans or postings. The
[TicketPAY customer and ticket-sales workflow](odoo-ticketpay-ticket-sales-workflow.md)
documents the proposed partner model and the remaining controls.

The supplied blank planning workbook contains no line-level 2026 budget
amounts, and the 213-line Odoo export has `budget_amount = 0` for every line.
Its isolated EUR 1.1m figure belongs to a 2025-headed summary, not to an
approved OB26 line. No estimates were entered into the real OB26 budget; use
the isolated demo budget for the EUR 250 report walkthrough only.

The [budget operating guide](odoo-ob26-budget-operation.md) explains how a
real purchase order, vendor bill, plan revision, and analytic report should
be handled after approval.

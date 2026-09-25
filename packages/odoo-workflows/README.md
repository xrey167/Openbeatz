# Odoo workflows

Odoo-specific integration and mapping services. This package is deliberately separate from `@openbeatz/odoo-client`, which only owns JSON-RPC communication.

## API

`OdooStandardAdapter` is a convenience workflow for standard Odoo modules. It resolves external identities and translates integration inputs into Odoo model writes. Use it from a source-to-Odoo workflow; do not import it from the Odoo client endpoint API.

## Odoo 19 analytic budgets

The default budget models are `budget.analytic` and `budget.line`. A budget line is scoped by the festival project account (`account_id`), a cost-area analytic account, and a cost-position analytic account; `budget_amount` contains the amount for that line. Odoo generates the technical analytic-dimension field names from the root analytic-plan IDs in each database. The adapter reads those root IDs from the selected accounts and verifies the generated fields against Odoo model metadata before creating the line, so it does not assume fixed IDs such as `x_plan7_id` or `x_plan8_id`. The cost-area and cost-position accounts must belong to different analytic root plans.

```ts
const budgetId = await adapter.budgeting.createBudget({
  name: "Festivalbudget OB26 2026",
  dateFrom: "2026-01-01",
  dateTo: "2026-12-31"
});

await adapter.budgeting.createBudgetLine({
  budgetId,
  projectAccountId,
  costAreaAccountId,
  costPositionAccountId,
  budgetAmount
});
```

Budget periods and all three analytic account IDs are runtime-validated. The adapter does not allocate amounts; callers must provide source-backed amounts for each budget line.

# Asana to Odoo workspace migration

`@openbeatz/asana-to-odoo` is a one-way migration workflow. It can only read
from an `AsanaClient` and delegates Odoo writes to an explicit migration target
port; it never exposes a source write operation.

Run every team migration in this order:

1. Inventory the workspace or project.
2. Run a dry run and resolve review records.
3. Run the baseline import.
4. Freeze legacy writes, then import the final delta.
5. Reconcile the run before making the legacy project read-only.

Persist run and item records in `openbeatz.workspace.migration.*`. Use an OAuth
token from the platform secret store and request only the read scopes needed by
the selected Asana workspaces.

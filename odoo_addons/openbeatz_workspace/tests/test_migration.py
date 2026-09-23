from odoo.exceptions import ValidationError
from odoo.tests.common import TransactionCase


class TestWorkspaceMigration(TransactionCase):
    def test_imported_item_requires_target(self):
        run = self.env["openbeatz.workspace.migration.run"].create(
            {
                "name": "Pilot baseline",
                "source": "asana",
                "mode": "baseline",
                "correlation_id": "pilot-1",
                "source_scope": "workspace-1",
            }
        )
        with self.assertRaises(ValidationError):
            self.env["openbeatz.workspace.migration.item"].create(
                {
                    "run_id": run.id,
                    "entity_type": "task",
                    "external_id": "task-1",
                    "source_url": "https://app.asana.com/0/1/1",
                    "mapping_state": "created",
                }
            )

    def test_reconcile_requires_review_resolution(self):
        run = self.env["openbeatz.workspace.migration.run"].create(
            {
                "name": "Pilot baseline",
                "source": "dropbox",
                "mode": "baseline",
                "state": "running",
                "correlation_id": "pilot-2",
                "source_scope": "/Pilot",
            }
        )
        self.env["openbeatz.workspace.migration.review"].create(
            {"run_id": run.id, "category": "source_access", "message": "File needs access"}
        )
        with self.assertRaises(ValidationError):
            run.action_mark_reconciled()

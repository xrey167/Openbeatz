from datetime import datetime, time, timedelta, timezone

from odoo import fields
from odoo.exceptions import AccessError
from odoo.tests.common import TransactionCase


class TestWorkspaceMyWork(TransactionCase):
    def setUp(self):
        super().setUp()
        self.project = self.env["project.project"].create({"name": "Pilot workspace"})
        self.local_now = fields.Datetime.context_timestamp(
            self.env["openbeatz.workspace.my_work"], fields.Datetime.now()
        )
        self.today = self.local_now.date()

    def _create_task(self, name, due_in_days=None, assigned=True, assignee=None):
        values = {"name": name, "project_id": self.project.id}
        if due_in_days is not None:
            local_deadline = self.env.tz.localize(
                datetime.combine(
                    self.today + timedelta(days=due_in_days), time(23, 30)
                ),
                is_dst=False,
            )
            values["date_deadline"] = fields.Datetime.to_string(
                local_deadline.astimezone(timezone.utc).replace(tzinfo=None)
            )
        if assigned:
            values["user_ids"] = [(6, 0, [(assignee or self.env.user).id])]
        return self.env["project.task"].create(values)

    def test_summary_returns_only_current_users_tasks_in_attention_and_upcoming_sections(self):
        overdue = self._create_task("Send pilot brief", -1)
        upcoming = self._create_task("Review migration report", 3)
        predecessor = self._create_task("Approve pilot plan", 1, assigned=False)
        blocked = self._create_task("Start pilot", 2)
        blocked.write({"depend_on_ids": [(4, predecessor.id)]})
        self._create_task("Another user's task", 1, assigned=False)
        not_due_soon = self._create_task("Not due this week", 8)
        due_late_on_day_seven = self._create_task("Due late on day seven", 7)
        no_deadline = self._create_task("No deadline")

        summary = self.env["openbeatz.workspace.my_work"].get_current_user_summary()

        self.assertEqual(
            [item["id"] for item in summary["attention"]], [overdue.id, blocked.id]
        )
        self.assertEqual(
            [item["id"] for item in summary["upcoming"]],
            [upcoming.id, due_late_on_day_seven.id, no_deadline.id],
        )
        self.assertTrue(summary["attention"][1]["isBlocked"])
        self.assertNotIn(
            not_due_soon.id,
            [item["id"] for section in summary.values() for item in section],
        )
        self.assertEqual(summary["attention"][0]["project"]["id"], self.project.id)

    def test_non_workspace_user_cannot_read_summary(self):
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Non-workspace user",
                "login": "non-workspace-user@example.test",
                "group_ids": [(6, 0, [self.env.ref("base.group_user").id])],
            }
        )

        with self.assertRaises(AccessError):
            self.env["openbeatz.workspace.my_work"].with_user(
                user
            ).get_current_user_summary()

    def test_summary_honors_project_task_record_rules(self):
        workspace_group = self.env.ref(
            "openbeatz_workspace.group_openbeatz_workspace_user"
        )
        project_user_group = self.env.ref("project.group_project_user")
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Workspace task user",
                "login": "workspace-task-user@example.test",
                "group_ids": [
                    (6, 0, [workspace_group.id, project_user_group.id])
                ],
            }
        )
        visible = self._create_task("Visible task", 1, assignee=user)
        hidden = self._create_task("Restricted task", 1, assignee=user)
        self.env["ir.rule"].create(
            {
                "name": "Hide restricted My Work task",
                "model_id": self.env.ref("project.model_project_task").id,
                "domain_force": "[('id', '!=', %d)]" % hidden.id,
                "global": True,
                "perm_read": True,
                "perm_write": False,
                "perm_create": False,
                "perm_unlink": False,
            }
        )

        summary = self.env["openbeatz.workspace.my_work"].with_user(
            user
        ).get_current_user_summary()

        returned_ids = [item["id"] for section in summary.values() for item in section]
        self.assertIn(visible.id, returned_ids)
        self.assertNotIn(hidden.id, returned_ids)

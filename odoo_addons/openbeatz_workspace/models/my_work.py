from datetime import datetime, time, timedelta, timezone

from odoo import _, api, fields, models
from odoo.exceptions import AccessError


class OpenBeatzWorkspaceMyWork(models.AbstractModel):
    _name = "openbeatz.workspace.my_work"
    _description = "OpenBeatz Workspace My Work"

    _SUMMARY_LIMIT = 50
    _UPCOMING_DAYS = 7

    @api.model
    def _assert_workspace_access(self):
        if self.env.is_superuser() or any(
            self.env.user.has_group(group)
            for group in (
                "openbeatz_workspace.group_openbeatz_workspace_user",
                "openbeatz_workspace.group_openbeatz_workspace_manager",
                "openbeatz_workspace.group_openbeatz_workspace_integrator",
            )
        ):
            return
        raise AccessError(_("Only OpenBeatz Workspace users may open My Work."))

    @api.model
    def _task_is_blocked(self, task):
        return task.is_blocked_by_dependences()

    @api.model
    def _task_summary(self, task, today):
        local_deadline = (
            fields.Datetime.context_timestamp(self, task.date_deadline)
            if task.date_deadline
            else False
        )
        deadline = (
            fields.Datetime.to_string(local_deadline.replace(tzinfo=None))
            if local_deadline
            else False
        )
        blocked = self._task_is_blocked(task)
        project = (
            {"id": task.project_id.id, "name": task.project_id.display_name}
            if task.project_id
            else False
        )
        return {
            "id": task.id,
            "name": task.display_name,
            "project": project,
            "deadline": deadline,
            "priority": task.priority,
            "stage": task.stage_id.display_name,
            "isBlocked": blocked,
            "needsAttention": bool(blocked or (local_deadline and local_deadline.date() <= today)),
        }

    @api.model
    def get_current_user_summary(self):
        """Return a bounded, record-rule-filtered task summary for the current user."""
        self._assert_workspace_access()
        task_model = self.env["project.task"]
        task_model.check_access_rights("read")
        local_now = fields.Datetime.context_timestamp(self, fields.Datetime.now())
        today = local_now.date()
        horizon = fields.Datetime.to_string(
            self.env.tz.localize(
                datetime.combine(
                    today + timedelta(days=self._UPCOMING_DAYS), time.max
                ),
                is_dst=False,
            )
            .astimezone(timezone.utc)
            .replace(tzinfo=None)
        )
        tasks = task_model.search(
            [
                ("active", "=", True),
                ("user_ids", "in", self.env.user.id),
                "|",
                ("date_deadline", "=", False),
                ("date_deadline", "<=", horizon),
            ],
            limit=self._SUMMARY_LIMIT,
            order="date_deadline asc, priority desc, id",
        )
        rows = [self._task_summary(task, today) for task in tasks]
        rows.sort(
            key=lambda row: (
                not row["needsAttention"],
                row["deadline"] or "9999-12-31",
                -int(row["priority"] or 0),
                row["id"],
            )
        )
        return {
            "attention": [row for row in rows if row["needsAttention"]],
            "upcoming": [row for row in rows if not row["needsAttention"]],
        }

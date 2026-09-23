from odoo import _, api, fields, models
from odoo.exceptions import AccessError


class OpenBeatzMarketingWorkbench(models.TransientModel):
    _name = "openbeatz.marketing.workbench"
    _description = "OpenBeatz Marketing Workbench"

    pending_approval_count = fields.Integer(readonly=True)
    open_dedupe_review_count = fields.Integer(readonly=True)
    open_dead_letter_count = fields.Integer(readonly=True)
    open_delivery_alert_count = fields.Integer(readonly=True)
    claimed_outbox_count = fields.Integer(readonly=True)

    @api.model
    def _assert_workbench_access(self):
        allowed = (
            self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_manager")
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_operations")
        )
        if not allowed:
            raise AccessError(_("Only Marketing Managers or Marketing Operations may open the workbench."))

    @api.model
    def default_get(self, field_list):
        self._assert_workbench_access()
        values = super().default_get(field_list)
        models_by_field = {
            "pending_approval_count": ("openbeatz.marketing.campaign", [("state", "=", "pending_approval")]),
            "open_dedupe_review_count": ("openbeatz.marketing.dedupe.review", [("state", "=", "pending")]),
            "open_dead_letter_count": ("openbeatz.marketing.dead.letter", [("state", "=", "open")]),
            "open_delivery_alert_count": ("openbeatz.marketing.delivery.alert", [("state", "=", "open")]),
            "claimed_outbox_count": ("openbeatz.marketing.campaign.outbox", [("state", "=", "claimed")]),
        }
        for field_name in field_list:
            model_name, domain = models_by_field.get(field_name, (False, False))
            if model_name:
                values[field_name] = self.env[model_name].sudo().search_count(domain)
        return values

    @api.model
    def action_open_workbench(self):
        self._assert_workbench_access()
        count_fields = [
            "pending_approval_count",
            "open_dedupe_review_count",
            "open_dead_letter_count",
            "open_delivery_alert_count",
            "claimed_outbox_count",
        ]
        workbench = self.create(self.default_get(count_fields))
        return {
            "type": "ir.actions.act_window",
            "name": _("Marketing Workbench"),
            "res_model": self._name,
            "res_id": workbench.id,
            "view_mode": "form",
            "target": "current",
        }

    def _queue_action(self, name, model, domain):
        self.ensure_one()
        self._assert_workbench_access()
        return {
            "type": "ir.actions.act_window",
            "name": name,
            "res_model": model,
            "view_mode": "list,form",
            "domain": domain,
            "target": "current",
        }

    def action_open_pending_approvals(self):
        return self._queue_action(_("Campaigns Awaiting Approval"), "openbeatz.marketing.campaign", [("state", "=", "pending_approval")])

    def action_open_dedupe_reviews(self):
        return self._queue_action(_("Open Identity Reviews"), "openbeatz.marketing.dedupe.review", [("state", "=", "pending")])

    def action_open_dead_letters(self):
        return self._queue_action(_("Open Dead Letters"), "openbeatz.marketing.dead.letter", [("state", "=", "open")])

    def action_open_delivery_alerts(self):
        return self._queue_action(_("Open Delivery Alerts"), "openbeatz.marketing.delivery.alert", [("state", "=", "open")])

    def action_open_claimed_outbox(self):
        return self._queue_action(_("Claimed Deliveries"), "openbeatz.marketing.campaign.outbox", [("state", "=", "claimed")])

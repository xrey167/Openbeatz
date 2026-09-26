from odoo import _, api, fields, models
from odoo.exceptions import AccessError, MissingError, ValidationError


class OpenBeatzMarketingWorkbench(models.TransientModel):
    _name = "openbeatz.marketing.workbench"
    _description = "OpenBeatz Marketing Workbench"

    pending_approval_count = fields.Integer(readonly=True)
    open_dedupe_review_count = fields.Integer(readonly=True)
    open_dead_letter_count = fields.Integer(readonly=True)
    open_delivery_alert_count = fields.Integer(readonly=True)
    claimed_outbox_count = fields.Integer(readonly=True)
    expired_claim_count = fields.Integer(readonly=True)
    failed_outbox_count = fields.Integer(readonly=True)
    open_delivery_reply_count = fields.Integer(readonly=True)
    active_suppression_count = fields.Integer(readonly=True)

    @api.model
    def _assert_workbench_access(self):
        allowed = (
            self.env.is_superuser()
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_manager")
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_operations")
        )
        if not allowed:
            raise AccessError(_("Only Marketing Managers or Marketing Operations may open the workbench."))

    @api.model
    def _assert_sidecar_access(self):
        """Keep the experimental, global sidecar limited to system administrators."""
        if not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may open the OpenBeatz sidecar."))

    @api.model
    def get_sidecar_context(self, model_name=False, record_id=False):
        """Return a deliberately small, server-authorized context for the active Odoo record."""
        self._assert_sidecar_access()
        if model_name != "openbeatz.marketing.campaign" or not record_id:
            return {"capability": "unsupported"}
        return self.get_campaign_context(record_id)

    @api.model
    def get_campaign_context(self, campaign_id):
        """Build Campaign Studio data without disclosing individual recipient records."""
        self._assert_sidecar_access()
        if isinstance(campaign_id, bool) or not isinstance(campaign_id, int) or campaign_id <= 0:
            raise ValidationError(_("A valid campaign ID is required."))

        campaign = self.env["openbeatz.marketing.campaign"].browse(campaign_id).exists()
        if not campaign:
            raise MissingError(_("The requested campaign no longer exists."))
        # Odoo 18 replaced the split model/record checks with one operation
        # check. Keep the legacy route for the Odoo 15-17 support window.
        if hasattr(campaign, "check_access"):
            campaign.check_access("read")
        else:
            campaign.check_access_rights("read")
            campaign.check_access_rule("read")

        audience_model = self.env["openbeatz.marketing.campaign.recipient"]
        audience_domain = [("campaign_id", "=", campaign.id), ("revision", "=", campaign.revision)]
        audience = {
            "total": audience_model.search_count(audience_domain),
            "eligible": audience_model.search_count(audience_domain + [("snapshot_status", "=", "eligible")]),
            "blocked": audience_model.search_count(audience_domain + [("snapshot_status", "=", "blocked")]),
            "unknown": audience_model.search_count(audience_domain + [("snapshot_status", "=", "unknown")]),
        }
        policy = campaign._delivery_policy()
        blockers = self._campaign_blockers(campaign, audience["total"], policy)
        return {
            "capability": "supported",
            "campaign": {
                "id": campaign.id,
                "name": campaign.name,
                "code": campaign.code,
                "state": campaign.state,
                "revision": campaign.revision,
            },
            "audience": audience,
            "deliveryPolicy": {
                "state": "missing" if not policy else "active" if policy.active else "inactive",
                "mode": policy.mode if policy else False,
            },
            "blockers": blockers,
            "actions": {"prepareAudience": campaign.state in {"draft", "pending_approval"}},
        }

    @api.model
    def _campaign_blockers(self, campaign, audience_count, policy):
        """Name only blockers that follow from the campaign's existing delivery rules."""
        blockers = []
        if audience_count == 0:
            blockers.append("audience_not_prepared")
        if not policy:
            blockers.append("delivery_policy_missing")
        elif not policy.active:
            blockers.append("delivery_policy_inactive")
        elif policy.mode == "disabled":
            blockers.append("delivery_policy_disabled")
        elif campaign.delivery_mode == "event_triggered" and policy.mode != "external_outbox":
            blockers.append("event_trigger_requires_external_outbox")
        elif campaign.delivery_mode == "broadcast" and policy.mode == "odoo_mailing" and not campaign.mailing_id:
            blockers.append("broadcast_requires_mailing")
        return blockers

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
            "expired_claim_count": (
                "openbeatz.marketing.campaign.outbox",
                [("state", "=", "claimed"), ("claim_expires_at", "<=", fields.Datetime.now())],
            ),
            "failed_outbox_count": ("openbeatz.marketing.campaign.outbox", [("state", "=", "failed")]),
            "open_delivery_reply_count": ("openbeatz.marketing.delivery.reply", [("state", "!=", "resolved")]),
            "active_suppression_count": ("openbeatz.marketing.suppression", [("active", "=", True)]),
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
            "expired_claim_count",
            "failed_outbox_count",
            "open_delivery_reply_count",
            "active_suppression_count",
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

    def action_open_expired_claims(self):
        return self._queue_action(
            _("Expired Delivery Claims"),
            "openbeatz.marketing.campaign.outbox",
            [("state", "=", "claimed"), ("claim_expires_at", "<=", fields.Datetime.now())],
        )

    def action_open_failed_outbox(self):
        return self._queue_action(
            _("Provider-Failed Deliveries"),
            "openbeatz.marketing.campaign.outbox",
            [("state", "=", "failed")],
        )

    def action_open_delivery_replies(self):
        return self._queue_action(
            _("Unresolved Delivery Replies"),
            "openbeatz.marketing.delivery.reply",
            [("state", "!=", "resolved")],
        )

    def action_open_active_suppressions(self):
        return self._queue_action(
            _("Active Delivery Suppressions"),
            "openbeatz.marketing.suppression",
            [("active", "=", True)],
        )

    def action_reclaim_expired_claims(self):
        self.ensure_one()
        self._assert_workbench_access()
        if not self.env.is_superuser() and not self.env.user.has_group(
            "openbeatz_marketing_core.group_openbeatz_marketing_operations"
        ):
            raise AccessError(_("Only Marketing Operations may requeue expired delivery claims."))
        reclaimed = self.env["openbeatz.marketing.campaign.outbox"].sudo()._cron_reclaim_expired_claims()
        return {
            "type": "ir.actions.client",
            "tag": "display_notification",
            "params": {
                "title": _("Expired delivery claims requeued"),
                "message": _("%s expired delivery claim(s) were returned to the queue.") % reclaimed,
                "type": "success",
                "sticky": False,
            },
        }

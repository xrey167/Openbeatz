import hashlib

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzMarketingDeliveryReply(models.Model):
    """A privacy-preserving operations queue for provider reply events.

    Providers retain the message body in their protected mailbox or event vault.
    Odoo stores only the delivery-event reference, the responsible operator, and
    the auditable handling state.  This avoids turning the marketing profile
    into a second, uncontrolled mail store while making every reply actionable.
    """

    _name = "openbeatz.marketing.delivery.reply"
    _description = "OpenBeatz Marketing Delivery Reply"
    _order = "state, occurred_at desc, id desc"

    _STATE_SELECTION = [
        ("new", "New"),
        ("assigned", "Assigned"),
        ("resolved", "Resolved"),
    ]

    delivery_event_id = fields.Many2one(
        "openbeatz.marketing.delivery.event", required=True, ondelete="restrict", index=True, readonly=True
    )
    partner_id = fields.Many2one(related="delivery_event_id.partner_id", store=True, readonly=True, index=True)
    source = fields.Char(related="delivery_event_id.source", store=True, readonly=True, index=True)
    channel = fields.Selection(related="delivery_event_id.channel", store=True, readonly=True, index=True)
    message_reference = fields.Char(related="delivery_event_id.message_reference", store=True, readonly=True)
    payload_reference = fields.Char(related="delivery_event_id.payload_reference", store=True, readonly=True)
    occurred_at = fields.Datetime(related="delivery_event_id.occurred_at", store=True, readonly=True, index=True)
    state = fields.Selection(_STATE_SELECTION, required=True, default="new", readonly=True, index=True)
    assigned_to = fields.Many2one("res.users", readonly=True, ondelete="set null", index=True)
    assigned_at = fields.Datetime(readonly=True)
    resolution_summary = fields.Text(
        help="Short operational outcome only. Do not copy raw provider message content into Odoo."
    )
    resolved_at = fields.Datetime(readonly=True)
    resolved_by = fields.Many2one("res.users", readonly=True, ondelete="set null")
    transition_ids = fields.One2many(
        "openbeatz.marketing.delivery.reply.transition", "reply_id", string="Handling audit"
    )
    transition_count = fields.Integer(compute="_compute_transition_count")

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_delivery_reply_event_unique = named_constraint(
            "openbeatz_delivery_reply_event_unique",
            "UNIQUE(delivery_event_id)",
            "A provider reply may only have one operations queue entry.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_delivery_reply_event_unique",
                "unique(delivery_event_id)",
                "A provider reply may only have one operations queue entry.",
            )
        ]

    @api.model_create_multi
    def create(self, vals_list):
        if not (self.env.su and self.env.context.get("openbeatz_delivery_reply_controlled")):
            raise AccessError(_("Reply queue entries are created only from authenticated delivery events."))
        return super().create(vals_list)

    def write(self, vals):
        if self.env.su and self.env.context.get("openbeatz_delivery_reply_controlled"):
            return super().write(vals)
        if set(vals) == {"resolution_summary"}:
            self._assert_operations_user()
            for reply in self:
                if reply.state != "assigned" or reply.assigned_to != self.env.user:
                    raise AccessError(_("Only the assigned operator may update a reply-resolution summary."))
            return super().write(vals)
        raise AccessError(_("Use the controlled reply-queue actions to change handling state or ownership."))

    def unlink(self):
        raise AccessError(_("Reply queue entries are retained as delivery-operation evidence."))

    @api.depends("transition_ids")
    def _compute_transition_count(self):
        for reply in self:
            reply.transition_count = len(reply.transition_ids)

    def _assert_operations_user(self):
        if self.env.is_superuser():
            return
        if not (
            self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_operations")
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        ):
            raise AccessError(_("Only Marketing Operations or a Marketing Manager may handle provider replies."))

    def _lock_for_transition(self):
        self.ensure_one()
        self.env.cr.execute(
            "SELECT id FROM openbeatz_marketing_delivery_reply WHERE id = %s FOR UPDATE", [self.id]
        )
        if not self.env.cr.fetchone():
            raise UserError(_("This reply queue entry no longer exists."))
        self.invalidate_recordset()

    def _record_transition(self, from_state, to_state, action):
        self.ensure_one()
        note_hash = hashlib.sha256((self.resolution_summary or "").encode("utf-8")).hexdigest()
        self.env["openbeatz.marketing.delivery.reply.transition"].sudo().with_context(
            openbeatz_delivery_reply_controlled=True
        ).create(
            {
                "reply_id": self.id,
                "actor_id": self.env.user.id,
                "from_state": from_state or False,
                "to_state": to_state,
                "action": action,
                "resolution_summary_hash": note_hash,
            }
        )
        self.invalidate_recordset(["transition_ids", "transition_count"])

    @api.model
    def create_from_delivery(self, delivery):
        if delivery.event_type != "reply":
            raise ValidationError(_("Only provider reply events can enter the reply queue."))
        existing = self.sudo().search([("delivery_event_id", "=", delivery.id)], limit=1)
        if existing:
            return existing
        reply = self.sudo().with_context(openbeatz_delivery_reply_controlled=True).create(
            {"delivery_event_id": delivery.id}
        )
        reply._record_transition(False, "new", "received_from_provider")
        return reply

    def action_take(self):
        self._assert_operations_user()
        for reply in self:
            reply._lock_for_transition()
            if reply.state != "new":
                raise ValidationError(_("Only a new provider reply can be taken for handling."))
            reply.sudo().with_context(openbeatz_delivery_reply_controlled=True).write(
                {
                    "state": "assigned",
                    "assigned_to": self.env.user.id,
                    "assigned_at": fields.Datetime.now(),
                }
            )
            reply._record_transition("new", "assigned", "taken")
        return True

    def action_resolve(self):
        self._assert_operations_user()
        for reply in self:
            reply._lock_for_transition()
            if reply.state != "assigned" or reply.assigned_to != self.env.user:
                raise AccessError(_("Only the assigned operator can resolve a provider reply."))
            if not (reply.resolution_summary or "").strip():
                raise ValidationError(_("Record a short operational resolution summary before resolving this reply."))
            reply.sudo().with_context(openbeatz_delivery_reply_controlled=True).write(
                {
                    "state": "resolved",
                    "resolved_at": fields.Datetime.now(),
                    "resolved_by": self.env.user.id,
                }
            )
            reply._record_transition("assigned", "resolved", "resolved")
        return True

    def action_reopen(self):
        self._assert_operations_user()
        for reply in self:
            reply._lock_for_transition()
            if reply.state != "resolved":
                raise ValidationError(_("Only a resolved provider reply can be reopened."))
            reply.sudo().with_context(openbeatz_delivery_reply_controlled=True).write(
                {
                    "state": "new",
                    "assigned_to": False,
                    "assigned_at": False,
                    "resolution_summary": False,
                    "resolved_at": False,
                    "resolved_by": False,
                }
            )
            reply._record_transition("resolved", "new", "reopened")
        return True


class OpenBeatzMarketingDeliveryReplyTransition(models.Model):
    _name = "openbeatz.marketing.delivery.reply.transition"
    _description = "OpenBeatz Marketing Delivery Reply Handling Audit"
    _order = "id desc"

    reply_id = fields.Many2one(
        "openbeatz.marketing.delivery.reply", required=True, readonly=True, ondelete="restrict", index=True
    )
    actor_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict")
    from_state = fields.Selection(OpenBeatzMarketingDeliveryReply._STATE_SELECTION, readonly=True)
    to_state = fields.Selection(OpenBeatzMarketingDeliveryReply._STATE_SELECTION, required=True, readonly=True)
    action = fields.Char(required=True, readonly=True)
    resolution_summary_hash = fields.Char(required=True, readonly=True)
    occurred_at = fields.Datetime(required=True, readonly=True, default=fields.Datetime.now)

    @api.model_create_multi
    def create(self, vals_list):
        if not (self.env.su and self.env.context.get("openbeatz_delivery_reply_controlled")):
            raise AccessError(_("Reply handling audit is created only by controlled reply actions."))
        return super().create(vals_list)

    def write(self, vals):
        raise AccessError(_("Reply handling audit entries are immutable."))

    def unlink(self):
        raise AccessError(_("Reply handling audit entries cannot be deleted."))

from odoo import fields, models

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzEventEngagement(models.Model):
    _name = "openbeatz.marketing.event.engagement"
    _description = "OpenBeatz Event Engagement"
    _order = "occurred_at desc, id desc"

    source = fields.Char(required=True, index=True)
    external_id = fields.Char(required=True, index=True)
    engagement_type = fields.Selection(
        [
            ("purchase", "Purchase"),
            ("cancellation", "Cancellation"),
            ("check_in", "Check-in"),
            ("event_started", "Event Started"),
            ("event_ended", "Event Ended"),
            ("product", "Product Activity"),
        ],
        required=True,
        index=True,
    )
    partner_id = fields.Many2one("res.partner", required=True, index=True, ondelete="restrict")
    event_id = fields.Many2one("event.event", index=True, ondelete="set null")
    product_id = fields.Many2one("product.product", index=True, ondelete="set null")
    event_external_id = fields.Char(index=True)
    product_external_id = fields.Char(index=True)
    ticket_external_id = fields.Char(index=True)
    order_external_id = fields.Char(index=True)
    revenue_amount = fields.Float()
    currency_code = fields.Char(size=3)
    occurred_at = fields.Datetime(required=True, index=True)
    payload_reference = fields.Char()
    version_or_hash = fields.Char(required=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_event_engagement_unique = named_constraint(
            "openbeatz_event_engagement_unique",
            "UNIQUE(source, engagement_type, external_id)",
            "An engagement may only be projected once for its source event.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_event_engagement_unique",
                "unique(source, engagement_type, external_id)",
                "An engagement may only be projected once for its source event.",
            )
        ]

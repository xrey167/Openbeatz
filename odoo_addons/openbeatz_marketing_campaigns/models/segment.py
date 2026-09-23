from odoo import fields, models


class OpenBeatzMarketingSegment(models.Model):
    _name = "openbeatz.marketing.segment"
    _description = "OpenBeatz Dynamic Marketing Segment"
    _order = "name"

    name = fields.Char(required=True)
    active = fields.Boolean(default=True)
    engagement_type = fields.Selection(
        [
            ("purchase", "Purchase"),
            ("cancellation", "Cancellation"),
            ("check_in", "Check-in"),
            ("event_started", "Event Started"),
            ("event_ended", "Event Ended"),
            ("product", "Product Activity"),
        ],
        index=True,
    )
    event_id = fields.Many2one("event.event", index=True, ondelete="set null")
    product_id = fields.Many2one("product.product", index=True, ondelete="set null")
    minimum_revenue = fields.Float()
    occurred_since = fields.Datetime(index=True)
    occurred_until = fields.Datetime(index=True)
    member_count = fields.Integer(compute="_compute_member_count")

    def _engagement_domain(self):
        self.ensure_one()
        domain = []
        if self.engagement_type:
            domain.append(("engagement_type", "=", self.engagement_type))
        if self.event_id:
            domain.append(("event_id", "=", self.event_id.id))
        if self.product_id:
            domain.append(("product_id", "=", self.product_id.id))
        if self.minimum_revenue:
            domain.append(("revenue_amount", ">=", self.minimum_revenue))
        if self.occurred_since:
            domain.append(("occurred_at", ">=", self.occurred_since))
        if self.occurred_until:
            domain.append(("occurred_at", "<=", self.occurred_until))
        return domain

    def resolve_partners(self):
        self.ensure_one()
        engagements = self.env["openbeatz.marketing.event.engagement"].search(
            self._engagement_domain()
        )
        return engagements.mapped("partner_id")

    def _compute_member_count(self):
        for segment in self:
            segment.member_count = len(segment.resolve_partners())

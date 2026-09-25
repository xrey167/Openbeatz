from odoo import fields, models
from odoo.exceptions import UserError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzMarketingSourceRecord(models.Model):
    _name = "openbeatz.marketing.source.record"
    _description = "OpenBeatz Marketing Source Record"
    _order = "occurred_at desc, id desc"

    source = fields.Selection(
        [("get", "GET"), ("ticketpay", "TicketPAY")], required=True, index=True, readonly=True
    )
    entity_type = fields.Selection(
        [("event", "Event"), ("product", "Product"), ("order", "Order")],
        required=True,
        index=True,
        readonly=True,
    )
    external_id = fields.Char(required=True, index=True, readonly=True)
    name = fields.Char(required=True, index=True, readonly=True)
    occurred_at = fields.Datetime(required=True, index=True, readonly=True)
    version_or_hash = fields.Char(required=True, readonly=True)
    starts_at = fields.Datetime(readonly=True)
    ends_at = fields.Datetime(readonly=True)
    product_type = fields.Char(readonly=True)
    barcode = fields.Char(readonly=True, index=True)
    listed_amount_cents = fields.Integer(readonly=True)
    paid = fields.Boolean(readonly=True)
    event_external_id = fields.Char(readonly=True, index=True)
    event_record_id = fields.Many2one(
        "openbeatz.marketing.source.record", readonly=True, ondelete="set null", index=True
    )
    partner_id = fields.Many2one("res.partner", readonly=True, ondelete="set null", index=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_source_record_unique = named_constraint(
            "openbeatz_source_record_unique",
            "UNIQUE(source, entity_type, external_id)",
            "A source record may only be imported once.",
        )
        _openbeatz_source_event_dates_valid = named_constraint(
            "openbeatz_source_event_dates_valid",
            "CHECK(entity_type != 'event' OR (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at))",
            "An event needs a valid start and end time.",
        )
        _openbeatz_source_order_paid = named_constraint(
            "openbeatz_source_order_paid",
            "CHECK(entity_type != 'order' OR paid = TRUE)",
            "Only explicitly paid orders may be projected as purchases.",
        )
        _openbeatz_source_listed_amount_nonnegative = named_constraint(
            "openbeatz_source_listed_amount_nonnegative",
            "CHECK(listed_amount_cents IS NULL OR listed_amount_cents >= 0)",
            "A listed source amount cannot be negative.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_source_record_unique",
                "unique(source, entity_type, external_id)",
                "A source record may only be imported once.",
            ),
            (
                "openbeatz_source_event_dates_valid",
                "CHECK(entity_type != 'event' OR (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at))",
                "An event needs a valid start and end time.",
            ),
            (
                "openbeatz_source_order_paid",
                "CHECK(entity_type != 'order' OR paid = TRUE)",
                "Only explicitly paid orders may be projected as purchases.",
            ),
            (
                "openbeatz_source_listed_amount_nonnegative",
                "CHECK(listed_amount_cents IS NULL OR listed_amount_cents >= 0)",
                "A listed source amount cannot be negative.",
            ),
        ]

    def write(self, vals):
        raise UserError("Source records are updated only through the audited ingestion service.")

    def _write_from_ingestion(self, vals):
        return super(OpenBeatzMarketingSourceRecord, self).write(vals)

    def unlink(self):
        raise UserError("Source records are audit history and cannot be deleted.")

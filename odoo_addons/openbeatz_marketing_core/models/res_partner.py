import re

from odoo import api, fields, models


def _normalize_email(value):
    return (value or "").strip().casefold()


def _normalize_phone(value):
    # The integration deliberately does not guess country prefixes. Only an
    # exact digit-only representation can qualify as a cross-source match.
    return re.sub(r"\D", "", value or "")


class ResPartner(models.Model):
    _inherit = "res.partner"

    openbeatz_marketing_email_normalized = fields.Char(
        compute="_compute_openbeatz_marketing_identifiers",
        store=True,
        index=True,
        readonly=True,
    )
    openbeatz_marketing_phone_normalized = fields.Char(
        compute="_compute_openbeatz_marketing_identifiers",
        store=True,
        index=True,
        readonly=True,
    )

    @api.depends("email", "phone", "mobile")
    def _compute_openbeatz_marketing_identifiers(self):
        for partner in self:
            partner.openbeatz_marketing_email_normalized = _normalize_email(partner.email)
            partner.openbeatz_marketing_phone_normalized = _normalize_phone(
                partner.mobile or partner.phone
            )

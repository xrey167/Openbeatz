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

    # ``mobile`` was not present on the Odoo 19 community model used by the
    # integration harness.  Keep the dependency list to fields guaranteed by
    # our supported Odoo versions; the optional field is still folded in below
    # when an edition provides it.
    @api.depends("email", "phone")
    def _compute_openbeatz_marketing_identifiers(self):
        for partner in self:
            partner.openbeatz_marketing_email_normalized = _normalize_email(partner.email)
            mobile = partner.mobile if "mobile" in partner._fields else False
            partner.openbeatz_marketing_phone_normalized = _normalize_phone(
                mobile or partner.phone
            )

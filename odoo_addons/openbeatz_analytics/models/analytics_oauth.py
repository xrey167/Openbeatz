from odoo import fields, models


class OpenBeatzAnalyticsOidcProvider(models.Model):
    _inherit = "openbeatz.ai.oauth.provider"

    code = fields.Selection(
        selection_add=[("openbeatz_analytics", "OpenBeatz Analytics")],
        ondelete={"openbeatz_analytics": "set default"},
    )

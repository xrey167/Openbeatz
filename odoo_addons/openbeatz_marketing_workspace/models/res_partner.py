from odoo import api, fields, models


class ResPartner(models.Model):
    _inherit = "res.partner"

    openbeatz_marketing_consent_ledger_ids = fields.One2many(
        "openbeatz.marketing.consent.ledger", "partner_id", string="Consent Ledger"
    )
    openbeatz_marketing_suppression_ids = fields.One2many(
        "openbeatz.marketing.suppression", "partner_id", string="Suppressions"
    )
    openbeatz_marketing_delivery_event_ids = fields.One2many(
        "openbeatz.marketing.delivery.event", "partner_id", string="Delivery Events"
    )
    openbeatz_marketing_engagement_ids = fields.One2many(
        "openbeatz.marketing.event.engagement", "partner_id", string="Event Engagement"
    )
    openbeatz_marketing_campaign_recipient_ids = fields.One2many(
        "openbeatz.marketing.campaign.recipient", "partner_id", string="Campaign Audiences"
    )
    openbeatz_marketing_attribution_ids = fields.One2many(
        "openbeatz.marketing.campaign.attribution", "partner_id", string="Attribution"
    )
    openbeatz_marketing_newsletter_sendable = fields.Boolean(
        string="Newsletter Email Sendable", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )
    openbeatz_marketing_consent_count = fields.Integer(
        string="Consent Entries", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )
    openbeatz_marketing_suppression_count = fields.Integer(
        string="Active Suppressions", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )
    openbeatz_marketing_engagement_count = fields.Integer(
        string="Event Engagements", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )
    openbeatz_marketing_delivery_count = fields.Integer(
        string="Delivery Events", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )
    openbeatz_marketing_identity_count = fields.Integer(
        string="External Identities", compute="_compute_openbeatz_marketing_summary", compute_sudo=True
    )

    @api.depends(
        "openbeatz_marketing_consent_ledger_ids",
        "openbeatz_marketing_suppression_ids",
        "openbeatz_marketing_engagement_ids",
        "openbeatz_marketing_delivery_event_ids",
    )
    def _compute_openbeatz_marketing_summary(self):
        consent_model = self.env["openbeatz.marketing.consent.ledger"].sudo()
        suppression_model = self.env["openbeatz.marketing.suppression"].sudo()
        engagement_model = self.env["openbeatz.marketing.event.engagement"].sudo()
        delivery_model = self.env["openbeatz.marketing.delivery.event"].sudo()
        identity_model = self.env["openbeatz.marketing.external.identity"].sudo()
        for partner in self:
            partner.openbeatz_marketing_newsletter_sendable = consent_model.is_sendable(
                partner.id, "email", "newsletter"
            )
            partner.openbeatz_marketing_consent_count = consent_model.search_count(
                [("partner_id", "=", partner.id)]
            )
            partner.openbeatz_marketing_suppression_count = suppression_model.search_count(
                [("partner_id", "=", partner.id), ("active", "=", True)]
            )
            partner.openbeatz_marketing_engagement_count = engagement_model.search_count(
                [("partner_id", "=", partner.id)]
            )
            partner.openbeatz_marketing_delivery_count = delivery_model.search_count(
                [("partner_id", "=", partner.id)]
            )
            partner.openbeatz_marketing_identity_count = identity_model.search_count(
                [("target_model", "=", "res.partner"), ("target_res_id", "=", partner.id), ("active", "=", True)]
            )

from odoo import api, models


class OpenBeatzMarketingIngestion(models.AbstractModel):
    _inherit = "openbeatz.marketing.ingestion"

    @api.model
    def _route_event(self, event, run):
        result = super()._route_event(event, run)
        if not result or result.get("outcome") != "accepted":
            return result
        if result.get("targetModel") != "openbeatz.marketing.event.engagement":
            return result
        engagement = self.env["openbeatz.marketing.event.engagement"].browse(result["targetId"])
        self.env["openbeatz.marketing.event.trigger"].enqueue_for_engagement(engagement)
        campaign_code = event["data"].get("campaignCode")
        if campaign_code:
            self.env["openbeatz.marketing.campaign.attribution"].record_purchase(
                campaign_code, engagement
            )
        return result

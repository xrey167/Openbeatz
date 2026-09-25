from odoo import http
from odoo.http import request
from werkzeug.exceptions import Unauthorized


class OpenBeatzMarketingDeliveryController(http.Controller):
    """Bearer-authenticated, controlled hand-off for the external sender."""

    @staticmethod
    def _require_bearer_header():
        """Do not let a browser session satisfy an external-worker endpoint."""
        authorization = request.httprequest.headers.get("Authorization", "")
        if not authorization.startswith("Bearer ") or not authorization[7:].strip():
            raise Unauthorized()

    @http.route(
        "/openbeatz/marketing/delivery/claim",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def claim_delivery(self, outbox_id=None, worker_id=None, lease_seconds=300, **kwargs):
        self._require_bearer_header()
        return request.env["openbeatz.marketing.campaign.outbox"].claim_delivery(
            outbox_id, worker_id, lease_seconds
        )

    @http.route(
        "/openbeatz/marketing/delivery/result",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def report_delivery_result(
        self, claim_id=None, worker_id=None, outcome=None, provider_reference=False, error=False, **kwargs
    ):
        self._require_bearer_header()
        return request.env["openbeatz.marketing.campaign.outbox"].report_delivery_result(
            claim_id, worker_id, outcome, provider_reference, error
        )

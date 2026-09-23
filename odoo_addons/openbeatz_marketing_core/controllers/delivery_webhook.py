import json

from odoo import http
from odoo.http import request
from werkzeug.wrappers import Response


class OpenBeatzMarketingDeliveryWebhookController(http.Controller):
    """HMAC-protected public ingress for an ESP-specific normalizer.

    ``auth='public'`` is necessary for a provider callback.  It grants no model
    rights: the service validates the signature before using its narrow sudo
    path into canonical ingestion.
    """

    @http.route(
        "/openbeatz/marketing/delivery/webhook/<string:provider_code>",
        type="http",
        auth="public",
        methods=["POST"],
        csrf=False,
    )
    def delivery_webhook(self, provider_code, **_kwargs):
        http_request = request.httprequest
        result = request.env["openbeatz.marketing.delivery.webhook"].process(
            provider_code,
            http_request.headers.get("X-OpenBeatz-Timestamp"),
            http_request.headers.get("X-OpenBeatz-Signature"),
            http_request.get_data(cache=True),
        )
        outcome = result.get("outcome")
        error_code = result.get("errorCode")
        if outcome in {"accepted", "idempotentReplay"}:
            status = 200
        elif outcome == "reviewRequired":
            status = 202
        elif error_code == "rate_limited":
            status = 429
        elif error_code in {"invalid_signature", "unknown_provider"}:
            # Do not reveal whether a provider configuration or a secret exists.
            status = 401
        elif error_code in {"invalid_body", "invalid_envelope"}:
            status = 400
        else:
            status = 422
        body = {"outcome": outcome}
        if outcome == "idempotentReplay":
            body["recordedOutcome"] = result.get("recordedOutcome")
        return Response(json.dumps(body), status=status, content_type="application/json")

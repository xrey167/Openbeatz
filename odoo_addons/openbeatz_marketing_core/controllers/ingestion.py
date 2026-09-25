from odoo import http
from odoo.http import request
from odoo.release import version_info
from werkzeug.exceptions import Unauthorized

from ..route_compat import json_controller_route_type


JSON_CONTROLLER_ROUTE_TYPE = json_controller_route_type(version_info[0])


def _require_bearer_header():
    """Do not let an interactive Odoo session satisfy an integration route."""
    authorization = request.httprequest.headers.get("Authorization", "")
    scheme, _, credential = authorization.partition(" ")
    if scheme.lower() != "bearer" or not credential.strip():
        raise Unauthorized()


class OpenBeatzMarketingIngestionController(http.Controller):
    """Authenticated JSON-RPC endpoint for the TypeScript integration service."""

    @http.route(
        "/openbeatz/marketing/ingest",
        type=JSON_CONTROLLER_ROUTE_TYPE,
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def ingest(self, event=None, **kwargs):
        _require_bearer_header()
        payload = event if event is not None else kwargs.get("event")
        return request.env["openbeatz.marketing.ingestion"].ingest(payload)

    @http.route(
        "/openbeatz/marketing/replays",
        type=JSON_CONTROLLER_ROUTE_TYPE,
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def list_replays(self, limit=50, **kwargs):
        _require_bearer_header()
        return request.env["openbeatz.marketing.replay.request"].list_requested(limit)

    @http.route(
        "/openbeatz/marketing/replays/claim",
        type=JSON_CONTROLLER_ROUTE_TYPE,
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def claim_replay(self, replay_id=None, worker_id=None, lease_seconds=300, **kwargs):
        _require_bearer_header()
        return request.env["openbeatz.marketing.replay.request"].claim_replay(
            replay_id, worker_id, lease_seconds
        )

    @http.route(
        "/openbeatz/marketing/replays/failure",
        type=JSON_CONTROLLER_ROUTE_TYPE,
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def report_replay_failure(self, claim_id=None, error=None, **kwargs):
        _require_bearer_header()
        return request.env["openbeatz.marketing.replay.request"].report_replay_failure(
            claim_id, error
        )

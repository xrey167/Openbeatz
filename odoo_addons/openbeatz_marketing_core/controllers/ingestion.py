from odoo import http
from odoo.http import request


class OpenBeatzMarketingIngestionController(http.Controller):
    """Authenticated JSON-RPC endpoint for the TypeScript integration service."""

    @http.route(
        "/openbeatz/marketing/ingest",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def ingest(self, event=None, **kwargs):
        payload = event if event is not None else kwargs.get("event")
        return request.env["openbeatz.marketing.ingestion"].ingest(payload)

    @http.route(
        "/openbeatz/marketing/replays",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def list_replays(self, limit=50, **kwargs):
        return request.env["openbeatz.marketing.replay.request"].list_requested(limit)

    @http.route(
        "/openbeatz/marketing/replays/claim",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def claim_replay(self, replay_id=None, worker_id=None, lease_seconds=300, **kwargs):
        return request.env["openbeatz.marketing.replay.request"].claim_replay(
            replay_id, worker_id, lease_seconds
        )

    @http.route(
        "/openbeatz/marketing/replays/failure",
        type="jsonrpc",
        auth="bearer",
        methods=["POST"],
        csrf=False,
    )
    def report_replay_failure(self, claim_id=None, error=None, **kwargs):
        return request.env["openbeatz.marketing.replay.request"].report_replay_failure(
            claim_id, error
        )

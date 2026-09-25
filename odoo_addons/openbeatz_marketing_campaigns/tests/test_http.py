import json

from odoo.tests.common import HttpCase


class TestOpenBeatzMarketingCampaignHttp(HttpCase):
    def test_delivery_claim_controller_requires_bearer_authentication(self):
        response = self.url_open(
            "/openbeatz/marketing/delivery/claim",
            data=json.dumps(
                {
                    "jsonrpc": "2.0",
                    "method": "call",
                    "params": {"outbox_id": 1, "worker_id": "unauthenticated"},
                    "id": 1,
                }
            ),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        if response.status_code == 401:
            return

        # Odoo 19 JSON-RPC serializes a controller Unauthorized exception as
        # a structured RPC error with transport status 200. The route must
        # still fail closed and never execute the delivery claim.
        payload = response.json()
        self.assertIn("error", payload)
        self.assertIn("Unauthorized", json.dumps(payload["error"]))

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
        self.assertEqual(response.status_code, 401)

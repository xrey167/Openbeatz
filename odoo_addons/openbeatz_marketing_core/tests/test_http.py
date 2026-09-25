import json

from odoo.tests.common import HttpCase


class TestOpenBeatzMarketingCoreHttp(HttpCase):
    def test_ingestion_controller_requires_bearer_authentication(self):
        response = self.url_open(
            "/openbeatz/marketing/ingest",
            data=json.dumps(
                {
                    "jsonrpc": "2.0",
                    "method": "call",
                    "params": {"event": {}},
                    "id": 1,
                }
            ),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        # Odoo 19 JSON-RPC preserves the protocol's HTTP 200 envelope even
        # when a controller raises an HTTP authorization exception.  The
        # absence of a result, plus the serialized Unauthorized error, is the
        # authentication boundary asserted by this test.
        self.assertEqual(response.status_code, 200)
        payload = json.loads(response.content)
        self.assertIn("error", payload)
        self.assertIn("Unauthorized", payload["error"]["data"]["name"])

    def test_delivery_webhook_does_not_disclose_unknown_provider_configuration(self):
        response = self.url_open(
            "/openbeatz/marketing/delivery/webhook/not-configured",
            data=b"{}",
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        self.assertEqual(response.status_code, 401)

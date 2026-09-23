from odoo.tests.common import SavepointCase


class TestOpenBeatzEventEngagement(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.ingestion = cls.env["openbeatz.marketing.ingestion"]

    def test_purchase_requires_resolved_partner_and_is_idempotent(self):
        contact = self.ingestion.ingest(
            {
                "source": "ticketpay",
                "entityType": "contact",
                "externalId": "customer-99",
                "occurredAt": "2026-09-23 12:00:00",
                "correlationId": "contact-99",
                "versionOrHash": "hash-contact-99",
                "data": {"name": "Buyer"},
            }
        )
        purchase = {
            "source": "ticketpay",
            "entityType": "ticket",
            "externalId": "ticket-99",
            "occurredAt": "2026-09-23 13:00:00",
            "correlationId": "ticket-99",
            "versionOrHash": "hash-ticket-99",
            "data": {
                "engagementType": "purchase",
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-99",
                },
                "ticketExternalId": "ticket-99",
                "revenueAmount": 42.0,
                "currencyCode": "EUR",
            },
        }
        accepted = self.ingestion.ingest(purchase)
        replay = self.ingestion.ingest(purchase)
        self.assertEqual(contact["outcome"], "accepted")
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(
            self.env["openbeatz.marketing.event.engagement"].search_count(
                [("source", "=", "ticketpay"), ("external_id", "=", "ticket-99")]
            ),
            1,
        )

    def test_event_definition_is_projected_before_ticket_engagements_reference_it(self):
        event = {
            "source": "get",
            "entityType": "event",
            "externalId": "project-2026",
            "occurredAt": "2026-09-23 12:00:00",
            "correlationId": "project-2026",
            "versionOrHash": "project-2026-v1",
            "data": {
                "name": "OpenBeatz 2026",
                "startsAt": "2026-07-24 12:00:00",
                "endsAt": "2026-07-26 12:00:00",
            },
        }
        accepted = self.ingestion.ingest(event)
        replay = self.ingestion.ingest(event)
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(accepted["targetModel"], "event.event")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(
            self.env["event.event"].browse(accepted["targetId"]).name,
            "OpenBeatz 2026",
        )

    def test_product_definition_is_projected_with_an_external_identity(self):
        product = {
            "source": "ticketpay",
            "entityType": "product",
            "externalId": "ticket-2026",
            "occurredAt": "2026-09-23 12:00:00",
            "correlationId": "ticket-2026",
            "versionOrHash": "ticket-2026-v1",
            "data": {"name": "Weekend Ticket", "barcode": "1234567890123"},
        }
        accepted = self.ingestion.ingest(product)
        replay = self.ingestion.ingest(product)

        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(accepted["targetModel"], "product.product")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(
            self.env["product.product"].browse(accepted["targetId"]).barcode,
            "1234567890123",
        )

    def test_order_without_a_customer_id_replays_after_steward_review(self):
        partner = self.env["res.partner"].create({"name": "Reviewed Ticket Buyer"})
        order = {
            "source": "ticketpay",
            "entityType": "order",
            "externalId": "order-without-customer",
            "occurredAt": "2026-09-23 14:00:00",
            "correlationId": "order-without-customer",
            "versionOrHash": "order-without-customer-v1",
            "data": {
                "engagementType": "purchase",
                "orderExternalId": "order-without-customer",
                "revenueAmount": 19.0,
                "currencyCode": "EUR",
            },
        }
        pending = self.ingestion.ingest(order)
        review = self.env["openbeatz.marketing.dedupe.review"].browse(pending["reviewId"])
        review.action_resolve_with_partner(partner.id)

        self.assertEqual(pending["outcome"], "reviewRequired")
        self.assertFalse(
            self.env["openbeatz.marketing.external.identity"].resolve(
                "ticketpay", "order", "order-without-customer"
            )
        )
        accepted = self.ingestion.ingest(order)
        self.assertEqual(accepted["outcome"], "accepted")
        engagement = self.env["openbeatz.marketing.event.engagement"].browse(
            accepted["targetId"]
        )
        self.assertEqual(engagement.partner_id, partner)

from odoo import fields
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase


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

    def test_changed_order_version_is_dead_lettered_until_status_semantics_are_defined(self):
        self.ingestion.ingest(
            {
                "source": "ticketpay",
                "entityType": "contact",
                "externalId": "customer-versioned-99",
                "occurredAt": "2026-09-23T12:00:00+00:00",
                "correlationId": "contact-versioned-99",
                "versionOrHash": "contact-versioned-99-v1",
                "data": {"name": "Buyer"},
            }
        )
        purchase = {
            "source": "ticketpay",
            "entityType": "order",
            "externalId": "order-versioned-99",
            "occurredAt": "2026-09-23T13:00:00+00:00",
            "correlationId": "order-versioned-99-v1",
            "versionOrHash": "order-versioned-99-v1",
            "data": {
                "engagementType": "purchase",
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-versioned-99",
                },
                "orderExternalId": "order-versioned-99",
            },
        }
        accepted = self.ingestion.ingest(purchase)
        changed = self.ingestion.ingest(
            {
                **purchase,
                "occurredAt": "2026-09-24T13:00:00+00:00",
                "correlationId": "order-versioned-99-v2",
                "versionOrHash": "order-versioned-99-v2",
                "data": {**purchase["data"], "engagementType": "cancellation"},
            }
        )

        engagement = self.env["openbeatz.marketing.event.engagement"].browse(
            accepted["targetId"]
        )
        self.assertEqual(changed["outcome"], "rejected")
        self.assertEqual(engagement.engagement_type, "purchase")
        self.assertTrue(
            self.env["openbeatz.marketing.dead.letter"].search_count(
                [("run_id", "=", changed["runId"])]
            )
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

    def test_newer_event_definition_updates_existing_event_and_rejects_stale_payload(self):
        first = {
            "source": "get",
            "entityType": "event",
            "externalId": "project-versioned-2026",
            "occurredAt": "2026-09-23T12:00:00+00:00",
            "correlationId": "project-versioned-2026-v1",
            "versionOrHash": "project-versioned-2026-v1",
            "data": {
                "name": "OpenBeatz 2026",
                "startsAt": "2026-07-24T12:00:00+00:00",
                "endsAt": "2026-07-26T12:00:00+00:00",
            },
        }
        created = self.ingestion.ingest(first)
        second = {
            **first,
            "occurredAt": "2026-09-24T12:00:00+00:00",
            "correlationId": "project-versioned-2026-v2",
            "versionOrHash": "project-versioned-2026-v2",
            "data": {
                "name": "OpenBeatz 2026 Updated",
                "startsAt": "2026-07-25T12:00:00+00:00",
                "endsAt": "2026-07-27T12:00:00+00:00",
            },
        }

        updated = self.ingestion.ingest(second)
        stale = self.ingestion.ingest(first)
        target = self.env["event.event"].browse(created["targetId"])

        self.assertEqual(updated["outcome"], "updated")
        self.assertEqual(updated["targetId"], created["targetId"])
        self.assertEqual(stale["outcome"], "idempotentReplay")
        self.assertEqual(target.name, "OpenBeatz 2026 Updated")
        self.assertEqual(fields.Datetime.to_string(target.date_begin), "2026-07-25 12:00:00")
        self.assertEqual(
            self.env["event.event"].search_count([("name", "ilike", "OpenBeatz 2026")]), 1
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

    def test_newer_product_definition_updates_existing_template_and_variant(self):
        first = {
            "source": "ticketpay",
            "entityType": "product",
            "externalId": "ticket-versioned-2026",
            "occurredAt": "2026-09-23T12:00:00+00:00",
            "correlationId": "ticket-versioned-2026-v1",
            "versionOrHash": "ticket-versioned-2026-v1",
            "data": {"name": "Weekend Ticket", "barcode": "1234567890123"},
        }
        created = self.ingestion.ingest(first)
        second = {
            **first,
            "occurredAt": "2026-09-24T12:00:00+00:00",
            "correlationId": "ticket-versioned-2026-v2",
            "versionOrHash": "ticket-versioned-2026-v2",
            "data": {"name": "Weekend Ticket Updated", "barcode": "9876543210123"},
        }

        updated = self.ingestion.ingest(second)
        product = self.env["product.product"].browse(created["targetId"])

        self.assertEqual(updated["outcome"], "updated")
        self.assertEqual(updated["targetId"], created["targetId"])
        self.assertEqual(product.product_tmpl_id.name, "Weekend Ticket Updated")
        self.assertEqual(product.barcode, "9876543210123")
        self.assertEqual(
            self.env["product.product"].search_count(
                [("product_tmpl_id.name", "=", "Weekend Ticket Updated")]
            ),
            1,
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

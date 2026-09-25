import hashlib
import hmac
import json
import time
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import AccessError, UserError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from ..models.ingestion import OpenBeatzMarketingIngestion
from ..test_support import user_group_field


class TestOpenBeatzMarketingIngestion(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.ingestion = cls.env["openbeatz.marketing.ingestion"]
        cls.event = {
            "source": "ticketpay",
            "entityType": "contact",
            "externalId": "customer-42",
            "occurredAt": "2026-09-23 12:00:00",
            "correlationId": "test-correlation-42",
            "versionOrHash": "sha256:test-42",
            "payloadReference": "vault://ticketpay/customer-42",
            "data": {"name": "Test Contact", "email": "contact@example.test"},
        }

    def _signed_delivery_request(self, secret, event):
        raw_body = json.dumps({"event": event}, separators=(",", ":"), sort_keys=True).encode("utf-8")
        timestamp = str(int(time.time()))
        signature = "sha256=" + hmac.new(
            secret.encode("utf-8"), timestamp.encode("ascii") + b"." + raw_body, hashlib.sha256
        ).hexdigest()
        return timestamp, signature, raw_body

    def _delivery_event(self, external_id, event_type="hard_bounce"):
        return {
            "externalId": external_id,
            "occurredAt": "2026-09-24 12:00:00",
            "correlationId": "correlation-%s" % external_id,
            "versionOrHash": "sha256:%s" % external_id,
            "payloadReference": "vault://esp/events/%s" % external_id,
            "data": {
                "channel": "email",
                "eventType": event_type,
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-42",
                },
                "messageReference": "message-%s" % external_id,
            },
        }

    def test_same_external_event_is_idempotent(self):
        accepted = self.ingestion.ingest(self.event)
        replay = self.ingestion.ingest(self.event)
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        identity = self.env["openbeatz.marketing.external.identity"].resolve(
            "ticketpay", "contact", "customer-42"
        )
        self.assertEqual(identity.target_model, "res.partner")
        self.assertEqual(
            self.env["res.partner"].search_count([("id", "=", identity.target_res_id)]), 1
        )

    def test_external_identity_cannot_be_rebound(self):
        first = self.env["res.partner"].create({"name": "First"})
        second = self.env["res.partner"].create({"name": "Second"})
        identities = self.env["openbeatz.marketing.external.identity"]
        identities.bind("get", "company", "42", "res.partner", first.id)
        with self.assertRaises(ValidationError):
            identities.bind("get", "company", "42", "res.partner", second.id)

    def test_organization_mapping_preserves_company_profile_fields_without_verified_matching(self):
        response = self.ingestion.ingest(
            {
                "source": "get",
                "entityType": "organization",
                "externalId": "company-42",
                "occurredAt": "2026-09-23 12:00:00",
                "correlationId": "company-42",
                "versionOrHash": "company-42-v1",
                "data": {
                    "name": "OpenBeatz GmbH",
                    "email": "office@example.test",
                    "emailVerified": False,
                    "street": "Beispielstraße 1",
                    "zip": "10115",
                    "city": "Berlin",
                    "vat": "DE123456789",
                    "countryCode": "DE",
                },
            }
        )
        partner = self.env["res.partner"].browse(response["targetId"])
        self.assertEqual(response["outcome"], "accepted")
        self.assertEqual(partner.company_type, "company")
        self.assertEqual(partner.street, "Beispielstraße 1")
        self.assertEqual(partner.zip, "10115")
        self.assertEqual(partner.city, "Berlin")
        self.assertEqual(partner.vat, "DE123456789")
        self.assertEqual(partner.country_id.code, "DE")

    def test_source_event_and_product_are_staged_and_linked_without_creating_accounting_records(self):
        event = {
            "source": "get",
            "entityType": "event",
            "externalId": "get-project-26",
            "occurredAt": "2026-09-23T12:00:00+00:00",
            "correlationId": "get-project-26",
            "versionOrHash": "get-project-26-v1",
            "data": {
                "name": "OpenBeatz Festival 2026",
                "startsAt": "2026-07-24T12:00:00+02:00",
                "endsAt": "2026-07-26T23:59:00+02:00",
            },
        }
        product = {
            "source": "get",
            "entityType": "product",
            "externalId": "get-product-42",
            "occurredAt": "2026-09-23T12:01:00+00:00",
            "correlationId": "get-product-42",
            "versionOrHash": "get-product-42-v1",
            "data": {
                "name": "GET wood chips",
                "productType": "material",
                "barcode": "4012345678901",
                "eventIdentity": {
                    "source": "get",
                    "entityType": "event",
                    "externalId": "get-project-26",
                },
            },
        }
        updated_product = {
            **product,
            "occurredAt": "2026-09-24T12:01:00+00:00",
            "correlationId": "get-product-42-v2",
            "versionOrHash": "get-product-42-v2",
            "data": {**product["data"], "name": "GET wood chips (updated)"},
        }

        created_product = self.ingestion.ingest(product)
        created_event = self.ingestion.ingest(event)
        updated = self.ingestion.ingest(updated_product)
        stale_replay = self.ingestion.ingest(product)
        source_records = self.env["openbeatz.marketing.source.record"]
        event_record = source_records.browse(created_event["targetId"])
        product_record = source_records.browse(created_product["targetId"])

        self.assertEqual(created_event["outcome"], "accepted")
        self.assertEqual(created_product["outcome"], "accepted")
        self.assertEqual(updated["outcome"], "updated")
        self.assertEqual(stale_replay["outcome"], "idempotentReplay")
        self.assertEqual(event_record.entity_type, "event")
        self.assertEqual(product_record.name, "GET wood chips (updated)")
        self.assertEqual(product_record.product_type, "material")
        self.assertEqual(product_record.event_external_id, "get-project-26")
        self.assertEqual(product_record.event_record_id, event_record)
        self.assertEqual(created_product["targetModel"], "openbeatz.marketing.source.record")
        with self.assertRaises(UserError):
            product_record.write({"name": "Manual overwrite"})

    def test_ticketpay_paid_order_stages_stable_customer_and_event_relations(self):
        self.ingestion.ingest(self.event)
        event_response = self.ingestion.ingest(
            {
                "source": "ticketpay",
                "entityType": "event",
                "externalId": "ticketpay-event-26",
                "occurredAt": "2026-09-23T12:00:00+00:00",
                "correlationId": "ticketpay-event-26",
                "versionOrHash": "ticketpay-event-26-v1",
                "data": {
                    "name": "OpenBeatz Festival 2026",
                    "startsAt": "2026-07-24T12:00:00+02:00",
                    "endsAt": "2026-07-26T23:59:00+02:00",
                },
            }
        )
        order = {
            "source": "ticketpay",
            "entityType": "order",
            "externalId": "ticketpay-order-42",
            "occurredAt": "2026-09-23T12:05:00+00:00",
            "correlationId": "ticketpay-order-42",
            "versionOrHash": "ticketpay-order-42-v1",
            "data": {
                "name": "TicketPAY order ticketpay-order-42",
                "engagementType": "purchase",
                "paid": True,
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-42",
                },
                "eventIdentity": {
                    "source": "ticketpay",
                    "entityType": "event",
                    "externalId": "ticketpay-event-26",
                },
            },
        }

        response = self.ingestion.ingest(order)
        source_record = self.env["openbeatz.marketing.source.record"].browse(response["targetId"])
        ticketpay_contact = self.env["openbeatz.marketing.external.identity"].resolve(
            "ticketpay", "contact", "customer-42"
        )
        ticketpay_event = self.env["openbeatz.marketing.source.record"].browse(
            event_response["targetId"]
        )

        self.assertEqual(response["outcome"], "accepted")
        self.assertTrue(source_record.paid)
        self.assertEqual(source_record.partner_id.id, ticketpay_contact.target_res_id)
        self.assertEqual(source_record.event_record_id, ticketpay_event)
        self.assertEqual(response["targetModel"], "openbeatz.marketing.source.record")

    def test_source_ingestion_rejects_unpaid_order_and_invalid_event_dates(self):
        order = {
            "source": "ticketpay",
            "entityType": "order",
            "externalId": "unpaid-order-42",
            "occurredAt": "2026-09-23T12:05:00+00:00",
            "correlationId": "unpaid-order-42",
            "versionOrHash": "unpaid-order-42-v1",
            "data": {"name": "Unpaid order", "engagementType": "purchase", "paid": False},
        }
        event = {
            "source": "get",
            "entityType": "event",
            "externalId": "invalid-event-42",
            "occurredAt": "2026-09-23T12:00:00+00:00",
            "correlationId": "invalid-event-42",
            "versionOrHash": "invalid-event-42-v1",
            "data": {
                "name": "Invalid event",
                "startsAt": "2026-07-26T12:00:00+00:00",
                "endsAt": "2026-07-24T12:00:00+00:00",
            },
        }

        unpaid = self.ingestion.ingest(order)
        invalid_event = self.ingestion.ingest(event)

        self.assertEqual(unpaid["outcome"], "rejected")
        self.assertEqual(invalid_event["outcome"], "rejected")
        self.assertFalse(
            self.env["openbeatz.marketing.external.identity"].resolve(
                "ticketpay", "order", "unpaid-order-42"
            )
        )

    def test_newer_organization_version_updates_the_same_partner_and_older_version_is_ignored(self):
        first = {
            "source": "get",
            "entityType": "organization",
            "externalId": "company-versioned-42",
            "occurredAt": "2026-09-23T12:00:00+00:00",
            "correlationId": "company-versioned-42-v1",
            "versionOrHash": "company-versioned-42-v1",
            "data": {"name": "OpenBeatz GmbH", "city": "Berlin"},
        }
        created = self.ingestion.ingest(first)
        target = self.env["res.partner"].browse(created["targetId"])
        second = {
            **first,
            "occurredAt": "2026-09-24T12:00:00+00:00",
            "correlationId": "company-versioned-42-v2",
            "versionOrHash": "company-versioned-42-v2",
            "data": {"name": "OpenBeatz Events GmbH", "city": "Hamburg"},
        }

        updated = self.ingestion.ingest(second)
        stale = self.ingestion.ingest(first)

        self.assertEqual(updated["outcome"], "updated")
        self.assertEqual(updated["targetId"], created["targetId"])
        self.assertEqual(stale["outcome"], "idempotentReplay")
        self.assertEqual(target.name, "OpenBeatz Events GmbH")
        self.assertEqual(target.city, "Hamburg")
        identity = self.env["openbeatz.marketing.external.identity"].resolve(
            "get", "organization", "company-versioned-42"
        )
        self.assertEqual(identity.version_or_hash, "company-versioned-42-v2")
        self.assertEqual(
            identity.source_updated_at, self.ingestion._source_datetime(second["occurredAt"])
        )

    def test_mapping_failure_after_savepoint_records_a_terminal_run_and_dlq(self):
        failed_event = {**self.event, "externalId": "constraint-failure-42", "correlationId": "constraint-failure-42"}
        with patch.object(
            OpenBeatzMarketingIngestion,
            "_route_event",
            side_effect=RuntimeError("simulated unique constraint violation"),
        ):
            response = self.ingestion.ingest(failed_event)
        run = self.env["openbeatz.marketing.sync.run"].browse(response["runId"])
        dead_letter = self.env["openbeatz.marketing.dead.letter"].browse(response["deadLetterId"])
        self.assertEqual(response["outcome"], "rejected")
        self.assertEqual(run.state, "failed")
        self.assertEqual(dead_letter.run_id, run)

    def test_consent_ledger_uses_latest_status_and_is_immutable(self):
        partner = self.env["res.partner"].create({"name": "Consent Contact"})
        ledger = self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "source": "double-opt-in",
                "legal_basis": "consent",
                "text_version": "newsletter-v1",
                "occurred_at": "2026-09-23 12:00:00",
                "proof_reference": "doi://proof-42",
                "processing_source": "test",
            }
        )
        self.assertTrue(
            self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                partner.id, "email", "newsletter"
            )
        )
        with self.assertRaises(UserError):
            ledger.write({"status": "revoked"})

    def test_consent_events_create_an_append_only_send_permission_history(self):
        contact = self.ingestion.ingest(self.event)
        consent = {
            "source": "website",
            "entityType": "consent",
            "externalId": "doi-42",
            "occurredAt": "2026-09-23 13:00:00",
            "correlationId": "doi-42",
            "versionOrHash": "doi-42-granted",
            "data": {
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-42",
                },
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "legalBasis": "consent",
                "textVersion": "newsletter-v1",
                "proofReference": "doi://proof-42",
                "consentSource": "double-opt-in",
            },
        }
        accepted = self.ingestion.ingest(consent)
        replay = self.ingestion.ingest(consent)
        revoked = self.ingestion.ingest(
            {
                **consent,
                "externalId": "doi-42-revoked",
                "occurredAt": "2026-09-23 14:00:00",
                "correlationId": "doi-42-revoked",
                "versionOrHash": "doi-42-revoked",
                "data": {**consent["data"], "status": "revoked"},
            }
        )
        self.assertEqual(contact["outcome"], "accepted")
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(revoked["outcome"], "accepted")
        self.assertFalse(
            self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                contact["targetId"], "email", "newsletter"
            )
        )

    def test_consent_without_required_evidence_is_rejected_before_review(self):
        response = self.ingestion.ingest(
            {
                "source": "website",
                "entityType": "consent",
                "externalId": "consent-without-proof",
                "occurredAt": "2026-09-23 14:30:00",
                "correlationId": "consent-without-proof",
                "versionOrHash": "consent-without-proof-v1",
                "data": {
                    "partnerIdentity": {
                        "source": "ticketpay",
                        "entityType": "contact",
                        "externalId": "unknown-contact",
                    },
                    "channel": "email",
                    "purpose": "newsletter",
                    "status": "granted",
                    "legalBasis": "consent",
                    "textVersion": "newsletter-v1",
                },
            }
        )
        self.assertEqual(response["outcome"], "rejected")
        self.assertFalse(
            self.env["openbeatz.marketing.dedupe.review"].search_count(
                [("external_id", "=", "consent-without-proof")]
            )
        )

    def test_integrator_creates_a_review_through_the_restricted_ingestion_path(self):
        self.env["res.partner"].create({"name": "First", "email": "duplicate@example.test"})
        self.env["res.partner"].create({"name": "Second", "email": "duplicate@example.test"})
        integrator_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_integrator"
        )
        internal_user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Integrator",
                "login": "marketing-integrator@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, integrator_group.id])],
            }
        )
        response = self.ingestion.with_user(integrator).ingest(
            {
                "source": "ticketpay",
                "entityType": "contact",
                "externalId": "ambiguous-customer",
                "occurredAt": "2026-09-23 15:00:00",
                "correlationId": "ambiguous-customer",
                "versionOrHash": "ambiguous-customer-v1",
                "data": {"email": "duplicate@example.test", "emailVerified": True},
            }
        )
        self.assertEqual(response["outcome"], "reviewRequired")
        self.assertTrue(
            self.env["openbeatz.marketing.dedupe.review"].sudo().browse(response["reviewId"]).exists()
        )
        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.dedupe.review"].with_user(integrator).create(
                {
                    "run_id": self.env["openbeatz.marketing.sync.run"].sudo().browse(
                        response["runId"]
                    ).id,
                    "source": "ticketpay",
                    "entity_type": "contact",
                    "external_id": "manual-review",
                    "reason": "identity_conflict",
                }
            )

    def test_integrator_must_use_the_evidenced_consent_ingestion_path(self):
        partner = self.env["res.partner"].create({"name": "Consent Integrator Contact"})
        self.env["openbeatz.marketing.external.identity"].bind(
            "ticketpay", "contact", "consent-integrator-contact", "res.partner", partner.id
        )
        integrator_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_integrator"
        )
        internal_user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Consent Integrator",
                "login": "consent-integrator@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, integrator_group.id])],
            }
        )
        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.consent.ledger"].with_user(integrator).create(
                {
                    "partner_id": partner.id,
                    "channel": "email",
                    "purpose": "newsletter",
                    "status": "granted",
                    "source": "website",
                    "legal_basis": "consent",
                    "text_version": "v1",
                    "occurred_at": "2026-09-23 16:00:00",
                    "proof_reference": "doi://bypass",
                    "processing_source": "website",
                }
            )
        response = self.ingestion.with_user(integrator).ingest(
            {
                "source": "website",
                "entityType": "consent",
                "externalId": "doi-through-ingestion",
                "occurredAt": "2026-09-23 16:00:00",
                "correlationId": "doi-through-ingestion",
                "versionOrHash": "doi-through-ingestion-v1",
                "data": {
                    "partnerIdentity": {
                        "source": "ticketpay",
                        "entityType": "contact",
                        "externalId": "consent-integrator-contact",
                    },
                    "channel": "email",
                    "purpose": "newsletter",
                    "status": "granted",
                    "legalBasis": "consent",
                    "textVersion": "v1",
                    "proofReference": "doi://through-ingestion",
                },
            }
        )
        self.assertEqual(response["outcome"], "accepted")

    def test_resolved_partner_reference_replays_the_original_consent_event(self):
        partner = self.env["res.partner"].create({"name": "Resolved Consent Contact"})
        event = {
            "source": "website",
            "entityType": "consent",
            "externalId": "doi-needs-review",
            "occurredAt": "2026-09-23 16:00:00",
            "correlationId": "doi-needs-review",
            "versionOrHash": "doi-needs-review-v1",
            "data": {
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "missing-customer",
                },
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "legalBasis": "consent",
                "textVersion": "newsletter-v1",
                "proofReference": "doi://needs-review",
            },
        }
        pending = self.ingestion.ingest(event)
        review = self.env["openbeatz.marketing.dedupe.review"].browse(pending["reviewId"])
        review.action_resolve_with_partner(partner.id)
        replay_request = self.env["openbeatz.marketing.replay.request"].search(
            [("review_id", "=", review.id)]
        )

        self.assertEqual(pending["outcome"], "reviewRequired")
        self.assertEqual(
            self.env["openbeatz.marketing.external.identity"].resolve(
                "ticketpay", "contact", "missing-customer"
            ).target_res_id,
            partner.id,
        )
        self.assertFalse(
            self.env["openbeatz.marketing.external.identity"].resolve(
                "website", "consent", "doi-needs-review"
            )
        )
        self.assertEqual(replay_request.state, "requested")
        integrator_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_integrator"
        )
        internal_user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Replay Integrator",
                "login": "replay-integrator@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, integrator_group.id])],
            }
        )
        requests = self.env["openbeatz.marketing.replay.request"].with_user(integrator).list_requested()
        self.assertEqual(requests[0]["replayId"], replay_request.id)
        self.assertEqual(requests[0]["correlationId"], event["correlationId"])
        self.assertEqual(requests[0]["versionOrHash"], event["versionOrHash"])
        self.assertEqual(fields.Datetime.to_string(requests[0]["occurredAt"]), event["occurredAt"])
        claim = self.env["openbeatz.marketing.replay.request"].with_user(integrator).claim_replay(
            replay_request.id, "replay-worker"
        )
        self.assertTrue(claim["claimId"])
        self.assertEqual(claim["correlationId"], event["correlationId"])
        self.assertEqual(claim["versionOrHash"], event["versionOrHash"])
        self.assertEqual(fields.Datetime.to_string(claim["occurredAt"]), event["occurredAt"])
        self.assertEqual(replay_request.state, "delivered")
        replay = self.ingestion.ingest(event)
        self.assertEqual(replay["outcome"], "accepted")
        self.assertEqual(replay["targetModel"], "openbeatz.marketing.consent.ledger")
        self.assertEqual(replay_request.state, "processed")
        self.assertEqual(replay_request.processed_run_id.id, replay["runId"])

    def test_only_data_steward_can_resolve_a_review(self):
        self.env["res.partner"].create({"name": "First", "email": "review-role@example.test"})
        self.env["res.partner"].create({"name": "Second", "email": "review-role@example.test"})
        pending = self.ingestion.ingest(
            {
                "source": "ticketpay",
                "entityType": "contact",
                "externalId": "review-role-contact",
                "occurredAt": "2026-09-23 16:30:00",
                "correlationId": "review-role-contact",
                "versionOrHash": "review-role-contact-v1",
                "data": {"email": "review-role@example.test", "emailVerified": True},
            }
        )
        review = self.env["openbeatz.marketing.dedupe.review"].browse(pending["reviewId"])
        candidate = review.candidate_partner_ids[:1]
        internal_group = self.env.ref("base.group_user")
        author_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_user")
        steward_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_data_steward"
        )
        author = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Author",
                "login": "author-review@example.test",
                user_group_field(self.env): [(6, 0, [internal_group.id, author_group.id])],
            }
        )
        steward = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Data Steward",
                "login": "steward-review@example.test",
                user_group_field(self.env): [(6, 0, [internal_group.id, steward_group.id])],
            }
        )
        with self.assertRaises(AccessError):
            review.with_user(author).action_resolve_with_partner(candidate.id)
        review.with_user(steward).action_resolve_with_partner(candidate.id)
        self.assertEqual(review.state, "resolved")

    def test_hard_bounce_suppression_wins_over_a_granted_consent(self):
        partner = self.env["res.partner"].create({"name": "Bounced Contact"})
        self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "source": "double-opt-in",
                "legal_basis": "consent",
                "text_version": "newsletter-v1",
                "occurred_at": "2026-09-23 12:00:00",
                "proof_reference": "doi://proof-bounced",
                "processing_source": "test",
            }
        )
        self.env["openbeatz.marketing.suppression"].create(
            {
                "partner_id": partner.id,
                "channel": "email",
                "reason": "hard_bounce",
                "source": "esp",
                "proof_reference": "esp://event-42",
            }
        )
        self.assertFalse(
            self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                partner.id, "email", "newsletter"
            )
        )

    def test_signed_delivery_webhook_is_idempotent_and_creates_hard_bounce_suppression(self):
        contact = self.ingestion.ingest(self.event)
        secret = "unit-test-webhook-secret"
        self.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_marketing.delivery_webhook_secret.test-esp", secret
        )
        self.env["openbeatz.marketing.delivery.provider"].create(
            {"name": "Test ESP", "code": "test-esp", "rate_limit_per_minute": 10}
        )
        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-bounce-42")
        )
        webhook = self.env["openbeatz.marketing.delivery.webhook"]
        accepted = webhook.process("test-esp", timestamp, signature, raw_body)
        replay = webhook.process("test-esp", timestamp, signature, raw_body)

        self.assertEqual(contact["outcome"], "accepted")
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(
            self.env["openbeatz.marketing.delivery.webhook.receipt"].search_count([]), 1
        )
        self.assertEqual(
            self.env["openbeatz.marketing.suppression"].search_count(
                [("partner_id", "=", contact["targetId"]), ("channel", "=", "email")]
            ),
            1,
        )

    def test_provider_reply_creates_one_assignable_privacy_preserving_queue_entry(self):
        contact = self.ingestion.ingest(self.event)
        reply_event = {
            "source": "test-esp",
            "entityType": "delivery",
            "externalId": "esp-reply-42",
            "occurredAt": "2026-09-24 13:00:00",
            "correlationId": "reply-correlation-42",
            "versionOrHash": "sha256:esp-reply-42",
            "payloadReference": "vault://esp/events/esp-reply-42",
            "data": {
                "channel": "email",
                "eventType": "reply",
                "partnerIdentity": {
                    "source": "ticketpay",
                    "entityType": "contact",
                    "externalId": "customer-42",
                },
                "messageReference": "message-esp-reply-42",
            },
        }

        accepted = self.ingestion.ingest(reply_event)
        replay = self.ingestion.ingest(reply_event)
        reply = self.env["openbeatz.marketing.delivery.reply"].search([])

        self.assertEqual(contact["outcome"], "accepted")
        self.assertEqual(accepted["outcome"], "accepted")
        self.assertEqual(replay["outcome"], "idempotentReplay")
        self.assertEqual(len(reply), 1)
        self.assertEqual(reply.state, "new")
        self.assertEqual(reply.partner_id.id, contact["targetId"])
        self.assertEqual(reply.payload_reference, "vault://esp/events/esp-reply-42")
        self.assertEqual(reply.transition_ids.action, "received_from_provider")
        self.assertFalse("message_body" in reply._fields)

    def test_reply_queue_allows_only_controlled_assignment_and_resolution(self):
        self.ingestion.ingest(self.event)
        self.ingestion.ingest(
            {
                "source": "test-esp",
                "entityType": "delivery",
                "externalId": "esp-reply-lifecycle-42",
                "occurredAt": "2026-09-24 13:00:00",
                "correlationId": "reply-lifecycle-correlation-42",
                "versionOrHash": "sha256:esp-reply-lifecycle-42",
                "payloadReference": "vault://esp/events/esp-reply-lifecycle-42",
                "data": {
                    "channel": "email",
                    "eventType": "reply",
                    "partnerIdentity": {
                        "source": "ticketpay",
                        "entityType": "contact",
                        "externalId": "customer-42",
                    },
                    "messageReference": "message-esp-reply-lifecycle-42",
                },
            }
        )
        reply = self.env["openbeatz.marketing.delivery.reply"].search([])
        operations_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_operations"
        )
        internal_user_group = self.env.ref("base.group_user")
        operator = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Reply Operator",
                "login": "reply-operator@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, operations_group.id])],
            }
        )

        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.delivery.reply"].create(
                {"delivery_event_id": reply.delivery_event_id.id}
            )
        with self.assertRaises(AccessError):
            reply.with_user(operator).write({"state": "resolved"})

        reply.with_user(operator).action_take()
        reply.invalidate_recordset()
        self.assertEqual(reply.state, "assigned")
        self.assertEqual(reply.assigned_to, operator)
        reply.with_user(operator).write(
            {"resolution_summary": "Provider mailbox ticket opened; no message body copied."}
        )
        reply.with_user(operator).action_resolve()
        reply.invalidate_recordset()
        self.assertEqual(reply.state, "resolved")
        self.assertEqual(reply.resolved_by, operator)
        self.assertEqual(len(reply.transition_ids), 3)
        self.assertEqual(reply.transition_ids[0].action, "resolved")
        with self.assertRaises(AccessError):
            reply.with_user(operator).write({"resolution_summary": "cannot change evidence"})

        reply.with_user(operator).action_reopen()
        reply.invalidate_recordset()
        self.assertEqual(reply.state, "new")
        self.assertFalse(reply.resolution_summary)
        self.assertEqual(len(reply.transition_ids), 4)
        self.assertEqual(reply.transition_ids[0].action, "reopened")

    def test_delivery_webhook_rejects_a_tampered_signature_before_any_business_write(self):
        secret = "unit-test-tampered-signature-secret"
        self.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_marketing.delivery_webhook_secret.secure-esp", secret
        )
        self.env["openbeatz.marketing.delivery.provider"].create(
            {"name": "Secure ESP", "code": "secure-esp"}
        )
        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-invalid-signature-42")
        )

        result = self.env["openbeatz.marketing.delivery.webhook"].process(
            "secure-esp", timestamp, signature + "tampered", raw_body
        )

        self.assertEqual(result["errorCode"], "invalid_signature")
        self.assertFalse(self.env["openbeatz.marketing.delivery.event"].search_count([]))
        self.assertFalse(self.env["openbeatz.marketing.delivery.webhook.receipt"].search_count([]))

    def test_delivery_webhook_rate_limit_and_provider_timeout_are_visible_as_alerts(self):
        self.ingestion.ingest(self.event)
        secret = "unit-test-alert-secret"
        self.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_marketing.delivery_webhook_secret.alert-esp", secret
        )
        provider = self.env["openbeatz.marketing.delivery.provider"].create(
            {
                "name": "Alert ESP",
                "code": "alert-esp",
                "rate_limit_per_minute": 10,
                "timeout_alert_threshold": 1,
            }
        )
        webhook = self.env["openbeatz.marketing.delivery.webhook"]
        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-timeout-42", "provider_timeout")
        )
        accepted = webhook.process("alert-esp", timestamp, signature, raw_body)
        self.assertEqual(accepted["outcome"], "accepted")
        timeout_alert = self.env["openbeatz.marketing.delivery.alert"].search(
            [("provider_id", "=", provider.id), ("alert_type", "=", "provider_timeout")]
        )
        self.assertEqual(timeout_alert.state, "open")

        provider.write({"rate_limit_per_minute": 1})
        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-rate-limited-42", "delivered")
        )
        limited = webhook.process("alert-esp", timestamp, signature, raw_body)
        self.assertEqual(limited["errorCode"], "rate_limited")
        self.assertTrue(
            self.env["openbeatz.marketing.delivery.alert"].search_count(
                [("provider_id", "=", provider.id), ("alert_type", "=", "rate_limit")]
            )
        )
        operations_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_operations"
        )
        internal_user_group = self.env.ref("base.group_user")
        operations_user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Operations",
                "login": "operations-delivery-alert@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, operations_group.id])],
            }
        )
        timeout_alert.with_user(operations_user).action_acknowledge()
        self.assertEqual(timeout_alert.state, "acknowledged")
        with self.assertRaises(AccessError):
            timeout_alert.with_user(operations_user).write({"observed_count": 0})

    def test_delivery_alert_creates_and_completes_operations_activity(self):
        self.ingestion.ingest(self.event)
        operations_group = self.env.ref(
            "openbeatz_marketing_core.group_openbeatz_marketing_operations"
        )
        internal_user_group = self.env.ref("base.group_user")
        operations_user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Operations Activity Recipient",
                "login": "operations-activity@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id, operations_group.id])],
            }
        )
        secret = "unit-test-activity-alert-secret"
        self.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_marketing.delivery_webhook_secret.activity-esp", secret
        )
        provider = self.env["openbeatz.marketing.delivery.provider"].create(
            {"name": "Activity ESP", "code": "activity-esp", "timeout_alert_threshold": 1}
        )
        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-activity-timeout-42", "provider_timeout")
        )
        result = self.env["openbeatz.marketing.delivery.webhook"].process(
            "activity-esp", timestamp, signature, raw_body
        )
        self.assertEqual(result["outcome"], "accepted")
        alert = self.env["openbeatz.marketing.delivery.alert"].search(
            [("provider_id", "=", provider.id), ("alert_type", "=", "provider_timeout")]
        )
        activity = self.env["mail.activity"].search(
            [
                ("res_model", "=", "openbeatz.marketing.delivery.alert"),
                ("res_id", "=", alert.id),
                ("user_id", "=", operations_user.id),
                ("summary", "=", "OpenBeatz delivery alert"),
                ("active", "=", True),
            ]
        )
        self.assertEqual(len(activity), 1)

        timestamp, signature, raw_body = self._signed_delivery_request(
            secret, self._delivery_event("esp-activity-timeout-43", "provider_timeout")
        )
        self.env["openbeatz.marketing.delivery.webhook"].process(
            "activity-esp", timestamp, signature, raw_body
        )
        self.assertEqual(
            self.env["mail.activity"].search_count(
                [
                    ("res_model", "=", "openbeatz.marketing.delivery.alert"),
                    ("res_id", "=", alert.id),
                    ("user_id", "=", operations_user.id),
                    ("summary", "=", "OpenBeatz delivery alert"),
                    ("active", "=", True),
                ]
            ),
            1,
        )

        alert.with_user(operations_user).action_acknowledge()
        activity.invalidate_recordset()
        self.assertEqual(alert.state, "acknowledged")
        self.assertFalse(activity.active)

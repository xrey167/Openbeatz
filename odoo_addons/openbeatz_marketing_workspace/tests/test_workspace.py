from odoo import fields
from odoo.exceptions import AccessError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from odoo.addons.openbeatz_marketing_core.test_support import user_group_field


class TestOpenBeatzMarketingWorkspace(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.partner = cls.env["res.partner"].create(
            {"name": "Marketing 360 Contact", "email": "marketing-360@example.test"}
        )
        cls.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": cls.partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "source": "test",
                "legal_basis": "consent",
                "text_version": "test-v1",
                "text_snapshot": "Test consent",
                "text_sha256": "test-hash",
                "evidence_status": "verified",
                "proof_reference": "test:consent:1",
                "occurred_at": "2026-01-01 12:00:00",
                "processing_source": "test",
            }
        )
        cls.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": "test",
                "external_id": "marketing-360-engagement",
                "engagement_type": "purchase",
                "partner_id": cls.partner.id,
                "occurred_at": "2026-01-01 12:00:00",
                "version_or_hash": "test-v1",
            }
        )

    def test_partner_marketing_360_uses_canonical_evidence(self):
        self.partner.invalidate_recordset()
        self.assertTrue(self.partner.openbeatz_marketing_newsletter_sendable)
        self.assertEqual(self.partner.openbeatz_marketing_consent_count, 1)
        self.assertEqual(self.partner.openbeatz_marketing_engagement_count, 1)
        self.assertEqual(len(self.partner.openbeatz_marketing_consent_ledger_ids), 1)
        self.assertEqual(len(self.partner.openbeatz_marketing_engagement_ids), 1)

    def test_workbench_is_restricted_to_manager_or_operations(self):
        author_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_user")
        base_group = self.env.ref("base.group_user")
        author = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Author",
                "login": "marketing-author@example.test",
                user_group_field(self.env): [(6, 0, [base_group.id, author_group.id])],
            }
        )
        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.workbench"].with_user(author).action_open_workbench()

    def test_manager_workbench_reports_open_identity_reviews(self):
        run = self.env["openbeatz.marketing.sync.run"].create(
            {
                "correlation_id": "marketing-360-review-correlation",
                "source": "test",
                "entity_type": "contact",
                "external_id": "marketing-360-review",
                "occurred_at": "2026-01-01 12:00:00",
                "version_or_hash": "test-v1",
            }
        )
        self.env["openbeatz.marketing.dedupe.review"].create(
            {
                "run_id": run.id,
                "source": "test",
                "entity_type": "contact",
                "external_id": "marketing-360-review",
                "reason": "identity_conflict",
            }
        )
        manager_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        base_group = self.env.ref("base.group_user")
        manager = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Marketing Manager",
                "login": "marketing-manager@example.test",
                user_group_field(self.env): [(6, 0, [base_group.id, manager_group.id])],
            }
        )
        action = self.env["openbeatz.marketing.workbench"].with_user(manager).action_open_workbench()
        workbench = self.env["openbeatz.marketing.workbench"].browse(action["res_id"])
        self.assertEqual(workbench.open_dedupe_review_count, 1)
        self.assertEqual(workbench.action_open_dedupe_reviews()["domain"], [("state", "=", "pending")])

    def test_workbench_surfaces_delivery_reply_and_suppression_queues(self):
        delivery = self.env["openbeatz.marketing.delivery.event"].create(
            {
                "source": "test-provider",
                "provider_event_id": "workspace-reply-event",
                "partner_id": self.partner.id,
                "channel": "email",
                "event_type": "reply",
                "message_reference": "provider-message-1",
                "payload_reference": "vault://workspace-reply-event",
                "occurred_at": fields.Datetime.now(),
                "version_or_hash": "workspace-reply-v1",
            }
        )
        self.env["openbeatz.marketing.delivery.reply"].create_from_delivery(delivery)
        self.env["openbeatz.marketing.suppression"].create(
            {
                "partner_id": self.partner.id,
                "channel": "email",
                "reason": "hard_bounce",
                "source": "test-provider",
                "proof_reference": "workspace-suppression-1",
            }
        )

        action = self.env["openbeatz.marketing.workbench"].action_open_workbench()
        workbench = self.env["openbeatz.marketing.workbench"].browse(action["res_id"])
        self.assertEqual(workbench.open_delivery_reply_count, 1)
        self.assertEqual(workbench.active_suppression_count, 1)
        self.assertEqual(
            workbench.action_open_delivery_replies()["domain"], [("state", "!=", "resolved")]
        )
        self.assertEqual(
            workbench.action_open_active_suppressions()["domain"], [("active", "=", True)]
        )

    def test_only_operations_can_invoke_the_expired_claim_reclaimer(self):
        manager_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        base_group = self.env.ref("base.group_user")
        manager = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Workbench Manager",
                "login": "workbench-manager@example.test",
                user_group_field(self.env): [(6, 0, [base_group.id, manager_group.id])],
            }
        )
        workbench = self.env["openbeatz.marketing.workbench"].create({})
        with self.assertRaises(AccessError):
            workbench.with_user(manager).action_reclaim_expired_claims()

    def test_campaign_context_is_admin_only_and_uses_aggregate_audience_data(self):
        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Campaign workspace purchasers", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Campaign workspace context",
                "code": "workspace-context-2026",
                "segment_id": segment.id,
                "channel": "email",
                "purpose": "newsletter",
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "workspace-context-2026",
            }
        )
        campaign.action_prepare_audience()

        context = self.env["openbeatz.marketing.workbench"].get_campaign_context(campaign.id)
        sidecar_context = self.env["openbeatz.marketing.workbench"].get_sidecar_context(
            "openbeatz.marketing.campaign", campaign.id
        )

        self.assertEqual(context["capability"], "supported")
        self.assertEqual(sidecar_context, context)
        self.assertEqual(
            self.env["openbeatz.marketing.workbench"].get_sidecar_context("res.partner", self.partner.id),
            {"capability": "unsupported"},
        )
        self.assertEqual(context["campaign"], {
            "id": campaign.id,
            "name": "Campaign workspace context",
            "code": "workspace-context-2026",
            "state": "draft",
            "revision": 1,
        })
        self.assertEqual(context["audience"], {"total": 1, "eligible": 0, "blocked": 1, "unknown": 0})
        self.assertEqual(context["deliveryPolicy"], {"state": "missing", "mode": False})
        self.assertEqual(context["blockers"], ["delivery_policy_missing"])
        self.assertTrue(context["actions"]["prepareAudience"])

        manager_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        base_group = self.env.ref("base.group_user")
        manager = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Workspace manager without system administration",
                "login": "workspace-manager-no-admin@example.test",
                user_group_field(self.env): [(6, 0, [base_group.id, manager_group.id])],
            }
        )
        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.workbench"].with_user(manager).get_campaign_context(campaign.id)

from odoo.exceptions import AccessError
from odoo.tests.common import SavepointCase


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
                "groups_id": [(6, 0, [base_group.id, author_group.id])],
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
                "groups_id": [(6, 0, [base_group.id, manager_group.id])],
            }
        )
        action = self.env["openbeatz.marketing.workbench"].with_user(manager).action_open_workbench()
        workbench = self.env["openbeatz.marketing.workbench"].browse(action["res_id"])
        self.assertEqual(workbench.open_dedupe_review_count, 1)
        self.assertEqual(workbench.action_open_dedupe_reviews()["domain"], [("state", "=", "pending")])

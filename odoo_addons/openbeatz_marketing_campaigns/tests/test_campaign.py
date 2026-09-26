import importlib.util
from datetime import timedelta
from pathlib import Path

from odoo import fields
from odoo.exceptions import AccessError, UserError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from odoo.addons.openbeatz_marketing_core.test_support import user_group_field


class TestOpenBeatzMarketingCampaign(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.policy = cls.env["openbeatz.marketing.delivery.policy"].create(
            {"channel": "email", "purpose": "newsletter", "mode": "external_outbox"}
        )
        cls.partner = cls.env["res.partner"].create({"name": "Campaign Contact"})
        cls.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": cls.partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "source": "doi",
                "legal_basis": "consent",
                "text_version": "v1",
                "occurred_at": "2026-09-23 12:00:00",
                "proof_reference": "doi://campaign-contact",
                "processing_source": "test",
            }
        )
        cls.engagement = cls.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": "ticketpay",
                "external_id": "campaign-ticket-1",
                "engagement_type": "purchase",
                "partner_id": cls.partner.id,
                "revenue_amount": 25.0,
                "currency_code": "EUR",
                "occurred_at": "2026-09-23 13:00:00",
                "version_or_hash": "campaign-ticket-1",
            }
        )

    def test_prepared_audience_includes_only_sendable_contacts(self):
        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Purchasers", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Autumn campaign",
                "code": "autumn-2026",
                "segment_id": segment.id,
                "channel": "email",
                "purpose": "newsletter",
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "autumn-2026",
            }
        )
        campaign.action_prepare_audience()
        self.assertEqual(campaign.eligible_count, 1)
        self.assertEqual(campaign.recipient_ids.status, "eligible")

    def test_purchase_attribution_is_idempotent(self):
        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Purchasers for attribution", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Attribution campaign",
                "code": "attribution-2026",
                "segment_id": segment.id,
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "attribution-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        attributions = self.env["openbeatz.marketing.campaign.attribution"]
        attributions.record_purchase(campaign.code, self.engagement)
        attributions.record_purchase(campaign.code, self.engagement)
        self.assertEqual(campaign.conversion_count, 1)
        self.assertEqual(campaign.attributed_revenue, 25.0)

    def test_event_trigger_is_queued_only_for_a_permitted_contact(self):
        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Triggered purchasers", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Triggered campaign",
                "code": "triggered-2026",
                "segment_id": segment.id,
                "delivery_mode": "event_triggered",
                "channel": "email",
                "purpose": "newsletter",
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "triggered-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        triggers = self.env["openbeatz.marketing.event.trigger"].enqueue_for_engagement(self.engagement)
        self.assertEqual(len(triggers), 1)
        self.assertEqual(triggers.state, "queued")
        self.assertEqual(campaign.queued_trigger_count, 1)

    def test_event_trigger_is_blocked_without_consent(self):
        partner = self.env["res.partner"].create({"name": "No Consent"})
        engagement = self.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": "ticketpay",
                "external_id": "blocked-ticket-1",
                "engagement_type": "purchase",
                "partner_id": partner.id,
                "occurred_at": "2026-09-23 14:00:00",
                "version_or_hash": "blocked-ticket-1",
            }
        )
        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Blocked purchasers", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Blocked trigger campaign",
                "code": "blocked-trigger-2026",
                "segment_id": segment.id,
                "delivery_mode": "event_triggered",
                "channel": "email",
                "purpose": "newsletter",
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "blocked-trigger-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        trigger = self.env["openbeatz.marketing.event.trigger"].enqueue_for_engagement(engagement)
        self.assertEqual(trigger.campaign_id, campaign)
        self.assertEqual(trigger.state, "blocked")
        self.assertEqual(trigger.state_reason, "consent_or_suppression_or_policy")

    def test_mailing_final_check_excludes_revoked_consent_and_blocks_ungoverned_mailings(self):
        self.policy.write({"mode": "odoo_mailing"})
        mailing = self.env["mailing.mailing"].create(
            {
                "subject": "Consent gate",
                "body_html": "<p>Consent gate</p>",
                "email_from": "marketing@example.test",
                "mailing_model_id": self.env["ir.model"]._get_id("res.partner"),
                "mailing_domain": "[('id', '=', %s)]" % self.partner.id,
            }
        )
        with self.assertRaises(AccessError):
            mailing.action_put_in_queue()

        segment = self.env["openbeatz.marketing.segment"].create(
            {"name": "Mailing gate purchasers", "engagement_type": "purchase"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Mailing gate campaign",
                "code": "mailing-gate-2026",
                "segment_id": segment.id,
                "mailing_id": mailing.id,
                "channel": "email",
                "purpose": "newsletter",
                "utm_source": "openbeatz",
                "utm_medium": "email",
                "utm_campaign": "mailing-gate-2026",
            }
        )
        excluded_partner = self.env["res.partner"].create({"name": "Excluded by mailing domain"})
        self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": excluded_partner.id, "channel": "email", "purpose": "newsletter",
                "status": "granted", "source": "doi", "legal_basis": "consent", "text_version": "v1",
                "occurred_at": "2026-09-23 12:30:00", "proof_reference": "doi://excluded", "processing_source": "test",
            }
        )
        self.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": "ticketpay", "external_id": "mailing-domain-excluded", "engagement_type": "purchase",
                "partner_id": excluded_partner.id, "occurred_at": "2026-09-23 12:30:00", "version_or_hash": "mailing-domain-excluded",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        self.assertEqual(
            self.env["res.partner"].search(mailing._get_recipients_domain()),
            self.partner,
        )
        self.assertEqual(mailing._get_remaining_recipients(), [self.partner.id])

        self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": self.partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "revoked",
                "source": "unsubscribe",
                "legal_basis": "consent",
                "text_version": "newsletter-v1",
                "occurred_at": "2026-09-23 15:00:00",
                "proof_reference": "unsubscribe://campaign-contact",
                "revoked_at": "2026-09-23 15:00:00",
                "processing_source": "test",
            }
        )
        self.assertEqual(mailing._get_remaining_recipients(), [])
        # The mass-mailing cron invokes this lower-level seam directly, so a
        # caller cannot bypass the final eligibility check through the queue.
        with self.assertRaises(AccessError):
            mailing._action_send_mail([self.partner.id])
        campaign.invalidate_recordset(["recipient_ids"])
        recipient = campaign.recipient_ids.filtered(lambda candidate: candidate.partner_id == self.partner)
        self.assertEqual(recipient.snapshot_status, "eligible")
        self.assertEqual(recipient.status, "eligible")
        self.assertEqual(recipient.current_delivery_status, "blocked")
        self.assertEqual(recipient.current_delivery_reason, "consent:revoked")
        self.assertTrue(recipient.last_eligibility_event_id)

    def test_unlinked_mailing_is_not_intercepted_without_an_odoo_mailing_policy(self):
        mailing = self.env["mailing.mailing"].create(
            {
                "subject": "Native Odoo mailing",
                "body_html": "<p>Native Odoo mailing</p>",
                "email_from": "marketing@example.test",
                "mailing_model_id": self.env["ir.model"]._get_id("res.partner"),
            }
        )

        self.assertFalse(mailing._openbeatz_campaign())

    def test_material_change_invalidates_approval_and_audience_revision(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Revision campaign", "code": "revision-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Revision purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "revision-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        campaign.write({"utm_campaign": "revision-2026b"})
        self.assertEqual(campaign.state, "draft")
        self.assertEqual(campaign.revision, 2)
        self.assertFalse(campaign.approved_revision)

    def test_mailing_content_change_invalidates_linked_approval(self):
        self.policy.write({"mode": "odoo_mailing"})
        mailing = self.env["mailing.mailing"].create(
            {
                "subject": "Original", "body_html": "<p>Original</p>",
                "email_from": "marketing@example.test",
                "mailing_model_id": self.env["ir.model"]._get_id("res.partner"),
            }
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Content revision", "code": "content-revision-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Content revision purchasers", "engagement_type": "purchase"}
                ).id,
                "mailing_id": mailing.id, "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "content-revision-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        approval = campaign.approval_ids
        self.assertEqual(approval.evidence_status, "verified")
        self.assertEqual(approval.mailing_fingerprint, mailing._openbeatz_content_fingerprint())
        mailing.write({"body_html": "<p>Changed</p>"})
        self.assertEqual(campaign.state, "draft")
        self.assertEqual(campaign.revision, 2)

    def test_mailing_attachment_change_invalidates_linked_approval(self):
        self.policy.write({"mode": "odoo_mailing"})
        mailing = self.env["mailing.mailing"].create(
            {
                "subject": "Attachment evidence", "body_html": "<p>Original</p>",
                "email_from": "marketing@example.test",
                "mailing_model_id": self.env["ir.model"]._get_id("res.partner"),
            }
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Attachment revision", "code": "attachment-revision-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Attachment purchasers", "engagement_type": "purchase"}
                ).id,
                "mailing_id": mailing.id, "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "attachment-revision-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        attachment = self.env["ir.attachment"].create(
            {"name": "campaign-terms.txt", "type": "binary", "datas": "YXBwcm92ZWQ="}
        )

        mailing.write({"attachment_ids": [(4, attachment.id)]})

        self.assertEqual(campaign.state, "draft")
        self.assertEqual(campaign.revision, 2)

    def test_non_material_mailing_change_keeps_approval_evidence_current(self):
        self.policy.write({"mode": "odoo_mailing"})
        mailing = self.env["mailing.mailing"].create(
            {
                "subject": "Fingerprint", "body_html": "<p>Fingerprint</p>",
                "email_from": "marketing@example.test",
                "mailing_model_id": self.env["ir.model"]._get_id("res.partner"),
            }
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Fingerprint evidence", "code": "fingerprint-evidence-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Fingerprint purchasers", "engagement_type": "purchase"}
                ).id,
                "mailing_id": mailing.id, "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "fingerprint-evidence-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        fingerprint = campaign.approval_ids.mailing_fingerprint
        mailing.write({"openbeatz_internal_note": "Internal campaign label"})
        self.assertEqual(campaign.state, "approved")
        self.assertEqual(campaign.approval_ids.mailing_fingerprint, fingerprint)

    def test_direct_state_and_audience_writes_are_rejected(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Protected state", "code": "protected-state-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Protected state purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "protected-state-2026",
            }
        )
        manager_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        user_group = self.env.ref("base.group_user")
        manager = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Campaign Manager", "login": "campaign-manager@example.test", user_group_field(self.env): [(6, 0, [user_group.id, manager_group.id])]},
        )
        with self.assertRaises(AccessError):
            campaign.with_user(manager).write({"state": "approved", "approved_revision": 1})
        campaign.action_prepare_audience()
        with self.assertRaises(AccessError):
            self.env["openbeatz.marketing.campaign.recipient"].with_user(manager).create(
                {"campaign_id": campaign.id, "partner_id": self.partner.id, "revision": 1, "status": "eligible"}
            )

    def test_manager_approval_creates_evidence_through_controlled_service(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Manager approval", "code": "manager-approval-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Manager approval purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "manager-approval-2026",
            }
        )
        manager_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        user_group = self.env.ref("base.group_user")
        manager = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Approval Manager", "login": "approval-manager@example.test", user_group_field(self.env): [(6, 0, [user_group.id, manager_group.id])]},
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()

        campaign.with_user(manager).action_approve()

        campaign.invalidate_recordset(["state", "approved_revision", "approval_ids"])
        self.assertEqual(campaign.state, "approved")
        self.assertEqual(campaign.approved_revision, campaign.revision)
        self.assertEqual(campaign.approval_ids.approved_by, manager)

    def test_outbox_uses_claim_and_result_instead_of_direct_write(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Outbox claim", "code": "outbox-claim-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Outbox claim purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "outbox-claim-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        outbox = self.env["openbeatz.marketing.campaign.outbox"].search([( "campaign_id", "=", campaign.id)], limit=1)
        integrator_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_integrator")
        user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Outbox Integrator", "login": "outbox-integrator@example.test", user_group_field(self.env): [(6, 0, [user_group.id, integrator_group.id])]},
        )
        with self.assertRaises(AccessError):
            outbox.with_user(integrator).write({"state": "dispatched"})
        claim = outbox.with_user(integrator).claim_delivery(outbox.id, "worker-a")
        result = outbox.with_user(integrator).report_delivery_result(
            claim["claimId"], "worker-a", "dispatched", "provider-1"
        )
        self.assertEqual(result["state"], "dispatched")

    def test_delivery_result_rejects_a_foreign_worker_and_integrator(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Claim ownership", "code": "claim-ownership-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Claim ownership purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "claim-ownership-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        outbox = self.env["openbeatz.marketing.campaign.outbox"].search(
            [("campaign_id", "=", campaign.id)], limit=1
        )
        integrator_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_integrator")
        user_group = self.env.ref("base.group_user")
        claiming_integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Claiming Integrator", "login": "claiming-integrator@example.test", user_group_field(self.env): [(6, 0, [user_group.id, integrator_group.id])]},
        )
        foreign_integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Foreign Integrator", "login": "foreign-integrator@example.test", user_group_field(self.env): [(6, 0, [user_group.id, integrator_group.id])]},
        )
        claim = outbox.with_user(claiming_integrator).claim_delivery(outbox.id, "worker-a")

        with self.assertRaises(ValidationError):
            outbox.with_user(foreign_integrator).report_delivery_result(
                claim["claimId"], "worker-b", "dispatched", "provider-foreign"
            )
        with self.assertRaises(ValidationError):
            outbox.with_user(claiming_integrator).report_delivery_result(
                claim["claimId"], "worker-b", "dispatched", "provider-foreign"
            )

        result = outbox.with_user(claiming_integrator).report_delivery_result(
            claim["claimId"], "worker-a", "dispatched", "provider-a"
        )
        self.assertEqual(result["state"], "dispatched")

    def test_operations_can_retry_only_a_provider_failed_delivery(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Operations retry", "code": "operations-retry-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Operations retry purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "operations-retry-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        outbox = self.env["openbeatz.marketing.campaign.outbox"].search(
            [("campaign_id", "=", campaign.id)], limit=1
        )
        integrator_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_integrator")
        operations_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_operations")
        user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Retry Integrator", "login": "retry-integrator@example.test", user_group_field(self.env): [(6, 0, [user_group.id, integrator_group.id])]},
        )
        operations = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Marketing Operations", "login": "operations@example.test", user_group_field(self.env): [(6, 0, [user_group.id, operations_group.id])]},
        )
        claim = outbox.with_user(integrator).claim_delivery(outbox.id, "worker-retry")
        outbox.with_user(integrator).report_delivery_result(
            claim["claimId"], "worker-retry", "failed", error="timeout"
        )
        outbox.with_user(operations).action_retry_failed_delivery()
        self.assertEqual(outbox.state, "queued")
        with self.assertRaises(UserError):
            outbox.with_user(operations).action_retry_failed_delivery()

    def test_expired_claim_reclaimer_is_idempotent_and_revokes_the_old_worker(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Expired claim", "code": "expired-claim-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Expired claim purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "expired-claim-2026",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        outbox = self.env["openbeatz.marketing.campaign.outbox"].search(
            [("campaign_id", "=", campaign.id)], limit=1
        )
        integrator_group = self.env.ref("openbeatz_marketing_core.group_openbeatz_marketing_integrator")
        user_group = self.env.ref("base.group_user")
        integrator = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Expired Claim Integrator",
                "login": "expired-claim-integrator@example.test",
                user_group_field(self.env): [(6, 0, [user_group.id, integrator_group.id])],
            }
        )
        claim = outbox.with_user(integrator).claim_delivery(outbox.id, "worker-expired")
        outbox.sudo()._write_delivery_state(
            {"claim_expires_at": fields.Datetime.now() - timedelta(seconds=1)}
        )

        self.assertEqual(outbox._cron_reclaim_expired_claims(), 1)
        outbox.invalidate_recordset()
        self.assertEqual(outbox.state, "queued")
        self.assertEqual(outbox.state_reason, "claim_expired")
        self.assertFalse(outbox.claim_id)
        self.assertFalse(outbox.claim_expires_at)
        self.assertEqual(outbox._cron_reclaim_expired_claims(), 0)
        with self.assertRaises(ValidationError):
            outbox.with_user(integrator).report_delivery_result(
                claim["claimId"], "worker-expired", "dispatched", "provider-expired"
            )
        replacement = outbox.with_user(integrator).claim_delivery(outbox.id, "worker-replacement")
        self.assertNotEqual(replacement["claimId"], claim["claimId"])

    def test_current_version_migration_invalidates_pending_deliveries(self):
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Migration campaign", "code": "migration-campaign-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Migration purchasers", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "migration-campaign-2026",
            }
        )
        campaign._write_transition({"state": "approved", "approved_revision": campaign.revision})
        trigger = self.env["openbeatz.marketing.event.trigger"].create(
            {
                "campaign_id": campaign.id, "engagement_id": self.engagement.id,
                "partner_id": self.partner.id, "channel": "email", "purpose": "newsletter",
                "campaign_revision": campaign.revision, "occurred_at": self.engagement.occurred_at,
                "state": "queued",
            }
        )
        outbox = self.env["openbeatz.marketing.campaign.outbox"].create_or_get(
            campaign, self.partner, "event"
        )
        migration_path = Path(__file__).resolve().parents[1] / "migrations" / "19.0.1.3.0" / "post-migrate.py"
        spec = importlib.util.spec_from_file_location("openbeatz_campaign_migration_190130", migration_path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)

        self.env.flush_all()
        migration.migrate(self.env.cr, "19.0.1.3.0")
        campaign.invalidate_recordset(["state", "approved_revision"])
        trigger.invalidate_recordset(["state", "state_reason"])
        outbox.invalidate_recordset(["state", "state_reason"])
        self.assertEqual(campaign.state, "draft")
        self.assertFalse(campaign.approved_revision)
        self.assertEqual(trigger.state, "invalidated")
        self.assertEqual(outbox.state, "invalidated")

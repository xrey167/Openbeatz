try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase
from odoo.exceptions import ValidationError


class TestOpenBeatzMarketingForm(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.consent_text = cls.env["openbeatz.marketing.consent.text.version"].create(
            {
                "name": "Newsletter v1",
                "purpose": "newsletter",
                "legal_basis": "consent",
                "version": "newsletter-v1",
                "body_html": "<p>I agree.</p>",
            }
        )
        cls.form = cls.env["openbeatz.marketing.form.configuration"].create(
            {
                "name": "Newsletter",
                "consent_text_id": cls.consent_text.id,
                "thank_you_message": "Thanks.",
            }
        )

    def test_submission_creates_partner_consent_and_source_data(self):
        submission = self.env["openbeatz.marketing.form.submission"].capture(
            self.form.id,
            {
                "name": "Website Contact",
                "email": "website@example.test",
                "consent": "on",
                "utm_source": "attacker",
                "utm_medium": "attacker",
                "utm_campaign": "attacker",
            },
            "web:test-1",
        )
        self.assertTrue(submission.consent_granted)
        self.assertFalse(submission.utm_campaign)
        self.assertEqual(submission.consent_text_snapshot, self.consent_text.body_html)
        self.assertEqual(submission.consent_text_sha256, self.consent_text.body_sha256)
        self.assertTrue(
            self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                submission.partner_id.id, "email", "newsletter"
            )
        )

    def test_ambiguous_email_never_creates_a_third_profile(self):
        self.env["res.partner"].create({"name": "Duplicate one", "email": "duplicate@example.test"})
        self.env["res.partner"].create({"name": "Duplicate two", "email": "duplicate@example.test"})
        with self.assertRaises(ValidationError):
            self.env["openbeatz.marketing.form.submission"].capture(
                self.form.id,
                {"name": "Duplicate", "email": "duplicate@example.test", "consent": "on"},
                "web:duplicate",
            )
        self.assertEqual(
            self.env["res.partner"].search_count(
                [("openbeatz_marketing_email_normalized", "=", "duplicate@example.test")]
            ),
            2,
        )

    def test_used_consent_text_cannot_be_changed_and_snapshot_survives(self):
        submission = self.env["openbeatz.marketing.form.submission"].capture(
            self.form.id, {"name": "Proof", "email": "proof@example.test", "consent": "on"}, "web:proof"
        )
        with self.assertRaises(Exception):
            self.consent_text.write({"body_html": "<p>Changed.</p>"})
        self.assertEqual(submission.consent_text_sha256, self.consent_text.body_sha256)

    def test_tracking_uses_only_a_signed_current_campaign_token(self):
        self.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_marketing_forms.tracking_hmac_secret", "test-secret"
        )
        self.env["openbeatz.marketing.delivery.policy"].create(
            {"channel": "email", "purpose": "newsletter", "mode": "external_outbox"}
        )
        campaign = self.env["openbeatz.marketing.campaign"].create(
            {
                "name": "Tracked form", "code": "tracked-form-2026",
                "segment_id": self.env["openbeatz.marketing.segment"].create(
                    {"name": "Tracked form segment", "engagement_type": "purchase"}
                ).id,
                "channel": "email", "purpose": "newsletter",
                "utm_source": "openbeatz", "utm_medium": "email", "utm_campaign": "tracked-form-2026",
            }
        )
        audience_submission = self.env["openbeatz.marketing.form.submission"].capture(
            self.form.id,
            {"name": "Tracked audience", "email": "tracked-audience@example.test", "consent": "on"},
            "web:tracked-audience",
        )
        self.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": "test",
                "external_id": "tracked-form-audience",
                "engagement_type": "purchase",
                "partner_id": audience_submission.partner_id.id,
                "occurred_at": "2026-01-01 12:00:00",
                "version_or_hash": "test-v1",
            }
        )
        campaign.action_prepare_audience()
        campaign.action_request_approval()
        campaign.action_approve()
        token = self.env["openbeatz.marketing.tracking.token"].issue(campaign.id)
        submission = self.env["openbeatz.marketing.form.submission"].capture(
            self.form.id,
            {"name": "Tracked", "email": "tracked@example.test", "consent": "on", "utm_campaign": "forged"},
            "web:tracked", token,
        )
        self.assertEqual(submission.campaign_id, campaign)
        self.assertEqual(submission.utm_campaign, campaign.utm_campaign)
        self.assertFalse(
            self.env["openbeatz.marketing.tracking.token"].verify(token + "forged")
        )

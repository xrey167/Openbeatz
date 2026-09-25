import importlib.util
from pathlib import Path

try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase


class TestOpenBeatzMarketingFormMigration(SavepointCase):
    def _migration_module(self):
        migration_path = Path(__file__).resolve().parents[1] / "migrations" / "19.0.1.2.0" / "post-migrate.py"
        spec = importlib.util.spec_from_file_location("openbeatz_forms_migration_190120", migration_path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        return migration

    def test_legacy_form_consent_is_snapshotted_and_delivery_is_blocked(self):
        # `privacy_notice` was a stored legacy field. Fresh schemas no longer
        # create it, so recreate the old column inside this savepoint before
        # exercising the real upgrade hook.
        self.env.cr.execute(
            "ALTER TABLE openbeatz_marketing_form_configuration "
            "ADD COLUMN IF NOT EXISTS privacy_notice text"
        )
        form = self.env["openbeatz.marketing.form.configuration"].create(
            {"name": "Legacy newsletter form", "active": False, "thank_you_message": "Thanks."}
        )
        self.env.cr.execute(
            """
            UPDATE openbeatz_marketing_form_configuration
               SET purpose = %s,
                   legal_basis = %s,
                   text_version = %s,
                   privacy_notice = %s
             WHERE id = %s
            """,
            ("newsletter", "consent", "legacy-v1", "<p>Legacy consent text.</p>", form.id),
        )
        partner = self.env["res.partner"].create(
            {"name": "Legacy contact", "email": "legacy-consent@example.test"}
        )
        submission = self.env["openbeatz.marketing.form.submission"].create(
            {
                "form_id": form.id,
                "partner_id": partner.id,
                "consent_granted": True,
                "request_reference": "legacy:submission:1",
            }
        )
        self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": partner.id,
                "channel": "email",
                "purpose": "newsletter",
                "status": "granted",
                "source": "website_form",
                "legal_basis": "consent",
                "text_version": "legacy-v1",
                "occurred_at": "2026-01-01 12:00:00",
                "proof_reference": "legacy:ledger:1",
                "processing_source": "legacy-forms",
            }
        )

        self._migration_module().migrate(self.env.cr, "19.0.1.2.0")
        form.invalidate_recordset()
        submission.invalidate_recordset()

        self.assertTrue(form.consent_text_id)
        self.assertEqual(submission.consent_text_id, form.consent_text_id)
        self.assertEqual(submission.consent_text_snapshot, "<p>Legacy consent text.</p>")
        self.assertEqual(submission.evidence_status, "legacy_unverified")
        self.assertFalse(
            self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                partner.id, "email", "newsletter"
            )
        )
        audit = self.env["openbeatz.marketing.form.migration.audit"].search(
            [("migration_key", "=", "19.0.1.2.0")], limit=1
        )
        self.assertTrue(audit)

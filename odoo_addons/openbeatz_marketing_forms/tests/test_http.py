from odoo.tests.common import HttpCase


class TestOpenBeatzMarketingFormHttp(HttpCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        consent_text = cls.env["openbeatz.marketing.consent.text.version"].create(
            {
                "name": "Public form v1",
                "purpose": "newsletter",
                "legal_basis": "consent",
                "version": "public-form-v1",
                "body_html": "<p>Public test consent.</p>",
            }
        )
        cls.form = cls.env["openbeatz.marketing.form.configuration"].create(
            {
                "name": "Public marketing form",
                "consent_text_id": consent_text.id,
                "thank_you_message": "Thanks.",
            }
        )

    def test_active_public_form_renders_without_raw_utm_attribution(self):
        response = self.url_open(
            "/openbeatz/forms/%s?utm_source=attacker&utm_medium=attacker&utm_campaign=attacker" % self.form.id
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("Public test consent", response.text)
        self.assertNotIn("value=\"attacker\"", response.text)

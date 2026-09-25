import hashlib

from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzMarketingConsentTextVersion(models.Model):
    _name = "openbeatz.marketing.consent.text.version"
    _description = "OpenBeatz Consent Text Version"
    _order = "purpose, version desc, id desc"

    name = fields.Char(required=True)
    purpose = fields.Char(required=True, index=True)
    legal_basis = fields.Char(required=True)
    version = fields.Char(required=True, index=True)
    body_html = fields.Html(required=True, sanitize=True)
    body_sha256 = fields.Char(compute="_compute_body_sha256", store=True, readonly=True, index=True)
    active = fields.Boolean(default=True)
    submission_ids = fields.One2many("openbeatz.marketing.form.submission", "consent_text_id")

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_consent_text_version_unique = named_constraint(
            "openbeatz_consent_text_version_unique",
            "UNIQUE(purpose, version)",
            "This consent text version already exists for the purpose.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_consent_text_version_unique", "unique(purpose, version)", "This consent text version already exists for the purpose."),
        ]

    @api.depends("body_html")
    def _compute_body_sha256(self):
        for record in self:
            record.body_sha256 = hashlib.sha256((record.body_html or "").encode("utf-8")).hexdigest()

    def write(self, vals):
        if any(record.submission_ids for record in self):
            raise UserError(_("A consent text version that was used for a submission is immutable."))
        return super().write(vals)

    def unlink(self):
        if any(record.submission_ids for record in self):
            raise UserError(_("A used consent text version cannot be deleted."))
        return super().unlink()


class OpenBeatzMarketingFormConfiguration(models.Model):
    _name = "openbeatz.marketing.form.configuration"
    _description = "OpenBeatz Marketing Website Form"
    _order = "name"

    name = fields.Char(required=True)
    active = fields.Boolean(default=True)
    # Kept nullable only for the 19.0.1.2.0 upgrade hook. New or activated
    # forms are still rejected without a resolved immutable text version.
    consent_text_id = fields.Many2one(
        "openbeatz.marketing.consent.text.version", ondelete="restrict", index=True
    )
    purpose = fields.Char(related="consent_text_id.purpose", store=True, readonly=True)
    legal_basis = fields.Char(related="consent_text_id.legal_basis", store=True, readonly=True)
    text_version = fields.Char(related="consent_text_id.version", store=True, readonly=True)
    privacy_notice = fields.Html(related="consent_text_id.body_html", readonly=True)
    thank_you_message = fields.Html(required=True, sanitize=True, default="Thank you.")
    submission_ids = fields.One2many("openbeatz.marketing.form.submission", "form_id")
    submission_count = fields.Integer(compute="_compute_submission_count")

    def _compute_submission_count(self):
        for form in self:
            form.submission_count = len(form.submission_ids)

    @api.constrains("consent_text_id", "active")
    def _check_active_consent_text(self):
        for form in self:
            if form.active and (not form.consent_text_id or not form.consent_text_id.active):
                raise ValidationError(_("An active form must reference an active consent text version."))


class OpenBeatzMarketingFormSubmission(models.Model):
    _name = "openbeatz.marketing.form.submission"
    _description = "OpenBeatz Marketing Form Submission"
    _order = "submitted_at desc, id desc"

    form_id = fields.Many2one("openbeatz.marketing.form.configuration", required=True, ondelete="restrict", index=True)
    partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict", index=True)
    submitted_at = fields.Datetime(required=True, default=fields.Datetime.now, index=True)
    consent_granted = fields.Boolean(required=True)
    consent_text_id = fields.Many2one(
        "openbeatz.marketing.consent.text.version", ondelete="restrict", index=True
    )
    consent_text_snapshot = fields.Html(sanitize=True, readonly=True)
    consent_text_sha256 = fields.Char(readonly=True, index=True)
    evidence_status = fields.Selection(
        [("verified", "Verified"), ("legacy_unverified", "Legacy Unverified")],
        required=True, default="verified", readonly=True, index=True,
    )
    campaign_id = fields.Many2one("openbeatz.marketing.campaign", ondelete="set null", index=True)
    utm_source = fields.Char()
    utm_medium = fields.Char()
    utm_campaign = fields.Char()
    request_reference = fields.Char(required=True, index=True)

    @api.model
    def capture(self, form_id, values, request_reference, tracking_token=None):
        form = self.env["openbeatz.marketing.form.configuration"].browse(form_id).exists()
        if not form or not form.active:
            raise ValidationError(_("This form is not available."))
        if not form.consent_text_id.active:
            raise ValidationError(_("This form's consent text is no longer active."))
        if not isinstance(values, dict):
            raise ValidationError(_("Form data must be an object."))
        name = str(values.get("name") or "").strip()
        email = str(values.get("email") or "").strip().casefold()
        if not name or "@" not in email:
            raise ValidationError(_("Name and a valid email address are required."))
        candidates = self.env["res.partner"].search(
            [("openbeatz_marketing_email_normalized", "=", email)], limit=2
        )
        if len(candidates) == 1:
            partner = candidates
        elif len(candidates) > 1:
            raise ValidationError(_("This email address requires an identity review before it can be used."))
        else:
            partner = self.env["res.partner"].create({"name": name, "email": email, "company_type": "person"})
        granted = values.get("consent") in {True, "true", "on", "1", 1}
        # Never trust hidden UTM POST fields.  Attribution is deliberately
        # absent without a current, signed, campaign-bound token.
        tracking = self.env["openbeatz.marketing.tracking.token"].verify(tracking_token)
        submission = self.create(
            {
                "form_id": form.id,
                "partner_id": partner.id,
                "consent_granted": granted,
                "consent_text_id": form.consent_text_id.id,
                "consent_text_snapshot": form.consent_text_id.body_html,
                "consent_text_sha256": form.consent_text_id.body_sha256,
                "evidence_status": "verified",
                "campaign_id": tracking["campaign"].id if tracking else False,
                "utm_source": tracking["utm_source"] if tracking else False,
                "utm_medium": tracking["utm_medium"] if tracking else False,
                "utm_campaign": tracking["utm_campaign"] if tracking else False,
                "request_reference": request_reference,
            }
        )
        self.env["openbeatz.marketing.consent.ledger"].create(
            {
                "partner_id": partner.id,
                "channel": "email",
                "purpose": form.consent_text_id.purpose,
                "status": "granted" if granted else "denied",
                "source": "website_form",
                "legal_basis": form.consent_text_id.legal_basis,
                "text_version": form.consent_text_id.version,
                "text_snapshot": form.consent_text_id.body_html,
                "text_sha256": form.consent_text_id.body_sha256,
                "evidence_status": "verified",
                "occurred_at": submission.submitted_at,
                "proof_reference": "website-form:%s:%s" % (submission.id, form.consent_text_id.body_sha256),
                "processing_source": "openbeatz_marketing_forms",
            }
        )
        return submission


class OpenBeatzMarketingFormMigrationAudit(models.Model):
    _name = "openbeatz.marketing.form.migration.audit"
    _description = "OpenBeatz Form Migration Audit"
    _order = "create_date desc, id desc"

    migration_key = fields.Char(required=True, readonly=True, index=True)
    details = fields.Text(required=True, readonly=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_form_migration_audit_unique = named_constraint(
            "openbeatz_form_migration_audit_unique",
            "UNIQUE(migration_key)",
            "This migration audit already exists.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_form_migration_audit_unique", "unique(migration_key)", "This migration audit already exists."),
        ]

    def write(self, vals):
        raise UserError(_("Migration audit records are immutable."))

    def unlink(self):
        raise UserError(_("Migration audit records cannot be deleted."))


class OpenBeatzMarketingFormMigrationReview(models.Model):
    _name = "openbeatz.marketing.form.migration.review"
    _description = "OpenBeatz Form Migration Review"
    _order = "create_date desc, id desc"

    form_id = fields.Many2one("openbeatz.marketing.form.configuration", required=True, ondelete="restrict", index=True)
    reason = fields.Char(required=True)
    details = fields.Text(required=True)
    state = fields.Selection([("open", "Open"), ("resolved", "Resolved")], required=True, default="open")

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_form_migration_review_unique = named_constraint(
            "openbeatz_form_migration_review_unique",
            "UNIQUE(form_id, reason)",
            "This migration review already exists.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_form_migration_review_unique", "unique(form_id, reason)", "This migration review already exists."),
        ]

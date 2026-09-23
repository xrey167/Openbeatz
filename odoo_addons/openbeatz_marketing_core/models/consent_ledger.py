from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError


class OpenBeatzConsentLedger(models.Model):
    _name = "openbeatz.marketing.consent.ledger"
    _description = "OpenBeatz Marketing Consent Ledger"
    _order = "occurred_at desc, id desc"

    partner_id = fields.Many2one("res.partner", required=True, index=True, ondelete="cascade")
    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True, index=True
    )
    purpose = fields.Char(required=True, index=True)
    status = fields.Selection(
        [("granted", "Granted"), ("denied", "Denied"), ("revoked", "Revoked"), ("unknown", "Unknown")],
        required=True,
        index=True,
    )
    source = fields.Char(required=True, index=True)
    legal_basis = fields.Char(required=True)
    text_version = fields.Char(required=True)
    text_snapshot = fields.Html(sanitize=True, readonly=True)
    text_sha256 = fields.Char(readonly=True, index=True)
    evidence_status = fields.Selection(
        [("verified", "Verified"), ("legacy_unverified", "Legacy Unverified")],
        required=True,
        default="verified",
        readonly=True,
        index=True,
    )
    occurred_at = fields.Datetime(required=True, index=True)
    proof_reference = fields.Char(required=True)
    revoked_at = fields.Datetime()
    processing_source = fields.Char(required=True)
    note = fields.Text()

    def write(self, vals):
        raise UserError(_("Consent ledger entries are append-only. Record a new status instead."))

    def unlink(self):
        raise UserError(_("Consent ledger entries must not be deleted."))

    @api.model
    def is_sendable(self, partner_id, channel, purpose):
        return self.delivery_block_reason(partner_id, channel, purpose) is False

    @api.model
    def delivery_block_reason(self, partner_id, channel, purpose):
        """Return the stable reason for a final delivery decision, if blocked."""
        suppression = self.env["openbeatz.marketing.suppression"].search(
            [("partner_id", "=", partner_id), ("channel", "=", channel), ("active", "=", True)],
            limit=1,
        )
        if suppression:
            return "suppression:%s" % suppression.reason
        latest = self.search(
            [
                ("partner_id", "=", partner_id),
                ("channel", "=", channel),
                ("purpose", "=", purpose),
            ],
            limit=1,
        )
        if not latest:
            return "no_consent"
        if latest.status != "granted":
            return "consent:%s" % latest.status
        if latest.evidence_status != "verified":
            return "consent_evidence:%s" % latest.evidence_status
        return False

    @api.model
    def assert_sendable(self, partner_id, channel, purpose):
        if not self.is_sendable(partner_id, channel, purpose):
            raise AccessError(_("The recipient has no send permission for this channel and purpose."))
        return True


class OpenBeatzMarketingIngestion(models.AbstractModel):
    _inherit = "openbeatz.marketing.ingestion"

    @api.model
    def _route_event(self, event, run):
        result = super()._route_event(event, run)
        if result is not None:
            return result
        if event["entityType"] != "consent":
            return None

        data = event["data"]
        channel = self._event_text(data.get("channel"))
        purpose = self._event_text(data.get("purpose"))
        status = self._event_text(data.get("status") or data.get("action"))
        if status:
            status = status.lower()
        if channel not in {"email", "sms", "whatsapp"} or status not in {
            "granted",
            "denied",
            "revoked",
            "unknown",
        } or not purpose:
            return self._reject(run, _("Consent requires a supported channel, purpose, and status."))

        legal_basis = self._event_text(data.get("legalBasis"))
        text_version = self._event_text(data.get("textVersion"))
        proof_reference = self._event_text(data.get("proofReference"))
        consent_source = self._event_text(data.get("consentSource")) or event["source"]
        processing_source = self._event_text(data.get("processingSource")) or event["source"]
        if not legal_basis or not text_version or not proof_reference:
            return self._reject(
                run,
                _("Consent requires legalBasis, textVersion, and proofReference evidence."),
            )

        partner = self._resolve_partner_reference(data.get("partnerIdentity")) or self._resolved_partner_from_review(event)
        if not partner:
            review = self._open_review(
                event,
                run,
                "unresolved_partner",
                resolution_reference=data.get("partnerIdentity"),
            )
            return self._review_required(run, review)

        revoked_at = False
        if status == "revoked":
            revoked_at = data.get("revokedAt") or event["occurredAt"]
            try:
                fields.Datetime.to_datetime(revoked_at)
            except (TypeError, ValueError):
                return self._reject(run, _("revokedAt must be an ISO datetime."))

        # Ingestion is the only machine-write path into the legal ledger.  The
        # transport account has no direct create permission, so it cannot omit
        # the run, external identity, or required evidence through an ORM call.
        ledger = self.env["openbeatz.marketing.consent.ledger"].sudo().create(
            {
                "partner_id": partner.id,
                "channel": channel,
                "purpose": purpose,
                "status": status,
                "source": consent_source,
                "legal_basis": legal_basis,
                "text_version": text_version,
                "occurred_at": event["occurredAt"],
                "proof_reference": proof_reference,
                "revoked_at": revoked_at,
                "processing_source": processing_source,
                "note": self._event_text(data.get("note")) or False,
            }
        )
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "openbeatz.marketing.consent.ledger",
            ledger.id,
            event["versionOrHash"],
        )
        return self._complete(run, "accepted", "openbeatz.marketing.consent.ledger", ledger.id)

    @api.model
    def _event_text(self, value):
        if not isinstance(value, str):
            return False
        return value.strip() or False

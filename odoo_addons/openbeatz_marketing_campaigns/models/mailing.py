import hashlib
import json

from odoo import _, fields, models
from odoo.exceptions import AccessError, UserError

try:
    from odoo.fields import Domain
except ImportError:  # Odoo 15-18 compatibility; Domain is public in Odoo 19.
    from odoo.osv import expression

    Domain = None


class OpenBeatzMarketingMailing(models.Model):
    """Make canonical consent a mandatory final check for mass mailings."""

    _inherit = "mailing.mailing"

    openbeatz_internal_note = fields.Text(
        help="Internal operating note. It is deliberately excluded from approval evidence."
    )

    _openbeatz_material_fields = {
        "subject", "body_html", "body_arch", "email_from", "reply_to", "mailing_model_id",
        "mailing_domain", "mailing_on_mailing_list", "contact_list_ids", "attachment_ids",
    }

    def _openbeatz_content_fingerprint(self):
        """Hash all approval-relevant content without duplicating it in evidence."""
        self.ensure_one()
        values = {}
        for name in sorted(self._openbeatz_material_fields):
            if name not in self._fields:
                continue
            value = self[name]
            if hasattr(value, "ids"):
                value = value.ids
            elif hasattr(value, "id"):
                value = value.id
            values[name] = value or False
        return hashlib.sha256(
            json.dumps(values, sort_keys=True, default=str, separators=(",", ":")).encode()
        ).hexdigest()

    def write(self, vals):
        result = super().write(vals)
        if self._openbeatz_material_fields.intersection(vals):
            campaigns = self.env["openbeatz.marketing.campaign"].sudo().search(
                [("mailing_id", "in", self.ids), ("state", "in", ["pending_approval", "approved"])]
            )
            # Writing the same relation deliberately invokes the campaign's
            # revision logic; it is a content/template change, not a no-op.
            for campaign in campaigns:
                campaign.write({"mailing_id": campaign.mailing_id.id})
        return result

    def _openbeatz_campaign(self):
        self.ensure_one()
        campaigns = self.env["openbeatz.marketing.campaign"].sudo().search(
            [("mailing_id", "=", self.id)]
        )
        if not campaigns:
            # OpenBeatz must not take over unrelated Odoo mailings.  Once an
            # active Odoo-mailing policy exists, however, an unlinked mailing
            # is a deliberate policy violation and fails closed.
            policy_enabled = self.env["openbeatz.marketing.delivery.policy"].sudo().search_count(
                [("channel", "=", "email"), ("mode", "=", "odoo_mailing"), ("active", "=", True)]
            )
            if not policy_enabled:
                return False
            raise AccessError(
                _("Every marketing mailing must be linked to exactly one OpenBeatz campaign.")
            )
        if len(campaigns) != 1:
            raise AccessError(_("A marketing mailing cannot be linked to more than one OpenBeatz campaign."))
        campaign = campaigns[0]
        if campaign.state != "approved" or campaign.delivery_mode != "broadcast":
            raise UserError(_("Only approved broadcast campaigns may queue a mailing."))
        if campaign.channel != "email":
            raise UserError(_("An Odoo email mailing requires an email campaign."))
        campaign._assert_delivery_policy("odoo_mailing")
        if campaign.approved_revision != campaign.revision:
            raise UserError(_("The approved campaign revision is no longer current."))
        campaign._assert_approval_fingerprint()
        if self.mailing_model_real != "res.partner" or self.mailing_on_mailing_list:
            raise UserError(
                _("OpenBeatz marketing mailings must target canonical res.partner recipients, not mailing lists.")
            )
        return campaign

    def _openbeatz_sendable_recipient_ids(self, candidate_ids):
        self.ensure_one()
        campaign = self._openbeatz_campaign()
        if not campaign:
            return candidate_ids
        recipients = self.env["openbeatz.marketing.campaign.recipient"].sudo().search(
            [
                ("campaign_id", "=", campaign.id),
                ("revision", "=", campaign.approved_revision),
                ("partner_id", "in", candidate_ids),
            ]
        )
        recipients_by_partner = {recipient.partner_id.id: recipient for recipient in recipients}
        ledger = self.env["openbeatz.marketing.consent.ledger"].sudo()
        allowed_ids = []
        for partner_id in candidate_ids:
            recipient = recipients_by_partner.get(partner_id)
            allowed = recipient and recipient.snapshot_status == "eligible" and ledger.is_sendable(
                partner_id, campaign.channel, campaign.purpose
            )
            if allowed:
                recipient._record_delivery_eligibility(campaign, True)
                allowed_ids.append(partner_id)
            elif recipient:
                recipient._record_delivery_eligibility(
                    campaign,
                    False,
                    ledger.delivery_block_reason(partner_id, campaign.channel, campaign.purpose),
                )
        return allowed_ids

    def _get_recipients_domain(self):
        """Limit Odoo's recipient query to the immutable approved snapshot."""
        self.ensure_one()
        campaign = self._openbeatz_campaign()
        if not campaign:
            return super()._get_recipients_domain()
        partner_ids = self.env["openbeatz.marketing.campaign.recipient"].sudo().search(
            [
                ("campaign_id", "=", campaign.id),
                ("revision", "=", campaign.approved_revision),
                ("snapshot_status", "=", "eligible"),
            ]
        ).mapped("partner_id").ids
        domains = [super()._get_recipients_domain() or [], [("id", "in", partner_ids)]]
        if Domain is not None:
            return Domain.AND(domains)
        return expression.AND(domains)

    def _get_remaining_recipients(self):
        self.ensure_one()
        candidates = super()._get_remaining_recipients()
        return self._openbeatz_sendable_recipient_ids(candidates)

    def action_send_mail(self, res_ids=None):
        self.ensure_one()
        if not self._openbeatz_campaign():
            return super().action_send_mail(res_ids)
        candidates = res_ids if res_ids is not None else self._get_remaining_recipients()
        allowed_ids = self._openbeatz_sendable_recipient_ids(candidates)
        if not allowed_ids:
            raise AccessError(_("No approved, sendable recipients remain for this mailing."))
        # Odoo 19's public send hook is used here so both queued batches and
        # direct calls execute the same final consent and policy gate.
        return super().action_send_mail(allowed_ids)

    def _action_send_mail(self, res_ids=None):
        """Protect Odoo's queue-worker seam as well as the public action.

        Odoo's mass-mailing cron reaches this lower-level method directly.  It
        therefore has to repeat the campaign, immutable-snapshot, consent, and
        suppression checks instead of relying on ``action_send_mail``.
        """
        self.ensure_one()
        if not self._openbeatz_campaign():
            return super()._action_send_mail(res_ids)
        candidates = res_ids if res_ids is not None else self._get_remaining_recipients()
        allowed_ids = self._openbeatz_sendable_recipient_ids(candidates)
        if not allowed_ids:
            raise AccessError(_("No approved, sendable recipients remain for this mailing."))
        return super()._action_send_mail(allowed_ids)

    def action_put_in_queue(self):
        for mailing in self:
            mailing._openbeatz_campaign()
        return super().action_put_in_queue()

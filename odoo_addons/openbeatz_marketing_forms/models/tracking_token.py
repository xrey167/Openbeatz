import base64
import binascii
import hashlib
import hmac
import json
import secrets
import time

from odoo import _, api, models
from odoo.exceptions import ValidationError


class OpenBeatzMarketingTrackingToken(models.AbstractModel):
    _name = "openbeatz.marketing.tracking.token"
    _description = "OpenBeatz Signed Form Tracking Token"

    _parameter_name = "openbeatz_marketing_forms.tracking_hmac_secret"
    _default_ttl_days = 30
    _maximum_ttl_days = 90

    @api.model
    def _secret(self):
        secret = self.env["ir.config_parameter"].sudo().get_param(self._parameter_name)
        if not secret:
            raise ValidationError(_("The form tracking HMAC secret is not configured."))
        return secret.encode("utf-8")

    @api.model
    def issue(self, campaign_id, ttl_days=None):
        ttl_days = self._default_ttl_days if ttl_days is None else int(ttl_days)
        if ttl_days < 1 or ttl_days > self._maximum_ttl_days:
            raise ValidationError(_("Tracking tokens must expire between one and 90 days."))
        campaign = self.env["openbeatz.marketing.campaign"].browse(campaign_id).exists()
        if not campaign or campaign.state != "approved" or campaign.approved_revision != campaign.revision:
            raise ValidationError(_("Only an approved campaign may issue tracking tokens."))
        payload = {
            "campaign_id": campaign.id,
            "utm_source": campaign.utm_source,
            "utm_medium": campaign.utm_medium,
            "utm_campaign": campaign.utm_campaign,
            "exp": int(time.time()) + ttl_days * 24 * 60 * 60,
            "nonce": secrets.token_urlsafe(18),
        }
        encoded = base64.urlsafe_b64encode(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).rstrip(b"=")
        signature = hmac.new(self._secret(), encoded, hashlib.sha256).digest()
        return "%s.%s" % (
            encoded.decode("ascii"),
            base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii"),
        )

    @api.model
    def verify(self, token):
        if not token or not isinstance(token, str) or token.count(".") != 1:
            return False
        encoded, supplied_signature = token.split(".", 1)
        try:
            expected = hmac.new(self._secret(), encoded.encode("ascii"), hashlib.sha256).digest()
            actual = base64.urlsafe_b64decode(supplied_signature + "=" * (-len(supplied_signature) % 4))
            if not hmac.compare_digest(expected, actual):
                return False
            payload = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
            if not isinstance(payload, dict) or int(payload["exp"]) < int(time.time()):
                return False
            campaign = self.env["openbeatz.marketing.campaign"].sudo().browse(int(payload["campaign_id"])).exists()
            if not campaign or campaign.state != "approved" or campaign.approved_revision != campaign.revision:
                return False
            if (payload.get("utm_source"), payload.get("utm_medium"), payload.get("utm_campaign")) != (
                campaign.utm_source, campaign.utm_medium, campaign.utm_campaign,
            ):
                return False
            return {"campaign": campaign, **{key: payload[key] for key in ("utm_source", "utm_medium", "utm_campaign")}}
        except (binascii.Error, KeyError, TypeError, ValueError, UnicodeError):
            return False

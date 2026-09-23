import hashlib
import hmac
import json
import re
import time
from datetime import timedelta

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError


_PROVIDER_CODE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


class OpenBeatzMarketingSuppression(models.Model):
    _name = "openbeatz.marketing.suppression"
    _description = "OpenBeatz Marketing Suppression"
    _order = "created_at desc, id desc"

    partner_id = fields.Many2one("res.partner", required=True, ondelete="cascade", index=True)
    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True, index=True
    )
    reason = fields.Selection(
        [("hard_bounce", "Hard Bounce"), ("manual", "Manual"), ("provider", "Provider")],
        required=True,
        index=True,
    )
    source = fields.Char(required=True, index=True)
    proof_reference = fields.Char(required=True)
    active = fields.Boolean(default=True, required=True, index=True)
    created_at = fields.Datetime(required=True, default=fields.Datetime.now)
    lifted_at = fields.Datetime()
    lifted_by = fields.Many2one("res.users")

    _sql_constraints = [
        (
            "openbeatz_suppression_unique",
            "unique(partner_id, channel, reason, source, proof_reference)",
            "The suppression event is already recorded.",
        )
    ]

    def action_lift(self):
        self.write({"active": False, "lifted_at": fields.Datetime.now(), "lifted_by": self.env.user.id})


class OpenBeatzMarketingDeliveryEvent(models.Model):
    _name = "openbeatz.marketing.delivery.event"
    _description = "OpenBeatz Marketing Delivery Event"
    _order = "occurred_at desc, id desc"

    source = fields.Char(required=True, index=True)
    provider_event_id = fields.Char(required=True, index=True)
    partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict", index=True)
    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True, index=True
    )
    event_type = fields.Selection(
        [
            ("accepted", "Accepted"),
            ("delivered", "Delivered"),
            ("soft_bounce", "Soft Bounce"),
            ("hard_bounce", "Hard Bounce"),
            ("reply", "Reply"),
            ("provider_timeout", "Provider Timeout"),
        ],
        required=True,
        index=True,
    )
    message_reference = fields.Char(index=True)
    occurred_at = fields.Datetime(required=True, index=True)
    payload_reference = fields.Char()
    version_or_hash = fields.Char(required=True)

    _sql_constraints = [
        (
            "openbeatz_delivery_event_unique",
            "unique(source, provider_event_id)",
            "A provider delivery event may only be recorded once.",
        )
    ]


class OpenBeatzMarketingDeliveryProvider(models.Model):
    """Configuration for one inbound ESP delivery-event normalizer.

    The shared secret deliberately is not a field on this model.  It is kept in
    ``ir.config_parameter`` so exports and regular record access cannot expose
    it.  An adapter posts only the provider-neutral event envelope documented in
    the module README.
    """

    _name = "openbeatz.marketing.delivery.provider"
    _description = "OpenBeatz Marketing Delivery Provider"
    _rec_name = "name"

    name = fields.Char(required=True)
    code = fields.Char(required=True, index=True)
    active = fields.Boolean(default=True, required=True)
    rate_limit_per_minute = fields.Integer(default=60, required=True)
    signature_max_age_seconds = fields.Integer(default=300, required=True)
    timeout_alert_threshold = fields.Integer(default=3, required=True)
    timeout_alert_window_minutes = fields.Integer(default=5, required=True)

    _sql_constraints = [
        (
            "openbeatz_delivery_provider_code_unique",
            "unique(code)",
            "A delivery provider code may only be configured once.",
        )
    ]

    @api.constrains(
        "code",
        "rate_limit_per_minute",
        "signature_max_age_seconds",
        "timeout_alert_threshold",
        "timeout_alert_window_minutes",
    )
    def _check_secure_limits(self):
        for provider in self:
            if not _PROVIDER_CODE.fullmatch(provider.code or ""):
                raise ValidationError(
                    _("Provider codes may contain lowercase letters, numbers, hyphens, and underscores only.")
                )
            if (
                provider.rate_limit_per_minute < 1
                or provider.signature_max_age_seconds < 1
                or provider.timeout_alert_threshold < 1
                or provider.timeout_alert_window_minutes < 1
            ):
                raise ValidationError(_("Delivery-provider limits must be greater than zero."))

    def _secret(self):
        self.ensure_one()
        return self.env["ir.config_parameter"].sudo().get_param(
            "openbeatz_marketing.delivery_webhook_secret.%s" % self.code
        )


class OpenBeatzMarketingDeliveryWebhookReceipt(models.Model):
    """Evidence for accepted webhook requests; raw provider payloads stay out of Odoo."""

    _name = "openbeatz.marketing.delivery.webhook.receipt"
    _description = "OpenBeatz Marketing Delivery Webhook Receipt"
    _order = "received_at desc, id desc"

    provider_id = fields.Many2one(
        "openbeatz.marketing.delivery.provider", required=True, ondelete="restrict", index=True
    )
    request_hash = fields.Char(required=True, index=True)
    received_at = fields.Datetime(required=True, default=fields.Datetime.now, index=True)
    external_id = fields.Char(index=True)
    outcome = fields.Selection(
        [
            ("accepted", "Accepted"),
            ("idempotentReplay", "Idempotent replay"),
            ("reviewRequired", "Review required"),
            ("rejected", "Rejected"),
            ("rate_limited", "Rate limited"),
        ],
        required=True,
        index=True,
    )
    run_id = fields.Many2one("openbeatz.marketing.sync.run", ondelete="set null", index=True)
    error_code = fields.Char()

    _sql_constraints = [
        (
            "openbeatz_delivery_webhook_receipt_unique",
            "unique(provider_id, request_hash)",
            "This webhook request has already been recorded.",
        )
    ]


class OpenBeatzMarketingDeliveryAlert(models.Model):
    _name = "openbeatz.marketing.delivery.alert"
    _description = "OpenBeatz Marketing Delivery Alert"
    _order = "last_seen_at desc, id desc"

    provider_id = fields.Many2one(
        "openbeatz.marketing.delivery.provider", required=True, ondelete="restrict", index=True
    )
    alert_type = fields.Selection(
        [("provider_timeout", "Provider timeout"), ("rate_limit", "Webhook rate limit")],
        required=True,
        index=True,
    )
    state = fields.Selection(
        [("open", "Open"), ("acknowledged", "Acknowledged")], default="open", required=True, index=True
    )
    detected_at = fields.Datetime(required=True, default=fields.Datetime.now)
    last_seen_at = fields.Datetime(required=True, default=fields.Datetime.now)
    observed_count = fields.Integer(required=True)
    threshold = fields.Integer(required=True)
    acknowledged_at = fields.Datetime()
    acknowledged_by = fields.Many2one("res.users", ondelete="set null")

    def action_acknowledge(self):
        self.check_access_rights("read")
        if not self.env.is_superuser() and not (
            self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_manager")
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_operations")
        ):
            raise AccessError(_("Only Marketing Operations or a Marketing Manager may acknowledge delivery alerts."))
        if any(alert.state != "open" for alert in self):
            raise ValidationError(_("Only open delivery alerts can be acknowledged."))
        self.sudo().write(
            {
                "state": "acknowledged",
                "acknowledged_at": fields.Datetime.now(),
                "acknowledged_by": self.env.user.id,
            }
        )

    def write(self, values):
        # Alert evidence is immutable to every ordinary user and API client.
        # The narrowly scoped acknowledgement action and provider monitor use
        # sudo(), so a granted UI read right cannot be turned into an evidence
        # rewrite through direct RPC.
        if not self.env.su:
            raise AccessError(_("Delivery alert evidence is immutable."))
        return super().write(values)


class OpenBeatzMarketingDeliveryWebhook(models.AbstractModel):
    """Fail-closed ingress boundary for delivery providers.

    Every provider owns an external normalizer.  It signs a compact, canonical
    event envelope before posting it here.  Odoo derives the source from the
    provider configuration and delegates all business writes to canonical
    ingestion; it never trusts a provider-supplied source or entity type.
    """

    _name = "openbeatz.marketing.delivery.webhook"
    _description = "OpenBeatz Marketing Delivery Webhook Service"

    @api.model
    def process(self, provider_code, timestamp, signature, raw_body):
        provider = self.env["openbeatz.marketing.delivery.provider"].sudo().search(
            [("code", "=", str(provider_code or "").strip()), ("active", "=", True)], limit=1
        )
        if not provider:
            return {"outcome": "rejected", "errorCode": "unknown_provider"}
        if not isinstance(raw_body, bytes):
            return {"outcome": "rejected", "errorCode": "invalid_body"}

        request_hash = hashlib.sha256(raw_body).hexdigest()
        if not self._valid_signature(provider, timestamp, signature, raw_body):
            return {"outcome": "rejected", "errorCode": "invalid_signature"}

        # One provider at a time makes receipt uniqueness and the rate window
        # deterministic even when the ESP redelivers concurrently.
        self.env.cr.execute("SELECT pg_advisory_xact_lock(%s)", [provider.id])
        receipt_model = self.env["openbeatz.marketing.delivery.webhook.receipt"].sudo()
        receipt = receipt_model.search(
            [("provider_id", "=", provider.id), ("request_hash", "=", request_hash)], limit=1
        )
        if receipt:
            return {
                "outcome": "idempotentReplay",
                "runId": receipt.run_id.id or False,
                "recordedOutcome": receipt.outcome,
            }

        if self._rate_limited(provider, receipt_model):
            receipt_model.create(
                {
                    "provider_id": provider.id,
                    "request_hash": request_hash,
                    "outcome": "rate_limited",
                    "error_code": "rate_limited",
                }
            )
            self._raise_alert(provider, "rate_limit", 1, 1)
            return {"outcome": "rejected", "errorCode": "rate_limited"}

        try:
            envelope = json.loads(raw_body.decode("utf-8"))
            event = envelope["event"]
            if not isinstance(event, dict):
                raise TypeError("event must be an object")
            normalized = {
                "source": provider.code,
                "entityType": "delivery",
                "externalId": event.get("externalId"),
                "occurredAt": event.get("occurredAt"),
                "correlationId": event.get("correlationId"),
                "versionOrHash": event.get("versionOrHash"),
                "payloadReference": event.get("payloadReference"),
                "data": event.get("data"),
            }
        except (TypeError, UnicodeDecodeError, json.JSONDecodeError, KeyError):
            receipt_model.create(
                {
                    "provider_id": provider.id,
                    "request_hash": request_hash,
                    "outcome": "rejected",
                    "error_code": "invalid_envelope",
                }
            )
            return {"outcome": "rejected", "errorCode": "invalid_envelope"}

        result = self.env["openbeatz.marketing.ingestion"].sudo().ingest(normalized)
        receipt_model.create(
            {
                "provider_id": provider.id,
                "request_hash": request_hash,
                "external_id": str(normalized["externalId"] or "") or False,
                "outcome": result["outcome"],
                "run_id": result.get("runId") or False,
                "error_code": result.get("error") or False,
            }
        )
        if result["outcome"] == "accepted" and normalized["data"].get("eventType") == "provider_timeout":
            self._alert_for_timeout(provider)
        return result

    @api.model
    def _valid_signature(self, provider, timestamp, signature, raw_body):
        secret = provider._secret()
        try:
            sent_at = int(str(timestamp or ""))
        except (TypeError, ValueError):
            return False
        if not secret or abs(int(time.time()) - sent_at) > provider.signature_max_age_seconds:
            return False
        expected = "sha256=" + hmac.new(
            secret.encode("utf-8"), str(sent_at).encode("ascii") + b"." + raw_body, hashlib.sha256
        ).hexdigest()
        return hmac.compare_digest(expected, str(signature or ""))

    @api.model
    def _rate_limited(self, provider, receipt_model):
        window_start = fields.Datetime.now() - timedelta(minutes=1)
        return (
            receipt_model.search_count(
                [("provider_id", "=", provider.id), ("received_at", ">=", window_start)]
            )
            >= provider.rate_limit_per_minute
        )

    @api.model
    def _alert_for_timeout(self, provider):
        window_start = fields.Datetime.now() - timedelta(minutes=provider.timeout_alert_window_minutes)
        count = self.env["openbeatz.marketing.delivery.event"].sudo().search_count(
            [
                ("source", "=", provider.code),
                ("event_type", "=", "provider_timeout"),
                ("occurred_at", ">=", window_start),
            ]
        )
        if count >= provider.timeout_alert_threshold:
            self._raise_alert(provider, "provider_timeout", count, provider.timeout_alert_threshold)

    @api.model
    def _raise_alert(self, provider, alert_type, observed_count, threshold):
        alert_model = self.env["openbeatz.marketing.delivery.alert"].sudo()
        open_alert = alert_model.search(
            [("provider_id", "=", provider.id), ("alert_type", "=", alert_type), ("state", "=", "open")],
            limit=1,
        )
        if open_alert:
            open_alert.write({"last_seen_at": fields.Datetime.now(), "observed_count": observed_count})
            return open_alert
        return alert_model.create(
            {
                "provider_id": provider.id,
                "alert_type": alert_type,
                "observed_count": observed_count,
                "threshold": threshold,
            }
        )


class OpenBeatzMarketingIngestion(models.AbstractModel):
    _inherit = "openbeatz.marketing.ingestion"

    @api.model
    def _route_event(self, event, run):
        result = super()._route_event(event, run)
        if result is not None:
            return result
        if event["entityType"] != "delivery":
            return None
        data = event["data"]
        channel = data.get("channel")
        event_type = data.get("eventType")
        if channel not in {"email", "sms", "whatsapp"} or event_type not in {
            "accepted",
            "delivered",
            "soft_bounce",
            "hard_bounce",
            "reply",
            "provider_timeout",
        }:
            return self._reject(run, _("Unsupported delivery channel or event type."))
        partner = self._resolve_partner_reference(data.get("partnerIdentity")) or self._resolved_partner_from_review(event)
        if not partner:
            review = self._open_review(
                event,
                run,
                "unresolved_partner",
                resolution_reference=data.get("partnerIdentity"),
            )
            return self._review_required(run, review)
        delivery = self.env["openbeatz.marketing.delivery.event"].create(
            {
                "source": event["source"],
                "provider_event_id": event["externalId"],
                "partner_id": partner.id,
                "channel": channel,
                "event_type": event_type,
                "message_reference": data.get("messageReference") or False,
                "occurred_at": event["occurredAt"],
                "payload_reference": event.get("payloadReference") or False,
                "version_or_hash": event["versionOrHash"],
            }
        )
        if event_type == "hard_bounce":
            self.env["openbeatz.marketing.suppression"].create(
                {
                    "partner_id": partner.id,
                    "channel": channel,
                    "reason": "hard_bounce",
                    "source": event["source"],
                    "proof_reference": event.get("payloadReference") or event["externalId"],
                }
            )
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "openbeatz.marketing.delivery.event",
            delivery.id,
            event["versionOrHash"],
        )
        return self._complete(run, "accepted", "openbeatz.marketing.delivery.event", delivery.id)

    @api.model
    def _resolve_partner_reference(self, reference):
        if not isinstance(reference, dict):
            return self.env["res.partner"]
        source = str(reference.get("source") or "").strip()
        entity_type = str(reference.get("entityType") or "").strip()
        external_id = str(reference.get("externalId") or "").strip()
        identity = self.env["openbeatz.marketing.external.identity"].resolve(
            source, entity_type, external_id
        )
        if not identity or identity.target_model != "res.partner":
            return self.env["res.partner"]
        return self.env["res.partner"].browse(identity.target_res_id).exists()

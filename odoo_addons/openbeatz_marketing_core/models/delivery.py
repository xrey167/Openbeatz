from odoo import _, api, fields, models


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

from odoo import _, api, fields, models
from odoo.exceptions import ValidationError


class OpenBeatzMarketingIngestion(models.AbstractModel):
    _inherit = "openbeatz.marketing.ingestion"

    @api.model
    def _route_event(self, event, run):
        result = super()._route_event(event, run)
        if result is not None:
            return result
        data = event["data"]
        if event["entityType"] == "event":
            return self._ingest_event_definition(event, run)
        if event["entityType"] == "product":
            return self._ingest_product_definition(event, run)
        engagement_type = data.get("engagementType")
        if engagement_type not in {
            "purchase",
            "cancellation",
            "check_in",
            "event_started",
            "event_ended",
            "product",
        }:
            return None
        partner = self._resolve_partner_reference(data.get("partnerIdentity")) or self._resolved_partner_from_review(event)
        if not partner:
            review = self._open_review(
                event,
                run,
                "unresolved_partner",
                resolution_reference=data.get("partnerIdentity"),
            )
            return self._review_required(run, review)
        event_target = self._resolve_target_reference(data.get("eventIdentity"), "event.event")
        product_target = self._resolve_target_reference(data.get("productIdentity"), "product.product")
        engagement = self.env["openbeatz.marketing.event.engagement"].create(
            {
                "source": event["source"],
                "external_id": event["externalId"],
                "engagement_type": engagement_type,
                "partner_id": partner.id,
                "event_id": event_target.id if event_target else False,
                "product_id": product_target.id if product_target else False,
                "event_external_id": self._reference_external_id(data.get("eventIdentity")),
                "product_external_id": self._reference_external_id(data.get("productIdentity")),
                "ticket_external_id": data.get("ticketExternalId") or False,
                "order_external_id": data.get("orderExternalId") or False,
                "revenue_amount": data.get("revenueAmount") or 0.0,
                "currency_code": data.get("currencyCode") or False,
                "occurred_at": event["occurredAt"],
                "payload_reference": event.get("payloadReference") or False,
                "version_or_hash": event["versionOrHash"],
            }
        )
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "openbeatz.marketing.event.engagement",
            engagement.id,
            event["versionOrHash"],
        )
        return self._complete(
            run, "accepted", "openbeatz.marketing.event.engagement", engagement.id
        )

    @api.model
    def _update_existing_identity(self, event, run, identity):
        if event["entityType"] == "event":
            if identity.target_model != "event.event":
                return False
            name = str(event["data"].get("name") or "").strip()
            starts_at = event["data"].get("startsAt")
            ends_at = event["data"].get("endsAt")
            if not name or not starts_at or not ends_at:
                raise ValidationError(_("Event updates require name, startsAt, and endsAt."))
            try:
                starts_at = self._source_datetime(starts_at)
                ends_at = self._source_datetime(ends_at)
            except (TypeError, ValueError) as error:
                raise ValidationError(_("Event update dates must be ISO datetimes.")) from error
            target = self.env["event.event"].browse(identity.target_res_id).exists()
            if not target:
                raise ValidationError(_("The linked event no longer exists in Odoo."))
            target.write({"name": name, "date_begin": starts_at, "date_end": ends_at})
            return True
        if event["entityType"] == "product":
            if identity.target_model != "product.product":
                return False
            name = str(event["data"].get("name") or "").strip()
            if not name:
                raise ValidationError(_("Product updates require a name."))
            target = self.env["product.product"].browse(identity.target_res_id).exists()
            if not target:
                raise ValidationError(_("The linked product no longer exists in Odoo."))
            target.product_tmpl_id.write({"name": name})
            barcode = event["data"].get("barcode")
            if isinstance(barcode, str) and barcode.strip():
                target.write({"barcode": barcode.strip()})
            return True
        return super()._update_existing_identity(event, run, identity)

    @api.model
    def _ingest_event_definition(self, event, run):
        data = event["data"]
        name = str(data.get("name") or "").strip()
        starts_at = data.get("startsAt")
        ends_at = data.get("endsAt")
        if not name or not starts_at or not ends_at:
            return self._reject(run, _("Event definitions require name, startsAt, and endsAt."))
        try:
            starts_at = self._source_datetime(starts_at)
            ends_at = self._source_datetime(ends_at)
        except (TypeError, ValueError):
            return self._reject(run, _("Event startsAt and endsAt must be ISO datetimes."))
        event_record = self.env["event.event"].create(
            {"name": name, "date_begin": starts_at, "date_end": ends_at}
        )
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "event.event",
            event_record.id,
            event["versionOrHash"],
            self._source_datetime(event["occurredAt"]),
        )
        return self._complete(run, "accepted", "event.event", event_record.id)

    @api.model
    def _ingest_product_definition(self, event, run):
        data = event["data"]
        name = str(data.get("name") or "").strip()
        if not name:
            return self._reject(run, _("Product definitions require a name."))
        template = self.env["product.template"].create({"name": name})
        product = template.product_variant_id
        barcode = str(data.get("barcode") or "").strip()
        if barcode:
            product.write({"barcode": barcode})
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "product.product",
            product.id,
            event["versionOrHash"],
            self._source_datetime(event["occurredAt"]),
        )
        return self._complete(run, "accepted", "product.product", product.id)

    @api.model
    def _resolve_partner_reference(self, reference):
        target = self._resolve_target_reference(reference, "res.partner")
        return target if target else self.env["res.partner"]

    @api.model
    def _resolve_target_reference(self, reference, expected_model):
        if not isinstance(reference, dict):
            return self.env[expected_model]
        source = str(reference.get("source") or "").strip()
        entity_type = str(reference.get("entityType") or "").strip()
        external_id = str(reference.get("externalId") or "").strip()
        if not source or not entity_type or not external_id:
            return self.env[expected_model]
        identity = self.env["openbeatz.marketing.external.identity"].resolve(
            source, entity_type, external_id
        )
        if not identity or identity.target_model != expected_model:
            return self.env[expected_model]
        return self.env[expected_model].browse(identity.target_res_id).exists()

    @api.model
    def _reference_external_id(self, reference):
        return reference.get("externalId") if isinstance(reference, dict) else False

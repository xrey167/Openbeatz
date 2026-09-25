import json
from datetime import datetime, timezone

from odoo import _, api, fields, models
from odoo.exceptions import ValidationError


class OpenBeatzMarketingIngestion(models.AbstractModel):
    _name = "openbeatz.marketing.ingestion"
    _description = "OpenBeatz Marketing Ingestion Service"

    @api.model
    def ingest(self, event):
        """Accept one normalized source event and commit exactly one audit run."""
        identity_was_present = False
        try:
            normalized = self._validate_event(event)
        except (TypeError, ValidationError) as error:
            return {"outcome": "rejected", "error": str(error)}

        run = self.env["openbeatz.marketing.sync.run"].create(
            {
                "correlation_id": normalized["correlationId"],
                "source": normalized["source"],
                "entity_type": normalized["entityType"],
                "external_id": normalized["externalId"],
                "occurred_at": normalized["occurredAt"],
                "version_or_hash": normalized["versionOrHash"],
                "payload_reference": normalized.get("payloadReference") or False,
            }
        )
        try:
            # A uniqueness error poisons PostgreSQL's current transaction.  Keep
            # all domain writes in a savepoint so the run and its DLQ evidence can
            # be written after the failed mapping has been rolled back.
            with self.env.cr.savepoint():
                identity = self.env["openbeatz.marketing.external.identity"].resolve(
                    normalized["source"], normalized["entityType"], normalized["externalId"]
                )
                if identity:
                    identity_was_present = True
                    return self._ingest_existing_identity(normalized, run, identity)
                result = self._route_event(normalized, run)
                if result is not None:
                    return result
                return self._reject(run, _("Unsupported marketing entity type."))
        except Exception as error:  # Every source failure gets an auditable terminal state.
            # A concurrent worker may have committed the identity while this
            # worker's savepoint was rolling back.  Treat that exact situation
            # as the harmless replay it is; all other failures are DLQ'd below.
            identity = self.env["openbeatz.marketing.external.identity"].resolve(
                normalized["source"], normalized["entityType"], normalized["externalId"]
            )
            if identity and not identity_was_present:
                return self._complete(
                    run, "idempotentReplay", identity.target_model, identity.target_res_id
                )
            return self._fail(run, error)

    @api.model
    def _route_event(self, event, run):
        if event["entityType"] in {"contact", "organization"}:
            return self._ingest_partner(event, run)
        if event["entityType"] in {"event", "product", "order"}:
            # The standalone core addon retains source records for safe
            # staging.  Once the event-marketing addon is installed, its
            # extension owns these entities and projects their documented
            # Odoo targets (event, product, or engagement) instead.
            if "openbeatz.marketing.event.engagement" in self.env.registry:
                return None
            return self._ingest_source_record(event, run)
        return None

    @api.model
    def _ingest_source_record(self, event, run):
        values = self._source_record_values(event)
        record = self.env["openbeatz.marketing.source.record"].create(values)
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "openbeatz.marketing.source.record",
            record.id,
            event["versionOrHash"],
            self._source_datetime(event["occurredAt"]),
        )
        if event["entityType"] == "event":
            linked_records = self.env["openbeatz.marketing.source.record"].search(
                [
                    ("source", "=", event["source"]),
                    ("entity_type", "in", ["product", "order"]),
                    ("event_external_id", "=", event["externalId"]),
                    ("event_record_id", "=", False),
                ]
            )
            linked_records._write_from_ingestion({"event_record_id": record.id})
        return self._complete(run, "accepted", "openbeatz.marketing.source.record", record.id)

    @api.model
    def _source_record_values(self, event):
        entity_type = event["entityType"]
        data = event["data"]
        name = str(data.get("name") or "").strip()
        if not name:
            raise ValidationError(_("A source event, product, or order requires a name."))
        values = {
            "source": event["source"],
            "entity_type": entity_type,
            "external_id": event["externalId"],
            "name": name[:256],
            "occurred_at": self._source_datetime(event["occurredAt"]),
            "version_or_hash": event["versionOrHash"],
        }
        event_identity = self._source_identity_reference(
            data.get("eventIdentity"), "event", "event"
        )
        event_external_id = event_identity.get("externalId")
        if entity_type in {"product", "order"} and event_identity:
            values["event_external_id"] = event_external_id
            linked_event = self.env["openbeatz.marketing.external.identity"].resolve(
                event_identity["source"], "event", event_external_id
            )
            values["event_record_id"] = (
                linked_event.target_res_id
                if linked_event and linked_event.target_model == "openbeatz.marketing.source.record"
                else False
            )
        if entity_type == "event":
            starts_at = data.get("startsAt")
            ends_at = data.get("endsAt")
            if not starts_at or not ends_at:
                raise ValidationError(_("A source event requires start and end times."))
            starts_at = self._source_datetime(starts_at)
            ends_at = self._source_datetime(ends_at)
            if ends_at <= starts_at:
                raise ValidationError(_("A source event must end after it starts."))
            values.update({"starts_at": starts_at, "ends_at": ends_at})
        elif entity_type == "product":
            product_type = data.get("productType")
            barcode = data.get("barcode")
            listed_amount = data.get("listedAmountCents")
            if product_type is not None and not isinstance(product_type, str):
                raise ValidationError(_("Source product type must be text."))
            if barcode is not None and not isinstance(barcode, str):
                raise ValidationError(_("Source product barcode must be text."))
            if listed_amount is not None and (
                not isinstance(listed_amount, int) or isinstance(listed_amount, bool) or listed_amount < 0
            ):
                raise ValidationError(_("Listed source amounts must be non-negative integer cents."))
            values.update(
                {
                    "product_type": product_type or False,
                    "barcode": barcode or False,
                    "listed_amount_cents": listed_amount,
                }
            )
        else:
            if data.get("engagementType") != "purchase" or data.get("paid") is not True:
                raise ValidationError(_("Only an explicitly paid order can be projected as a purchase."))
            partner_identity = self._source_identity_reference(
                data.get("partnerIdentity"), "contact", "customer"
            )
            partner_id = False
            partner_external_id = partner_identity.get("externalId")
            if partner_external_id:
                partner = self.env["openbeatz.marketing.external.identity"].resolve(
                    partner_identity["source"],
                    "contact",
                    partner_external_id,
                )
                if partner and partner.target_model == "res.partner":
                    partner_id = partner.target_res_id
            values.update(
                {
                    "paid": True,
                    "partner_id": partner_id,
                }
            )
        return values

    @api.model
    def _source_identity_reference(self, value, expected_entity_type, label):
        if value is None:
            return {}
        if not isinstance(value, dict):
            raise ValidationError(_("Source %s identity must be an object.") % label)
        if not value:
            return {}
        source = value.get("source")
        entity_type = value.get("entityType")
        external_id = value.get("externalId")
        if not isinstance(source, str) or not source.strip():
            raise ValidationError(_("Source %s identity needs a source name.") % label)
        if entity_type != expected_entity_type:
            raise ValidationError(_("Source %s identity has an unexpected entity type.") % label)
        if not isinstance(external_id, str) or not external_id.strip():
            raise ValidationError(_("Source %s identity needs a text external ID.") % label)
        return {
            "source": source.strip(),
            "entityType": expected_entity_type,
            "externalId": external_id.strip(),
        }

    @api.model
    def _ingest_existing_identity(self, event, run, identity):
        source_updated_at = self._source_datetime(event["occurredAt"])
        if identity.version_or_hash == event["versionOrHash"]:
            identity.write({"last_seen_at": fields.Datetime.now()})
            return self._complete(
                run, "idempotentReplay", identity.target_model, identity.target_res_id
            )
        if identity.source_updated_at and source_updated_at < identity.source_updated_at:
            return self._complete(
                run, "idempotentReplay", identity.target_model, identity.target_res_id
            )
        # TicketPAY currently supplies customer profile data through order
        # records. Do not treat those snapshots as authoritative contact updates.
        if event["entityType"] == "contact":
            identity.write({"last_seen_at": fields.Datetime.now()})
            return self._complete(
                run, "idempotentReplay", identity.target_model, identity.target_res_id
            )
        if event["entityType"] not in {"organization", "event", "product", "order"}:
            raise ValidationError(
                _("Changed source versions are not supported for this entity type yet.")
            )
        if identity.source_updated_at and source_updated_at == identity.source_updated_at:
            raise ValidationError(
                _("A changed source version has the same update timestamp as the stored version.")
            )
        if not self._update_existing_identity(event, run, identity):
            raise ValidationError(_("The source identity target does not match its entity type."))
        identity.write(
            {
                "last_seen_at": fields.Datetime.now(),
                "version_or_hash": event["versionOrHash"],
                "source_updated_at": source_updated_at,
            }
        )
        return self._complete(run, "updated", identity.target_model, identity.target_res_id)

    @api.model
    def _source_datetime(self, value):
        if isinstance(value, datetime):
            result = value
        elif isinstance(value, str):
            normalized = value.strip()
            if normalized.endswith(("Z", "z")):
                normalized = f"{normalized[:-1]}+00:00"
            try:
                result = datetime.fromisoformat(normalized)
            except ValueError:
                result = fields.Datetime.to_datetime(value)
        else:
            result = fields.Datetime.to_datetime(value)
        if result.tzinfo:
            return result.astimezone(timezone.utc).replace(tzinfo=None)
        return result

    @api.model
    def _update_existing_identity(self, event, run, identity):
        if identity.target_model == "openbeatz.marketing.source.record":
            if event["entityType"] not in {"event", "product", "order"}:
                return False
            record = self.env["openbeatz.marketing.source.record"].browse(
                identity.target_res_id
            ).exists()
            if not record or record.entity_type != event["entityType"]:
                return False
            record._write_from_ingestion(self._source_record_values(event))
            if event["entityType"] == "event":
                linked_records = self.env["openbeatz.marketing.source.record"].search(
                    [
                        ("source", "=", event["source"]),
                        ("entity_type", "in", ["product", "order"]),
                        ("event_external_id", "=", event["externalId"]),
                        ("event_record_id", "=", False),
                    ]
                )
                linked_records._write_from_ingestion({"event_record_id": record.id})
            return True
        if event["entityType"] != "organization":
            return False
        if identity.target_model != "res.partner":
            return False
        partner = self.env["res.partner"].browse(identity.target_res_id).exists()
        if not partner or partner.company_type != "company":
            raise ValidationError(_("The linked organisation no longer exists in Odoo."))
        data = event["data"]
        values = {}
        for source_field, target_field in (
            ("name", "name"),
            ("email", "email"),
            ("street", "street"),
            ("zip", "zip"),
            ("city", "city"),
            ("vat", "vat"),
        ):
            value = data.get(source_field)
            if isinstance(value, str) and value.strip():
                values[target_field] = value.strip()
        country_code = str(data.get("countryCode") or "").strip().upper()
        if country_code:
            country = self.env["res.country"].search([("code", "=", country_code)], limit=1)
            if country:
                values["country_id"] = country.id
        if values:
            partner.write(values)
        return True

    @api.model
    def _ingest_partner(self, event, run):
        data = event["data"]
        candidates = self._matching_partners(data)
        if len(candidates) > 1:
            review = self._open_review(event, run, "identity_conflict", candidates.ids)
            return self._review_required(run, review)
        partner = candidates[:1]
        if not partner:
            company_type = "company" if event["entityType"] == "organization" else "person"
            partner_values = {
                "name": data.get("name") or data.get("email") or event["externalId"],
                "email": data.get("email") or False,
                # Odoo 19 community exposes ``phone`` but not ``mobile``.
                # Preserve a source mobile number by using it as the phone
                # fallback when the optional field is unavailable.
                "phone": data.get("phone") or data.get("mobile") or False,
                "company_type": company_type,
            }
            if "mobile" in self.env["res.partner"]._fields:
                partner_values["mobile"] = data.get("mobile") or False
            if company_type == "company":
                partner_values.update(
                    {
                        "street": data.get("street") or False,
                        "zip": data.get("zip") or False,
                        "city": data.get("city") or False,
                        "vat": data.get("vat") or False,
                    }
                )
                country_code = str(data.get("countryCode") or "").strip().upper()
                if country_code:
                    country = self.env["res.country"].search([("code", "=", country_code)], limit=1)
                    if country:
                        partner_values["country_id"] = country.id
            partner = self.env["res.partner"].create(partner_values)
        self.env["openbeatz.marketing.external.identity"].bind(
            event["source"],
            event["entityType"],
            event["externalId"],
            "res.partner",
            partner.id,
            event["versionOrHash"],
            self._source_datetime(event["occurredAt"]),
        )
        return self._complete(run, "accepted", "res.partner", partner.id)

    @api.model
    def _matching_partners(self, data):
        """Only explicitly verified cross-source identifiers may auto-match."""
        candidates = self.env["res.partner"]
        email = str(data.get("email") or "").strip().casefold()
        if email and data.get("emailVerified") is True:
            candidates |= self.env["res.partner"].search(
                [("openbeatz_marketing_email_normalized", "=", email)]
            )
        phone = "".join(character for character in str(data.get("mobile") or data.get("phone") or "") if character.isdigit())
        if phone and data.get("phoneVerified") is True:
            candidates |= self.env["res.partner"].search(
                [("openbeatz_marketing_phone_normalized", "=", phone)]
            )
        return candidates

    @api.model
    def _open_review(self, event, run, reason, candidate_ids=(), resolution_reference=None):
        # The bearer integration account intentionally has no direct write access
        # to review records. This narrowly scoped service path is the only way it
        # can create one; resolving or changing a review remains a steward action.
        review_model = self.env["openbeatz.marketing.dedupe.review"].sudo()
        existing = review_model.find_pending(
            event["source"], event["entityType"], event["externalId"], reason
        )
        if existing:
            return existing
        values = {
            "run_id": run.id,
            "source": event["source"],
            "entity_type": event["entityType"],
            "external_id": event["externalId"],
            "reason": reason,
            "candidate_partner_ids": [(6, 0, list(candidate_ids))],
        }
        if isinstance(resolution_reference, dict):
            source = str(resolution_reference.get("source") or "").strip()
            entity_type = str(resolution_reference.get("entityType") or "").strip()
            external_id = str(resolution_reference.get("externalId") or "").strip()
            if source and entity_type and external_id:
                values.update(
                    {
                        "resolution_source": source,
                        "resolution_entity_type": entity_type,
                        "resolution_external_id": external_id,
                    }
                )
        return review_model.create(values)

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
    def _resolve_partner_reference(self, reference):
        return self._resolve_target_reference(reference, "res.partner")

    @api.model
    def _resolved_partner_from_review(self, event):
        """Return the steward-selected partner for an event without an ID.

        This is deliberately a review lookup, not an external-identity binding:
        an order, delivery, or consent event must never become a ``res.partner``
        identity merely because its source omitted a stable customer ID.
        """
        review = self.env["openbeatz.marketing.dedupe.review"].sudo().search(
            [
                ("source", "=", event["source"]),
                ("entity_type", "=", event["entityType"]),
                ("external_id", "=", event["externalId"]),
                ("reason", "=", "unresolved_partner"),
                ("state", "=", "resolved"),
                ("resolved_partner_id", "!=", False),
            ],
            limit=1,
        )
        return review.resolved_partner_id.exists()

    @api.model
    def _review_required(self, run, review):
        run.write({"state": "review", "mapping_result": "manual review required"})
        return {"outcome": "reviewRequired", "runId": run.id, "reviewId": review.id}

    @api.model
    def _complete(self, run, outcome, target_model, target_res_id):
        run.write(
            {
                "state": "processed",
                "target_model": target_model,
                "target_res_id": target_res_id,
                "mapping_result": outcome,
            }
        )
        self.env["openbeatz.marketing.replay.request"]._mark_processed_for_run(run)
        return {
            "outcome": outcome,
            "runId": run.id,
            "targetModel": target_model,
            "targetId": target_res_id,
        }

    @api.model
    def _reject(self, run, message):
        run.write({"state": "failed", "final_error": message})
        self.env["openbeatz.marketing.dead.letter"].create(
            {"run_id": run.id, "error_type": "UNSUPPORTED_ENTITY", "error_message": message}
        )
        return {"outcome": "rejected", "runId": run.id, "deadLetterId": self.env["openbeatz.marketing.dead.letter"].search([("run_id", "=", run.id)], limit=1).id}

    @api.model
    def _fail(self, run, error):
        message = str(error)
        run.write({"state": "failed", "retry_count": run.retry_count + 1, "final_error": message})
        dead_letter = self.env["openbeatz.marketing.dead.letter"].create(
            {
                "run_id": run.id,
                "error_type": error.__class__.__name__,
                "error_message": message,
            }
        )
        return {"outcome": "rejected", "runId": run.id, "deadLetterId": dead_letter.id}

    @api.model
    def _validate_event(self, event):
        if not isinstance(event, dict):
            raise ValidationError(_("The ingestion request must contain an event object."))
        required = ("source", "entityType", "externalId", "occurredAt", "correlationId", "versionOrHash", "data")
        missing = [name for name in required if not event.get(name)]
        if missing:
            raise ValidationError(_("Missing required event fields: %s") % ", ".join(missing))
        if not isinstance(event["data"], dict):
            raise ValidationError(_("Event data must be an object."))
        try:
            occurred_at = self._source_datetime(event["occurredAt"])
        except (TypeError, ValueError) as error:
            raise ValidationError(_("occurredAt must be an ISO datetime.")) from error
        # Serialisation detects accidental non-JSON transport objects before mapping starts.
        json.dumps(event["data"], sort_keys=True, default=str)
        return {
            "source": str(event["source"]).strip(),
            "entityType": str(event["entityType"]).strip(),
            "externalId": str(event["externalId"]).strip(),
            "occurredAt": occurred_at,
            "correlationId": str(event["correlationId"]).strip(),
            "versionOrHash": str(event["versionOrHash"]).strip(),
            "payloadReference": event.get("payloadReference"),
            "data": event["data"],
        }

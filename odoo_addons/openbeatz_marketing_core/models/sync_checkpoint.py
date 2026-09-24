import re
from datetime import timezone

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError


class OpenBeatzMarketingSyncCheckpoint(models.Model):
    _name = "openbeatz.marketing.sync.checkpoint"
    _description = "OpenBeatz Marketing Source Sync Checkpoint"
    _order = "source, resource, scope_key"

    source = fields.Selection(
        [("get", "GET"), ("ticketpay", "TicketPAY")], required=True, index=True
    )
    resource = fields.Char(required=True, index=True)
    scope_key = fields.Char(required=True, index=True)
    status = fields.Selection(
        [
            ("idle", "Idle"),
            ("running", "Running"),
            ("partial", "Partial"),
            ("complete", "Complete"),
            ("failed", "Failed"),
        ],
        required=True,
        default="idle",
        index=True,
    )
    cursor = fields.Char(size=4096)
    watermark = fields.Datetime()
    last_attempt_at = fields.Datetime()
    last_success_at = fields.Datetime()
    failure_class = fields.Char(size=80)
    processed_count = fields.Integer(required=True, default=0)
    created_count = fields.Integer(required=True, default=0)
    updated_count = fields.Integer(required=True, default=0)
    skipped_count = fields.Integer(required=True, default=0)
    failed_count = fields.Integer(required=True, default=0)

    _sql_constraints = [
        (
            "openbeatz_marketing_sync_checkpoint_scope_unique",
            "unique(source, resource, scope_key)",
            "A source sync scope may only have one checkpoint.",
        )
    ]

    @api.model
    def _assert_integrator(self):
        if not self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_integrator"):
            raise AccessError(_("Only the marketing integrator may manage source sync checkpoints."))

    @api.model
    def _validated_scope(self, source, resource, scope_key):
        source = str(source or "").strip()
        resource = str(resource or "").strip()
        scope_key = str(scope_key or "").strip()
        if source not in {"get", "ticketpay"}:
            raise ValidationError(_("Sync source must be GET or TicketPAY."))
        if not re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", resource):
            raise ValidationError(_("Sync resource must be a lowercase resource key."))
        if not scope_key or len(scope_key) > 512:
            raise ValidationError(_("Sync scope key must contain 1 to 512 characters."))
        return source, resource, scope_key

    @api.model
    def _validated_counts(self, counts):
        if not isinstance(counts, dict):
            raise ValidationError(_("Sync counts must be an object."))
        values = {}
        for name, field_name in (
            ("processed", "processed_count"),
            ("created", "created_count"),
            ("updated", "updated_count"),
            ("skipped", "skipped_count"),
            ("failed", "failed_count"),
        ):
            value = counts.get(name)
            if type(value) is not int or value < 0:
                raise ValidationError(_("Sync count %s must be a non-negative integer.") % name)
            values[field_name] = value
        return values

    @api.model
    def _validated_cursor(self, cursor):
        if cursor is False or cursor is None:
            return False
        if not isinstance(cursor, str) or not cursor or len(cursor) > 4096:
            raise ValidationError(_("Provider cursor must contain 1 to 4096 characters."))
        return cursor

    @api.model
    def _validated_watermark(self, watermark):
        if watermark is False or watermark is None:
            return False
        try:
            parsed = fields.Datetime.to_datetime(watermark)
        except (TypeError, ValueError) as error:
            raise ValidationError(_("Sync watermark must be a datetime.")) from error
        if parsed.tzinfo:
            parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed

    @api.model
    def _scope_record(self, source, resource, scope_key, create=False):
        domain = [
            ("source", "=", source),
            ("resource", "=", resource),
            ("scope_key", "=", scope_key),
        ]
        record = self.search(domain, limit=1)
        if not record and create:
            record = self.create(
                {"source": source, "resource": resource, "scope_key": scope_key}
            )
        return record

    @api.model
    def _serialize_checkpoint(self, source, resource, scope_key, record=False):
        value = record or self
        return {
            "source": source,
            "resource": resource,
            "scopeKey": scope_key,
            "status": value.status if record else "idle",
            "cursor": value.cursor if record and value.cursor else False,
            "watermark": (
                fields.Datetime.to_string(value.watermark)
                if record and value.watermark
                else False
            ),
            "lastAttemptAt": (
                fields.Datetime.to_string(value.last_attempt_at)
                if record and value.last_attempt_at
                else False
            ),
            "lastSuccessAt": (
                fields.Datetime.to_string(value.last_success_at)
                if record and value.last_success_at
                else False
            ),
            "failureClass": value.failure_class if record and value.failure_class else False,
            "counts": {
                "processed": value.processed_count if record else 0,
                "created": value.created_count if record else 0,
                "updated": value.updated_count if record else 0,
                "skipped": value.skipped_count if record else 0,
                "failed": value.failed_count if record else 0,
            },
        }

    @api.model
    def get_for_scope(self, source, resource, scope_key):
        self._assert_integrator()
        source, resource, scope_key = self._validated_scope(source, resource, scope_key)
        record = self._scope_record(source, resource, scope_key)
        return self._serialize_checkpoint(source, resource, scope_key, record)

    @api.model
    def begin_scope(self, source, resource, scope_key):
        self._assert_integrator()
        source, resource, scope_key = self._validated_scope(source, resource, scope_key)
        record = self._scope_record(source, resource, scope_key, create=True)
        record.write(
            {
                "status": "running",
                "last_attempt_at": fields.Datetime.now(),
                "failure_class": False,
            }
        )
        return self._serialize_checkpoint(source, resource, scope_key, record)

    @api.model
    def commit_page(
        self, source, resource, scope_key, cursor=False, watermark=False, counts=None, complete=False
    ):
        self._assert_integrator()
        source, resource, scope_key = self._validated_scope(source, resource, scope_key)
        if type(complete) is not bool:
            raise ValidationError(_("Page completion flag must be a boolean."))
        values = self._validated_counts(counts)
        parsed_cursor = self._validated_cursor(cursor)
        parsed_watermark = self._validated_watermark(watermark)
        record = self._scope_record(source, resource, scope_key, create=True)
        partial = values["failed_count"] > 0
        values.update(
            {
                "cursor": record.cursor if partial else (False if complete else parsed_cursor),
                "watermark": record.watermark if partial else (parsed_watermark or record.watermark),
                "status": "partial" if partial else ("complete" if complete else "running"),
                "last_attempt_at": fields.Datetime.now(),
                "failure_class": "record_processing" if partial else False,
            }
        )
        if complete and not partial:
            values["last_success_at"] = fields.Datetime.now()
        record.write(values)
        return self._serialize_checkpoint(source, resource, scope_key, record)

    @api.model
    def record_failure(self, source, resource, scope_key, failure_class):
        self._assert_integrator()
        source, resource, scope_key = self._validated_scope(source, resource, scope_key)
        failure_class = str(failure_class or "").strip()
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,79}", failure_class):
            raise ValidationError(_("Failure class must be a short, non-sensitive class name."))
        record = self._scope_record(source, resource, scope_key, create=True)
        record.write(
            {
                "status": "failed",
                "last_attempt_at": fields.Datetime.now(),
                "failure_class": failure_class,
            }
        )
        return self._serialize_checkpoint(source, resource, scope_key, record)

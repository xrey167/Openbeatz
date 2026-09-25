import uuid
from datetime import timedelta

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzSyncRun(models.Model):
    _name = "openbeatz.marketing.sync.run"
    _description = "OpenBeatz Marketing Sync Run"
    _order = "received_at desc, id desc"

    correlation_id = fields.Char(required=True, index=True)
    source = fields.Char(required=True, index=True)
    entity_type = fields.Char(required=True, index=True)
    external_id = fields.Char(required=True, index=True)
    occurred_at = fields.Datetime(required=True, index=True)
    received_at = fields.Datetime(required=True, default=fields.Datetime.now, index=True)
    version_or_hash = fields.Char(required=True, index=True)
    payload_reference = fields.Char()
    state = fields.Selection(
        [("received", "Received"), ("processed", "Processed"), ("review", "Needs Review"), ("failed", "Failed")],
        required=True,
        default="received",
        index=True,
    )
    target_model = fields.Char()
    target_res_id = fields.Integer()
    mapping_result = fields.Text()
    retry_count = fields.Integer(default=0)
    final_error = fields.Text()
    purge_after = fields.Datetime()


class OpenBeatzDeadLetter(models.Model):
    _name = "openbeatz.marketing.dead.letter"
    _description = "OpenBeatz Marketing Dead Letter"
    _order = "create_date desc, id desc"

    run_id = fields.Many2one("openbeatz.marketing.sync.run", required=True, ondelete="cascade", index=True)
    correlation_id = fields.Char(related="run_id.correlation_id", store=True, index=True)
    source = fields.Char(related="run_id.source", store=True, index=True)
    external_id = fields.Char(related="run_id.external_id", store=True, index=True)
    error_type = fields.Char(required=True)
    error_message = fields.Text(required=True)
    retry_count = fields.Integer(related="run_id.retry_count", store=True)
    state = fields.Selection(
        [("open", "Open"), ("retrying", "Retrying"), ("resolved", "Resolved")],
        default="open",
        required=True,
        index=True,
    )
    resolution_note = fields.Text()
    resolved_by = fields.Many2one("res.users")
    resolved_at = fields.Datetime()

    def action_mark_resolved(self):
        self.write(
            {
                "state": "resolved",
                "resolved_by": self.env.user.id,
                "resolved_at": fields.Datetime.now(),
            }
        )


class OpenBeatzMarketingReplayRequest(models.Model):
    _name = "openbeatz.marketing.replay.request"
    _description = "OpenBeatz Marketing Source Replay Request"
    _order = "requested_at desc, id desc"

    review_id = fields.Many2one(
        "openbeatz.marketing.dedupe.review", required=True, ondelete="restrict", index=True
    )
    run_id = fields.Many2one(
        "openbeatz.marketing.sync.run", required=True, ondelete="restrict", index=True
    )
    source = fields.Char(required=True, index=True)
    entity_type = fields.Char(required=True, index=True)
    external_id = fields.Char(required=True, index=True)
    resolution_version = fields.Integer(required=True, default=1)
    state = fields.Selection(
        [
            ("requested", "Requested"),
            ("delivered", "Delivered to Integrator"),
            ("processed", "Processed"),
            ("failed", "Failed"),
            ("expired", "Expired"),
        ],
        required=True,
        default="requested",
        index=True,
    )
    requested_at = fields.Datetime(required=True, default=fields.Datetime.now, index=True)
    delivered_at = fields.Datetime()
    processed_at = fields.Datetime()
    processed_run_id = fields.Many2one("openbeatz.marketing.sync.run", ondelete="set null")
    claimed_by = fields.Char(readonly=True)
    claim_id = fields.Char(readonly=True, index=True)
    claim_expires_at = fields.Datetime(readonly=True, index=True)
    error_message = fields.Text(readonly=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_replay_resolution_unique = named_constraint(
            "openbeatz_replay_resolution_unique",
            "UNIQUE(review_id, resolution_version)",
            "A review resolution can request source replay only once.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_replay_resolution_unique",
                "unique(review_id, resolution_version)",
                "A review resolution can request source replay only once.",
            )
        ]

    @api.model
    def _request_for_review(self, review):
        existing = self.sudo().search(
            [("review_id", "=", review.id), ("resolution_version", "=", 1)], limit=1
        )
        if existing:
            return existing
        return self.sudo().create(
            {
                "review_id": review.id,
                "run_id": review.run_id.id,
                "source": review.source,
                "entity_type": review.entity_type,
                "external_id": review.external_id,
                "resolution_version": 1,
            }
        )

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.is_superuser():
            raise AccessError(_("Replay requests can only be created by the review service."))
        return super().create(vals_list)

    def write(self, vals):
        if not self.env.is_superuser():
            raise AccessError(_("Replay state can only change through the replay service."))
        return super().write(vals)

    def unlink(self):
        raise UserError(_("Replay requests are audit records and cannot be deleted."))

    def _write_replay_state(self, vals):
        return super(OpenBeatzMarketingReplayRequest, self).write(vals)

    @api.model
    def list_requested(self, limit=50):
        self._assert_integrator()
        limit = min(max(int(limit or 50), 1), 200)
        now = fields.Datetime.now()
        expired = self.sudo().search(
            [
                ("state", "=", "delivered"),
                ("claim_expires_at", "!=", False),
                ("claim_expires_at", "<=", now),
            ]
        )
        expired._write_replay_state({"state": "expired"})
        requests = self.sudo().search(
            [("state", "in", ["requested", "expired"])], limit=limit
        )
        return [
            {
                "replayId": request.id,
                "source": request.source,
                "entityType": request.entity_type,
                "externalId": request.external_id,
                "correlationId": request.run_id.correlation_id,
                "occurredAt": request.run_id.occurred_at,
                "versionOrHash": request.run_id.version_or_hash,
                "payloadReference": request.run_id.payload_reference or False,
            }
            for request in requests
        ]

    @api.model
    def claim_replay(self, replay_id, worker_id, lease_seconds=300):
        self._assert_integrator()
        worker_id = str(worker_id or "").strip()
        lease_seconds = int(lease_seconds)
        if not worker_id or len(worker_id) > 128 or lease_seconds < 30 or lease_seconds > 900:
            raise ValidationError(_("A worker ID and a lease between 30 and 900 seconds are required."))
        request = self.sudo().browse(int(replay_id)).exists()
        if not request or request.state not in {"requested", "expired"}:
            raise UserError(_("This replay is not available for claim."))
        now = fields.Datetime.now()
        claim_id = str(uuid.uuid4())
        request._write_replay_state(
            {
                "state": "delivered",
                "delivered_at": now,
                "claimed_by": worker_id,
                "claim_id": claim_id,
                "claim_expires_at": now + timedelta(seconds=lease_seconds),
                "error_message": False,
            }
        )
        return {
            "replayId": request.id,
            "claimId": claim_id,
            "source": request.source,
            "entityType": request.entity_type,
            "externalId": request.external_id,
            "correlationId": request.run_id.correlation_id,
            "occurredAt": request.run_id.occurred_at,
            "versionOrHash": request.run_id.version_or_hash,
            "payloadReference": request.run_id.payload_reference or False,
        }

    @api.model
    def report_replay_failure(self, claim_id, error):
        self._assert_integrator()
        request = self.sudo().search(
            [("claim_id", "=", str(claim_id or "")), ("state", "=", "delivered")], limit=1
        )
        if not request or not request.claim_expires_at or request.claim_expires_at < fields.Datetime.now():
            raise ValidationError(_("The replay claim is invalid or expired."))
        request._write_replay_state(
            {"state": "failed", "error_message": str(error or "")[:2000] or "Unknown replay error"}
        )
        return {"replayId": request.id, "state": request.state}

    @api.model
    def _mark_processed_for_run(self, run):
        requests = self.sudo().search(
            [
                ("source", "=", run.source),
                ("entity_type", "=", run.entity_type),
                ("external_id", "=", run.external_id),
                ("state", "in", ["requested", "delivered", "expired"]),
            ]
        )
        if requests:
            requests._write_replay_state(
                {
                    "state": "processed",
                    "processed_at": fields.Datetime.now(),
                    "processed_run_id": run.id,
                    "error_message": False,
                }
            )
        return requests

    @api.model
    def _assert_integrator(self):
        if not (
            self.env.is_superuser()
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_integrator")
        ):
            raise AccessError(_("Only the marketing integrator may process source replays."))

import hashlib
import json

from odoo import _, api, fields, models
from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint
from odoo.exceptions import AccessError, ValidationError

from .marketing_source_contract import SOURCE_CONTRACT_CHECKPOINTS


JUNE_REPLACEMENT_RELEASE_GATES = (
    {
        "gate_key": "source_projection_reconciliation",
        "sequence": 10,
        "phase": "p0",
        "name": "GET and TicketPAY source projections reconciled",
        "description": (
            "Use representative, anonymised source records to prove external IDs, "
            "idempotent replay, dead-letter handling, and reconciliation for every "
            "marketing fact that is in scope."
        ),
    },
    {
        "gate_key": "delivery_operations",
        "sequence": 20,
        "phase": "p0",
        "name": "Delivery operations accepted",
        "description": (
            "Accept the selected ESP or SMTP service, SPF/DKIM/DMARC, return path, "
            "bounce and reply webhooks, suppression synchronisation, rate limits, "
            "monitoring, alerts, and incident runbook."
        ),
    },
    {
        "gate_key": "odoo_runtime_acceptance",
        "sequence": 30,
        "phase": "p0",
        "name": "Odoo 19 upgrade and end-to-end acceptance",
        "description": (
            "Run the disposable Odoo 19/PostgreSQL fresh-install and immutable-release "
            "upgrade suites, then accept T1-T7 with anonymised data in staging."
        ),
    },
    {
        "gate_key": "representative_campaigns",
        "sequence": 40,
        "phase": "p1",
        "name": "Three representative JUNE campaigns accepted",
        "description": (
            "Marketing must rebuild and accept three representative campaigns with "
            "roles, consent-aware audiences, templates, UTM rules, delivery results, "
            "and stated attribution boundaries without engineering intervention."
        ),
    },
)


class OpenBeatzMarketingReadinessGate(models.Model):
    _name = "openbeatz.marketing.readiness.gate"
    _description = "OpenBeatz Marketing Replacement Release Gate"
    _order = "required_for_cutover desc, sequence, id"

    _STATUS_SELECTION = [
        ("not_started", "Not started"),
        ("in_progress", "In progress"),
        ("blocked", "Blocked"),
        ("ready", "Evidence ready"),
        ("accepted", "Accepted"),
    ]
    _MATERIAL_GATE_FIELDS = {
        "blocker_reason",
        "name",
        "owner_id",
        "phase",
        "description",
        "evidence_summary",
        "acceptance_evidence",
        "sequence",
    }

    gate_key = fields.Char(
        required=True,
        copy=False,
        readonly=True,
        index=True,
        help="Stable key for a pre-defined OpenBeatz replacement release gate.",
    )
    sequence = fields.Integer(default=100)
    name = fields.Char(required=True)
    phase = fields.Selection(
        [("p0", "P0 operational readiness"), ("p1", "P1 campaign acceptance")],
        required=True,
        default="p0",
    )
    description = fields.Text(required=True)
    required_for_cutover = fields.Boolean(default=True, readonly=True)
    owner_id = fields.Many2one("res.users", string="Owner", ondelete="set null")
    evidence_summary = fields.Text(
        help="Reference the test dataset, reconciliation result, provider configuration, or staging run."
    )
    acceptance_evidence = fields.Text(
        help="Reference the recorded acceptance, accountable approver, and dated handover."
    )
    blocker_reason = fields.Text()
    status = fields.Selection(
        _STATUS_SELECTION, required=True, default="not_started", readonly=True, index=True
    )
    transition_ids = fields.One2many(
        "openbeatz.marketing.readiness.transition", "gate_id", string="Release gate audit"
    )
    transition_count = fields.Integer(compute="_compute_transition_count")
    cutover_blocker = fields.Boolean(compute="_compute_cutover_blocker", store=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_marketing_readiness_gate_key_unique = named_constraint(
            "openbeatz_marketing_readiness_gate_key_unique",
            "UNIQUE(gate_key)",
            "A replacement release gate may only exist once.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_marketing_readiness_gate_key_unique",
                "unique(gate_key)",
                "A replacement release gate may only exist once.",
            )
        ]

    @api.model_create_multi
    def create(self, vals_list):
        protected_gate_keys = {
            gate["gate_key"] for gate in JUNE_REPLACEMENT_RELEASE_GATES
        }
        for vals in vals_list:
            if vals.get("status") not in (None, "not_started"):
                raise AccessError(_("Release gates must start in the not-started state."))
            if vals.get("required_for_cutover") is False:
                raise AccessError(_("Release-gate cutover relevance is controlled by OpenBeatz."))
            if vals.get("gate_key") in protected_gate_keys and not (
                self.env.su and self.env.context.get("openbeatz_controlled_seed")
            ):
                raise AccessError(
                    _("Pre-defined release gates can only be created by the controlled checklist action.")
                )
        return super().create(vals_list)

    def write(self, vals):
        protected = {"gate_key", "required_for_cutover", "status"}.intersection(vals)
        if protected:
            raise AccessError(
                _("Use the controlled release-gate actions to change: %s.")
                % ", ".join(sorted(protected))
            )
        accepted = self.filtered(
            lambda gate: gate.status == "accepted"
            and bool(self._MATERIAL_GATE_FIELDS.intersection(vals))
        )
        if accepted:
            with self.env.cr.savepoint():
                super(OpenBeatzMarketingReadinessGate, accepted).write({"status": "in_progress"})
                result = super().write(vals)
                for gate in accepted:
                    gate._record_transition("accepted", "in_progress", "material_change_reopened")
                return result
        return super().write(vals)

    def unlink(self):
        raise AccessError(_("Release gates are retained as cutover evidence and cannot be deleted."))

    @api.depends("required_for_cutover", "status")
    def _compute_cutover_blocker(self):
        for gate in self:
            gate.cutover_blocker = gate.required_for_cutover and gate.status != "accepted"

    def _search_cutover_blocker(self, operator, value):
        domain = ["&", ("required_for_cutover", "=", True), ("status", "!=", "accepted")]
        if (operator, value) in (("=", True), ("!=", False)):
            return domain
        if (operator, value) in (("=", False), ("!=", True)):
            return ["!", *domain]
        raise NotImplementedError(_("Unsupported search operator for cutover blocker."))

    @api.depends("transition_ids")
    def _compute_transition_count(self):
        for gate in self:
            gate.transition_count = len(gate.transition_ids)

    def _snapshot_hash(self):
        self.ensure_one()
        snapshot = {
            "acceptance_evidence": self.acceptance_evidence or "",
            "blocker_reason": self.blocker_reason or "",
            "description": self.description,
            "evidence_summary": self.evidence_summary or "",
            "gate_key": self.gate_key,
            "name": self.name,
            "owner_id": self.owner_id.id or 0,
            "phase": self.phase,
            "required_for_cutover": self.required_for_cutover,
            "sequence": self.sequence,
        }
        encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    def _record_transition(self, from_status, to_status, action):
        self.ensure_one()
        self.env["openbeatz.marketing.readiness.transition"].sudo().create(
            {
                "gate_id": self.id,
                "actor_id": self.env.user.id,
                "from_status": from_status,
                "to_status": to_status,
                "action": action,
                "configuration_hash": self._snapshot_hash(),
            }
        )
        self.invalidate_recordset(["transition_ids", "transition_count"])

    def _transition(self, target_status, action, extra_values=None):
        self.ensure_one()
        from_status = self.status
        super(OpenBeatzMarketingReadinessGate, self).write(
            {"status": target_status, **(extra_values or {})}
        )
        self._record_transition(from_status, target_status, action)
        return True

    def action_start(self):
        self.ensure_one()
        if self.status not in {"not_started", "blocked"}:
            raise ValidationError(_("Only a not-started or blocked release gate can be started."))
        return self._transition("in_progress", "started", {"blocker_reason": False})

    def action_block(self):
        self.ensure_one()
        if self.status not in {"not_started", "in_progress", "ready"}:
            raise ValidationError(_("Only an open release gate can be marked blocked."))
        if not self.blocker_reason or not self.blocker_reason.strip():
            raise ValidationError(_("Explain the release-gate blocker before recording it."))
        return self._transition("blocked", "blocked")

    def action_mark_ready(self):
        self.ensure_one()
        if self.status not in {"in_progress", "blocked"}:
            raise ValidationError(_("Only an in-progress or resolved blocked release gate can become ready."))
        if not self.evidence_summary or not self.evidence_summary.strip():
            raise ValidationError(_("Add concrete execution or reconciliation evidence before continuing."))
        return self._transition("ready", "evidence_ready", {"blocker_reason": False})

    def action_accept(self):
        self.ensure_one()
        if self.status != "ready":
            raise ValidationError(_("Only an evidence-ready release gate can be accepted."))
        if not self.acceptance_evidence or not self.acceptance_evidence.strip():
            raise ValidationError(_("Add dated acceptance evidence before accepting this release gate."))
        if self.gate_key == "source_projection_reconciliation":
            SourceContract = self.env["openbeatz.marketing.source.contract"]
            if not SourceContract.source_reconciliation_complete():
                required_count = len(SOURCE_CONTRACT_CHECKPOINTS)
                raise ValidationError(
                    _("Accept the %s source-projection contracts or document them as not in scope first.")
                    % required_count
                )
        return self._transition("accepted", "accepted")

    def action_reopen(self):
        self.ensure_one()
        if self.status != "accepted":
            raise ValidationError(_("Only an accepted release gate can be reopened."))
        return self._transition("in_progress", "reopened", {"acceptance_evidence": False})


class OpenBeatzMarketingReadinessTransition(models.Model):
    _name = "openbeatz.marketing.readiness.transition"
    _description = "OpenBeatz Marketing Replacement Release Gate Audit"
    _order = "id desc"

    gate_id = fields.Many2one(
        "openbeatz.marketing.readiness.gate", required=True, ondelete="restrict", index=True
    )
    actor_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict")
    from_status = fields.Selection(
        OpenBeatzMarketingReadinessGate._STATUS_SELECTION, required=True, readonly=True
    )
    to_status = fields.Selection(
        OpenBeatzMarketingReadinessGate._STATUS_SELECTION, required=True, readonly=True
    )
    action = fields.Char(required=True, readonly=True)
    configuration_hash = fields.Char(required=True, readonly=True, index=True)

    def write(self, vals):
        raise AccessError(_("Release-gate audit entries are immutable."))

    def unlink(self):
        raise AccessError(_("Release-gate audit entries cannot be deleted."))

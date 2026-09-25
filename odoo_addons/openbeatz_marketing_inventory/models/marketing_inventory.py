import hashlib
import json

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzMarketingInventoryItem(models.Model):
    _name = "openbeatz.marketing.inventory.item"
    _description = "OpenBeatz Marketing Migration Inventory Item"
    _order = "cutover_blocker desc, business_critical desc, area, name, id"

    _AREA_SELECTION = [
        ("data", "Data and databases"),
        ("identity", "Identity and deduplication"),
        ("consent", "Consent and suppression"),
        ("marketing", "Campaigns, segments and templates"),
        ("automation", "Automations and webhooks"),
        ("forms", "Forms and landing pages"),
        ("whatsapp", "WhatsApp"),
        ("delivery", "Delivery and deliverability"),
        ("reporting", "Reporting and attribution"),
        ("incident", "Recurring issue or workaround"),
        ("other", "Other"),
    ]
    _CLASSIFICATION_SELECTION = [
        ("pending", "Decision pending"),
        ("standard", "Odoo standard"),
        ("configuration", "Configuration / Studio"),
        ("integration", "Integration"),
        ("custom", "Custom development"),
        ("not_adopted", "Deliberately not adopted"),
    ]
    _STATUS_SELECTION = [
        ("discovered", "Discovered"),
        ("evidenced", "Evidence collected"),
        ("decided", "Decision recorded"),
        ("migration_ready", "Migration ready"),
        ("migrated", "Migration accepted"),
        ("retired", "Retired / not adopted"),
    ]
    _MATERIAL_DECISION_FIELDS = {
        "classification",
        "target_component",
        "source_reference",
        "evidence_summary",
        "decision_rationale",
        "dependency_summary",
        "business_critical",
    }

    name = fields.Char(required=True, index=True)
    area = fields.Selection(_AREA_SELECTION, required=True, default="other", index=True)
    source_system = fields.Selection(
        [("june", "JUNE"), ("get", "GET"), ("ticketpay", "TicketPAY"), ("odoo", "Odoo"), ("other", "Other")],
        required=True,
        default="june",
        index=True,
    )
    source_asset_type = fields.Char(string="Asset type", required=True)
    inventory_key = fields.Char(
        copy=False,
        readonly=True,
        index=True,
        help="Stable key for an OpenBeatz-provided inventory checkpoint. Manual assets do not need one.",
    )
    source_reference = fields.Char(
        string="Source reference",
        help="Stable export name, URL, or configuration reference. Do not paste credentials or raw customer data.",
    )
    active = fields.Boolean(default=True, readonly=True)
    business_critical = fields.Boolean(default=False, index=True)
    owner_id = fields.Many2one("res.users", string="Owner", ondelete="set null")
    asset_count = fields.Integer(string="Asset / record count")
    purpose = fields.Text()
    evidence_summary = fields.Text(
        help="Concise evidence of current use, field semantics, consent proof, or a reproducible issue."
    )
    classification = fields.Selection(
        _CLASSIFICATION_SELECTION, required=True, default="pending", index=True
    )
    target_component = fields.Char(
        help="Odoo app, OpenBeatz addon, or approved external delivery component."
    )
    decision_rationale = fields.Text()
    dependency_summary = fields.Text()
    acceptance_evidence = fields.Text(
        help="Reference to the accepted migration test, campaign reconstruction, or operational handover."
    )
    status = fields.Selection(
        _STATUS_SELECTION, required=True, default="discovered", readonly=True, index=True
    )
    transition_ids = fields.One2many(
        "openbeatz.marketing.inventory.transition", "item_id", string="Decision audit"
    )
    transition_count = fields.Integer(compute="_compute_transition_count")
    decision_ready = fields.Boolean(compute="_compute_readiness", store=True)
    cutover_blocker = fields.Boolean(compute="_compute_readiness", store=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_marketing_inventory_source_key_unique = named_constraint(
            "openbeatz_marketing_inventory_source_key_unique",
            "UNIQUE(source_system, inventory_key)",
            "An inventory checkpoint may only exist once for a source system.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_marketing_inventory_source_key_unique",
                "unique(source_system, inventory_key)",
                "An inventory checkpoint may only exist once for a source system.",
            )
        ]

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("status") not in (None, "discovered"):
                raise AccessError(_("Inventory items must start in the discovered state."))
            if vals.get("active") is False:
                raise AccessError(_("Only the controlled retirement action may deactivate an inventory item."))
        return super().create(vals_list)

    def write(self, vals):
        if "status" in vals:
            raise AccessError(_("Use the controlled inventory actions to change the migration status."))
        if "active" in vals:
            raise AccessError(_("Use the controlled retirement action to deactivate an inventory item."))

        affected = self.filtered(
            lambda item: item.status in {"decided", "migration_ready", "migrated"}
            and (
                bool(self._MATERIAL_DECISION_FIELDS.intersection(vals))
                or (item.status == "migrated" and "acceptance_evidence" in vals)
            )
        )
        if affected and vals.get("classification") == "pending":
            raise ValidationError(
                _("A completed inventory decision cannot be changed back to pending; reopen it with evidence instead.")
            )
        previous_status = {item.id: item.status for item in affected}
        if not affected:
            return super().write(vals)

        # The status downgrade, material edit, and audit entry are one
        # decision change.  A failed validation must not leave a completed
        # inventory item silently downgraded without the requested edit.
        with self.env.cr.savepoint():
            super(OpenBeatzMarketingInventoryItem, affected).write({"status": "evidenced"})
            result = super().write(vals)
            for item in affected:
                item._record_transition(
                    previous_status[item.id], "evidenced", "material_change_invalidated_decision"
                )
            return result

    def unlink(self):
        if any(item.transition_ids for item in self):
            raise ValidationError(_("Inventory items with decision audit entries cannot be deleted."))
        return super().unlink()

    @api.constrains("classification", "target_component", "decision_rationale", "status")
    def _check_state_requirements(self):
        implementation_classes = {"standard", "configuration", "integration", "custom"}
        for item in self:
            if item.status in {"decided", "migration_ready", "migrated", "retired"}:
                if item.classification == "pending":
                    raise ValidationError(_("A recorded decision requires a target classification."))
                if not item.decision_rationale or not item.decision_rationale.strip():
                    raise ValidationError(_("A recorded decision requires a rationale."))
            if item.status in {"migration_ready", "migrated"}:
                if item.classification not in implementation_classes:
                    raise ValidationError(_("Only an Odoo implementation decision can become migration ready."))
                if not item.target_component or not item.target_component.strip():
                    raise ValidationError(_("A migration-ready item requires a target component."))
            if item.status == "retired" and item.classification != "not_adopted":
                raise ValidationError(_("Only deliberately not adopted items can be retired."))

    @api.depends("transition_ids")
    def _compute_transition_count(self):
        for item in self:
            item.transition_count = len(item.transition_ids)

    @api.depends("active", "classification", "status")
    def _compute_readiness(self):
        for item in self:
            item.decision_ready = item.classification != "pending" and item.status in {
                "decided",
                "migration_ready",
                "migrated",
                "retired",
            }
            if item.classification == "not_adopted":
                item.cutover_blocker = item.status != "retired"
            else:
                item.cutover_blocker = item.status != "migrated"

    def _search_decision_ready(self, operator, value):
        if (operator, value) in (("=", True), ("!=", False)):
            return [("classification", "!=", "pending"), ("status", "in", ["decided", "migration_ready", "migrated", "retired"])]
        if (operator, value) in (("=", False), ("!=", True)):
            return ["|", ("classification", "=", "pending"), ("status", "not in", ["decided", "migration_ready", "migrated", "retired"])]
        raise NotImplementedError(_("Unsupported search operator for decision readiness."))

    def _search_cutover_blocker(self, operator, value):
        blockers = [
            "|",
            "&",
            ("classification", "=", "not_adopted"),
            ("status", "!=", "retired"),
            "&",
            ("classification", "!=", "not_adopted"),
            ("status", "!=", "migrated"),
        ]
        if (operator, value) in (("=", True), ("!=", False)):
            return blockers
        if (operator, value) in (("=", False), ("!=", True)):
            return ["!", *blockers]
        raise NotImplementedError(_("Unsupported search operator for cutover blockers."))

    def _snapshot_hash(self):
        self.ensure_one()
        snapshot = {
            "area": self.area,
            "acceptance_evidence": self.acceptance_evidence or "",
            "asset_count": self.asset_count,
            "business_critical": self.business_critical,
            "classification": self.classification,
            "decision_rationale": self.decision_rationale or "",
            "dependency_summary": self.dependency_summary or "",
            "evidence_summary": self.evidence_summary or "",
            "name": self.name,
            "source_asset_type": self.source_asset_type,
            "source_reference": self.source_reference or "",
            "source_system": self.source_system,
            "target_component": self.target_component or "",
        }
        encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    def _record_transition(self, from_status, to_status, action):
        self.ensure_one()
        self.env["openbeatz.marketing.inventory.transition"].sudo().create(
            {
                "item_id": self.id,
                "actor_id": self.env.user.id,
                "from_status": from_status,
                "to_status": to_status,
                "action": action,
                "configuration_hash": self._snapshot_hash(),
            }
        )
        # The audit record is created with sudo to preserve immutable history.
        # In Odoo 19 that uses a separate environment cache, so invalidate the
        # caller's One2many cache before returning an action result.
        self.invalidate_recordset(["transition_ids", "transition_count"])

    def _transition(self, target_status, action, extra_values=None):
        self.ensure_one()
        from_status = self.status
        values = {"status": target_status, **(extra_values or {})}
        super(OpenBeatzMarketingInventoryItem, self).write(values)
        self._record_transition(from_status, target_status, action)
        return True

    def action_mark_evidenced(self):
        self.ensure_one()
        if self.status != "discovered":
            raise ValidationError(_("Only a discovered item can record its initial evidence."))
        if not (self.source_reference or self.evidence_summary):
            raise ValidationError(_("Add an evidence summary or source reference before continuing."))
        return self._transition("evidenced", "evidence_recorded")

    def action_record_decision(self):
        self.ensure_one()
        if self.status != "evidenced":
            raise ValidationError(_("Only an evidenced item can receive a new decision."))
        if self.classification == "pending":
            raise ValidationError(_("Choose a target classification before recording the decision."))
        if not self.decision_rationale or not self.decision_rationale.strip():
            raise ValidationError(_("Explain the decision before recording it."))
        return self._transition("decided", "decision_recorded")

    def action_mark_migration_ready(self):
        self.ensure_one()
        if self.status != "decided":
            raise ValidationError(_("Only a recorded decision can become migration ready."))
        if self.classification not in {"standard", "configuration", "integration", "custom"}:
            raise ValidationError(_("Only an implementation decision can become migration ready."))
        if not self.target_component or not self.target_component.strip():
            raise ValidationError(_("Name the target Odoo component before continuing."))
        return self._transition("migration_ready", "migration_ready")

    def action_accept_migration(self):
        self.ensure_one()
        if self.status != "migration_ready":
            raise ValidationError(_("Only a migration-ready item can be accepted."))
        if not self.acceptance_evidence or not self.acceptance_evidence.strip():
            raise ValidationError(_("Add the accepted test or handover evidence before accepting migration."))
        return self._transition("migrated", "migration_accepted")

    def action_retire_not_adopted(self):
        self.ensure_one()
        if self.status != "decided" or self.classification != "not_adopted":
            raise ValidationError(_("Only a recorded not-adopted decision can be retired."))
        return self._transition("retired", "not_adopted_retired", {"active": False})

    def action_reopen(self):
        self.ensure_one()
        if self.status not in {"decided", "migration_ready", "migrated", "retired"}:
            raise ValidationError(_("Only a completed decision can be reopened."))
        target_status = "evidenced" if self.source_reference or self.evidence_summary else "discovered"
        return self._transition(
            target_status,
            "reopened",
            {"active": True} if self.status == "retired" else None,
        )


class OpenBeatzMarketingInventoryTransition(models.Model):
    _name = "openbeatz.marketing.inventory.transition"
    _description = "OpenBeatz Marketing Migration Inventory Decision Audit"
    _order = "id desc"

    item_id = fields.Many2one(
        "openbeatz.marketing.inventory.item", required=True, ondelete="cascade", index=True
    )
    actor_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict")
    from_status = fields.Selection(
        OpenBeatzMarketingInventoryItem._STATUS_SELECTION, required=True, readonly=True
    )
    to_status = fields.Selection(
        OpenBeatzMarketingInventoryItem._STATUS_SELECTION, required=True, readonly=True
    )
    action = fields.Char(required=True, readonly=True)
    configuration_hash = fields.Char(required=True, readonly=True, index=True)

    def write(self, vals):
        raise AccessError(_("Migration inventory audit entries are immutable."))

    def unlink(self):
        raise AccessError(_("Migration inventory audit entries cannot be deleted."))

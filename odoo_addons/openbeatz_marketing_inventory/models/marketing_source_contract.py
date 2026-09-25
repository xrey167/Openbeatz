import hashlib
import json

from odoo import _, api, fields, models
from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint
from odoo.exceptions import AccessError, ValidationError


SOURCE_CONTRACT_CHECKPOINTS = (
    {
        "contract_key": "get_projects",
        "source": "get",
        "source_resource": "projects",
        "name": "GET projects to event definitions",
        "planned_target": "openbeatz.marketing.source.record / event.event",
    },
    {
        "contract_key": "get_companies",
        "source": "get",
        "source_resource": "companies",
        "name": "GET companies to organisations",
        "planned_target": "res.partner organisation projection",
    },
    {
        "contract_key": "get_products",
        "source": "get",
        "source_resource": "products",
        "name": "GET products to product definitions",
        "planned_target": "openbeatz.marketing.source.record / product.product",
    },
    {
        "contract_key": "get_tickets",
        "source": "get",
        "source_resource": "tickets",
        "name": "GET tickets and visitor relationship",
        "planned_target": "openbeatz.marketing.event.engagement",
    },
    {
        "contract_key": "get_transactions",
        "source": "get",
        "source_resource": "transactions",
        "name": "GET transactions and reconciliation boundary",
        "planned_target": "source-owned fact / reconciliation only",
    },
    {
        "contract_key": "ticketpay_events",
        "source": "ticketpay",
        "source_resource": "events",
        "name": "TicketPAY events to event definitions",
        "planned_target": "openbeatz.marketing.source.record / event.event",
    },
    {
        "contract_key": "ticketpay_products",
        "source": "ticketpay",
        "source_resource": "products",
        "name": "TicketPAY products to product definitions",
        "planned_target": "openbeatz.marketing.source.record / product.product",
    },
    {
        "contract_key": "ticketpay_orders",
        "source": "ticketpay",
        "source_resource": "shop_orders",
        "name": "TicketPAY paid orders to purchase engagement",
        "planned_target": "openbeatz.marketing.source.record / event engagement",
    },
    {
        "contract_key": "ticketpay_tickets_checkin",
        "source": "ticketpay",
        "source_resource": "tickets",
        "name": "TicketPAY tickets and check-in facts",
        "planned_target": "source-owned ticket fact / event engagement",
    },
    {
        "contract_key": "ticketpay_cancellations",
        "source": "ticketpay",
        "source_resource": "cancellations",
        "name": "TicketPAY cancellation facts",
        "planned_target": "source-owned cancellation fact / event engagement",
    },
    {
        "contract_key": "ticketpay_transactions",
        "source": "ticketpay",
        "source_resource": "transactions",
        "name": "TicketPAY transaction reconciliation facts",
        "planned_target": "source-owned transaction fact / reconciliation only",
    },
    {
        "contract_key": "ticketpay_campaigns",
        "source": "ticketpay",
        "source_resource": "campaigns",
        "name": "TicketPAY campaign attribution facts",
        "planned_target": "source-owned campaign fact / bounded attribution",
    },
)


class OpenBeatzMarketingSourceContract(models.Model):
    _name = "openbeatz.marketing.source.contract"
    _description = "OpenBeatz Marketing Source Projection Contract"
    _order = "cutover_blocker desc, source, source_resource, name, id"

    _STATUS_SELECTION = [
        ("discovered", "Discovery pending"),
        ("evidenced", "Schema evidenced"),
        ("accepted", "Mapping and reconciliation accepted"),
        ("not_in_scope", "Documented not in scope"),
    ]
    _MATERIAL_FIELDS = {
        "allowed_field_summary",
        "decision_rationale",
        "evidence_summary",
        "identity_field",
        "occurred_at_field",
        "owner_id",
        "planned_target",
        "prohibited_field_summary",
        "reconciliation_evidence",
        "relationship_field_summary",
        "schema_version",
    }

    contract_key = fields.Char(required=True, readonly=True, copy=False, index=True)
    source = fields.Selection(
        [("get", "GET"), ("ticketpay", "TicketPAY")], required=True, readonly=True, index=True
    )
    source_resource = fields.Char(required=True, readonly=True, index=True)
    name = fields.Char(required=True, readonly=True)
    planned_target = fields.Char(required=True)
    schema_version = fields.Char(
        help="Provider API version, approved fixture revision, or timestamped schema-export reference."
    )
    identity_field = fields.Char(
        help="Exact source field used as the durable external identity; do not use an inferred composite."
    )
    occurred_at_field = fields.Char(
        help="Exact source timestamp used for replay ordering and engagement time."
    )
    relationship_field_summary = fields.Text(
        help="Document exact event, order, ticket, product, organisation, and visitor relationship fields."
    )
    allowed_field_summary = fields.Text(
        help="Only fields explicitly approved for the Odoo marketing projection or source-owned fact."
    )
    prohibited_field_summary = fields.Text(
        help="PII, credentials, raw payload values, and unapproved fields that must not enter Odoo."
    )
    evidence_summary = fields.Text(
        help="Protected schema capture, provider documentation, anonymised fixture, or observed response metadata."
    )
    decision_rationale = fields.Text()
    reconciliation_evidence = fields.Text(
        help="Replay, record-count, ID, relationship, DLQ, and stated-limit reconciliation evidence."
    )
    owner_id = fields.Many2one("res.users", string="Owner", ondelete="set null")
    status = fields.Selection(
        _STATUS_SELECTION, required=True, default="discovered", readonly=True, index=True
    )
    transition_ids = fields.One2many(
        "openbeatz.marketing.source.contract.transition", "contract_id", string="Contract audit"
    )
    transition_count = fields.Integer(compute="_compute_transition_count")
    cutover_blocker = fields.Boolean(compute="_compute_cutover_blocker", store=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_marketing_source_contract_key_unique = named_constraint(
            "openbeatz_marketing_source_contract_key_unique",
            "UNIQUE(contract_key)",
            "A source-projection contract may only exist once.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_marketing_source_contract_key_unique",
                "unique(contract_key)",
                "A source-projection contract may only exist once.",
            )
        ]

    @api.model_create_multi
    def create(self, vals_list):
        protected_keys = {checkpoint["contract_key"] for checkpoint in SOURCE_CONTRACT_CHECKPOINTS}
        for vals in vals_list:
            if vals.get("status") not in (None, "discovered"):
                raise AccessError(_("Source contracts must start in the discovery-pending state."))
            if vals.get("contract_key") in protected_keys and not (
                self.env.su and self.env.context.get("openbeatz_controlled_seed")
            ):
                raise AccessError(
                    _("Pre-defined source contracts can only be created by the controlled checklist action.")
                )
        return super().create(vals_list)

    def write(self, vals):
        protected = {"contract_key", "source", "source_resource", "name", "status"}.intersection(vals)
        if protected:
            raise AccessError(
                _("Use the controlled source-contract actions to change: %s.")
                % ", ".join(sorted(protected))
            )
        completed = self.filtered(
            lambda contract: contract.status in {"accepted", "not_in_scope"}
            and bool(self._MATERIAL_FIELDS.intersection(vals))
        )
        if completed:
            previous_status = {contract.id: contract.status for contract in completed}
            with self.env.cr.savepoint():
                super(OpenBeatzMarketingSourceContract, completed).write({"status": "evidenced"})
                result = super().write(vals)
                for contract in completed:
                    contract._record_transition(
                        previous_status[contract.id],
                        "evidenced",
                        "material_change_invalidated",
                    )
                return result
        return super().write(vals)

    def unlink(self):
        raise AccessError(_("Source-projection contracts are retained as cutover evidence and cannot be deleted."))

    @api.depends("status")
    def _compute_cutover_blocker(self):
        for contract in self:
            # The P0 source-reconciliation scope is deliberately closed: a
            # documented omission remains visible as a cutover blocker until
            # the programme scope itself is changed outside this UI.
            contract.cutover_blocker = contract.status != "accepted"

    def _search_cutover_blocker(self, operator, value):
        domain = [("status", "!=", "accepted")]
        if (operator, value) in (("=", True), ("!=", False)):
            return domain
        if (operator, value) in (("=", False), ("!=", True)):
            return ["!", *domain]
        raise NotImplementedError(_("Unsupported search operator for source-contract cutover blocker."))

    @api.depends("transition_ids")
    def _compute_transition_count(self):
        for contract in self:
            contract.transition_count = len(contract.transition_ids)

    def _snapshot_hash(self):
        self.ensure_one()
        snapshot = {
            "allowed_field_summary": self.allowed_field_summary or "",
            "contract_key": self.contract_key,
            "decision_rationale": self.decision_rationale or "",
            "evidence_summary": self.evidence_summary or "",
            "identity_field": self.identity_field or "",
            "name": self.name,
            "occurred_at_field": self.occurred_at_field or "",
            "planned_target": self.planned_target,
            "prohibited_field_summary": self.prohibited_field_summary or "",
            "reconciliation_evidence": self.reconciliation_evidence or "",
            "relationship_field_summary": self.relationship_field_summary or "",
            "schema_version": self.schema_version or "",
            "source": self.source,
            "source_resource": self.source_resource,
        }
        encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    def _record_transition(self, from_status, to_status, action):
        self.ensure_one()
        self.env["openbeatz.marketing.source.contract.transition"].sudo().create(
            {
                "contract_id": self.id,
                "actor_id": self.env.user.id,
                "from_status": from_status,
                "to_status": to_status,
                "action": action,
                "configuration_hash": self._snapshot_hash(),
            }
        )
        self.invalidate_recordset(["transition_ids", "transition_count"])

    def _transition(self, target_status, action):
        self.ensure_one()
        from_status = self.status
        super(OpenBeatzMarketingSourceContract, self).write({"status": target_status})
        self._record_transition(from_status, target_status, action)
        return True

    def action_mark_evidenced(self):
        self.ensure_one()
        if self.status != "discovered":
            raise ValidationError(_("Only a discovered source contract can record schema evidence."))
        if not self.schema_version or not self.evidence_summary:
            raise ValidationError(_("Record the schema version and evidence before continuing."))
        return self._transition("evidenced", "schema_evidenced")

    def action_accept(self):
        self.ensure_one()
        if self.status != "evidenced":
            raise ValidationError(_("Only an evidenced source contract can be accepted."))
        required = {
            "identity_field": self.identity_field,
            "occurred_at_field": self.occurred_at_field,
            "relationship_field_summary": self.relationship_field_summary,
            "allowed_field_summary": self.allowed_field_summary,
            "prohibited_field_summary": self.prohibited_field_summary,
            "reconciliation_evidence": self.reconciliation_evidence,
        }
        missing = [field for field, value in required.items() if not value or not value.strip()]
        if missing:
            raise ValidationError(
                _("Complete the identity, time, relationship, allowlist, exclusion, and reconciliation evidence first.")
            )
        return self._transition("accepted", "mapping_accepted")

    def action_mark_not_in_scope(self):
        self.ensure_one()
        if self.status != "evidenced":
            raise ValidationError(_("Only an evidenced source contract can be marked not in scope."))
        if not self.decision_rationale or not self.decision_rationale.strip():
            raise ValidationError(_("Explain why this source resource is not in scope."))
        return self._transition("not_in_scope", "not_in_scope")

    @api.model
    def source_reconciliation_complete(self):
        keys = [checkpoint["contract_key"] for checkpoint in SOURCE_CONTRACT_CHECKPOINTS]
        contracts = self.search([("contract_key", "in", keys)])
        return len(contracts) == len(keys) and all(
            contract.status == "accepted" for contract in contracts
        )


class OpenBeatzMarketingSourceContractTransition(models.Model):
    _name = "openbeatz.marketing.source.contract.transition"
    _description = "OpenBeatz Marketing Source Projection Contract Audit"
    _order = "id desc"

    contract_id = fields.Many2one(
        "openbeatz.marketing.source.contract", required=True, ondelete="restrict", index=True
    )
    actor_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict")
    from_status = fields.Selection(
        OpenBeatzMarketingSourceContract._STATUS_SELECTION, required=True, readonly=True
    )
    to_status = fields.Selection(
        OpenBeatzMarketingSourceContract._STATUS_SELECTION, required=True, readonly=True
    )
    action = fields.Char(required=True, readonly=True)
    configuration_hash = fields.Char(required=True, readonly=True, index=True)

    def write(self, vals):
        raise AccessError(_("Source-contract audit entries are immutable."))

    def unlink(self):
        raise AccessError(_("Source-contract audit entries cannot be deleted."))

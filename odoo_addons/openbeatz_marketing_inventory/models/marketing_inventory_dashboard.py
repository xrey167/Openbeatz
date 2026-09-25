from odoo import api, fields, models

from .marketing_readiness import JUNE_REPLACEMENT_RELEASE_GATES
from .marketing_source_contract import SOURCE_CONTRACT_CHECKPOINTS


JUNE_INVENTORY_CHECKPOINTS = (
    {
        "inventory_key": "june_data_platform",
        "name": "JUNE data platform databases and fields",
        "area": "data",
        "source_asset_type": "database inventory",
        "purpose": "Record every database, field, unique key, record count, import source, update cadence, and API exposure.",
    },
    {
        "inventory_key": "june_identity_rules",
        "name": "JUNE identity, matching, and duplicate rules",
        "area": "identity",
        "source_asset_type": "identity rule set",
        "purpose": "Capture email, mobile, external IDs, match rules, known bad merges, and manual review workarounds.",
    },
    {
        "inventory_key": "june_consent_evidence",
        "name": "JUNE consent, unsubscribe, and suppression evidence",
        "area": "consent",
        "source_asset_type": "consent configuration",
        "purpose": "Capture opt-in provenance, purposes, text versions, DOI proof, withdrawals, manual corrections, and suppression lists.",
    },
    {
        "inventory_key": "june_campaign_assets",
        "name": "JUNE campaigns, templates, segments, and experiments",
        "area": "marketing",
        "source_asset_type": "campaign inventory",
        "purpose": "Capture active campaigns, templates, segments, A/B tests, deliverability metrics, and UTM conventions.",
    },
    {
        "inventory_key": "june_automation_flows",
        "name": "JUNE automations, schedules, and webhooks",
        "area": "automation",
        "source_asset_type": "automation inventory",
        "purpose": "Capture triggers, conditions, waits, actions, cron jobs, webhooks, owners, failures, and workarounds.",
    },
    {
        "inventory_key": "june_forms_landingpages",
        "name": "JUNE forms and landing pages",
        "area": "forms",
        "source_asset_type": "form inventory",
        "purpose": "Capture URLs, embeds, field logic, multi-step and conditional behavior, prefill, hidden fields, languages, conversions, and consent text.",
    },
    {
        "inventory_key": "june_whatsapp",
        "name": "JUNE WhatsApp account, templates, and flows",
        "area": "whatsapp",
        "source_asset_type": "WhatsApp inventory",
        "purpose": "Capture WABA, numbers, template state, flows, opt-ins, interactions, billing, and responsible owners.",
    },
    {
        "inventory_key": "june_delivery_operations",
        "name": "JUNE delivery, bounces, and replies",
        "area": "delivery",
        "source_asset_type": "delivery operations inventory",
        "purpose": "Capture sending domains, return paths, bounce categories, reply inboxes, suppression behavior, limits, and alerting.",
    },
    {
        "inventory_key": "june_reporting_attribution",
        "name": "JUNE reporting and revenue attribution",
        "area": "reporting",
        "source_asset_type": "reporting inventory",
        "purpose": "Capture campaign, conversion, attribution, revenue, and data-quality reports with their known boundaries.",
    },
    {
        "inventory_key": "june_recurring_issues",
        "name": "JUNE recurring issues and workarounds",
        "area": "incident",
        "source_asset_type": "issue inventory",
        "purpose": "Capture error description, impact, frequency, evidence, workaround, expected behavior, and priority.",
    },
)

class OpenBeatzMarketingInventoryDashboard(models.TransientModel):
    _name = "openbeatz.marketing.inventory.dashboard"
    _description = "OpenBeatz Marketing Migration Readiness"

    total_count = fields.Integer(compute="_compute_counts")
    active_count = fields.Integer(compute="_compute_counts")
    cutover_blocker_count = fields.Integer(compute="_compute_counts")
    critical_blocker_count = fields.Integer(compute="_compute_counts")
    decision_pending_count = fields.Integer(compute="_compute_counts")
    migration_ready_count = fields.Integer(compute="_compute_counts")
    migrated_count = fields.Integer(compute="_compute_counts")
    retired_count = fields.Integer(compute="_compute_counts")
    inventory_checkpoint_missing_count = fields.Integer(compute="_compute_counts")
    release_gate_missing_count = fields.Integer(compute="_compute_counts")
    release_gate_blocker_count = fields.Integer(compute="_compute_counts")
    source_contract_missing_count = fields.Integer(compute="_compute_counts")
    source_contract_blocker_count = fields.Integer(compute="_compute_counts")
    inventory_complete = fields.Boolean(compute="_compute_counts")
    release_gates_complete = fields.Boolean(compute="_compute_counts")
    source_contracts_complete = fields.Boolean(compute="_compute_counts")
    cutover_ready = fields.Boolean(compute="_compute_counts")

    @api.depends()
    def _compute_counts(self):
        # Retired assets remain part of the migration evidence.  The standard
        # active-record filter would otherwise hide them from readiness totals.
        Inventory = self.env["openbeatz.marketing.inventory.item"].with_context(active_test=False)
        Gate = self.env["openbeatz.marketing.readiness.gate"]
        SourceContract = self.env["openbeatz.marketing.source.contract"]
        june_domain = [("source_system", "=", "june")]
        inventory_keys = [checkpoint["inventory_key"] for checkpoint in JUNE_INVENTORY_CHECKPOINTS]
        release_gate_keys = [gate["gate_key"] for gate in JUNE_REPLACEMENT_RELEASE_GATES]
        source_contract_keys = [contract["contract_key"] for contract in SOURCE_CONTRACT_CHECKPOINTS]
        for dashboard in self:
            dashboard.total_count = Inventory.search_count(june_domain)
            dashboard.active_count = Inventory.search_count(june_domain + [("active", "=", True)])
            dashboard.cutover_blocker_count = Inventory.search_count(
                june_domain + [("cutover_blocker", "=", True)]
            )
            dashboard.critical_blocker_count = Inventory.search_count(
                june_domain + [("cutover_blocker", "=", True), ("business_critical", "=", True)]
            )
            dashboard.decision_pending_count = Inventory.search_count(
                june_domain + [("classification", "=", "pending")]
            )
            dashboard.migration_ready_count = Inventory.search_count(
                june_domain + [("status", "=", "migration_ready")]
            )
            dashboard.migrated_count = Inventory.search_count(june_domain + [("status", "=", "migrated")])
            dashboard.retired_count = Inventory.search_count(june_domain + [("status", "=", "retired")])
            seeded_inventory_count = Inventory.search_count(
                [("source_system", "=", "june"), ("inventory_key", "in", inventory_keys)]
            )
            dashboard.inventory_checkpoint_missing_count = len(inventory_keys) - seeded_inventory_count
            dashboard.inventory_complete = dashboard.inventory_checkpoint_missing_count == 0
            seeded_gate_count = Gate.search_count([("gate_key", "in", release_gate_keys)])
            dashboard.release_gate_missing_count = len(release_gate_keys) - seeded_gate_count
            stored_gate_blockers = Gate.search_count(
                [("gate_key", "in", release_gate_keys), ("cutover_blocker", "=", True)]
            )
            dashboard.release_gate_blocker_count = (
                dashboard.release_gate_missing_count + stored_gate_blockers
            )
            dashboard.release_gates_complete = dashboard.release_gate_blocker_count == 0
            seeded_contract_count = SourceContract.search_count(
                [("contract_key", "in", source_contract_keys)]
            )
            dashboard.source_contract_missing_count = len(source_contract_keys) - seeded_contract_count
            stored_contract_blockers = SourceContract.search_count(
                [("contract_key", "in", source_contract_keys), ("cutover_blocker", "=", True)]
            )
            dashboard.source_contract_blocker_count = (
                dashboard.source_contract_missing_count + stored_contract_blockers
            )
            dashboard.source_contracts_complete = dashboard.source_contract_blocker_count == 0
            dashboard.cutover_ready = bool(
                dashboard.inventory_complete
                and dashboard.cutover_blocker_count == 0
                and dashboard.source_contracts_complete
                and dashboard.release_gates_complete
            )

    @api.model
    def action_open_dashboard(self):
        dashboard = self.create({})
        return {
            "type": "ir.actions.act_window",
            "name": "JUNE Replacement Readiness",
            "res_model": self._name,
            "res_id": dashboard.id,
            "view_mode": "form",
            "target": "current",
        }

    def _open_inventory(self, domain, name):
        return {
            "type": "ir.actions.act_window",
            "name": name,
            "res_model": "openbeatz.marketing.inventory.item",
            "view_mode": "list,form",
            "domain": domain,
            "target": "current",
        }

    def action_open_cutover_blockers(self):
        return self._open_inventory(
            [("source_system", "=", "june"), ("cutover_blocker", "=", True)],
            "JUNE Cutover Blockers",
        )

    def action_open_critical_blockers(self):
        return self._open_inventory(
            [
                ("source_system", "=", "june"),
                ("cutover_blocker", "=", True),
                ("business_critical", "=", True),
            ],
            "Business-Critical Cutover Blockers",
        )

    def action_open_pending_decisions(self):
        return self._open_inventory(
            [("source_system", "=", "june"), ("classification", "=", "pending")],
            "JUNE Assets Awaiting a Decision",
        )

    def action_open_migration_ready(self):
        return self._open_inventory(
            [("source_system", "=", "june"), ("status", "=", "migration_ready")],
            "JUNE Assets Ready for Acceptance",
        )

    def action_open_release_gate_blockers(self):
        return {
            "type": "ir.actions.act_window",
            "name": "JUNE Replacement Release Gates",
            "res_model": "openbeatz.marketing.readiness.gate",
            "view_mode": "list,form",
            "domain": [("cutover_blocker", "=", True)],
            "target": "current",
        }

    def action_open_source_contract_blockers(self):
        return {
            "type": "ir.actions.act_window",
            "name": "Source Projection Contract Blockers",
            "res_model": "openbeatz.marketing.source.contract",
            "view_mode": "list,form",
            "domain": [("cutover_blocker", "=", True)],
            "target": "current",
        }

    def action_seed_june_inventory(self):
        Inventory = self.env["openbeatz.marketing.inventory.item"]
        keys = [checkpoint["inventory_key"] for checkpoint in JUNE_INVENTORY_CHECKPOINTS]
        existing = set(
            Inventory.search(
                [("source_system", "=", "june"), ("inventory_key", "in", keys)]
            ).mapped("inventory_key")
        )
        missing = [checkpoint for checkpoint in JUNE_INVENTORY_CHECKPOINTS if checkpoint["inventory_key"] not in existing]
        if missing:
            Inventory.create(
                [
                    {
                        "source_system": "june",
                        "classification": "pending",
                        **checkpoint,
                    }
                    for checkpoint in missing
                ]
            )
        return self._open_inventory(
            [("source_system", "=", "june"), ("inventory_key", "in", keys)],
            "JUNE Inventory Starter Checklist",
        )

    def action_seed_release_gates(self):
        Gate = self.env["openbeatz.marketing.readiness.gate"]
        keys = [gate["gate_key"] for gate in JUNE_REPLACEMENT_RELEASE_GATES]
        existing = set(Gate.search([("gate_key", "in", keys)]).mapped("gate_key"))
        missing = [gate for gate in JUNE_REPLACEMENT_RELEASE_GATES if gate["gate_key"] not in existing]
        if missing:
            Gate.with_context(openbeatz_controlled_seed=True).sudo().create(list(missing))
        return {
            "type": "ir.actions.act_window",
            "name": "JUNE Replacement Release Gates",
            "res_model": "openbeatz.marketing.readiness.gate",
            "view_mode": "list,form",
            "domain": [("gate_key", "in", keys)],
            "target": "current",
        }

    def action_seed_source_contracts(self):
        SourceContract = self.env["openbeatz.marketing.source.contract"]
        keys = [contract["contract_key"] for contract in SOURCE_CONTRACT_CHECKPOINTS]
        existing = set(SourceContract.search([("contract_key", "in", keys)]).mapped("contract_key"))
        missing = [
            contract for contract in SOURCE_CONTRACT_CHECKPOINTS if contract["contract_key"] not in existing
        ]
        if missing:
            SourceContract.with_context(openbeatz_controlled_seed=True).sudo().create(list(missing))
        return {
            "type": "ir.actions.act_window",
            "name": "Source Projection Contracts",
            "res_model": "openbeatz.marketing.source.contract",
            "view_mode": "list,form",
            "domain": [("contract_key", "in", keys)],
            "target": "current",
        }

from odoo import api, fields, models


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
    cutover_ready = fields.Boolean(compute="_compute_counts")

    @api.depends()
    def _compute_counts(self):
        Inventory = self.env["openbeatz.marketing.inventory.item"]
        for dashboard in self:
            dashboard.total_count = Inventory.search_count([])
            dashboard.active_count = Inventory.search_count([("active", "=", True)])
            dashboard.cutover_blocker_count = Inventory.search_count(
                [("cutover_blocker", "=", True)]
            )
            dashboard.critical_blocker_count = Inventory.search_count(
                [("cutover_blocker", "=", True), ("business_critical", "=", True)]
            )
            dashboard.decision_pending_count = Inventory.search_count(
                [("classification", "=", "pending")]
            )
            dashboard.migration_ready_count = Inventory.search_count(
                [("status", "=", "migration_ready")]
            )
            dashboard.migrated_count = Inventory.search_count([("status", "=", "migrated")])
            dashboard.retired_count = Inventory.search_count([("status", "=", "retired")])
            dashboard.cutover_ready = bool(
                dashboard.total_count and dashboard.cutover_blocker_count == 0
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
        return self._open_inventory([("cutover_blocker", "=", True)], "JUNE Cutover Blockers")

    def action_open_critical_blockers(self):
        return self._open_inventory(
            [("cutover_blocker", "=", True), ("business_critical", "=", True)],
            "Business-Critical Cutover Blockers",
        )

    def action_open_pending_decisions(self):
        return self._open_inventory(
            [("classification", "=", "pending")], "JUNE Assets Awaiting a Decision"
        )

    def action_open_migration_ready(self):
        return self._open_inventory(
            [("status", "=", "migration_ready")], "JUNE Assets Ready for Acceptance"
        )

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

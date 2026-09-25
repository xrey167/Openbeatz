from odoo import api, fields, models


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

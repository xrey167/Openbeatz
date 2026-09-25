from odoo import _, api, fields, models
from odoo.exceptions import ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzWorkspaceMigrationRun(models.Model):
    _name = "openbeatz.workspace.migration.run"
    _description = "OpenBeatz Workspace Migration Run"
    _order = "started_at desc, id desc"

    name = fields.Char(required=True, default=lambda self: _("Workspace migration"))
    source = fields.Selection(
        [("asana", "Asana"), ("dropbox", "Dropbox")], required=True, index=True
    )
    mode = fields.Selection(
        [
            ("inventory", "Inventory"),
            ("dry_run", "Dry Run"),
            ("baseline", "Baseline Import"),
            ("final_delta", "Final Delta"),
            ("reconcile", "Reconcile"),
        ],
        required=True,
        default="inventory",
        index=True,
    )
    state = fields.Selection(
        [
            ("draft", "Draft"),
            ("running", "Running"),
            ("review", "Needs Review"),
            ("reconciled", "Reconciled"),
            ("stopped", "Stopped"),
            ("failed", "Failed"),
        ],
        required=True,
        default="draft",
        index=True,
    )
    correlation_id = fields.Char(required=True, index=True)
    started_at = fields.Datetime(index=True)
    completed_at = fields.Datetime(index=True)
    source_scope = fields.Char(required=True, help="Source workspace, project, or folder selected for this run.")
    archive_reference = fields.Char(help="Read-only legacy archive URL or reference.")
    expected_count = fields.Integer(default=0)
    created_count = fields.Integer(default=0, readonly=True)
    updated_count = fields.Integer(default=0, readonly=True)
    skipped_count = fields.Integer(default=0, readonly=True)
    review_count = fields.Integer(compute="_compute_review_count", store=True)
    item_ids = fields.One2many("openbeatz.workspace.migration.item", "run_id")
    review_ids = fields.One2many("openbeatz.workspace.migration.review", "run_id")
    final_error = fields.Text(readonly=True)
    owner_id = fields.Many2one("res.users", required=True, default=lambda self: self.env.user)

    @api.depends("review_ids.state")
    def _compute_review_count(self):
        for run in self:
            run.review_count = sum(1 for review in run.review_ids if review.state != "resolved")

    @api.constrains("mode", "state", "source_scope")
    def _check_run_state(self):
        for run in self:
            if not run.source_scope or not run.source_scope.strip():
                raise ValidationError(_("A migration run needs a non-empty source scope."))
            if run.state == "reconciled" and run.review_count:
                raise ValidationError(_("Resolve every migration review item before reconciling a run."))
            if run.state == "reconciled" and run.mode not in {"baseline", "final_delta", "reconcile"}:
                raise ValidationError(_("Only import or reconciliation runs can be marked reconciled."))

    def action_start(self):
        self.filtered(lambda run: run.state == "draft").write(
            {"state": "running", "started_at": fields.Datetime.now(), "final_error": False}
        )

    def action_stop(self):
        self.filtered(lambda run: run.state in {"draft", "running", "review"}).write(
            {"state": "stopped", "completed_at": fields.Datetime.now()}
        )

    def action_mark_reconciled(self):
        for run in self:
            if run.review_count:
                raise ValidationError(_("Resolve open review items before reconciliation."))
            if run.state not in {"running", "review"}:
                raise ValidationError(_("Only active or review runs can be reconciled."))
        self.write({"state": "reconciled", "completed_at": fields.Datetime.now()})


class OpenBeatzWorkspaceMigrationItem(models.Model):
    _name = "openbeatz.workspace.migration.item"
    _description = "OpenBeatz Workspace Migration Item"
    _order = "run_id desc, entity_type, external_id"

    run_id = fields.Many2one("openbeatz.workspace.migration.run", required=True, ondelete="cascade", index=True)
    source = fields.Selection(related="run_id.source", store=True, index=True)
    entity_type = fields.Selection(
        [("project", "Project"), ("task", "Task"), ("folder", "Folder"), ("file", "File"), ("comment", "Comment")],
        required=True,
        index=True,
    )
    external_id = fields.Char(required=True, index=True)
    source_url = fields.Char(required=True)
    source_version = fields.Char(index=True)
    mapping_state = fields.Selection(
        [("planned", "Planned"), ("created", "Created"), ("updated", "Updated"), ("skipped", "Skipped"), ("review", "Needs Review"), ("failed", "Failed")],
        required=True,
        default="planned",
        index=True,
    )
    target_model = fields.Char(index=True)
    target_res_id = fields.Integer(index=True)
    mapping_note = fields.Text()
    error_message = fields.Text()
    migrated_at = fields.Datetime(index=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_workspace_migration_item_unique = named_constraint(
            "openbeatz_workspace_migration_item_unique",
            "UNIQUE(run_id, entity_type, external_id)",
            "Each source item may only appear once in a migration run.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_workspace_migration_item_unique",
                "unique(run_id, entity_type, external_id)",
                "Each source item may only appear once in a migration run.",
            )
        ]

    @api.constrains("mapping_state", "target_model", "target_res_id")
    def _check_target_mapping(self):
        for item in self:
            if item.mapping_state in {"created", "updated"} and (
                not item.target_model or item.target_res_id <= 0
            ):
                raise ValidationError(_("Imported items require an Odoo target model and record ID."))


class OpenBeatzWorkspaceMigrationReview(models.Model):
    _name = "openbeatz.workspace.migration.review"
    _description = "OpenBeatz Workspace Migration Review"
    _order = "create_date desc, id desc"

    run_id = fields.Many2one("openbeatz.workspace.migration.run", required=True, ondelete="cascade", index=True)
    item_id = fields.Many2one("openbeatz.workspace.migration.item", ondelete="cascade", index=True)
    category = fields.Selection(
        [
            ("unmatched_user", "Unmatched User"),
            ("unsupported_data", "Unsupported Data"),
            ("source_access", "Source Access"),
            ("invalid_data", "Invalid Data"),
            ("file_too_large", "File Too Large"),
            ("permission_conflict", "Permission Conflict"),
        ],
        required=True,
        index=True,
    )
    state = fields.Selection(
        [("open", "Open"), ("in_progress", "In Progress"), ("resolved", "Resolved")],
        required=True,
        default="open",
        index=True,
    )
    message = fields.Text(required=True)
    resolution_note = fields.Text()
    assigned_to = fields.Many2one("res.users")
    resolved_by = fields.Many2one("res.users", readonly=True)
    resolved_at = fields.Datetime(readonly=True)

    @api.constrains("item_id", "run_id")
    def _check_item_belongs_to_run(self):
        for review in self:
            if review.item_id and review.item_id.run_id != review.run_id:
                raise ValidationError(_("A review item must belong to the same migration run."))

    def action_mark_resolved(self):
        self.write({"state": "resolved", "resolved_by": self.env.user.id, "resolved_at": fields.Datetime.now()})

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzDedupeReview(models.Model):
    _name = "openbeatz.marketing.dedupe.review"
    _description = "OpenBeatz Marketing Dedupe Review"
    _order = "create_date desc, id desc"

    run_id = fields.Many2one("openbeatz.marketing.sync.run", required=True, ondelete="cascade", index=True)
    source = fields.Char(required=True, index=True)
    entity_type = fields.Char(required=True, index=True)
    external_id = fields.Char(required=True, index=True)
    resolution_source = fields.Char(
        help="External source identity to bind when resolving a dependent event."
    )
    resolution_entity_type = fields.Char()
    resolution_external_id = fields.Char()
    reason = fields.Selection(
        [("identity_conflict", "Identity Conflict"), ("unresolved_partner", "Unresolved Partner")],
        required=True,
    )
    candidate_partner_ids = fields.Many2many("res.partner", string="Candidate Profiles")
    resolved_partner_id = fields.Many2one("res.partner", string="Resolved Profile")
    state = fields.Selection(
        [("pending", "Pending"), ("resolved", "Resolved"), ("dismissed", "Dismissed")],
        required=True,
        default="pending",
        index=True,
    )
    resolved_by = fields.Many2one("res.users")
    resolved_at = fields.Datetime()

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_pending_review_unique = named_constraint(
            "openbeatz_pending_review_unique",
            "UNIQUE(run_id, reason)",
            "A run can only have one review per reason.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_pending_review_unique",
                "unique(run_id, reason)",
                "A run can only have one review per reason.",
            )
        ]

    @api.model
    def find_pending(self, source, entity_type, external_id, reason):
        return self.search(
            [
                ("source", "=", source),
                ("entity_type", "=", entity_type),
                ("external_id", "=", external_id),
                ("reason", "=", reason),
                ("state", "=", "pending"),
            ],
            limit=1,
        )

    def action_resolve_with_partner(self, partner_id):
        self.ensure_one()
        if not self.env.is_superuser() and not self.env.user.has_group(
            "openbeatz_marketing_core.group_openbeatz_marketing_data_steward"
        ):
            raise AccessError(_("Only a marketing data steward may resolve identity reviews."))
        if self.state != "pending":
            raise UserError(_("Only pending reviews can be resolved."))
        partner = self.env["res.partner"].browse(partner_id).exists()
        if not partner:
            raise UserError(_("Choose an existing contact or organisation."))
        if self.resolution_external_id or self.reason == "identity_conflict":
            self.env["openbeatz.marketing.external.identity"].bind(
                self.resolution_source or self.source,
                self.resolution_entity_type or self.entity_type,
                self.resolution_external_id or self.external_id,
                "res.partner",
                partner.id,
            )
        self.write(
            {
                "state": "resolved",
                "resolved_partner_id": partner.id,
                "resolved_by": self.env.user.id,
                "resolved_at": fields.Datetime.now(),
            }
        )
        if self.reason == "unresolved_partner":
            # The original event is intentionally not bound to a partner.  With
            # a source reference we bind that reference; without one, the
            # resolved review itself carries the steward decision.  Either way
            # the source event must be replayed for its projection to commit.
            replay = self.env["openbeatz.marketing.replay.request"]._request_for_review(self)
            self.run_id.sudo().write(
                {
                    "mapping_result": "partner reference resolved; replay request %s created" % replay.id,
                    "final_error": False,
                }
            )
        else:
            self.run_id.sudo().write(
                {"state": "processed", "target_model": "res.partner", "target_res_id": partner.id}
            )


class OpenBeatzMergeAudit(models.Model):
    _name = "openbeatz.marketing.merge.audit"
    _description = "OpenBeatz Marketing Merge Audit"
    _order = "merged_at desc, id desc"

    source_partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict")
    target_partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict")
    merged_at = fields.Datetime(required=True, default=fields.Datetime.now)
    merged_by = fields.Many2one("res.users", required=True, default=lambda self: self.env.user)
    rationale = fields.Text(required=True)

    def write(self, vals):
        raise UserError(_("Merge audit entries are immutable."))

    def unlink(self):
        raise UserError(_("Merge audit entries must not be deleted."))

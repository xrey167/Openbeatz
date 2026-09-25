from odoo import _, api, fields, models
from odoo.exceptions import ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzExternalIdentity(models.Model):
    _name = "openbeatz.marketing.external.identity"
    _description = "OpenBeatz External Identity"
    _order = "source, entity_type, external_id"

    source = fields.Char(required=True, index=True)
    entity_type = fields.Char(required=True, index=True)
    external_id = fields.Char(required=True, index=True)
    target_model = fields.Char(required=True, index=True)
    target_res_id = fields.Integer(required=True, index=True)
    version_or_hash = fields.Char(index=True)
    source_updated_at = fields.Datetime(index=True)
    first_seen_at = fields.Datetime(required=True, default=fields.Datetime.now, readonly=True)
    last_seen_at = fields.Datetime(required=True, default=fields.Datetime.now, readonly=True)
    active = fields.Boolean(default=True, required=True, index=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_external_identity_unique = named_constraint(
            "openbeatz_external_identity_unique",
            "UNIQUE(source, entity_type, external_id)",
            "An external identity may only be bound once.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_external_identity_unique",
                "unique(source, entity_type, external_id)",
                "An external identity may only be bound once.",
            ),
        ]

    @api.constrains("target_model", "target_res_id", "active")
    def _check_active_target(self):
        for identity in self:
            if identity.active and (not identity.target_model or identity.target_res_id <= 0):
                raise ValidationError(_("An active external identity requires a valid Odoo target."))

    def write(self, vals):
        immutable = {"source", "entity_type", "external_id", "target_model", "target_res_id"}
        for identity in self:
            if identity.active and immutable.intersection(vals):
                raise ValidationError(
                    _("Active external identities cannot be rebound. Deactivate and audit a merge instead.")
                )
        return super().write(vals)

    @api.model
    def resolve(self, source, entity_type, external_id):
        return self.search(
            [
                ("source", "=", str(source).strip()),
                ("entity_type", "=", str(entity_type).strip()),
                ("external_id", "=", str(external_id).strip()),
                ("active", "=", True),
            ],
            limit=1,
        )

    @api.model
    def bind(
        self,
        source,
        entity_type,
        external_id,
        target_model,
        target_res_id,
        version_or_hash=False,
        source_updated_at=False,
    ):
        """Bind once; duplicate deliveries only update observed metadata."""
        identity = self.resolve(source, entity_type, external_id)
        if identity:
            if identity.target_model != target_model or identity.target_res_id != target_res_id:
                raise ValidationError(
                    _("The external identity is already bound to a different Odoo record.")
                )
            identity.write(
                {
                    "last_seen_at": fields.Datetime.now(),
                    "version_or_hash": version_or_hash or identity.version_or_hash,
                    "source_updated_at": source_updated_at or identity.source_updated_at,
                }
            )
            return identity
        return self.create(
            {
                "source": str(source).strip(),
                "entity_type": str(entity_type).strip(),
                "external_id": str(external_id).strip(),
                "target_model": target_model,
                "target_res_id": target_res_id,
                "version_or_hash": version_or_hash or False,
                "source_updated_at": source_updated_at or False,
            }
        )

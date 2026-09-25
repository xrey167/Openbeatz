"""Cross-version SQL constraint declarations for OpenBeatz Odoo add-ons."""

from odoo import models


HAS_MODEL_CONSTRAINTS = hasattr(models, "Constraint")


if HAS_MODEL_CONSTRAINTS:

    class LegacyNamedConstraint(models.Constraint):
        """Use Odoo 19 table objects without changing a deployed SQL name.

        Odoo 19 derives a constraint name from its model table and Python
        attribute.  OpenBeatz already has stable names in existing databases,
        so keeping that name prevents an upgrade from adding a duplicate
        constraint or requiring a non-atomic rename.
        """

        def __init__(self, legacy_name, definition, message=""):
            super().__init__(definition, message)
            self._legacy_name = legacy_name

        def full_name(self, model):
            return self._legacy_name


    def named_constraint(legacy_name, definition, message=""):
        return LegacyNamedConstraint(legacy_name, definition, message)


else:

    def named_constraint(legacy_name, definition, message=""):
        raise RuntimeError("models.Constraint is unavailable on this Odoo version.")

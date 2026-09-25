"""Small Odoo-version compatibility helpers used only by add-on tests."""


def user_group_field(env):
    """Return the supported ``res.users`` group relation field name.

    Odoo 19 renamed the relation from ``groups_id`` to ``group_ids``.  Keep
    the tests runnable against the Odoo 15--18 versions supported by these
    add-ons without asking production code to carry a test-only compatibility
    concern.
    """

    return "group_ids" if "group_ids" in env["res.users"]._fields else "groups_id"

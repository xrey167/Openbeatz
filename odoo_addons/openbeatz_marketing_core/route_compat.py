"""Small compatibility helpers for Odoo controller API changes."""


def json_controller_route_type(odoo_major):
    """Return the JSON route name for addon versions verified by this module.

    Odoo 18 still names JSON controller routes ``json``. Odoo 19 renamed the
    same route type to ``jsonrpc``. This helper maps the route name only; it
    does not declare the addon manifest or the full endpoint compatible with
    either release. Other releases must be verified before being enabled.
    """
    if isinstance(odoo_major, bool) or not isinstance(odoo_major, int):
        raise RuntimeError("Odoo controller route mapping requires a supported major version")

    if odoo_major == 18:
        return "json"
    if odoo_major == 19:
        return "jsonrpc"

    raise RuntimeError(
        "JSON controller route names are only mapped for Odoo 18 and 19; "
        f"detected Odoo {odoo_major}"
    )

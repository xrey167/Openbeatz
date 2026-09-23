# Odoo workflows

Odoo-specific integration and mapping services. This package is deliberately separate from `@openbeatz/odoo-client`, which only owns JSON-RPC communication.

## API

`OdooStandardAdapter` is a convenience workflow for standard Odoo modules. It resolves external identities and translates integration inputs into Odoo model writes. Use it from a source-to-Odoo workflow; do not import it from the Odoo client endpoint API.

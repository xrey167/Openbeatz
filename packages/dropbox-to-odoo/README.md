# Dropbox to Odoo workspace migration

`@openbeatz/dropbox-to-odoo` copies only the selected active folder scope to an
explicit Odoo target port. Its Dropbox transport allows folder listing and file
download endpoints only; it cannot change or delete source content.

Use inventory and dry-run modes before baseline and final-delta imports. Keep
inactive folders and file-history requirements in a read-only Dropbox archive,
referenced from the matching Odoo migration run. A run must be reconciled only
after every access, data, and permission review record is resolved.

# OpenBeatz Workspace

This addon provides the operational control plane for a staged Asana and
Dropbox replacement: migration runs, item-level audit records, and human
review queues. It depends on Odoo Project and Documents, which remain the
authoritative daily task and file surfaces after a team cutover.

Install it with `openbeatz_marketing_core`. Grant migration operators the
**Workspace Integrator** role and operational owners the **Workspace Manager**
role. Do not grant legacy sharing permissions automatically; resolve external
collaboration and user-mapping exceptions in Migration Review before marking a
run reconciled.

# OpenBeatz Marketing Workspace

This addon is the first marketer-facing layer on top of the canonical
OpenBeatz data model. It does not create a second contact master: all customer
data remains on `res.partner`, while the workspace only presents existing
consent, engagement, delivery, attribution and identity evidence together.

Marketing Managers and Marketing Operations can open **OpenBeatz / Marketing /
Marketing Workbench** to see approval, data-quality and delivery queues. A
restricted **Marketing 360** tab is added to the contact form for marketing
roles. It is intentionally read-only; consent changes, identity resolution,
approval and dispatch remain controlled service actions in their owning
addons.

Install after the four base marketing addons:

1. `openbeatz_marketing_core`
2. `openbeatz_event_marketing`
3. `openbeatz_marketing_campaigns`
4. `openbeatz_marketing_forms`
5. `openbeatz_marketing_workspace`

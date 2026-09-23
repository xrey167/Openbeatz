# OpenBeatz Marketing Forms

This P1 addon exposes an Odoo Website form at `/openbeatz/forms/<form-id>`. Each configured form controls its consent purpose, legal basis, notice text and text version. A successful submission creates or safely reuses one `res.partner`, records UTM values and appends a granted or denied Consent Ledger entry.

The form uses Odoo's CSRF validation and a honeypot. Conditional, multi-step and embedded forms are P2 work and intentionally not emulated here.

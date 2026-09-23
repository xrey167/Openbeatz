"""Preserve available form evidence and fail closed for unverifiable consent."""

import hashlib
import json

from odoo import SUPERUSER_ID, api, fields


def _legacy_version(value, body_html):
    digest = hashlib.sha256((body_html or "").encode("utf-8")).hexdigest()[:12]
    return "legacy-%s-%s" % ((value or "unspecified").strip() or "unspecified", digest)


def migrate(cr, version):
    env = api.Environment(cr, SUPERUSER_ID, {})
    form_model = env["openbeatz.marketing.form.configuration"]
    text_model = env["openbeatz.marketing.consent.text.version"]
    submission_model = env["openbeatz.marketing.form.submission"]
    review_model = env["openbeatz.marketing.form.migration.review"]
    audit_model = env["openbeatz.marketing.form.migration.audit"]
    ledger_model = env["openbeatz.marketing.consent.ledger"]

    cr.execute(
        """
        SELECT id, purpose, legal_basis, text_version, privacy_notice
          FROM openbeatz_marketing_form_configuration
         WHERE consent_text_id IS NULL
        """
    )
    migrated_forms = 0
    disabled_forms = 0
    migrated_submissions = 0
    for form_id, purpose, legal_basis, text_version, privacy_notice in cr.fetchall():
        body_html = privacy_notice or ""
        if not purpose or not legal_basis or not text_version or not body_html:
            form_model.browse(form_id).write({"active": False})
            review_model.create(
                {
                    "form_id": form_id,
                    "reason": "legacy_consent_text_incomplete",
                    "details": "The legacy form has no complete purpose, legal basis, version, or text.",
                }
            )
            disabled_forms += 1
            continue
        version_value = _legacy_version(text_version, body_html)
        text = text_model.search([("purpose", "=", purpose), ("version", "=", version_value)], limit=1)
        if not text:
            text = text_model.create(
                {
                    "name": "Legacy %s" % text_version,
                    "purpose": purpose,
                    "legal_basis": legal_basis,
                    "version": version_value,
                    "body_html": body_html,
                    "active": True,
                }
            )
        form = form_model.browse(form_id)
        form.write({"consent_text_id": text.id})
        submissions = submission_model.search([( "form_id", "=", form_id), ("consent_text_id", "=", False)])
        if submissions:
            submissions.write(
                {
                    "consent_text_id": text.id,
                    "consent_text_snapshot": text.body_html,
                    "consent_text_sha256": text.body_sha256,
                    "evidence_status": "legacy_unverified",
                }
            )
            migrated_submissions += len(submissions)
        migrated_forms += 1

    blocked_ledgers = 0
    legacy_ledgers = ledger_model.search(
        [("source", "=", "website_form"), ("text_snapshot", "=", False)]
    )
    for ledger in legacy_ledgers:
        current = ledger_model.search(
            [
                ("partner_id", "=", ledger.partner_id.id),
                ("channel", "=", ledger.channel),
                ("purpose", "=", ledger.purpose),
            ],
            limit=1,
        )
        if current != ledger or ledger.status != "granted":
            continue
        ledger_model.create(
            {
                "partner_id": ledger.partner_id.id,
                "channel": ledger.channel,
                "purpose": ledger.purpose,
                "status": "unknown",
                "source": "migration_legacy",
                "legal_basis": ledger.legal_basis,
                "text_version": ledger.text_version,
                "occurred_at": fields.Datetime.now(),
                "proof_reference": "migration:legacy-unverified:%s" % ledger.id,
                "processing_source": "openbeatz_marketing_forms_migration",
                "evidence_status": "legacy_unverified",
                "note": "Legacy website form consent had no immutable text evidence.",
            }
        )
        blocked_ledgers += 1

    audit_model.create(
        {
            "migration_key": "19.0.1.2.0",
            "details": json.dumps(
                {
                    "migrated_forms": migrated_forms,
                    "disabled_forms": disabled_forms,
                    "migrated_submissions": migrated_submissions,
                    "blocked_legacy_consents": blocked_ledgers,
                },
                sort_keys=True,
            ),
        }
    )

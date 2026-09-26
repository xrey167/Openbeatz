import hashlib
import json
import uuid
from datetime import timedelta

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


class OpenBeatzMarketingCampaign(models.Model):
    _name = "openbeatz.marketing.campaign"
    _description = "OpenBeatz Marketing Campaign"
    _order = "create_date desc, id desc"

    name = fields.Char(required=True)
    code = fields.Char(required=True, index=True)
    segment_id = fields.Many2one("openbeatz.marketing.segment", required=True, ondelete="restrict")
    mailing_id = fields.Many2one("mailing.mailing", ondelete="set null")
    delivery_mode = fields.Selection(
        [("broadcast", "Broadcast"), ("event_triggered", "Event Triggered")],
        required=True,
        default="broadcast",
    )
    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True, default="email"
    )
    purpose = fields.Char(required=True, default="newsletter")
    utm_source = fields.Char(required=True, default="openbeatz")
    utm_medium = fields.Char(required=True, default="email")
    utm_campaign = fields.Char(required=True)
    revision = fields.Integer(required=True, default=1, readonly=True, index=True)
    approved_revision = fields.Integer(readonly=True, index=True)
    approval_ids = fields.One2many("openbeatz.marketing.campaign.approval", "campaign_id")
    state = fields.Selection(
        [
            ("draft", "Draft"),
            ("pending_approval", "Pending Approval"),
            ("approved", "Approved"),
            ("archived", "Archived"),
        ],
        required=True,
        default="draft",
        index=True,
    )
    recipient_ids = fields.One2many("openbeatz.marketing.campaign.recipient", "campaign_id")
    eligible_count = fields.Integer(compute="_compute_reporting")
    conversion_count = fields.Integer(compute="_compute_reporting")
    attributed_revenue = fields.Float(compute="_compute_reporting")
    queued_trigger_count = fields.Integer(compute="_compute_reporting")

    _material_fields = {
        "segment_id", "mailing_id", "delivery_mode", "channel", "purpose",
        "utm_source", "utm_medium", "utm_campaign",
    }
    _protected_fields = {"state", "revision", "approved_revision"}

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_campaign_code_unique = named_constraint(
            "openbeatz_campaign_code_unique", "UNIQUE(code)", "The campaign code must be unique."
        )
        _openbeatz_campaign_utm_unique = named_constraint(
            "openbeatz_campaign_utm_unique",
            "UNIQUE(utm_source, utm_medium, utm_campaign)",
            "This UTM campaign is already assigned.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_campaign_code_unique", "unique(code)", "The campaign code must be unique."),
            (
                "openbeatz_campaign_utm_unique",
                "unique(utm_source, utm_medium, utm_campaign)",
                "This UTM campaign is already assigned.",
            ),
        ]

    @api.constrains("code", "utm_source", "utm_medium", "utm_campaign")
    def _check_tracking_values(self):
        for campaign in self:
            values = (campaign.code, campaign.utm_source, campaign.utm_medium, campaign.utm_campaign)
            if any(not value or value != value.strip() or " " in value for value in values):
                raise ValidationError(_("Campaign and UTM values must be non-empty tokens without spaces."))

    def _compute_reporting(self):
        attribution_model = self.env["openbeatz.marketing.campaign.attribution"]
        for campaign in self:
            campaign.eligible_count = self.env["openbeatz.marketing.campaign.recipient"].sudo().search_count(
                [
                    ("campaign_id", "=", campaign.id),
                    ("revision", "=", campaign.revision),
                    ("snapshot_status", "=", "eligible"),
                ]
            )
            attributions = attribution_model.search([( "campaign_id", "=", campaign.id)])
            campaign.conversion_count = len(attributions)
            campaign.attributed_revenue = sum(attributions.mapped("revenue_amount"))
            campaign.queued_trigger_count = self.env["openbeatz.marketing.event.trigger"].search_count(
                [("campaign_id", "=", campaign.id), ("campaign_revision", "=", campaign.revision), ("state", "=", "queued")]
            )

    def _configuration_hash(self):
        self.ensure_one()
        values = {field: self[field].id if self._fields[field].type == "many2one" else self[field]
                  for field in sorted(self._material_fields)}
        values.update({"revision": self.revision, "mailing_fingerprint": self._mailing_fingerprint()})
        return hashlib.sha256(json.dumps(values, sort_keys=True, default=str).encode()).hexdigest()

    def _mailing_fingerprint(self):
        self.ensure_one()
        return self.mailing_id._openbeatz_content_fingerprint() if self.mailing_id else False

    def _assert_approval_fingerprint(self):
        """Fail closed when approved content no longer matches its evidence."""
        self.ensure_one()
        if self.state != "approved" or self.approved_revision != self.revision:
            raise UserError(_("This campaign revision is not approved."))
        approval = self.env["openbeatz.marketing.campaign.approval"].sudo().search(
            [("campaign_id", "=", self.id), ("revision", "=", self.approved_revision)], limit=1
        )
        if not approval:
            raise UserError(_("This campaign has no approval evidence for its current revision."))
        if approval.evidence_status != "verified":
            raise UserError(_("This campaign has legacy approval evidence and must be approved again."))
        if approval.mailing_fingerprint != self._mailing_fingerprint():
            raise UserError(_("The approved mailing content has changed since approval."))
        return approval

    def _delivery_policy(self):
        self.ensure_one()
        # A delivery policy is enforcement configuration, not caller-owned
        # business data. Controlled operations may evaluate it even when their
        # group cannot browse policy records directly.
        return self.env["openbeatz.marketing.delivery.policy"].sudo().get_policy(
            self.channel, self.purpose
        )

    def _assert_delivery_policy(self, expected_mode=None):
        self.ensure_one()
        policy = self._delivery_policy()
        if not policy or not policy.active or policy.mode == "disabled":
            raise UserError(_("Delivery is disabled for this channel and purpose."))
        if expected_mode and policy.mode != expected_mode:
            raise UserError(_("This campaign's delivery policy does not permit this delivery path."))
        return policy

    def _assert_campaign_delivery_path(self):
        self.ensure_one()
        policy = self._assert_delivery_policy()
        if self.delivery_mode == "event_triggered" and policy.mode != "external_outbox":
            raise UserError(_("Event-triggered campaigns require an external-outbox policy."))
        if self.delivery_mode == "broadcast" and policy.mode == "odoo_mailing" and not self.mailing_id:
            raise UserError(_("An Odoo-mailing broadcast requires a linked mailing."))
        return policy

    @api.model_create_multi
    def create(self, vals_list):
        if any(self._protected_fields.intersection(values) for values in vals_list):
            raise AccessError(_("Campaign approval state and revisions are set only by OpenBeatz actions."))
        return super().create(vals_list)

    def write(self, vals):
        if self._protected_fields.intersection(vals):
            raise AccessError(_("Campaign approval state and revisions may only change through OpenBeatz actions."))
        if not self._material_fields.intersection(vals):
            return super().write(vals)
        result = True
        for campaign in self:
            local_vals = dict(vals)
            if campaign.state in {"pending_approval", "approved"}:
                previous_revision = campaign.revision
                result = super(OpenBeatzMarketingCampaign, campaign).write(local_vals) and result
                campaign._write_transition(
                    {"state": "draft", "revision": previous_revision + 1, "approved_revision": False}
                )
                self.env["openbeatz.marketing.event.trigger"].sudo().search(
                    [
                        ("campaign_id", "=", campaign.id),
                        ("campaign_revision", "=", previous_revision),
                        ("state", "=", "queued"),
                    ]
                ).write({"state": "invalidated", "state_reason": "campaign_revision_changed"})
                self.env["openbeatz.marketing.campaign.outbox"].sudo().search(
                    [
                        ("campaign_id", "=", campaign.id),
                        ("campaign_revision", "=", previous_revision),
                        ("state", "=", "queued"),
                    ]
                ).write({"state": "invalidated", "state_reason": "campaign_revision_changed"})
            else:
                result = super(OpenBeatzMarketingCampaign, campaign).write(local_vals) and result
        return result

    def _write_transition(self, vals):
        """Private state transition seam; RPC callers cannot invoke private methods."""
        return super(OpenBeatzMarketingCampaign, self).write(vals)

    def action_prepare_audience(self):
        for campaign in self:
            if campaign.state not in {"draft", "pending_approval"}:
                raise UserError(_("Only draft campaigns can refresh their audience."))
            policy = campaign._delivery_policy()
            campaign.recipient_ids.filtered(lambda recipient: recipient.revision == campaign.revision).sudo().unlink()
            recipients = []
            for partner in campaign.segment_id.resolve_partners():
                allowed = bool(policy and policy.active and policy.mode != "disabled") and self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                    partner.id, campaign.channel, campaign.purpose
                )
                recipients.append(
                    {
                        "campaign_id": campaign.id,
                        "revision": campaign.revision,
                        "partner_id": partner.id,
                        "status": "eligible" if allowed else "blocked",
                        "status_reason": False if allowed else "consent_or_suppression",
                        "snapshot_status": "eligible" if allowed else "blocked",
                        "snapshot_reason": False if allowed else "consent_or_suppression",
                        "snapshot_at": fields.Datetime.now(),
                        "current_delivery_status": "sendable" if allowed else "blocked",
                        "current_delivery_reason": False if allowed else "consent_or_suppression",
                        "last_checked_at": fields.Datetime.now(),
                    }
                )
            if recipients:
                self.env["openbeatz.marketing.campaign.recipient"].sudo().create(recipients)

    def action_request_approval(self):
        for campaign in self:
            if campaign.state != "draft":
                raise UserError(_("Only draft campaigns can request approval."))
            if not campaign.recipient_ids.filtered(lambda recipient: recipient.revision == campaign.revision):
                raise UserError(_("Prepare the campaign audience before requesting approval."))
            campaign._assert_campaign_delivery_path()
            campaign._write_transition({"state": "pending_approval"})

    def action_approve(self):
        if not (
            self.env.is_superuser()
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_manager")
        ):
            raise AccessError(_("Only a marketing manager may approve campaigns."))
        for campaign in self:
            if campaign.state != "pending_approval":
                raise UserError(_("Only campaigns awaiting approval can be approved."))
            campaign._assert_campaign_delivery_path()
            campaign._write_transition({"state": "approved", "approved_revision": campaign.revision})
            # Approval evidence is created only by this controlled service
            # action.  Marketing managers deliberately have no direct create
            # permission on the immutable evidence model, so elevate only this
            # write after the manager check above.  Keep the actual approver in
            # the evidence rather than attributing it to the service user.
            self.env["openbeatz.marketing.campaign.approval"].sudo().create(
                {
                    "campaign_id": campaign.id,
                    "revision": campaign.revision,
                    "configuration_hash": campaign._configuration_hash(),
                    "mailing_fingerprint": campaign._mailing_fingerprint(),
                    "approved_by": self.env.user.id,
                    "audience_count": self.env["openbeatz.marketing.campaign.recipient"].search_count(
                        [("campaign_id", "=", campaign.id), ("revision", "=", campaign.revision)]
                    ),
                }
            )
            if campaign._delivery_policy().mode == "external_outbox" and campaign.delivery_mode == "broadcast":
                campaign._enqueue_external_audience()

    def _enqueue_external_audience(self):
        for campaign in self:
            campaign._assert_delivery_policy("external_outbox")
            rows = campaign.recipient_ids.filtered(
                lambda recipient: recipient.revision == campaign.revision
                and recipient.snapshot_status == "eligible"
            )
            for recipient in rows:
                self.env["openbeatz.marketing.campaign.outbox"].create_or_get(
                    campaign, recipient.partner_id, "broadcast"
                )


class OpenBeatzMarketingCampaignRecipient(models.Model):
    _name = "openbeatz.marketing.campaign.recipient"
    _description = "OpenBeatz Campaign Audience Snapshot"
    _order = "campaign_id, partner_id"

    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    partner_id = fields.Many2one("res.partner", required=True, ondelete="cascade", index=True)
    status = fields.Selection(
        [("eligible", "Eligible"), ("blocked", "Blocked"), ("sent", "Sent"), ("failed", "Failed")],
        required=True,
        index=True,
    )
    status_reason = fields.Char()
    prepared_at = fields.Datetime(required=True, default=fields.Datetime.now)
    revision = fields.Integer(required=True, default=1, index=True)
    snapshot_status = fields.Selection(
        [("eligible", "Eligible"), ("blocked", "Blocked"), ("unknown", "Unknown")],
        default="unknown",
        readonly=True,
        index=True,
    )
    snapshot_reason = fields.Char(readonly=True)
    snapshot_at = fields.Datetime(readonly=True, index=True)
    current_delivery_status = fields.Selection(
        [("sendable", "Sendable"), ("blocked", "Blocked"), ("unknown", "Unknown")],
        default="unknown",
        readonly=True,
        index=True,
    )
    current_delivery_reason = fields.Char(readonly=True)
    last_checked_at = fields.Datetime(readonly=True, index=True)
    last_eligibility_event_id = fields.Many2one(
        "openbeatz.marketing.campaign.recipient.eligibility",
        readonly=True,
        ondelete="set null",
    )

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_campaign_recipient_unique = named_constraint(
            "openbeatz_campaign_recipient_unique",
            "UNIQUE(campaign_id, revision, partner_id)",
            "A partner may only occur once in a campaign audience revision.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_campaign_recipient_unique",
                "unique(campaign_id, revision, partner_id)",
                "A partner may only occur once in a campaign audience revision.",
            )
        ]

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.is_superuser():
            raise AccessError(_("Audience snapshots can only be created by the campaign service."))
        return super().create(vals_list)

    def write(self, vals):
        if not self.env.is_superuser():
            raise AccessError(_("Audience snapshots are managed by the campaign service."))
        return super().write(vals)

    def unlink(self):
        if not self.env.is_superuser():
            raise AccessError(_("Audience snapshots are managed by the campaign service."))
        return super().unlink()

    def _record_delivery_eligibility(self, campaign, sendable, reason=False):
        """Record a final check without ever changing the frozen audience."""
        self.ensure_one()
        event = self.env["openbeatz.marketing.campaign.recipient.eligibility"].sudo().create(
            {
                "recipient_id": self.id,
                "campaign_id": campaign.id,
                "campaign_revision": campaign.revision,
                "status": "sendable" if sendable else "blocked",
                "reason": reason or False,
            }
        )
        self.sudo().write(
            {
                "current_delivery_status": event.status,
                "current_delivery_reason": event.reason,
                "last_checked_at": event.checked_at,
                "last_eligibility_event_id": event.id,
            }
        )
        return event

    def init(self):
        """Backfill legacy rows while retaining their original snapshot meaning."""
        self.env.cr.execute(
            """
            UPDATE openbeatz_marketing_campaign_recipient
               SET snapshot_status = CASE
                                        WHEN status IN ('eligible', 'sent', 'failed') THEN 'eligible'
                                        ELSE 'blocked'
                                     END,
                   snapshot_reason = status_reason,
                   snapshot_at = COALESCE(snapshot_at, prepared_at),
                   current_delivery_status = CASE WHEN status = 'eligible' THEN 'sendable' ELSE 'blocked' END,
                   current_delivery_reason = status_reason,
                   last_checked_at = COALESCE(last_checked_at, prepared_at)
             WHERE snapshot_status IS NULL OR snapshot_status = 'unknown'
            """
        )


class OpenBeatzMarketingCampaignRecipientEligibility(models.Model):
    _name = "openbeatz.marketing.campaign.recipient.eligibility"
    _description = "OpenBeatz Campaign Recipient Eligibility Check"
    _order = "checked_at desc, id desc"

    recipient_id = fields.Many2one(
        "openbeatz.marketing.campaign.recipient", required=True, ondelete="cascade", index=True
    )
    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    campaign_revision = fields.Integer(required=True, default=1, index=True)
    status = fields.Selection(
        [("sendable", "Sendable"), ("blocked", "Blocked")], required=True, index=True
    )
    reason = fields.Char()
    checked_at = fields.Datetime(required=True, default=fields.Datetime.now, index=True)

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.is_superuser():
            raise AccessError(_("Eligibility checks can only be recorded by the delivery service."))
        return super().create(vals_list)

    def write(self, vals):
        raise UserError(_("Eligibility checks are append-only."))

    def unlink(self):
        raise UserError(_("Eligibility checks cannot be deleted."))


class OpenBeatzMarketingDeliveryPolicy(models.Model):
    _name = "openbeatz.marketing.delivery.policy"
    _description = "OpenBeatz Marketing Delivery Policy"
    _order = "channel, purpose"

    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True
    )
    purpose = fields.Char(required=True)
    mode = fields.Selection(
        [("odoo_mailing", "Odoo Mailing"), ("external_outbox", "External Outbox"), ("disabled", "Disabled")],
        required=True,
        default="disabled",
    )
    active = fields.Boolean(default=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_delivery_policy_unique = named_constraint(
            "openbeatz_delivery_policy_unique",
            "UNIQUE(channel, purpose)",
            "A channel and purpose policy already exists.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_delivery_policy_unique", "unique(channel, purpose)", "A channel and purpose policy already exists."),
        ]

    @api.model
    def get_policy(self, channel, purpose):
        return self.search(
            [("channel", "=", channel), ("purpose", "=", purpose), ("active", "=", True)], limit=1
        )


class OpenBeatzMarketingCampaignApproval(models.Model):
    _name = "openbeatz.marketing.campaign.approval"
    _description = "OpenBeatz Marketing Campaign Approval Evidence"
    _order = "approved_at desc, id desc"

    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    revision = fields.Integer(required=True, index=True)
    configuration_hash = fields.Char(required=True, index=True)
    mailing_fingerprint = fields.Char(index=True)
    evidence_status = fields.Selection(
        [("verified", "Verified"), ("legacy_unverified", "Legacy Unverified")],
        required=True,
        default="verified",
        readonly=True,
        index=True,
    )
    audience_count = fields.Integer(required=True)
    approved_by = fields.Many2one("res.users", required=True, ondelete="restrict")
    approved_at = fields.Datetime(required=True, default=fields.Datetime.now)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_campaign_approval_revision_unique = named_constraint(
            "openbeatz_campaign_approval_revision_unique",
            "UNIQUE(campaign_id, revision)",
            "A campaign revision can only be approved once.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_campaign_approval_revision_unique", "unique(campaign_id, revision)", "A campaign revision can only be approved once."),
        ]

    def write(self, vals):
        raise UserError(_("Campaign approval evidence is immutable."))

    def unlink(self):
        raise UserError(_("Campaign approval evidence cannot be deleted."))

    def init(self):
        """Fail closed for approvals created before mailing fingerprints existed."""
        self.env.cr.execute(
            """
            UPDATE openbeatz_marketing_campaign_approval approval
               SET evidence_status = 'legacy_unverified'
              FROM openbeatz_marketing_campaign campaign
             WHERE approval.campaign_id = campaign.id
               AND campaign.mailing_id IS NOT NULL
               AND (approval.mailing_fingerprint IS NULL OR approval.mailing_fingerprint = '')
            """
        )


class OpenBeatzMarketingCampaignOutbox(models.Model):
    _name = "openbeatz.marketing.campaign.outbox"
    _description = "OpenBeatz Marketing External Delivery Outbox"
    _order = "create_date, id"

    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict", index=True)
    campaign_revision = fields.Integer(required=True, default=1, index=True)
    delivery_kind = fields.Selection([("broadcast", "Broadcast"), ("event", "Event")], required=True)
    state = fields.Selection(
        [("queued", "Queued"), ("claimed", "Claimed"), ("blocked", "Blocked"), ("dispatched", "Dispatched"), ("failed", "Failed"), ("invalidated", "Invalidated")],
        required=True, default="queued", index=True,
    )
    state_reason = fields.Char()
    claim_id = fields.Char(index=True, readonly=True)
    claimed_by = fields.Char(readonly=True)
    claimed_by_user_id = fields.Many2one("res.users", readonly=True, ondelete="restrict", index=True)
    claimed_at = fields.Datetime(readonly=True)
    claim_expires_at = fields.Datetime(readonly=True, index=True)
    provider_reference = fields.Char(readonly=True, index=True)
    dispatch_error = fields.Text(readonly=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_campaign_outbox_unique = named_constraint(
            "openbeatz_campaign_outbox_unique",
            "UNIQUE(campaign_id, partner_id, campaign_revision, delivery_kind)",
            "This delivery is already queued.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_campaign_outbox_unique", "unique(campaign_id, partner_id, campaign_revision, delivery_kind)", "This delivery is already queued."),
        ]

    @api.model
    def create_or_get(self, campaign, partner, delivery_kind):
        self = self.sudo()
        existing = self.search([
            ("campaign_id", "=", campaign.id), ("partner_id", "=", partner.id),
            ("campaign_revision", "=", campaign.revision), ("delivery_kind", "=", delivery_kind),
        ], limit=1)
        if existing:
            return existing
        return self.create({
            "campaign_id": campaign.id, "partner_id": partner.id,
            "campaign_revision": campaign.revision, "delivery_kind": delivery_kind,
        })

    @api.model_create_multi
    def create(self, vals_list):
        if not self.env.is_superuser():
            raise AccessError(_("Outbox entries can only be created by OpenBeatz services."))
        return super().create(vals_list)

    def write(self, vals):
        if not self.env.is_superuser():
            raise AccessError(_("Outbox state can only change through the delivery service."))
        return super().write(vals)

    def unlink(self):
        if not self.env.is_superuser():
            raise AccessError(_("Outbox entries cannot be deleted directly."))
        return super().unlink()

    def _write_delivery_state(self, vals):
        return super(OpenBeatzMarketingCampaignOutbox, self).write(vals)

    def _release_expired_claim(self):
        """Return an expired lease to the queue without trusting its worker.

        A worker whose lease elapsed no longer has authority to report a
        delivery result.  Clearing the claim metadata makes that boundary
        explicit in the current outbox projection; ``state_reason`` keeps the
        operational reason visible until a new worker claims the entry.
        """
        self.ensure_one()
        return self._write_delivery_state(
            {
                "state": "queued",
                "state_reason": "claim_expired",
                "claim_id": False,
                "claimed_by": False,
                "claimed_by_user_id": False,
                "claimed_at": False,
                "claim_expires_at": False,
            }
        )

    @api.model
    def _cron_reclaim_expired_claims(self, limit=100):
        """Release only stale claims, atomically and in bounded batches.

        The scheduled action runs as the Odoo superuser.  Operations may use
        the guarded workbench action, which enters this same service with
        sudo; a plain outbox RPC call cannot turn an arbitrary claimed record
        back into a sendable delivery.
        """
        if not self.env.is_superuser():
            raise AccessError(_("Expired delivery claims are reclaimed by a controlled service only."))
        try:
            limit = int(limit)
        except (TypeError, ValueError) as error:
            raise ValidationError(_("The expired-claim batch limit must be an integer.")) from error
        if limit < 1 or limit > 1000:
            raise ValidationError(_("The expired-claim batch limit must be between 1 and 1000."))

        # Flush first so a claim made earlier in this transaction cannot evade
        # the stale-lease scan.  SKIP LOCKED lets a concurrent worker retain
        # its row lock while this bounded maintenance run continues.
        self.env.flush_all()
        now = fields.Datetime.now()
        self.env.cr.execute(
            """
            SELECT id
              FROM openbeatz_marketing_campaign_outbox
             WHERE state = 'claimed'
               AND claim_expires_at IS NOT NULL
               AND claim_expires_at <= %s
             ORDER BY claim_expires_at, id
             FOR UPDATE SKIP LOCKED
             LIMIT %s
            """,
            [now, limit],
        )
        item_ids = [row[0] for row in self.env.cr.fetchall()]
        reclaimed = self.sudo().browse(item_ids).exists()
        reclaimed.invalidate_recordset()
        for item in reclaimed:
            # The lock prevents a worker from changing this row underneath
            # us; retain the explicit guard as a defensive idempotence check.
            if item.state == "claimed" and item.claim_expires_at and item.claim_expires_at <= now:
                item._release_expired_claim()
        return len(reclaimed)

    def assert_dispatchable(self):
        """Final gate called by the external delivery worker before hand-off."""
        for item in self:
            campaign = item.campaign_id
            if item.state != "queued" or campaign.state != "approved":
                raise UserError(_("This delivery is not queued for an approved campaign."))
            if campaign.approved_revision != item.campaign_revision or campaign.revision != item.campaign_revision:
                raise UserError(_("This delivery belongs to an obsolete campaign revision."))
            campaign._assert_approval_fingerprint()
            campaign._assert_delivery_policy("external_outbox")
            self.env["openbeatz.marketing.consent.ledger"].sudo().assert_sendable(
                item.partner_id.id, campaign.channel, campaign.purpose
            )
        return True

    def action_mark_dispatched(self):
        raise AccessError(_("Use the claim/result delivery API instead of direct dispatch."))

    def action_retry_failed_delivery(self):
        if not (
            self.env.is_superuser()
            or self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_operations")
        ):
            raise AccessError(_("Only marketing operations may retry failed external deliveries."))
        for item in self:
            if item.state != "failed":
                raise UserError(_("Only provider-failed deliveries can be retried."))
            campaign = item.campaign_id
            if campaign.state != "approved" or campaign.revision != item.campaign_revision:
                raise UserError(_("This delivery belongs to an obsolete campaign revision."))
            campaign._assert_approval_fingerprint()
            campaign._assert_delivery_policy("external_outbox")
            self.env["openbeatz.marketing.consent.ledger"].sudo().assert_sendable(
                item.partner_id.id, campaign.channel, campaign.purpose
            )
            item.sudo()._write_delivery_state(
                {
                    "state": "queued",
                    "state_reason": "manual_retry",
                    "claim_id": False,
                    "claimed_by": False,
                    "claimed_by_user_id": False,
                    "claimed_at": False,
                    "claim_expires_at": False,
                    "dispatch_error": False,
                }
            )
        return True

    @api.model
    def claim_delivery(self, outbox_id, worker_id, lease_seconds=300):
        if not self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_integrator"):
            raise AccessError(_("Only the marketing integrator may claim deliveries."))
        worker_id = str(worker_id or "").strip()
        try:
            outbox_id = int(outbox_id)
            lease_seconds = int(lease_seconds)
        except (TypeError, ValueError) as error:
            raise ValidationError(_("The delivery ID and lease must be valid integers.")) from error
        if not worker_id or len(worker_id) > 128 or lease_seconds < 30 or lease_seconds > 900:
            raise ValidationError(_("A worker ID and a lease between 30 and 900 seconds are required."))
        self.env.cr.execute(
            "SELECT id FROM openbeatz_marketing_campaign_outbox WHERE id = %s FOR UPDATE",
            [outbox_id],
        )
        if not self.env.cr.fetchone():
            raise ValidationError(_("The requested delivery does not exist."))
        item = self.sudo().browse(outbox_id).exists()
        item.invalidate_recordset()
        now = fields.Datetime.now()
        if item.state == "claimed" and item.claim_expires_at and item.claim_expires_at <= now:
            item._release_expired_claim()
        if item.state != "queued":
            raise UserError(_("This delivery is not available for claim."))
        item.assert_dispatchable()
        claim_id = str(uuid.uuid4())
        expires_at = now + timedelta(seconds=lease_seconds)
        item._write_delivery_state(
            {
                "state": "claimed", "state_reason": False, "claim_id": claim_id,
                "claimed_by": worker_id, "claimed_by_user_id": self.env.user.id,
                "claimed_at": now, "claim_expires_at": expires_at,
            }
        )
        partner = item.partner_id
        mobile = partner.mobile if "mobile" in partner._fields else False
        return {
            "outboxId": item.id, "claimId": claim_id, "expiresAt": expires_at,
            "channel": item.campaign_id.channel, "purpose": item.campaign_id.purpose,
            "campaignCode": item.campaign_id.code,
            "recipient": {"partnerId": partner.id, "email": partner.email or False, "mobile": mobile or partner.phone or False},
        }

    @api.model
    def report_delivery_result(self, claim_id, worker_id, outcome, provider_reference=False, error=False):
        if not self.env.user.has_group("openbeatz_marketing_core.group_openbeatz_marketing_integrator"):
            raise AccessError(_("Only the marketing integrator may report deliveries."))
        worker_id = str(worker_id or "").strip()
        if not worker_id or len(worker_id) > 128:
            raise ValidationError(_("A valid worker ID is required to report a delivery result."))
        if outcome not in {"dispatched", "failed", "queued"}:
            raise ValidationError(_("Delivery outcome must be dispatched, failed, or queued."))
        # The preceding claim is an ORM write.  Odoo 19's TransactionCase does
        # not necessarily flush it before this explicit row lock, so flush the
        # state transition before querying it through SQL.
        self.env.flush_all()
        self.env.cr.execute(
            """
            SELECT id FROM openbeatz_marketing_campaign_outbox
             WHERE claim_id = %s
               AND state = 'claimed'
               AND claimed_by = %s
               AND claimed_by_user_id = %s
             FOR UPDATE
            """,
            [str(claim_id or ""), worker_id, self.env.user.id],
        )
        row = self.env.cr.fetchone()
        item = self.sudo().browse(row[0]).exists() if row else self.browse()
        item.invalidate_recordset()
        if not item or not item.claim_expires_at or item.claim_expires_at < fields.Datetime.now():
            raise ValidationError(_("The delivery claim is invalid or expired."))
        item._write_delivery_state(
            {
                "state": outcome,
                "state_reason": "provider_failure" if outcome == "failed" else False,
                "provider_reference": str(provider_reference or "")[:256] or False,
                "dispatch_error": str(error or "")[:2000] or False,
            }
        )
        return {"outboxId": item.id, "state": item.state}


class OpenBeatzMarketingCampaignAttribution(models.Model):
    _name = "openbeatz.marketing.campaign.attribution"
    _description = "OpenBeatz Campaign Attribution"
    _order = "occurred_at desc, id desc"

    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict", index=True)
    engagement_id = fields.Many2one(
        "openbeatz.marketing.event.engagement", required=True, ondelete="restrict", index=True
    )
    order_external_id = fields.Char(index=True)
    revenue_amount = fields.Float(required=True)
    occurred_at = fields.Datetime(required=True, index=True)
    attribution_model = fields.Selection(
        [("last_touch", "Last Touch")], required=True, default="last_touch"
    )

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_campaign_attribution_unique = named_constraint(
            "openbeatz_campaign_attribution_unique",
            "UNIQUE(campaign_id, engagement_id)",
            "An engagement may only be attributed once per campaign.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_campaign_attribution_unique",
                "unique(campaign_id, engagement_id)",
                "An engagement may only be attributed once per campaign.",
            )
        ]

    @api.model
    def record_purchase(self, campaign_code, engagement):
        campaign = self.env["openbeatz.marketing.campaign"].search(
            [("code", "=", campaign_code), ("state", "=", "approved")], limit=1
        )
        if not campaign or engagement.engagement_type != "purchase":
            return self.browse()
        existing = self.search(
            [("campaign_id", "=", campaign.id), ("engagement_id", "=", engagement.id)], limit=1
        )
        if existing:
            return existing
        return self.create(
            {
                "campaign_id": campaign.id,
                "partner_id": engagement.partner_id.id,
                "engagement_id": engagement.id,
                "order_external_id": engagement.order_external_id,
                "revenue_amount": engagement.revenue_amount,
                "occurred_at": engagement.occurred_at,
            }
        )


class OpenBeatzMarketingEventTrigger(models.Model):
    _name = "openbeatz.marketing.event.trigger"
    _description = "OpenBeatz Event-Triggered Campaign Delivery"
    _order = "occurred_at desc, id desc"

    campaign_id = fields.Many2one("openbeatz.marketing.campaign", required=True, ondelete="cascade", index=True)
    engagement_id = fields.Many2one(
        "openbeatz.marketing.event.engagement", required=True, ondelete="cascade", index=True
    )
    partner_id = fields.Many2one("res.partner", required=True, ondelete="restrict", index=True)
    channel = fields.Selection(
        [("email", "Email"), ("sms", "SMS"), ("whatsapp", "WhatsApp")], required=True
    )
    purpose = fields.Char(required=True)
    campaign_revision = fields.Integer(required=True, default=1, index=True)
    occurred_at = fields.Datetime(required=True, index=True)
    state = fields.Selection(
        [("queued", "Queued"), ("blocked", "Blocked"), ("dispatched", "Dispatched"), ("failed", "Failed"), ("invalidated", "Invalidated")],
        required=True,
        index=True,
    )
    state_reason = fields.Char()

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_event_trigger_unique = named_constraint(
            "openbeatz_event_trigger_unique",
            "UNIQUE(campaign_id, engagement_id, campaign_revision)",
            "An engagement may only trigger a campaign once per campaign revision.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_event_trigger_unique",
                "unique(campaign_id, engagement_id, campaign_revision)",
                "An engagement may only trigger a campaign once per campaign revision.",
            )
        ]

    @api.model
    def enqueue_for_engagement(self, engagement):
        campaigns = self.env["openbeatz.marketing.campaign"].search(
            [("state", "=", "approved"), ("delivery_mode", "=", "event_triggered")]
        )
        created = self.browse()
        for campaign in campaigns:
            if campaign.approved_revision != campaign.revision:
                continue
            domain = campaign.segment_id._engagement_domain() + [("id", "=", engagement.id)]
            if not self.env["openbeatz.marketing.event.engagement"].search_count(domain):
                continue
            policy = campaign._delivery_policy()
            allowed = bool(policy and policy.active and policy.mode == "external_outbox") and self.env["openbeatz.marketing.consent.ledger"].is_sendable(
                engagement.partner_id.id, campaign.channel, campaign.purpose
            )
            existing = self.search(
                [("campaign_id", "=", campaign.id), ("engagement_id", "=", engagement.id), ("campaign_revision", "=", campaign.revision)], limit=1
            )
            if existing:
                created |= existing
                continue
            trigger = self.create(
                {
                    "campaign_id": campaign.id,
                    "engagement_id": engagement.id,
                    "partner_id": engagement.partner_id.id,
                    "channel": campaign.channel,
                    "purpose": campaign.purpose,
                    "campaign_revision": campaign.revision,
                    "occurred_at": engagement.occurred_at,
                    "state": "queued" if allowed else "blocked",
                    "state_reason": False if allowed else "consent_or_suppression_or_policy",
                }
            )
            created |= trigger
            if allowed:
                self.env["openbeatz.marketing.campaign.outbox"].create_or_get(
                    campaign, engagement.partner_id, "event"
                )
        return created

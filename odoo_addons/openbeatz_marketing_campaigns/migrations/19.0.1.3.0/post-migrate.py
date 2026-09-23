"""Apply the fail-closed campaign cutover to databases upgraded to 19.0.1.3.0.

The 19.0.1.2.0 hook cannot run again for databases already on that version.
Keep this hook idempotent so both direct and stepped upgrades receive the same
revision and delivery safeguards.
"""


def migrate(cr, version):
    cr.execute(
        """
        UPDATE openbeatz_marketing_campaign_recipient
           SET revision = 1
         WHERE revision IS NULL
        """
    )
    cr.execute(
        """
        UPDATE openbeatz_marketing_event_trigger
           SET campaign_revision = 1
         WHERE campaign_revision IS NULL
        """
    )
    cr.execute(
        """
        UPDATE openbeatz_marketing_campaign_outbox
           SET campaign_revision = 1
         WHERE campaign_revision IS NULL
        """
    )
    cr.execute(
        """
        UPDATE openbeatz_marketing_event_trigger
           SET state = 'invalidated',
               state_reason = 'migration_requires_reapproval'
          WHERE state = 'queued'
        """
    )
    cr.execute(
        """
        UPDATE openbeatz_marketing_campaign_outbox
           SET state = 'invalidated',
               state_reason = 'migration_requires_reapproval',
               claim_id = NULL,
               claimed_by = NULL,
               claimed_by_user_id = NULL,
               claimed_at = NULL,
               claim_expires_at = NULL
          WHERE state IN ('queued', 'claimed')
        """
    )
    cr.execute(
        """
        UPDATE openbeatz_marketing_campaign
           SET revision = COALESCE(revision, 1),
               approved_revision = NULL,
               state = 'draft'
         WHERE state IN ('pending_approval', 'approved')
            OR revision IS NULL
        """
    )

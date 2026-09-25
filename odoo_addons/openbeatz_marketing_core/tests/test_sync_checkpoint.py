from datetime import timedelta

from odoo import fields
from odoo.exceptions import AccessError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from ..test_support import user_group_field


class TestOpenBeatzMarketingSyncCheckpoint(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.checkpoints = cls.env["openbeatz.marketing.sync.checkpoint"]
        cls.scope = ("get", "projects", "project-42")
        cls.counts = {"processed": 3, "created": 2, "updated": 1, "skipped": 0, "failed": 0}

    def test_successful_completion_then_failure_preserves_resume_state_and_last_success(self):
        source, resource, scope_key = self.scope
        self.checkpoints.begin_scope(source, resource, scope_key)
        lease_token = self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60)
        complete = self.checkpoints.commit_page(
            source,
            resource,
            scope_key,
            False,
            "2026-09-24 10:00:00",
            self.counts,
            True,
            lease_token,
        )
        last_success_at = complete["lastSuccessAt"]
        self.assertEqual(complete["status"], "complete")
        self.assertTrue(last_success_at)
        self.assertFalse(complete["cursor"])

        self.assertTrue(self.checkpoints.release_scope_lease(source, resource, scope_key, lease_token))
        self.checkpoints.begin_scope(source, resource, scope_key)
        lease_token = self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60)
        page = self.checkpoints.commit_page(
            source,
            resource,
            scope_key,
            "resume-token-2",
            "2026-09-24 10:05:00",
            self.counts,
            False,
            lease_token,
        )
        failed = self.checkpoints.record_failure(source, resource, scope_key, "provider_timeout")

        self.assertEqual(page["status"], "running")
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["cursor"], "resume-token-2")
        self.assertEqual(failed["watermark"], "2026-09-24 10:05:00")
        self.assertEqual(failed["lastSuccessAt"], last_success_at)
        self.assertEqual(failed["failureClass"], "provider_timeout")

    def test_partial_page_does_not_advance_cursor_or_watermark(self):
        source, resource, scope_key = self.scope
        lease_token = self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60)
        self.checkpoints.commit_page(
            source,
            resource,
            scope_key,
            "safe-resume-token",
            "2026-09-24 10:00:00",
            self.counts,
            False,
            lease_token,
        )
        partial_counts = {**self.counts, "processed": 4, "failed": 1}

        partial = self.checkpoints.commit_page(
            source,
            resource,
            scope_key,
            "must-not-commit-token",
            "2026-09-24 10:10:00",
            partial_counts,
            True,
            lease_token,
        )

        self.assertEqual(partial["status"], "partial")
        self.assertEqual(partial["cursor"], "safe-resume-token")
        self.assertEqual(partial["watermark"], "2026-09-24 10:00:00")
        self.assertEqual(partial["failureClass"], "record_processing")
        self.assertEqual(partial["counts"]["failed"], 1)

    def test_invalid_failure_class_and_scope_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.checkpoints.record_failure(*self.scope, "401 api key sk-secret")
        with self.assertRaises(ValidationError):
            self.checkpoints.get_for_scope("unknown", "projects", "project-42")

    def test_only_integrator_can_manage_checkpoints(self):
        internal_user_group = self.env.ref("base.group_user")
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Checkpoint Readonly User",
                "login": "checkpoint-readonly@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id])],
            }
        )

        with self.assertRaises(AccessError):
            self.checkpoints.with_user(user).begin_scope(*self.scope)
        with self.assertRaises(AccessError):
            self.checkpoints.with_user(user).acquire_scope_lease(*self.scope, 60)

    def test_get_for_scope_returns_an_idle_checkpoint_without_creating_state(self):
        checkpoint = self.checkpoints.get_for_scope(*self.scope)

        self.assertEqual(checkpoint["status"], "idle")
        self.assertEqual(
            checkpoint["counts"],
            {"processed": 0, "created": 0, "updated": 0, "skipped": 0, "failed": 0},
        )
        self.assertFalse(checkpoint["cursor"])
        self.assertFalse(checkpoint["lastSuccessAt"])
        self.assertFalse(self.checkpoints.search_count([("scope_key", "=", self.scope[2])]))

    def test_source_sync_capability_contract_is_versioned_and_integrator_only(self):
        self.assertEqual(self.checkpoints.get_source_sync_capabilities(), {"contractVersion": 1})

        internal_user_group = self.env.ref("base.group_user")
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Checkpoint Capability User",
                "login": "checkpoint-capability@example.test",
                user_group_field(self.env): [(6, 0, [internal_user_group.id])],
            }
        )
        with self.assertRaises(AccessError):
            self.checkpoints.with_user(user).get_source_sync_capabilities()

    def test_scope_lease_serializes_workers_and_fences_expired_owner(self):
        source, resource, scope_key = self.scope
        token = self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60)
        self.assertTrue(token)
        self.assertFalse(self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60))
        self.assertTrue(self.checkpoints.renew_scope_lease(source, resource, scope_key, token, 60))

        with self.assertRaises(ValidationError):
            self.checkpoints.commit_page(
                source,
                resource,
                scope_key,
                "unfenced-cursor",
                False,
                self.counts,
                False,
            )

        record = self.checkpoints.search([("scope_key", "=", scope_key)], limit=1)
        self.assertNotEqual(record.lease_token, token)
        self.assertEqual(len(record.lease_token), 64)
        record.write({"lease_expires_at": fields.Datetime.now() - timedelta(seconds=1)})
        replacement = self.checkpoints.acquire_scope_lease(source, resource, scope_key, 60)
        self.assertTrue(replacement)
        self.assertNotEqual(token, replacement)

        with self.assertRaises(ValidationError):
            self.checkpoints.commit_page(
                source,
                resource,
                scope_key,
                "stale-cursor",
                False,
                self.counts,
                False,
                token,
            )
        self.assertEqual(record.cursor, False)
        self.assertTrue(
            self.checkpoints.commit_page(
                source,
                resource,
                scope_key,
                "fresh-cursor",
                False,
                self.counts,
                False,
                replacement,
            )["cursor"]
            == "fresh-cursor"
        )
        self.assertFalse(self.checkpoints.release_scope_lease(source, resource, scope_key, token))
        self.assertTrue(self.checkpoints.release_scope_lease(source, resource, scope_key, replacement))

    def test_scope_lease_rejects_invalid_bounds_and_tokens(self):
        with self.assertRaises(ValidationError):
            self.checkpoints.acquire_scope_lease(*self.scope, 29)
        with self.assertRaises(ValidationError):
            self.checkpoints.renew_scope_lease(*self.scope, "short", 60)

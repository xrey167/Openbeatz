from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import AccessError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from odoo.addons.openbeatz_marketing_core.test_support import user_group_field


class TestOpenBeatzAnalytics(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.partner = cls.env["res.partner"].create({"name": "Analytics partner"})
        cls.env["openbeatz.marketing.external.identity"].bind(
            "ticketpay", "event", "42", "res.partner", cls.partner.id
        )
        cls.env["openbeatz.analytics.metric"].create(
            {
                "source": "ticketpay",
                "scope_entity_type": "event",
                "scope_external_id": "42",
                "metric_day": "2026-09-01",
                "metric_key": "orders_count",
                "metric_value": 12,
                "source_refreshed_at": "2026-09-01 12:00:00",
            }
        )

    def test_admin_context_uses_external_identity_and_aggregate_metric_only(self):
        context = self.env["openbeatz.analytics.workbench"].get_context("res.partner", self.partner.id)
        self.assertEqual(context["capability"], "supported")
        self.assertEqual(context["context"]["references"], [{"source": "ticketpay", "entityType": "event", "externalId": "42"}])
        self.assertEqual(context["metrics"][0]["value"], 12)
        self.assertNotIn("email", context["metrics"][0])

    def test_non_admin_cannot_read_analytics_context(self):
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {"name": "Analytics user", "login": "analytics-user@example.test", user_group_field(self.env): [(6, 0, [self.env.ref("base.group_user").id])]}
        )
        with self.assertRaises(AccessError):
            self.env["openbeatz.analytics.workbench"].with_user(user).get_context("res.partner", self.partner.id)

    def test_retention_removes_expired_unarchived_report_only(self):
        report = self.env["openbeatz.analytics.report"].create_report(
            {
                "name": "Temporary report",
                "content": "Aggregated result",
                "classification": "aggregated",
                "source": "ticketpay",
            }
        )
        record = self.env["openbeatz.analytics.report"].browse(report["reportId"])
        record.write({"expires_at": fields.Datetime.now() - timedelta(days=1)})
        self.env["openbeatz.analytics.report"].action_cleanup()
        self.assertFalse(record.exists())

    def test_retention_preserves_expired_archived_report_and_attachment(self):
        result = self.env["openbeatz.analytics.report"].create_report(
            {"name": "Archived report", "content": "Keep this archive", "source": "get"}
        )
        report = self.env["openbeatz.analytics.report"].browse(result["reportId"])
        attachment = report.attachment_id
        download_action = report.action_download_report()
        self.assertEqual(download_action["url"], f"/web/content/{attachment.id}?download=true")
        report.write({"archived": True, "expires_at": fields.Datetime.now() - timedelta(days=1)})
        self.env["openbeatz.analytics.report"].action_cleanup()
        self.assertTrue(report.exists())
        self.assertTrue(attachment.exists())

    def test_report_rpc_cannot_promote_classification_or_extend_retention(self):
        created = self.env["openbeatz.analytics.report"].create(
            [
                {
                    "name": "Untrusted report",
                    "classification": "aggregated",
                    "source": "get",
                    "attachment_id": self.env["ir.attachment"].create(
                        {"name": "untrusted.txt", "type": "binary", "datas": "eA=="}
                    ).id,
                }
            ]
        )
        report = created.ensure_one()
        self.assertEqual(report.classification, "pii")
        self.assertEqual(report.author_id, self.env.user)
        with self.assertRaises(AccessError):
            report.write({"classification": "aggregated"})
        with self.assertRaises(AccessError):
            report.write({"expires_at": fields.Datetime.now() + timedelta(days=365)})

    def test_snapshot_sync_is_idempotent_and_updates_today_only(self):
        workbench = self.env["openbeatz.analytics.workbench"]
        today = fields.Date.context_today(workbench)
        source_result = {
            "correlationId": "sync-correlation",
            "source": "ticketpay",
            "scopeExternalId": "42",
            "freshAt": "2026-09-24 12:00:00",
            "result": {"metrics": {"ordersCount": 12, "cancellationsCount": 2}},
        }
        with patch.object(type(workbench), "get_live_metrics", return_value=source_result):
            workbench.sync_live_snapshot("res.partner", self.partner.id, "ticketpay", "42")
            source_result["result"] = {"metrics": {"ordersCount": 14, "cancellationsCount": 2}}
            workbench.sync_live_snapshot("res.partner", self.partner.id, "ticketpay", "42")

        metrics = self.env["openbeatz.analytics.metric"].search(
            [
                ("source", "=", "ticketpay"),
                ("scope_external_id", "=", "42"),
                ("metric_day", "=", today),
            ]
        )
        self.assertEqual(len(metrics), 2)
        self.assertEqual(metrics.filtered(lambda metric: metric.metric_key == "orders_count").metric_value, 14)
        self.assertEqual(metrics.filtered(lambda metric: metric.metric_key == "cancellations_count").metric_value, 2)

    def test_snapshot_sync_rejects_truncated_provider_results(self):
        workbench = self.env["openbeatz.analytics.workbench"]
        result = {
            "correlationId": "partial-correlation",
            "source": "ticketpay",
            "scopeExternalId": "42",
            "freshAt": "2026-09-24 12:00:00",
            "result": {"metrics": {"ordersCount": 12}, "warning": "record_limit_reached"},
        }
        with patch.object(type(workbench), "get_live_metrics", return_value=result):
            with self.assertRaises(ValidationError):
                workbench.sync_live_snapshot("res.partner", self.partner.id, "ticketpay", "42")
        self.assertFalse(
            self.env["openbeatz.analytics.metric"].search(
                [
                    ("source", "=", "ticketpay"),
                    ("scope_external_id", "=", "42"),
                    ("metric_day", "=", fields.Date.context_today(workbench)),
                ]
            )
        )

    def test_exact_detail_requires_individual_pii_and_admin_scopes(self):
        workbench = self.env["openbeatz.analytics.workbench"]
        reference = {"externalId": "42"}
        connection = SimpleNamespace(scopes="openid analytics.read")
        with patch.object(
            type(workbench), "_live_source_reference", return_value=(reference, connection, "https://mcp.test")
        ):
            with self.assertRaises(AccessError):
                workbench.get_live_record_detail(
                    "res.partner", self.partner.id, "ticketpay", "42", "order-17", "orders"
                )

    def test_authorized_exact_detail_uses_scoped_mcp_tool(self):
        workbench = self.env["openbeatz.analytics.workbench"]
        reference = {"externalId": "42"}
        connection = SimpleNamespace(scopes="openid analytics.read analytics.pii analytics.admin")
        with (
            patch.object(
                type(workbench),
                "_live_source_reference",
                return_value=(reference, connection, "https://mcp.test"),
            ),
            patch.object(
                type(workbench),
                "_call_live_source_tool",
                return_value=("correlation", {"record": {"id": "order-17", "email": "private@example.test"}}),
            ) as call_tool,
        ):
            result = workbench.get_live_record_detail(
                "res.partner", self.partner.id, "ticketpay", "42", "order-17", "orders"
            )
        self.assertEqual(result["record"]["id"], "order-17")
        call_tool.assert_called_once_with(
            "ticketpay",
            "https://mcp.test",
            connection,
            "ticketpay_record_detail",
            {"eventId": "42", "resource": "orders", "id": "order-17"},
        )

import base64
import json
import logging
import math
import secrets
from datetime import timedelta
from urllib.parse import urlparse

import requests
from dateutil.relativedelta import relativedelta

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


_LOGGER = logging.getLogger(__name__)
_TRUSTED_AGGREGATE_CONTEXT_KEY = "_openbeatz_analytics_trusted_aggregate"
_TRUSTED_AGGREGATE_CONTEXT_TOKEN = object()


def _parse_mcp_response(response):
    """Accept both JSON and the MCP Streamable HTTP server-sent event response form."""
    content_type = response.headers.get("Content-Type", "").lower()
    if "text/event-stream" not in content_type:
        return response.json()
    messages = []
    event_data = []
    for line in response.text.splitlines() + [""]:
        if not line.strip():
            if event_data:
                messages.append(json.loads("\n".join(event_data)))
                event_data = []
        elif line.startswith("data:"):
            event_data.append(line[5:].lstrip())
    if not messages:
        raise ValueError("MCP event stream contained no JSON response")
    return messages[-1]


class OpenBeatzAnalyticsMetric(models.Model):
    _name = "openbeatz.analytics.metric"
    _description = "OpenBeatz Analytics Daily Metric"
    _order = "metric_day desc, id desc"

    source = fields.Selection([("get", "GET"), ("ticketpay", "TicketPAY")], required=True, index=True)
    scope_entity_type = fields.Char(required=True, index=True)
    scope_external_id = fields.Char(required=True, index=True)
    metric_day = fields.Date(required=True, index=True)
    metric_key = fields.Selection(
        [
            ("transactions_count", "Transactions"),
            ("orders_count", "Orders"),
            ("tickets_count", "Tickets"),
            ("cancellations_count", "Cancellations"),
            ("currency_value_gross", "Gross currency value"),
            ("credits_gross", "Gross credits"),
        ],
        required=True,
        index=True,
    )
    metric_value = fields.Float(required=True)
    source_refreshed_at = fields.Datetime(required=True, index=True)
    source_watermark = fields.Char(index=True)

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_analytics_metric_unique = named_constraint(
            "openbeatz_analytics_metric_unique",
            "UNIQUE(source, scope_entity_type, scope_external_id, metric_day, metric_key)",
            "A source metric may be stored only once per scope, day and metric.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_analytics_metric_unique",
                "unique(source, scope_entity_type, scope_external_id, metric_day, metric_key)",
                "A source metric may be stored only once per scope, day and metric.",
            )
        ]


class OpenBeatzAnalyticsReport(models.Model):
    _name = "openbeatz.analytics.report"
    _description = "OpenBeatz Analytics Saved Report"
    _order = "create_date desc, id desc"

    name = fields.Char(required=True)
    classification = fields.Selection(
        [("aggregated", "Aggregated"), ("pii", "PII")], required=True, default="aggregated", index=True
    )
    source = fields.Selection([("get", "GET"), ("ticketpay", "TicketPAY"), ("combined", "Combined")], required=True)
    context_model = fields.Char(index=True)
    context_res_id = fields.Integer(index=True)
    period_from = fields.Date()
    period_to = fields.Date()
    source_fresh_at = fields.Datetime()
    query_json = fields.Json(readonly=True)
    attachment_id = fields.Many2one("ir.attachment", required=True, ondelete="restrict", readonly=True)
    author_id = fields.Many2one("res.users", required=True, readonly=True, default=lambda self: self.env.user)
    expires_at = fields.Datetime(required=True, readonly=True, index=True)
    archived = fields.Boolean(default=False, required=True, index=True)

    @api.model_create_multi
    def create(self, values_list):
        """Untrusted ORM/RPC creation is conservatively PII-classified and short-lived."""
        if self.env.context.get(_TRUSTED_AGGREGATE_CONTEXT_KEY) is not _TRUSTED_AGGREGATE_CONTEXT_TOKEN:
            expires_at = fields.Datetime.now() + timedelta(days=90)
            values_list = [
                {
                    **values,
                    "classification": "pii",
                    "author_id": self.env.uid,
                    "expires_at": expires_at,
                    "archived": False,
                }
                for values in values_list
            ]
        return super().create(values_list)

    def write(self, values):
        """Never let a regular RPC promote content to aggregate or extend retention."""
        trusted = self.env.context.get(_TRUSTED_AGGREGATE_CONTEXT_KEY) is _TRUSTED_AGGREGATE_CONTEXT_TOKEN
        if not trusted:
            if values.get("classification") == "aggregated":
                raise AccessError(_("Only verified Analytics server results may be classified as aggregated."))
            if values.get("classification") == "pii":
                expiry_candidates = [fields.Datetime.now() + timedelta(days=90)]
                if values.get("expires_at"):
                    expiry_candidates.append(fields.Datetime.to_datetime(values["expires_at"]))
                expiry_candidates.extend(report.expires_at for report in self if report.expires_at)
                values = {**values, "expires_at": min(expiry_candidates)}
            if "expires_at" in values:
                requested_expiry = fields.Datetime.to_datetime(values["expires_at"])
                if requested_expiry and any(
                    requested_expiry > report.expires_at for report in self if report.expires_at
                ):
                    raise AccessError(_("Analytics report retention may not be extended by RPC."))
        return super().write(values)

    @api.model
    def _assert_admin(self):
        if not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may access OpenBeatz Analytics."))

    def action_download_report(self):
        self.ensure_one()
        self._assert_admin()
        return {
            "type": "ir.actions.act_url",
            "url": "/web/content/%s?download=true" % self.attachment_id.id,
            "target": "download",
        }

    @api.model
    def create_report(self, values):
        """Persist an explicitly requested report conservatively as PII-classified."""
        values = dict(values) if isinstance(values, dict) else values
        if isinstance(values, dict):
            values["classification"] = "pii"
        return self._create_report(values, trusted_aggregate=False)

    @api.model
    def _create_aggregate_report(self, values):
        """Internal-only path for server-verified numeric aggregates."""
        values = dict(values) if isinstance(values, dict) else values
        if isinstance(values, dict):
            values["classification"] = "aggregated"
        return self._create_report(values, trusted_aggregate=True)

    @api.model
    def _create_report(self, values, trusted_aggregate=False):
        self._assert_admin()
        if not isinstance(values, dict):
            raise ValidationError(_("Analytics report values must be an object."))
        name = str(values.get("name") or "").strip()
        content = values.get("content")
        classification = values.get("classification")
        if not name or not isinstance(content, str) or not content:
            raise ValidationError(_("A report name and non-empty text content are required."))
        if len(content.encode("utf-8")) > 1_000_000:
            raise ValidationError(_("Analytics reports may not exceed one megabyte."))
        if classification not in {"aggregated", "pii"}:
            raise ValidationError(_("Unknown analytics report classification."))
        retention = timedelta(days=90) if classification == "pii" else relativedelta(months=13)
        source = values.get("source") or "combined"
        if source not in {"get", "ticketpay", "combined"}:
            raise ValidationError(_("Unknown analytics report source."))
        report_values = {
                "name": name,
                "classification": classification,
                "source": source,
                "context_model": values.get("contextModel") or False,
                "context_res_id": values.get("contextResId") or False,
                "period_from": values.get("periodFrom") or False,
                "period_to": values.get("periodTo") or False,
                "source_fresh_at": values.get("sourceFreshAt") or False,
                "query_json": values.get("query") or {},
                "attachment_id": self.env["ir.attachment"].create(
                    {
                        "name": "%s.txt" % name,
                        "type": "binary",
                        "datas": base64.b64encode(content.encode("utf-8")),
                        "mimetype": "text/plain",
                    }
                ).id,
                "expires_at": fields.Datetime.now() + retention,
            }
        report_model = self
        if trusted_aggregate:
            report_model = self.with_context(
                **{_TRUSTED_AGGREGATE_CONTEXT_KEY: _TRUSTED_AGGREGATE_CONTEXT_TOKEN}
            )
        report = report_model.create([report_values])
        report.attachment_id.write({"res_model": report._name, "res_id": report.id})
        return {"reportId": report.id, "attachmentId": report.attachment_id.id, "expiresAt": report.expires_at}

    @api.model
    def action_cleanup(self):
        """Remove expired analytics data; the scheduled action targets this report model."""
        if not self.env.su and not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may run Analytics retention cleanup."))
        expired_reports = self.sudo().search(
            [("archived", "=", False), ("expires_at", "<", fields.Datetime.now())]
        )
        attachments = expired_reports.mapped("attachment_id")
        # Detach first: ir.attachment is restricted by the report's required Many2one.
        attachments.write({"res_model": False, "res_id": 0})
        expired_reports.unlink()
        attachments.unlink()
        cutoff = fields.Date.today() - relativedelta(months=13)
        expired_metrics = self.env["openbeatz.analytics.metric"].sudo().search(
            [("metric_day", "<", cutoff)]
        )
        expired_metrics.unlink()
        expired_audits = self.env["openbeatz.analytics.audit"].sudo().search(
            [("create_date", "<", fields.Datetime.now() - timedelta(days=90))]
        )
        expired_audits.unlink()
        return {
            "reports": len(expired_reports),
            "metrics": len(expired_metrics),
            "audits": len(expired_audits),
        }


class OpenBeatzAnalyticsAudit(models.Model):
    _name = "openbeatz.analytics.audit"
    _description = "OpenBeatz Analytics Audit Event"
    _order = "create_date desc, id desc"

    correlation_id = fields.Char(required=True, readonly=True, index=True)
    user_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict", index=True)
    source = fields.Selection([("get", "GET"), ("ticketpay", "TicketPAY")], required=True, readonly=True)
    tool = fields.Char(required=True, readonly=True)
    outcome = fields.Selection([("success", "Success"), ("failed", "Failed")], required=True, readonly=True)

class OpenBeatzAnalyticsWorkbench(models.TransientModel):
    _name = "openbeatz.analytics.workbench"
    _description = "OpenBeatz Analytics Workbench"

    @api.model
    def _assert_admin(self):
        if not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may open OpenBeatz Analytics."))

    @api.model
    def get_context(self, model_name=False, record_id=False):
        """Return source references and aggregate metrics only; PII stays behind direct source MCP detail tools."""
        self._assert_admin()
        model_name = str(model_name or "").strip()
        if record_id is not False and (
            isinstance(record_id, bool) or not isinstance(record_id, int) or record_id < 0
        ):
            raise ValidationError(_("Analytics context needs a valid record ID."))
        identities = self.env["openbeatz.marketing.external.identity"].search(
            [("target_model", "=", model_name), ("target_res_id", "=", record_id), ("active", "=", True)]
        ) if record_id else self.env["openbeatz.marketing.external.identity"]
        references = [
            {"source": identity.source, "entityType": identity.entity_type, "externalId": identity.external_id}
            for identity in identities
            if identity.source in {"get", "ticketpay"}
        ]
        if references:
            metric_domain = [
                "&",
                ("scope_external_id", "=", references[0]["externalId"]),
                ("source", "=", references[0]["source"]),
            ]
            for reference in references[1:]:
                metric_domain = [
                    "|",
                    "&",
                    ("scope_external_id", "=", reference["externalId"]),
                    ("source", "=", reference["source"]),
                    *metric_domain,
                ]
        else:
            metric_domain = []
        metrics = self.env["openbeatz.analytics.metric"].search(
            metric_domain, limit=100, order="metric_day desc, id desc"
        )
        return {
            "capability": "supported" if references else "global",
            "context": {"model": model_name or False, "recordId": record_id or False, "references": references},
            "metrics": [
                {
                    "source": metric.source,
                    "scopeExternalId": metric.scope_external_id,
                    "metric": metric.metric_key,
                    "day": metric.metric_day.isoformat(),
                    "value": metric.metric_value,
                    "freshAt": fields.Datetime.to_string(metric.source_refreshed_at),
                }
                for metric in metrics
            ],
            "access": {
                "details": "scope_gated",
                "saveReports": True,
                "questionAnalysis": "local_aggregate_comparison",
            },
        }

    @api.model
    def get_oidc_status(self):
        self._assert_admin()
        provider = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("code", "=", "openbeatz_analytics")], limit=1
        )
        connection = self.env["openbeatz.ai.oauth.connection"]
        connection = connection.search(
            [
                ("provider_id", "=", provider.id),
                ("user_id", "=", self.env.user.id),
                ("state", "=", "active"),
            ],
            limit=1,
        ) if provider else connection
        return {
            "configured": bool(provider and provider.state in {"active", "staging"}),
            "connected": bool(connection),
            "canReadDetails": bool(
                connection
                and {"analytics.pii", "analytics.admin"}.issubset(set((connection.scopes or "").split()))
            ),
            "connectUrl": "/openbeatz/ai/oauth/connect/%s" % provider.id
            if provider and provider.state in {"active", "staging"}
            else False,
        }

    @api.model
    def get_live_metrics(self, model_name, record_id, source, external_id=False):
        """Call one allow-listed aggregate tool using this Odoo user's own OIDC connection."""
        self._assert_admin()
        if source not in {"get", "ticketpay"}:
            raise ValidationError(_("Choose GET or TicketPAY for a live query."))
        if external_id and (not isinstance(external_id, str) or len(external_id) > 255):
            raise ValidationError(_("Choose a valid external identity."))
        context = self.get_context(model_name, record_id)
        compatible_types = {"get": {"project", "event"}, "ticketpay": {"event"}}
        reference = next(
            (
                item
                for item in context["context"]["references"]
                if item["source"] == source
                and item["entityType"] in compatible_types[source]
                and (not external_id or item["externalId"] == str(external_id))
            ),
            False,
        )
        if not reference:
            raise ValidationError(_("There is no compatible external identity for this source and record."))

        provider = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("code", "=", "openbeatz_analytics"), ("state", "=", "active")], limit=1
        )
        if not provider:
            raise ValidationError(_("The Analytics OIDC provider is not configured."))
        connection = self.env["openbeatz.ai.oauth.connection"].search(
            [("provider_id", "=", provider.id), ("user_id", "=", self.env.user.id), ("state", "=", "active")],
            limit=1,
        )
        if not connection:
            raise ValidationError(_("Connect your individual Analytics OIDC account before querying a source."))
        token = connection._get_access_token()

        parameter = "openbeatz_analytics.%s_mcp_endpoint" % source
        endpoint = self.env["ir.config_parameter"].sudo().get_param(parameter, "").strip()
        parsed_endpoint = urlparse(endpoint)
        if (
            parsed_endpoint.scheme != "https"
            or not parsed_endpoint.hostname
            or parsed_endpoint.username
            or parsed_endpoint.password
            or parsed_endpoint.hostname.lower() not in provider._allowed_mcp_hosts()
        ):
            raise ValidationError(_("The live Analytics endpoint must be a configured HTTPS URL."))
        tool_name = "get_transaction_metrics" if source == "get" else "ticketpay_order_metrics"
        correlation_id = secrets.token_urlsafe(18)
        arguments = (
            {"projectId": reference["externalId"]}
            if source == "get"
            else {"eventId": reference["externalId"]}
        )
        try:
            headers = {
                "Authorization": "Bearer %s" % token,
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            }
            initialize_response = requests.post(
                endpoint,
                json={
                    "jsonrpc": "2.0",
                    "id": "%s-init" % correlation_id,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-03-26",
                        "capabilities": {},
                        "clientInfo": {"name": "openbeatz-odoo-analytics", "version": "0.1.0"},
                    },
                },
                headers=headers,
                timeout=30,
                allow_redirects=False,
            )
            initialize_response.raise_for_status()
            initialize_body = _parse_mcp_response(initialize_response)
            protocol_version = (
                initialize_body.get("result", {}).get("protocolVersion")
                if isinstance(initialize_body, dict)
                else False
            )
            if not isinstance(protocol_version, str) or not protocol_version:
                raise ValueError("MCP initialize response omitted protocol version")
            requests.post(
                endpoint,
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                headers=headers,
                timeout=30,
                allow_redirects=False,
            ).raise_for_status()
            call_headers = {**headers, "MCP-Protocol-Version": protocol_version}
            response = requests.post(
                endpoint,
                json={
                    "jsonrpc": "2.0",
                    "id": correlation_id,
                    "method": "tools/call",
                    "params": {"name": tool_name, "arguments": arguments},
                },
                headers=call_headers,
                timeout=30,
                allow_redirects=False,
            )
            response.raise_for_status()
            body = _parse_mcp_response(response)
        except (requests.RequestException, ValueError) as error:
            _LOGGER.info("Analytics live query failed for source %s: %s", source, type(error).__name__)
            self._audit_live_query(correlation_id, source, tool_name, "failed")
            raise ValidationError(_("The selected analytics source is temporarily unavailable.")) from error
        result = body.get("result") if isinstance(body, dict) else False
        structured = result.get("structuredContent") if isinstance(result, dict) else False
        payload = structured.get("result") if isinstance(structured, dict) else False
        if not isinstance(payload, dict):
            self._audit_live_query(correlation_id, source, tool_name, "failed")
            raise ValidationError(_("The analytics source returned an unsupported response."))
        self._audit_live_query(correlation_id, source, tool_name, "success")
        return {
            "correlationId": correlation_id,
            "source": source,
            "tool": tool_name,
            "scopeExternalId": reference["externalId"],
            "freshAt": fields.Datetime.to_string(fields.Datetime.now()),
            "result": json.loads(json.dumps(payload)),
        }

    @api.model
    def sync_live_snapshot(self, model_name, record_id, source, external_id=False):
        """Save a complete live aggregate as a daily point-in-time snapshot."""
        live = self.get_live_metrics(model_name, record_id, source, external_id)
        metrics = live["result"].get("metrics") if isinstance(live.get("result"), dict) else False
        if not isinstance(metrics, dict) or not metrics or "warning" in live["result"]:
            raise ValidationError(_("The source result is incomplete; no snapshot was saved."))
        metric_mapping = (
            {
                "transactionsCount": "transactions_count",
                "currencyValueGross": "currency_value_gross",
                "creditsGross": "credits_gross",
            }
            if source == "get"
            else {"ordersCount": "orders_count", "cancellationsCount": "cancellations_count"}
        )
        if set(metrics) - set(metric_mapping) or any(
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
            for value in metrics.values()
        ):
            raise ValidationError(_("The source returned metrics outside the approved snapshot schema."))
        snapshot_date = fields.Date.context_today(self)
        metric_model = self.env["openbeatz.analytics.metric"]
        for source_key, value in metrics.items():
            metric_key = metric_mapping[source_key]
            domain = [
                ("source", "=", source),
                ("scope_entity_type", "=", "project" if source == "get" else "event"),
                ("scope_external_id", "=", live["scopeExternalId"]),
                ("metric_day", "=", snapshot_date),
                ("metric_key", "=", metric_key),
            ]
            existing = metric_model.search(domain, limit=1)
            values = {
                "source": source,
                "scope_entity_type": "project" if source == "get" else "event",
                "scope_external_id": live["scopeExternalId"],
                "metric_day": snapshot_date,
                "metric_key": metric_key,
                "metric_value": value,
                "source_refreshed_at": fields.Datetime.now(),
                "source_watermark": live["correlationId"],
            }
            if existing:
                existing.write(values)
            else:
                metric_model.create(values)
        return {
            "source": source,
            "snapshotDate": snapshot_date.isoformat(),
            "freshAt": live["freshAt"],
            "metrics": metrics,
        }

    @api.model
    def _live_source_reference(self, model_name, record_id, source, external_id=False):
        if source not in {"get", "ticketpay"}:
            raise ValidationError(_("Choose GET or TicketPAY for a live query."))
        if external_id and (not isinstance(external_id, str) or len(external_id) > 255):
            raise ValidationError(_("Choose a valid external identity."))
        context = self.get_context(model_name, record_id)
        compatible_types = {"get": {"project", "event"}, "ticketpay": {"event"}}
        reference = next(
            (
                item
                for item in context["context"]["references"]
                if item["source"] == source
                and item["entityType"] in compatible_types[source]
                and (not external_id or item["externalId"] == str(external_id))
            ),
            False,
        )
        if not reference:
            raise ValidationError(_("There is no compatible external identity for this source and record."))
        provider = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("code", "=", "openbeatz_analytics"), ("state", "=", "active")], limit=1
        )
        if not provider:
            raise ValidationError(_("The Analytics OIDC provider is not configured."))
        connection = self.env["openbeatz.ai.oauth.connection"].search(
            [("provider_id", "=", provider.id), ("user_id", "=", self.env.user.id), ("state", "=", "active")],
            limit=1,
        )
        if not connection:
            raise ValidationError(_("Connect your individual Analytics OIDC account before querying a source."))
        endpoint = self.env["ir.config_parameter"].sudo().get_param(
            "openbeatz_analytics.%s_mcp_endpoint" % source, ""
        ).strip()
        parsed_endpoint = urlparse(endpoint)
        if (
            parsed_endpoint.scheme != "https"
            or not parsed_endpoint.hostname
            or parsed_endpoint.username
            or parsed_endpoint.password
            or parsed_endpoint.hostname.lower() not in provider._allowed_mcp_hosts()
        ):
            raise ValidationError(_("The live Analytics endpoint must be a configured HTTPS URL."))
        return reference, connection, endpoint

    @api.model
    def _call_live_source_tool(self, source, endpoint, connection, tool_name, arguments):
        correlation_id = secrets.token_urlsafe(18)
        try:
            headers = {
                "Authorization": "Bearer %s" % connection._get_access_token(),
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            }
            initialized = requests.post(
                endpoint,
                json={
                    "jsonrpc": "2.0",
                    "id": "%s-init" % correlation_id,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-03-26",
                        "capabilities": {},
                        "clientInfo": {"name": "openbeatz-odoo-analytics", "version": "0.1.0"},
                    },
                },
                headers=headers,
                timeout=30,
                allow_redirects=False,
            )
            initialized.raise_for_status()
            init_body = _parse_mcp_response(initialized)
            protocol_version = init_body.get("result", {}).get("protocolVersion") if isinstance(init_body, dict) else False
            if not isinstance(protocol_version, str) or not protocol_version:
                raise ValueError("MCP initialize response omitted protocol version")
            requests.post(
                endpoint,
                json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                headers=headers,
                timeout=30,
                allow_redirects=False,
            ).raise_for_status()
            response = requests.post(
                endpoint,
                json={
                    "jsonrpc": "2.0",
                    "id": correlation_id,
                    "method": "tools/call",
                    "params": {"name": tool_name, "arguments": arguments},
                },
                headers={**headers, "MCP-Protocol-Version": protocol_version},
                timeout=30,
                allow_redirects=False,
            )
            response.raise_for_status()
            body = _parse_mcp_response(response)
            result = body.get("result") if isinstance(body, dict) else False
            structured = result.get("structuredContent") if isinstance(result, dict) else False
            payload = structured.get("result") if isinstance(structured, dict) else False
            if not isinstance(payload, dict):
                raise ValueError("MCP tool response omitted structured result")
            self._audit_live_query(correlation_id, source, tool_name, "success")
            return correlation_id, payload
        except (requests.RequestException, ValueError) as error:
            _LOGGER.info("Analytics live query failed for source %s: %s", source, type(error).__name__)
            self._audit_live_query(correlation_id, source, tool_name, "failed")
            raise ValidationError(_("The selected analytics source is temporarily unavailable.")) from error

    @api.model
    def get_live_records(self, model_name, record_id, source, external_id=False, limit=50, resource="orders"):
        """Return bounded non-PII record summaries for the active Odoo context."""
        self._assert_admin()
        if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 100:
            raise ValidationError(_("Choose a detail page size between 1 and 100."))
        if source == "ticketpay" and resource not in {"orders", "tickets"}:
            raise ValidationError(_("Choose TicketPAY orders or tickets."))
        reference, connection, endpoint = self._live_source_reference(model_name, record_id, source, external_id)
        tool_name = "get_list_tickets" if source == "get" else "ticketpay_list_records"
        arguments = (
            {"projectId": reference["externalId"], "limit": limit}
            if source == "get"
            else {"eventId": reference["externalId"], "resource": resource, "limit": limit}
        )
        _correlation_id, payload = self._call_live_source_tool(
            source, endpoint, connection, tool_name, arguments
        )
        records = payload.get("records")
        if not isinstance(records, list) or any(not isinstance(record, dict) for record in records):
            raise ValidationError(_("The analytics source returned unsupported detail rows."))
        return {"source": source, "records": records[:limit], "truncated": bool(payload.get("nextCursor") or payload.get("warning"))}

    @api.model
    def get_live_record_detail(self, model_name, record_id, source, external_id, detail_id, resource="orders"):
        """Return one exact detail only if the caller's individual OAuth grant permits PII."""
        self._assert_admin()
        if not isinstance(detail_id, (str, int)) or isinstance(detail_id, bool) or len(str(detail_id)) > 255:
            raise ValidationError(_("Choose a valid source record ID."))
        if source == "ticketpay" and resource not in {"orders", "tickets"}:
            raise ValidationError(_("Choose TicketPAY orders or tickets."))
        reference, connection, endpoint = self._live_source_reference(model_name, record_id, source, external_id)
        tool_name = "get_ticket_detail" if source == "get" else "ticketpay_record_detail"
        required_scopes = {"analytics.pii", "analytics.admin"}
        if not required_scopes.issubset(set((connection.scopes or "").split())):
            self._audit_live_query(secrets.token_urlsafe(18), source, tool_name, "failed")
            raise AccessError(_("Your individual Analytics OAuth grant does not permit PII detail."))
        arguments = (
            {"projectId": reference["externalId"], "ticketId": str(detail_id)}
            if source == "get"
            else {"eventId": reference["externalId"], "resource": resource, "id": detail_id}
        )
        _correlation_id, payload = self._call_live_source_tool(
            source, endpoint, connection, tool_name, arguments
        )
        if "record" not in payload:
            raise ValidationError(_("The analytics source did not return this detail record."))
        return {"source": source, "record": payload["record"]}

    @api.model
    def save_live_report(self, live_result, model_name=False, record_id=False):
        """Re-query and save a verified, complete aggregate only after an explicit user action."""
        self._assert_admin()
        if not isinstance(live_result, dict) or live_result.get("source") not in {"get", "ticketpay"}:
            raise ValidationError(_("Choose a valid live analytics result to save."))
        source = live_result["source"]
        expected_tool = "get_transaction_metrics" if source == "get" else "ticketpay_order_metrics"
        external_id = live_result.get("scopeExternalId")
        if live_result.get("tool") != expected_tool or not isinstance(external_id, str):
            raise ValidationError(_("Choose a valid live analytics result to save."))

        # Treat all browser-supplied result fields as untrusted. Resolve the identity again and
        # make a fresh server-side MCP call so a forged RPC cannot label arbitrary content as aggregate.
        trusted_result = self.get_live_metrics(model_name, record_id, source, external_id)
        result = trusted_result["result"]
        allowed_metric_keys = (
            {"transactionsCount", "currencyValueGross", "creditsGross"}
            if source == "get"
            else {"ordersCount", "cancellationsCount"}
        )
        if (
            not isinstance(result, dict)
            or set(result) != {"metrics"}
            or not isinstance(result["metrics"], dict)
            or not result["metrics"]
            or set(result["metrics"]) - allowed_metric_keys
            or any(
                isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)
                for value in result["metrics"].values()
            )
        ):
            raise ValidationError(_("The source returned data outside the approved aggregate schema."))
        content = json.dumps(
            {
                "source": source,
                "tool": trusted_result["tool"],
                "scopeExternalId": trusted_result["scopeExternalId"],
                "freshAt": trusted_result["freshAt"],
                "result": result,
            },
            ensure_ascii=False,
            indent=2,
        )
        source_label = "GET" if source == "get" else "TicketPAY"
        return self.env["openbeatz.analytics.report"]._create_aggregate_report(
            {
                "name": _("%s analytics snapshot — %s") % (source_label, fields.Date.today()),
                "classification": "aggregated",
                "source": source,
                "contextModel": model_name,
                "contextResId": record_id,
                "sourceFreshAt": trusted_result["freshAt"],
                "query": {
                    "tool": trusted_result["tool"],
                    "scopeExternalId": trusted_result["scopeExternalId"],
                    "mode": "live",
                },
                "content": content,
            }
        )

    @api.model
    def _audit_live_query(self, correlation_id, source, tool, outcome):
        self.env["openbeatz.analytics.audit"].sudo().create(
            {
                "correlation_id": correlation_id,
                "user_id": self.env.user.id,
                "source": source,
                "tool": tool,
                "outcome": outcome,
            }
        )

    @api.model
    def sync_scheduled_snapshots(self):
        """Refresh mapped sources using each connected administrator's own OAuth identity."""
        if not self.env.su and not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may run Analytics snapshot synchronization."))
        provider = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("code", "=", "openbeatz_analytics"), ("state", "=", "active")], limit=1
        )
        if not provider:
            return {"processed": 0, "failed": 0, "reason": "provider_not_configured"}
        admin_group = self.env.ref("base.group_system")
        connections = self.env["openbeatz.ai.oauth.connection"].sudo().search(
            [
                ("provider_id", "=", provider.id),
                ("state", "=", "active"),
                ("user_id", "in", admin_group.users.ids),
            ],
            order="user_id, id",
        )
        connections = connections.filtered(
            lambda connection: connection.user_id.active
            and connection.user_id.has_group("base.group_system")
            and "analytics.read" in (connection.scopes or "").split()
        )
        if not connections:
            return {"processed": 0, "failed": 0, "reason": "no_authorized_admin_connection"}
        parameter_model = self.env["ir.config_parameter"].sudo()
        try:
            cursor = max(0, int(parameter_model.get_param("openbeatz_analytics.snapshot_cursor", "0")))
        except ValueError:
            cursor = 0
        identity_domain = [("active", "=", True), ("source", "in", ["get", "ticketpay"])]
        batch_size = 200
        identities = self.env["openbeatz.marketing.external.identity"].sudo().search(
            [*identity_domain, ("id", ">", cursor)], order="id", limit=batch_size
        )
        if not identities:
            cursor = 0
            identities = self.env["openbeatz.marketing.external.identity"].sudo().search(
                identity_domain, order="id", limit=batch_size
            )
        if not identities:
            parameter_model.set_param("openbeatz_analytics.snapshot_cursor", "0")
            return {"processed": 0, "failed": 0, "budgetReached": False}
        processed = failed = 0
        for identity in identities:
            # GET's MCP aggregate is project-scoped; unsupported identity kinds are not guessed.
            if identity.source == "get" and identity.entity_type not in {"project", "event"}:
                continue
            if identity.source == "ticketpay" and identity.entity_type != "event":
                continue
            # Rotate among explicitly connected admins so a revoked/under-scoped account does not
            # permanently pin one source to the same failed identity.
            day_seed = fields.Date.today().toordinal()
            connection = connections[(identity.id + day_seed) % len(connections)]
            user = connection.user_id
            try:
                with self.env.cr.savepoint():
                    self.with_user(user).sync_live_snapshot(
                        identity.target_model,
                        identity.target_res_id,
                        identity.source,
                        identity.external_id,
                    )
                processed += 1
            except Exception as error:  # isolate a provider/user failure from other daily snapshots
                failed += 1
                _LOGGER.info(
                    "Analytics scheduled snapshot failed for source %s and Odoo user %s: %s",
                    identity.source,
                    user.id,
                    type(error).__name__,
                )
        last_identity_id = identities[-1].id
        budget_reached = len(identities) == batch_size
        parameter_model.set_param(
            "openbeatz_analytics.snapshot_cursor", str(last_identity_id if budget_reached else 0)
        )
        return {"processed": processed, "failed": failed, "budgetReached": budget_reached}

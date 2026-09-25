import base64
import hashlib
import json
import logging
import os
import re
import secrets
import time
from datetime import timedelta
from urllib.parse import urlencode, urlparse

import requests
from cryptography.exceptions import InvalidSignature
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

from odoo.addons.openbeatz_marketing_core.constraint_compat import HAS_MODEL_CONSTRAINTS, named_constraint


_LOGGER = logging.getLogger(__name__)
_CONNECT_TRANSACTION_KEY = "openbeatz_ai_oauth.connect_transactions"
_SAFE_SUGGESTED_ACTIONS = {"prepare_audience"}
_TOKEN_ENCRYPTION_KEY_ENV = "OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY"
_MESSAGE_ROLES = {"system", "user", "assistant"}
_RESTRICTED_MESSAGE_CONTENT = re.compile(
    r"""(?ix)
    (?:
        [a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?
        (?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+
        |
        \b(?:email|e-mail|telephone|tel|phone|mobile|address|anschrift|kontakt|recipient|empfanger|empfaenger|attachment|anhang)\s*[:=]
        |
        (?<!\w)(?:\+|00)\d(?:[\s()./-]*\d){6,14}(?!\w)
        |
        (?<!\w)0\d{2,4}(?:[\s/-]*\d){4,12}(?!\w)
    )
    """
)
_PROVIDER_CODES = [
    ("openai", "OpenAI"),
    ("anthropic", "Anthropic Claude"),
    ("gemini", "Google Gemini"),
]


class OpenBeatzAiProviderUnavailable(Exception):
    """An expected remote-provider failure that can trigger a policy-approved fallback."""


def _https_hostname(value, label):
    parsed = urlparse(value or "")
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValidationError(_("%s must be an absolute HTTPS URL.") % label)
    return parsed.hostname.lower()


def _base64url_decode(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


class OpenBeatzAiOauthProvider(models.Model):
    _name = "openbeatz.ai.oauth.provider"
    _description = "OpenBeatz OAuth AI Provider"
    _order = "priority, id"

    name = fields.Char(required=True)
    code = fields.Selection(_PROVIDER_CODES, required=True, readonly=True)
    state = fields.Selection(
        [("disabled", "Disabled"), ("staging", "Staging"), ("active", "Active")],
        default="disabled",
        required=True,
    )
    client_id = fields.Char(help="OAuth public-client identifier. It is not a secret.")
    authorization_endpoint = fields.Char()
    token_endpoint = fields.Char()
    revocation_endpoint = fields.Char()
    userinfo_endpoint = fields.Char()
    issuer = fields.Char(string="OIDC issuer")
    jwks_uri = fields.Char(string="OIDC JWKS endpoint")
    mcp_endpoint = fields.Char(string="MCP Streamable HTTP endpoint")
    allowed_scopes = fields.Char(default="openid")
    capabilities = fields.Json(default=list, required=True)
    priority = fields.Integer(default=100)
    health_status = fields.Selection(
        [("unknown", "Unknown"), ("healthy", "Healthy"), ("unhealthy", "Unhealthy")],
        default="unknown",
        required=True,
    )

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_ai_oauth_provider_code_uniq = named_constraint(
            "openbeatz_ai_oauth_provider_code_uniq",
            "UNIQUE(code)",
            "Each provider code can only be configured once.",
        )
    else:
        _sql_constraints = [
            ("openbeatz_ai_oauth_provider_code_uniq", "unique(code)", "Each provider code can only be configured once."),
        ]

    @api.constrains(
        "state",
        "client_id",
        "authorization_endpoint",
        "token_endpoint",
        "revocation_endpoint",
        "userinfo_endpoint",
        "issuer",
        "jwks_uri",
        "mcp_endpoint",
        "allowed_scopes",
        "capabilities",
        "health_status",
    )
    def _check_active_provider_configuration(self):
        allowed_hosts = self._allowed_mcp_hosts()
        for provider in self:
            if not isinstance(provider.capabilities, list) or not all(
                isinstance(capability, str) and capability for capability in provider.capabilities
            ):
                raise ValidationError(_("Capabilities must be a list of non-empty strings."))
            if provider.state == "disabled":
                continue
            required = {
                _("OAuth client ID"): provider.client_id,
                _("Authorization endpoint"): provider.authorization_endpoint,
                _("Token endpoint"): provider.token_endpoint,
                _("UserInfo endpoint"): provider.userinfo_endpoint,
                _("OIDC issuer"): provider.issuer,
                _("OIDC JWKS endpoint"): provider.jwks_uri,
                _("Revocation endpoint"): provider.revocation_endpoint,
                _("MCP endpoint"): provider.mcp_endpoint,
            }
            missing = [label for label, value in required.items() if not value]
            if missing:
                raise ValidationError(_("A non-disabled provider requires: %s.") % ", ".join(missing))
            if "openid" not in provider._scopes():
                raise ValidationError(_("A non-disabled provider requires the openid scope."))
            if provider.state == "active" and provider.health_status != "healthy":
                raise ValidationError(_("An active provider must have passed health verification."))
            for label, endpoint in required.items():
                if label != _("OAuth client ID"):
                    _https_hostname(endpoint, label)
            if provider.revocation_endpoint:
                _https_hostname(provider.revocation_endpoint, _("Revocation endpoint"))
            _https_hostname(provider.userinfo_endpoint, _("UserInfo endpoint"))
            _https_hostname(provider.issuer, _("OIDC issuer"))
            _https_hostname(provider.jwks_uri, _("OIDC JWKS endpoint"))
            mcp_host = _https_hostname(provider.mcp_endpoint, _("MCP endpoint"))
            if not allowed_hosts or mcp_host not in allowed_hosts:
                raise ValidationError(
                    _("The MCP endpoint host is not allowlisted by openbeatz_ai_oauth.allowed_mcp_hosts.")
                )

    @api.model
    def _allowed_mcp_hosts(self):
        raw_hosts = self.env["ir.config_parameter"].sudo().get_param(
            "openbeatz_ai_oauth.allowed_mcp_hosts", ""
        )
        return {host.strip().lower() for host in raw_hosts.split(",") if host.strip()}

    def _scopes(self):
        self.ensure_one()
        return [scope for scope in (self.allowed_scopes or "").replace(",", " ").split() if scope]

    def create_connect_transaction(self, redirect_uri):
        """Create a caller-persisted Authorization Code + PKCE transaction without any token."""
        self.ensure_one()
        if self.state not in {"staging", "active"}:
            raise UserError(_("This OAuth provider is not available."))
        _https_hostname(redirect_uri, _("Redirect URI"))
        code_verifier = secrets.token_urlsafe(64)
        code_challenge = base64.urlsafe_b64encode(
            hashlib.sha256(code_verifier.encode("ascii")).digest()
        ).rstrip(b"=").decode("ascii")
        state = secrets.token_urlsafe(32)
        nonce = secrets.token_urlsafe(32)
        query = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": redirect_uri,
            "scope": " ".join(self._scopes()),
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
        return {
            "authorizationUrl": "%s?%s" % (self.authorization_endpoint, urlencode(query)),
            "state": state,
            "nonce": nonce,
            "codeVerifier": code_verifier,
        }

    def _token_request(self, payload):
        self.ensure_one()
        try:
            response = requests.post(self.token_endpoint, data=payload, timeout=15)
            response.raise_for_status()
            result = response.json()
        except (requests.RequestException, ValueError) as error:
            _LOGGER.info("OAuth token request failed for provider %s: %s", self.code, type(error).__name__)
            raise OpenBeatzAiProviderUnavailable() from error
        if not isinstance(result, dict) or not isinstance(result.get("access_token"), str):
            raise OpenBeatzAiProviderUnavailable()
        return result

    def exchange_authorization_code(self, code, code_verifier, redirect_uri):
        self.ensure_one()
        return self._token_request(
            {
                "grant_type": "authorization_code",
                "client_id": self.client_id,
                "code": code,
                "code_verifier": code_verifier,
                "redirect_uri": redirect_uri,
            }
        )

    def refresh_access_token(self, refresh_token):
        self.ensure_one()
        return self._token_request(
            {
                "grant_type": "refresh_token",
                "client_id": self.client_id,
                "refresh_token": refresh_token,
            }
        )

    def resolve_subject(self, token_response):
        """Require a provider-confirmed subject before binding an OAuth token to an Odoo user."""
        self.ensure_one()
        try:
            response = requests.get(
                self.userinfo_endpoint,
                headers={"Authorization": "Bearer %s" % token_response["access_token"]},
                timeout=15,
            )
            response.raise_for_status()
            userinfo = response.json()
            subject = userinfo.get("sub") if isinstance(userinfo, dict) else False
        except (requests.RequestException, ValueError) as error:
            _LOGGER.info("OAuth UserInfo request failed for provider %s: %s", self.code, type(error).__name__)
            raise OpenBeatzAiProviderUnavailable() from error
        if not isinstance(subject, str) or not subject:
            raise UserError(_("The OAuth provider did not return a user subject."))
        return subject

    def verify_id_token(self, token_response, expected_nonce):
        """Verify the RS256 OIDC ID token before accepting its nonce and subject binding."""
        self.ensure_one()
        id_token = token_response.get("id_token")
        if not isinstance(id_token, str) or not id_token:
            raise UserError(_("The OAuth provider did not return an OIDC ID token."))
        try:
            header_part, claims_part, signature_part = id_token.split(".")
            header = json.loads(_base64url_decode(header_part))
            claims = json.loads(_base64url_decode(claims_part))
            signature = _base64url_decode(signature_part)
            if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
                raise ValueError("unsupported ID token signing algorithm")
            jwks_response = requests.get(self.jwks_uri, timeout=15)
            jwks_response.raise_for_status()
            jwks = jwks_response.json()
            key = next(
                (
                    item
                    for item in jwks.get("keys", [])
                    if item.get("kid") == header["kid"] and item.get("kty") == "RSA"
                ),
                False,
            )
            if not key:
                raise ValueError("ID token signing key not found")
            modulus = int.from_bytes(_base64url_decode(key["n"]), "big")
            exponent = int.from_bytes(_base64url_decode(key["e"]), "big")
            rsa.RSAPublicNumbers(exponent, modulus).public_key().verify(
                signature,
                (header_part + "." + claims_part).encode("ascii"),
                padding.PKCS1v15(),
                hashes.SHA256(),
            )
        except (AttributeError, KeyError, TypeError, ValueError, InvalidSignature, requests.RequestException) as error:
            _LOGGER.info("OIDC ID token verification failed for provider %s: %s", self.code, type(error).__name__)
            raise OpenBeatzAiProviderUnavailable() from error
        audience = claims.get("aud")
        audiences = audience if isinstance(audience, list) else [audience]
        if (
            claims.get("iss") != self.issuer
            or self.client_id not in audiences
            or not isinstance(claims.get("sub"), str)
            or not claims["sub"]
            or not isinstance(claims.get("exp"), (int, float))
            or claims["exp"] <= time.time()
            or not secrets.compare_digest(str(claims.get("nonce", "")), expected_nonce)
        ):
            raise UserError(_("The OAuth provider returned an invalid OIDC ID token."))
        return claims["sub"]

    def revoke_token(self, token):
        self.ensure_one()
        if not self.revocation_endpoint or not token:
            return False
        try:
            response = requests.post(
                self.revocation_endpoint,
                data={"token": token, "client_id": self.client_id},
                timeout=15,
            )
            response.raise_for_status()
            return True
        except requests.RequestException as error:
            _LOGGER.info("OAuth token revocation failed for provider %s: %s", self.code, type(error).__name__)
            return False


class OpenBeatzAiOauthConnection(models.Model):
    _name = "openbeatz.ai.oauth.connection"
    _description = "OpenBeatz OAuth AI Connection"
    _rec_name = "provider_id"

    provider_id = fields.Many2one("openbeatz.ai.oauth.provider", required=True, ondelete="cascade")
    user_id = fields.Many2one("res.users", required=True, ondelete="cascade", index=True)
    provider_subject = fields.Char(required=True, readonly=True)
    scopes = fields.Char(readonly=True)
    access_token_ciphertext = fields.Text(copy=False, readonly=True, groups="base.group_no_one")
    refresh_token_ciphertext = fields.Text(copy=False, readonly=True, groups="base.group_no_one")
    access_token_expires_at = fields.Datetime(copy=False, readonly=True)
    state = fields.Selection(
        [("active", "Active"), ("revoked", "Revoked"), ("reauthorization_required", "Reauthorization Required")],
        default="active",
        required=True,
        readonly=True,
    )

    if HAS_MODEL_CONSTRAINTS:
        _openbeatz_ai_oauth_connection_user_provider_uniq = named_constraint(
            "openbeatz_ai_oauth_connection_user_provider_uniq",
            "UNIQUE(user_id, provider_id)",
            "Each user can only have one connection to a provider.",
        )
    else:
        _sql_constraints = [
            (
                "openbeatz_ai_oauth_connection_user_provider_uniq",
                "unique(user_id, provider_id)",
                "Each user can only have one connection to a provider.",
            ),
        ]

    @api.model
    def _fernet(self):
        key = os.environ.get(_TOKEN_ENCRYPTION_KEY_ENV)
        if not key:
            raise UserError(_("The OAuth token encryption key is not configured in the runtime secret store."))
        try:
            return Fernet(key.encode("ascii"))
        except (ValueError, TypeError) as error:
            raise UserError(_("The OAuth token encryption key is invalid.")) from error

    def _assert_owner(self):
        self.ensure_one()
        if not self.env.su and self.user_id != self.env.user:
            raise AccessError(_("OAuth connections can only be used by their owner."))

    def store_tokens(self, token_response):
        self.ensure_one()
        self._assert_owner()
        access_token = token_response.get("access_token")
        if not isinstance(access_token, str) or not access_token:
            raise ValidationError(_("An OAuth access token is required."))
        refresh_token = token_response.get("refresh_token")
        expires_in = token_response.get("expires_in")
        if isinstance(expires_in, bool):
            raise ValidationError(_("The OAuth provider must return a numeric access-token lifetime."))
        try:
            expires_in = int(expires_in)
        except (TypeError, ValueError) as error:
            raise ValidationError(_("The OAuth provider must return a numeric access-token lifetime.")) from error
        if expires_in <= 60:
            raise ValidationError(_("The OAuth access-token lifetime must exceed one minute."))
        fernet = self._fernet()
        values = {
            "access_token_ciphertext": fernet.encrypt(access_token.encode("utf-8")).decode("ascii"),
            "access_token_expires_at": fields.Datetime.now()
            + timedelta(seconds=expires_in),
            "scopes": " ".join((token_response.get("scope") or " ".join(self.provider_id._scopes())).split()),
            "state": "active",
        }
        if isinstance(refresh_token, str) and refresh_token:
            values["refresh_token_ciphertext"] = fernet.encrypt(refresh_token.encode("utf-8")).decode("ascii")
        self.sudo().write(values)

    def _decrypt(self, ciphertext):
        self.ensure_one()
        if not ciphertext:
            return False
        try:
            return self._fernet().decrypt(ciphertext.encode("ascii")).decode("utf-8")
        except (InvalidToken, UnicodeDecodeError) as error:
            raise UserError(_("The stored OAuth token cannot be decrypted.")) from error

    def _get_access_token(self):
        self.ensure_one()
        self._assert_owner()
        if self.state != "active":
            raise UserError(_("OAuth authorization is required again."))
        expires_soon = not self.access_token_expires_at or self.access_token_expires_at <= fields.Datetime.now() + timedelta(seconds=60)
        if expires_soon:
            refresh_token = self._decrypt(self.refresh_token_ciphertext)
            if not refresh_token:
                self.sudo().write({"state": "reauthorization_required"})
                raise UserError(_("OAuth authorization is required again."))
            try:
                refreshed = self.provider_id.refresh_access_token(refresh_token)
            except OpenBeatzAiProviderUnavailable as error:
                raise UserError(_("The OAuth provider is temporarily unavailable.")) from error
            self.store_tokens(refreshed)
        return self._decrypt(self.access_token_ciphertext)

    def disconnect(self):
        self.ensure_one()
        self._assert_owner()
        refresh_token = self._decrypt(self.refresh_token_ciphertext)
        access_token = self._decrypt(self.access_token_ciphertext)
        if not self.provider_id.revoke_token(refresh_token or access_token):
            self._audit_disconnect("failed")
            return False
        self.sudo().write(
            {
                "access_token_ciphertext": False,
                "refresh_token_ciphertext": False,
                "access_token_expires_at": False,
                "state": "revoked",
            }
        )
        self._audit_disconnect("success")
        return True

    def _audit_disconnect(self, outcome):
        self.ensure_one()
        self.env["openbeatz.ai.oauth.audit"].sudo().create(
            {
                "correlation_id": secrets.token_urlsafe(18),
                "user_id": self.user_id.id,
                "provider_id": self.provider_id.id,
                "capability": "oauth_disconnect",
                "outcome": outcome,
            }
        )


class OpenBeatzAiOauthAudit(models.Model):
    _name = "openbeatz.ai.oauth.audit"
    _description = "OpenBeatz OAuth AI Audit Event"
    _order = "create_date desc, id desc"

    correlation_id = fields.Char(required=True, readonly=True, index=True)
    user_id = fields.Many2one("res.users", required=True, readonly=True, ondelete="restrict")
    provider_id = fields.Many2one("openbeatz.ai.oauth.provider", required=True, readonly=True, ondelete="restrict")
    capability = fields.Char(required=True, readonly=True)
    outcome = fields.Selection(
        [("success", "Success"), ("fallback", "Fallback"), ("failed", "Failed")],
        required=True,
        readonly=True,
    )
    fallback_from_provider_id = fields.Many2one(
        "openbeatz.ai.oauth.provider", readonly=True, ondelete="restrict"
    )

    def unlink(self):
        raise AccessError(_("OAuth AI audit events are immutable."))


class OpenBeatzAiOauthDispatcher(models.AbstractModel):
    _name = "openbeatz.ai.oauth.dispatcher"
    _description = "OpenBeatz OAuth AI Dispatcher"

    @api.model
    def _assert_campaign_assistant_access(self):
        if not self.env.user._is_admin():
            raise AccessError(_("Only system administrators may use Campaign Studio assistance."))

    @api.model
    def get_campaign_assistant_status(self, campaign_id):
        self._assert_campaign_assistant_access()
        context = self.env["openbeatz.marketing.workbench"].get_campaign_context(campaign_id)
        providers = self._select_providers("campaign_assistance")
        available = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("state", "=", "active"), ("health_status", "=", "healthy")], order="priority, id"
        ).filtered(lambda provider: "campaign_assistance" in provider.capabilities)
        return {
            "context": context,
            "connectedProviders": [
                {"id": provider.id, "name": provider.name, "code": provider.code}
                for provider in providers
            ],
            "availableProviders": [
                {"id": provider.id, "name": provider.name, "code": provider.code} for provider in available
            ],
            "nativeAgent": self.get_native_agent_compatibility(),
        }

    @api.model
    def disconnect_provider(self, provider_id):
        """Revoke only the current administrator's connection for this provider."""
        self._assert_campaign_assistant_access()
        provider = self.env["openbeatz.ai.oauth.provider"].sudo().browse(provider_id).exists()
        if not provider:
            raise UserError(_("The OAuth AI provider does not exist."))
        connection = self.env["openbeatz.ai.oauth.connection"].sudo().search(
            [("provider_id", "=", provider.id), ("user_id", "=", self.env.user.id)], limit=1
        )
        if connection and not connection.disconnect():
            # Return normally so the failed-disconnect audit record commits with the RPC request.
            return {"disconnected": False, "reason": "revocation_failed", "retryable": True}
        return {"disconnected": bool(connection), "reason": False, "retryable": False}

    @api.model
    def ask_campaign(self, campaign_id, prompt):
        self._assert_campaign_assistant_access()
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4000:
            raise ValidationError(_("The assistant prompt must contain between 1 and 4000 characters."))
        context = self.env["openbeatz.marketing.workbench"].get_campaign_context(campaign_id)
        return self._dispatch(
            "campaign_assistance",
            [{"role": "user", "content": prompt.strip()}],
            context,
        )

    @api.model
    def _select_providers(self, capability):
        providers = self.env["openbeatz.ai.oauth.provider"].sudo().search(
            [("state", "=", "active"), ("health_status", "=", "healthy")], order="priority, id"
        )
        connections = self.env["openbeatz.ai.oauth.connection"].sudo().search(
            [("user_id", "=", self.env.user.id), ("state", "=", "active")]
        )
        connection_scopes = {
            connection.provider_id.id: set(connection.scopes.split()) for connection in connections
        }
        return providers.filtered(
            lambda provider: capability in provider.capabilities
            and provider.id in connection_scopes
            and set(provider._scopes()).issubset(connection_scopes[provider.id])
        )

    @api.model
    def _dispatch(self, capability, messages, context):
        messages = self._validate_messages(messages)
        correlation_id = secrets.token_urlsafe(18)
        previous_provider = False
        providers = self._select_providers(capability)
        for index, provider in enumerate(providers):
            connection = self.env["openbeatz.ai.oauth.connection"].sudo().search(
                [("provider_id", "=", provider.id), ("user_id", "=", self.env.user.id), ("state", "=", "active")],
                limit=1,
            )
            try:
                token = connection.sudo()._get_access_token()
                response = self._call_mcp(provider, token, correlation_id, capability, messages, context)
                self._audit(correlation_id, provider, capability, "success", previous_provider)
                return {**response, "provider": provider.code, "correlationId": correlation_id, "fallback": bool(previous_provider)}
            except (OpenBeatzAiProviderUnavailable, UserError):
                outcome = "fallback" if index < len(providers) - 1 else "failed"
                self._audit(correlation_id, provider, capability, outcome, previous_provider)
                previous_provider = provider
        raise UserError(_("No connected OAuth AI provider could complete this request."))

    @api.model
    def _validate_messages(self, messages):
        if not isinstance(messages, list) or not messages:
            raise ValidationError(_("An assistant message is required."))
        for message in messages:
            if not isinstance(message, dict) or set(message) - {"role", "content"}:
                raise ValidationError(_("Assistant messages must contain only a role and text content."))
            role = message.get("role")
            content = message.get("content")
            if role not in _MESSAGE_ROLES or not isinstance(content, str) or not content.strip() or len(content) > 4000:
                raise ValidationError(_("Assistant messages must have a supported role and between 1 and 4000 characters."))
            if _RESTRICTED_MESSAGE_CONTENT.search(content):
                raise ValidationError(
                    _("Assistant messages must not contain recipient, contact, or attachment data.")
                )
        return messages

    @api.model
    def _call_mcp(self, provider, token, correlation_id, capability, messages, context):
        payload = {
            "jsonrpc": "2.0",
            "id": correlation_id,
            "method": "tools/call",
            "params": {
                "name": "openbeatz.agent.respond",
                "arguments": {
                    "contractVersion": "1.0",
                    "requestId": correlation_id,
                    "providerCode": provider.code,
                    "capability": capability,
                    "messages": messages,
                    "context": context,
                },
            },
        }
        try:
            response = requests.post(
                provider.mcp_endpoint,
                json=payload,
                headers={
                    "Authorization": "Bearer %s" % token,
                    "Accept": "application/json, text/event-stream",
                    "Content-Type": "application/json",
                },
                timeout=30,
            )
            response.raise_for_status()
            body = self._parse_mcp_transport_response(response)
        except (requests.RequestException, ValueError) as error:
            _LOGGER.info("MCP request failed for provider %s: %s", provider.code, type(error).__name__)
            raise OpenBeatzAiProviderUnavailable() from error
        return self.validate_mcp_response(body, correlation_id)

    @api.model
    def _parse_mcp_transport_response(self, response):
        """Accept either JSON or one complete JSON-RPC event from Streamable HTTP SSE."""
        content_type = str(response.headers.get("content-type", "")).split(";", 1)[0].strip().lower()
        if content_type != "text/event-stream":
            return response.json()
        for event in reversed(re.split(r"\r?\n\r?\n", response.text)):
            data = "\n".join(
                line[5:].lstrip() for line in event.splitlines() if line.startswith("data:")
            )
            if not data:
                continue
            body = json.loads(data)
            if isinstance(body, dict) and ("result" in body or "error" in body):
                return body
        raise ValueError("MCP SSE response did not contain a JSON-RPC result")

    @api.model
    def validate_mcp_response(self, body, correlation_id=False):
        if correlation_id and (
            not isinstance(body, dict) or body.get("jsonrpc") != "2.0" or body.get("id") != correlation_id
        ):
            raise UserError(_("The MCP agent response did not match this request."))
        result = body.get("result") if isinstance(body, dict) else False
        structured = result.get("structuredContent") if isinstance(result, dict) else False
        if not isinstance(structured, dict):
            raise UserError(_("The MCP agent returned an unsupported response."))
        text = structured.get("text")
        sources = structured.get("sources", [])
        suggested_actions = structured.get("suggestedActions", [])
        if not isinstance(text, str) or not text.strip() or len(text) > 16000:
            raise UserError(_("The MCP agent response text is invalid."))
        if not isinstance(sources, list) or not isinstance(suggested_actions, list):
            raise UserError(_("The MCP agent response is invalid."))
        if any(action not in _SAFE_SUGGESTED_ACTIONS for action in suggested_actions):
            raise UserError(_("The MCP agent suggested an unsupported action."))
        return {"text": text.strip(), "sources": sources, "suggestedActions": suggested_actions}

    @api.model
    def _audit(self, correlation_id, provider, capability, outcome, previous_provider=False):
        self.env["openbeatz.ai.oauth.audit"].sudo().create(
            {
                "correlation_id": correlation_id,
                "user_id": self.env.user.id,
                "provider_id": provider.id,
                "capability": capability,
                "outcome": outcome,
                "fallback_from_provider_id": previous_provider.id if previous_provider else False,
            }
        )

    @api.model
    def get_native_agent_compatibility(self):
        """Fail closed until the deployed Enterprise AI module exposes a verified provider hook."""
        agent_model = self.env.get("ai.agent")
        if not agent_model:
            return {"state": "unavailable", "reason": "ai_module_not_installed"}
        if not callable(getattr(agent_model, "_openbeatz_oauth_dispatch", None)):
            return {"state": "unsupported", "reason": "verified_addon_hook_not_available"}
        return {"state": "compatible", "reason": False}

    @api.model
    def _dispatch_for_native_agent(self, capability, messages, campaign_id):
        compatibility = self.get_native_agent_compatibility()
        if compatibility["state"] != "compatible":
            raise UserError(_("The installed Odoo AI module does not expose the verified OAuth provider hook."))
        if capability != "campaign_assistance":
            raise ValidationError(_("The native OAuth AI integration supports Campaign Studio assistance only."))
        if isinstance(campaign_id, bool) or not isinstance(campaign_id, int) or campaign_id <= 0:
            raise ValidationError(_("A valid campaign ID is required."))
        context = self.env["openbeatz.marketing.workbench"].get_campaign_context(campaign_id)
        return self._dispatch(capability, messages, context)

import base64
import json
import os
import time
from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from odoo.exceptions import AccessError, UserError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase

from odoo.addons.openbeatz_marketing_core.test_support import user_group_field

from ..models import oauth_ai
from ..models.oauth_ai import (
    OpenBeatzAiOauthDispatcher,
    OpenBeatzAiOauthProvider,
    OpenBeatzAiProviderUnavailable,
)


class TestOpenBeatzOAuthAi(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env["ir.config_parameter"].sudo().set_param(
            "openbeatz_ai_oauth.allowed_mcp_hosts", "agent.example.test"
        )
        cls._original_encryption_key = os.environ.get("OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY")
        os.environ["OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY"] = Fernet.generate_key().decode("ascii")

    @classmethod
    def tearDownClass(cls):
        if cls._original_encryption_key is None:
            os.environ.pop("OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY", None)
        else:
            os.environ["OPENBEATZ_AI_OAUTH_TOKEN_ENCRYPTION_KEY"] = cls._original_encryption_key
        super().tearDownClass()

    def _provider_values(self, **overrides):
        values = {
            "name": "OpenAI OAuth agent",
            "state": "active",
            "client_id": "odoo-client",
            "authorization_endpoint": "https://login.example.test/authorize",
            "token_endpoint": "https://login.example.test/token",
            "userinfo_endpoint": "https://login.example.test/userinfo",
            "issuer": "https://login.example.test",
            "jwks_uri": "https://login.example.test/jwks",
            "revocation_endpoint": "https://login.example.test/revoke",
            "mcp_endpoint": "https://agent.example.test/mcp",
            "capabilities": ["campaign_assistance"],
            "health_status": "healthy",
        }
        values.update(overrides)
        return values

    def _provider(self, **overrides):
        provider = self.env.ref("openbeatz_ai_oauth.provider_openai")
        provider.write(self._provider_values(**overrides))
        return provider

    def _connection(self, provider, **tokens):
        connection = self.env["openbeatz.ai.oauth.connection"].create(
            {"provider_id": provider.id, "user_id": self.env.user.id, "provider_subject": provider.code}
        )
        connection.store_tokens(
            {"access_token": "access-%s" % provider.code, "refresh_token": "refresh-%s" % provider.code, "expires_in": 3600, **tokens}
        )
        return connection

    @staticmethod
    def _base64url(value):
        return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")

    def _signed_id_token(self, provider, nonce):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        header = self._base64url(json.dumps({"alg": "RS256", "kid": "test-key"}).encode("utf-8"))
        claims = self._base64url(
            json.dumps(
                {
                    "aud": provider.client_id,
                    "exp": int(time.time()) + 300,
                    "iss": provider.issuer,
                    "nonce": nonce,
                    "sub": "provider-subject-1",
                }
            ).encode("utf-8")
        )
        signing_input = (header + "." + claims).encode("ascii")
        signature = self._base64url(private_key.sign(signing_input, padding.PKCS1v15(), hashes.SHA256()))
        numbers = private_key.public_key().public_numbers()
        jwks = {
            "keys": [
                {
                    "e": self._base64url(numbers.e.to_bytes((numbers.e.bit_length() + 7) // 8, "big")),
                    "kid": "test-key",
                    "kty": "RSA",
                    "n": self._base64url(numbers.n.to_bytes((numbers.n.bit_length() + 7) // 8, "big")),
                }
            ]
        }
        return header + "." + claims + "." + signature, jwks

    def test_disabled_provider_is_not_selected_for_campaign_assistance(self):
        provider = self._provider()
        self._connection(provider)
        provider.write({"state": "disabled"})

        selected = self.env["openbeatz.ai.oauth.dispatcher"]._select_providers(
            "campaign_assistance"
        )

        self.assertNotIn(provider, selected)

    def test_connect_transaction_uses_code_pkce_and_never_exposes_a_token(self):
        provider = self._provider()

        transaction = provider.create_connect_transaction("https://odoo.example.test/openbeatz/ai/oauth/callback")
        query = parse_qs(urlparse(transaction["authorizationUrl"]).query)

        self.assertEqual(query["response_type"], ["code"])
        self.assertEqual(query["code_challenge_method"], ["S256"])
        self.assertNotIn("access_token", query)
        self.assertNotIn("refresh_token", transaction)
        self.assertEqual(query["nonce"], [transaction["nonce"]])
        self.assertTrue(transaction["codeVerifier"])
        self.assertTrue(transaction["state"])
        self.assertTrue(transaction["nonce"])

    def test_active_provider_requires_a_userinfo_endpoint_for_user_binding(self):
        with self.assertRaises(ValidationError):
            self._provider(userinfo_endpoint=False)

    def test_active_provider_requires_openid_and_a_revocation_endpoint(self):
        with self.assertRaises(ValidationError):
            self._provider(allowed_scopes="profile")
        with self.assertRaises(ValidationError):
            self._provider(revocation_endpoint=False)
        with self.assertRaises(ValidationError):
            self._provider(issuer=False)
        with self.assertRaises(ValidationError):
            self._provider(jwks_uri=False)

    def test_active_provider_requires_completed_health_verification(self):
        with self.assertRaises(ValidationError):
            self._provider(health_status="unknown")

    def test_oidc_id_token_must_be_signed_for_the_provider_and_match_the_nonce(self):
        provider = self._provider()
        token, jwks = self._signed_id_token(provider, "expected-nonce")

        class JwksResponse:
            def raise_for_status(self):
                return None

            def json(self):
                return jwks

        with patch.object(oauth_ai.requests, "get", return_value=JwksResponse()):
            self.assertEqual(
                provider.verify_id_token({"id_token": token}, "expected-nonce"), "provider-subject-1"
            )
            with self.assertRaises(UserError):
                provider.verify_id_token({"id_token": token}, "different-nonce")

    def test_connection_rejects_a_token_without_a_declared_lifetime(self):
        provider = self._provider()
        connection = self.env["openbeatz.ai.oauth.connection"].create(
            {"provider_id": provider.id, "user_id": self.env.user.id, "provider_subject": provider.code}
        )

        with self.assertRaises(ValidationError):
            connection.store_tokens({"access_token": "access-secret"})

    def test_connection_encrypts_tokens_and_refreshes_only_for_its_owner(self):
        provider = self._provider()
        connection = self._connection(
            provider, access_token="access-secret", refresh_token="refresh-secret", expires_in=3600
        )

        self.assertNotIn("access-secret", connection.access_token_ciphertext)
        self.assertNotIn("refresh-secret", connection.refresh_token_ciphertext)
        self.assertEqual(connection.with_user(self.env.user)._get_access_token(), "access-secret")

    def test_connection_rejects_a_different_user(self):
        provider = self._provider()
        connection = self._connection(provider)
        user = self.env["res.users"].with_context(no_reset_password=True).create(
            {
                "name": "Other OAuth user",
                "login": "other-oauth-user@example.test",
                user_group_field(self.env): [(6, 0, [self.env.ref("base.group_user").id])],
            }
        )

        with self.assertRaises(AccessError):
            connection.with_user(user)._get_access_token()

    def test_dispatcher_disconnects_only_the_current_users_connection(self):
        provider = self._provider()
        connection = self._connection(provider)

        with patch.object(OpenBeatzAiOauthProvider, "revoke_token", return_value=True):
            result = self.env["openbeatz.ai.oauth.dispatcher"].disconnect_provider(provider.id)

        connection.invalidate_recordset()
        self.assertEqual(result, {"disconnected": True, "reason": False, "retryable": False})
        self.assertEqual(connection.state, "revoked")
        self.assertFalse(connection.access_token_ciphertext)
        self.assertFalse(connection.refresh_token_ciphertext)

    def test_disconnect_uses_access_token_when_no_refresh_token_was_issued(self):
        provider = self._provider()
        connection = self._connection(provider, refresh_token=False)

        with patch.object(OpenBeatzAiOauthProvider, "revoke_token", return_value=True) as revoke_token:
            result = self.env["openbeatz.ai.oauth.dispatcher"].disconnect_provider(provider.id)

        connection.invalidate_recordset()
        revoke_token.assert_called_once_with("access-openai")
        self.assertEqual(result, {"disconnected": True, "reason": False, "retryable": False})
        self.assertEqual(connection.state, "revoked")
        self.assertEqual(
            self.env["openbeatz.ai.oauth.audit"].search_count(
                [("capability", "=", "oauth_disconnect"), ("outcome", "=", "success")]
            ),
            1,
        )

    def test_disconnect_failure_keeps_the_connection_active_and_audits_the_failure(self):
        provider = self._provider()
        connection = self._connection(provider)

        with patch.object(OpenBeatzAiOauthProvider, "revoke_token", return_value=False):
            result = self.env["openbeatz.ai.oauth.dispatcher"].disconnect_provider(provider.id)

        connection.invalidate_recordset()
        self.assertEqual(result, {"disconnected": False, "reason": "revocation_failed", "retryable": True})
        self.assertEqual(connection.state, "active")
        self.assertTrue(connection.access_token_ciphertext)
        self.assertEqual(
            self.env["openbeatz.ai.oauth.audit"].search_count(
                [("capability", "=", "oauth_disconnect"), ("outcome", "=", "failed")]
            ),
            1,
        )

    def test_dispatch_uses_the_next_provider_after_a_provider_failure(self):
        openai = self._provider(priority=10)
        anthropic = self.env.ref("openbeatz_ai_oauth.provider_anthropic")
        anthropic.write(self._provider_values(name="Anthropic OAuth agent", priority=20))
        self._connection(openai)
        self._connection(anthropic)
        dispatcher = self.env["openbeatz.ai.oauth.dispatcher"]
        with patch.object(
            OpenBeatzAiOauthDispatcher,
            "_call_mcp",
            side_effect=[
                OpenBeatzAiProviderUnavailable(),
                {"text": "Fallback answer", "sources": [], "suggestedActions": []},
            ],
        ):
            response = dispatcher._dispatch(
                "campaign_assistance", [{"role": "user", "content": "What is next?"}], {"capability": "supported"}
            )

        self.assertEqual(response["provider"], "anthropic")
        self.assertTrue(response["fallback"])
        self.assertEqual(
            self.env["openbeatz.ai.oauth.audit"].search_count([("outcome", "=", "fallback")]), 1
        )

    def test_mcp_contract_rejects_an_unstructured_or_unsafe_answer(self):
        dispatcher = self.env["openbeatz.ai.oauth.dispatcher"]

        with self.assertRaises(UserError):
            dispatcher.validate_mcp_response({"result": {"content": [{"text": "not allowed"}]}})
        with self.assertRaises(UserError):
            dispatcher.validate_mcp_response(
                {"result": {"structuredContent": {"text": "ok", "suggestedActions": ["delete_campaign"]}}}
            )

        response = dispatcher.validate_mcp_response(
            {
                "result": {
                    "structuredContent": {
                        "text": "Campaign is ready for review.",
                        "sources": [{"label": "Campaign readiness"}],
                        "suggestedActions": ["prepare_audience"],
                    }
                }
            }
        )
        self.assertEqual(response["text"], "Campaign is ready for review.")
        self.assertEqual(response["suggestedActions"], ["prepare_audience"])

    def test_mcp_contract_rejects_a_response_for_a_different_request(self):
        dispatcher = self.env["openbeatz.ai.oauth.dispatcher"]

        with self.assertRaises(UserError):
            dispatcher.validate_mcp_response(
                {
                    "jsonrpc": "2.0",
                    "id": "stale-request",
                    "result": {"structuredContent": {"text": "Stale", "sources": [], "suggestedActions": []}},
                },
                "current-request",
            )

    def test_native_agent_rejects_a_caller_supplied_context(self):
        dispatcher = self.env["openbeatz.ai.oauth.dispatcher"]

        with patch.object(
            OpenBeatzAiOauthDispatcher,
            "get_native_agent_compatibility",
            return_value={"state": "compatible", "reason": False},
        ):
            with self.assertRaises(ValidationError):
                dispatcher._dispatch_for_native_agent(
                    "campaign_assistance",
                    [{"role": "user", "content": "Summarize this campaign."}],
                    {"recipients": ["attendee@example.test"]},
                )

    def test_dispatch_rejects_raw_contact_data_before_provider_selection(self):
        dispatcher = self.env["openbeatz.ai.oauth.dispatcher"]

        with self.assertRaises(ValidationError):
            dispatcher._dispatch(
                "campaign_assistance",
                [{"role": "user", "content": "Email attendee@example.test about this campaign."}],
                {"campaign": {"code": "campaign-1"}},
            )

    def test_mcp_contract_accepts_a_structured_streamable_http_sse_response(self):
        class StreamableResponse:
            headers = {"content-type": "text/event-stream; charset=utf-8"}
            text = (
                "event: message\r\n"
                "data: {\"jsonrpc\":\"2.0\",\"id\":\"request-1\",\"result\":{\"structuredContent\":{\"text\":\"Earlier\",\"sources\":[],\"suggestedActions\":[]}}}\r\n\r\n"
                "event: message\r\n"
                "data: {\"jsonrpc\":\"2.0\",\"id\":\"request-1\",\"result\":{\"structuredContent\":{\"text\":\"Ready\",\"sources\":[],\"suggestedActions\":[]}}}\r\n\r\n"
            )

            def json(self):
                raise AssertionError("SSE responses must not use response.json()")

        response = self.env["openbeatz.ai.oauth.dispatcher"]._parse_mcp_transport_response(StreamableResponse())

        self.assertEqual(response["result"]["structuredContent"]["text"], "Ready")

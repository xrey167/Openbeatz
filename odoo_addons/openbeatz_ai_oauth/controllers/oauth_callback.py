import time

from odoo import http, _
from odoo.exceptions import AccessError, UserError
from odoo.http import request

from ..models.oauth_ai import _CONNECT_TRANSACTION_KEY, OpenBeatzAiProviderUnavailable


class OpenBeatzAiOauthController(http.Controller):
    def _redirect_uri(self):
        base_url = request.env["ir.config_parameter"].sudo().get_param("web.base.url")
        return "%s/openbeatz/ai/oauth/callback" % (base_url or "").rstrip("/")

    @http.route(
        "/openbeatz/ai/oauth/connect/<int:provider_id>",
        type="http",
        auth="user",
        methods=["GET"],
        csrf=False,
    )
    def connect(self, provider_id, **kwargs):
        provider = request.env["openbeatz.ai.oauth.provider"].sudo().browse(provider_id).exists()
        if not provider or provider.state not in {"staging", "active"}:
            raise AccessError(_("This OAuth AI provider is not available."))
        if provider.state == "staging" and not request.env.user._is_admin():
            raise AccessError(_("Only system administrators can connect a staging OAuth AI provider."))
        transaction = provider.create_connect_transaction(self._redirect_uri())
        transactions = request.session.get(_CONNECT_TRANSACTION_KEY, {})
        transactions[transaction["state"]] = {
            "provider_id": provider.id,
            "user_id": request.env.user.id,
            "code_verifier": transaction["codeVerifier"],
            "nonce": transaction["nonce"],
            "created_at": time.time(),
        }
        request.session[_CONNECT_TRANSACTION_KEY] = transactions
        return request.redirect(transaction["authorizationUrl"])

    @http.route(
        "/openbeatz/ai/oauth/callback",
        type="http",
        auth="user",
        methods=["GET"],
        csrf=False,
    )
    def callback(self, state=None, code=None, error=None, **kwargs):
        transactions = request.session.get(_CONNECT_TRANSACTION_KEY, {})
        transaction = transactions.pop(state, None) if state else None
        request.session[_CONNECT_TRANSACTION_KEY] = transactions
        if (
            not transaction
            or transaction["user_id"] != request.env.user.id
            or time.time() - transaction.get("created_at", 0) > 600
        ):
            raise AccessError(_("The OAuth callback could not be verified."))
        if error or not code:
            raise UserError(_("OAuth authorization was not completed."))
        provider = request.env["openbeatz.ai.oauth.provider"].sudo().browse(transaction["provider_id"]).exists()
        if not provider or provider.state not in {"staging", "active"}:
            raise UserError(_("This OAuth AI provider is no longer available."))
        try:
            tokens = provider.exchange_authorization_code(code, transaction["code_verifier"], self._redirect_uri())
            id_token_subject = provider.verify_id_token(tokens, transaction["nonce"])
            subject = provider.resolve_subject(tokens)
        except OpenBeatzAiProviderUnavailable as error:
            raise UserError(_("The OAuth provider is temporarily unavailable.")) from error
        if subject != id_token_subject:
            raise UserError(_("The OAuth provider returned conflicting OIDC subjects."))
        connection_model = request.env["openbeatz.ai.oauth.connection"].sudo()
        connection = connection_model.search(
            [("provider_id", "=", provider.id), ("user_id", "=", request.env.user.id)], limit=1
        )
        if not connection:
            connection = connection_model.create(
                {"provider_id": provider.id, "user_id": request.env.user.id, "provider_subject": subject}
            )
        elif connection.provider_subject != subject:
            raise AccessError(_("The OAuth account does not match the existing connection."))
        connection.sudo().store_tokens(tokens)
        return request.redirect("/web")

    @http.route(
        "/openbeatz/ai/oauth/disconnect/<int:provider_id>",
        type="http",
        auth="user",
        methods=["POST"],
        csrf=True,
    )
    def disconnect(self, provider_id, **kwargs):
        connection = request.env["openbeatz.ai.oauth.connection"].sudo().search(
            [("provider_id", "=", provider_id), ("user_id", "=", request.env.user.id)], limit=1
        )
        if connection and not connection.sudo().disconnect():
            # Returning an HTTP response instead of raising lets the failure audit commit.
            return request.make_response(
                _("The OAuth provider could not revoke this connection. Please try again."), status=409
            )
        return request.redirect("/web")

import uuid

from odoo import http
from odoo.http import request


class OpenBeatzMarketingFormController(http.Controller):
    @http.route("/openbeatz/forms/<int:form_id>", type="http", auth="public", website=True)
    def show_form(self, form_id, **kwargs):
        form = request.env["openbeatz.marketing.form.configuration"].sudo().browse(form_id).exists()
        if not form or not form.active:
            return request.not_found()
        token = kwargs.get("tracking")
        tracking = request.env["openbeatz.marketing.tracking.token"].sudo().verify(token)
        # Raw UTM values are intentionally ignored.  An invalid or absent token
        # still allows a normal, deliberately unattributed form submission.
        return request.render(
            "openbeatz_marketing_forms.website_marketing_form",
            {"form": form, "tracking_token": token if tracking else False},
        )

    @http.route(
        "/openbeatz/forms/<int:form_id>/submit",
        type="http",
        auth="public",
        methods=["POST"],
        website=True,
        csrf=True,
    )
    def submit_form(self, form_id, **post):
        if post.get("website"):
            return request.redirect("/openbeatz/forms/%s" % form_id)
        form = request.env["openbeatz.marketing.form.configuration"].sudo().browse(form_id).exists()
        if not form or not form.active:
            return request.not_found()
        try:
            request.env["openbeatz.marketing.form.submission"].sudo().capture(
                form.id, post, "web:%s" % uuid.uuid4(), post.get("tracking")
            )
        except Exception:
            return request.redirect("/openbeatz/forms/%s?error=invalid_submission" % form.id)
        return request.redirect("/openbeatz/forms/%s/thank-you" % form.id)

    @http.route("/openbeatz/forms/<int:form_id>/thank-you", type="http", auth="public", website=True)
    def thank_you(self, form_id, **kwargs):
        form = request.env["openbeatz.marketing.form.configuration"].sudo().browse(form_id).exists()
        if not form or not form.active:
            return request.not_found()
        return request.render("openbeatz_marketing_forms.website_marketing_form_thank_you", {"form": form})

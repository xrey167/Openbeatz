{
    "name": "OpenBeatz Marketing Campaigns",
    "summary": "Consent-aware event segments, campaign approval, and attribution",
    "author": "OpenBeatz",
    "version": "19.0.1.4.0",
    "category": "Marketing",
    "license": "LGPL-3",
    "depends": ["openbeatz_event_marketing", "mass_mailing"],
    "data": [
        "security/ir.model.access.csv",
        "data/openbeatz_marketing_campaign_cron.xml",
        "views/openbeatz_marketing_campaign_views.xml",
    ],
    "installable": True,
    "application": False,
}

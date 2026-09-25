{
    "name": "OpenBeatz Analytics",
    "summary": "Admin-only GET and TicketPAY analytics sidecar",
    "author": "OpenBeatz",
    "version": "19.0.1.0.0",
    "category": "Marketing",
    "license": "LGPL-3",
    "depends": ["openbeatz_marketing_workspace", "openbeatz_ai_oauth"],
    "data": [
        "security/ir.model.access.csv",
        "views/openbeatz_analytics_views.xml",
        "data/openbeatz_analytics_cron.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "openbeatz_analytics/static/src/analytics/analytics_dock.js",
            "openbeatz_analytics/static/src/analytics/analytics_dock.xml",
            "openbeatz_analytics/static/src/analytics/analytics_dock.scss",
        ],
    },
    "installable": True,
    "application": False,
}

{
    "name": "OpenBeatz Marketing Workspace",
    "summary": "Marketing workbench and consent-aware customer 360 for OpenBeatz",
    "author": "OpenBeatz",
    "version": "19.0.1.0.0",
    "category": "Marketing",
    "license": "LGPL-3",
    "depends": ["openbeatz_marketing_forms"],
    "data": [
        "security/ir.model.access.csv",
        "views/openbeatz_marketing_workspace_views.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "openbeatz_marketing_workspace/static/src/workbench/workbench_dock.js",
            "openbeatz_marketing_workspace/static/src/workbench/workbench_dock.xml",
            "openbeatz_marketing_workspace/static/src/workbench/workbench_dock.scss",
        ],
    },
    "installable": True,
    "application": False,
}

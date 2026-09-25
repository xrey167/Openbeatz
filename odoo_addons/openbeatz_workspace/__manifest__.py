{
    "name": "OpenBeatz Workspace",
    "summary": "Governed Asana and Dropbox migration controls for the OpenBeatz workspace",
    "author": "OpenBeatz",
    "version": "19.0.1.0.0",
    "category": "Productivity",
    "license": "LGPL-3",
    "depends": ["project", "documents", "openbeatz_marketing_core"],
    "data": [
        "security/openbeatz_workspace_security.xml",
        "security/ir.model.access.csv",
        "views/openbeatz_workspace_views.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "openbeatz_workspace/static/src/my_work/my_work.js",
            "openbeatz_workspace/static/src/my_work/my_work.xml",
            "openbeatz_workspace/static/src/my_work/my_work.scss",
        ],
    },
    "installable": True,
    "application": False,
}

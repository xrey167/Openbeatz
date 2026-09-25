{
    "name": "OpenBeatz OAuth AI",
    "summary": "Per-user OAuth and MCP transport for OpenBeatz AI assistance",
    "author": "OpenBeatz",
    "version": "19.0.1.0.0",
    "category": "Productivity",
    "license": "LGPL-3",
    "depends": ["openbeatz_marketing_workspace"],
    "data": [
        "security/ir.model.access.csv",
        "data/openbeatz_ai_oauth_provider_data.xml",
        "views/openbeatz_ai_oauth_views.xml",
    ],
    "installable": True,
    "application": False,
}

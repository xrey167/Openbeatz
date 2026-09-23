ARG ODOO_IMAGE=odoo:19.0
FROM ${ODOO_IMAGE}

USER root

# The upgrade suite checks out an immutable prior addon release in /tmp.  Git
# is intentionally the only additional OS package; no source, database dump,
# credential or provider secret is baked into this image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

USER odoo

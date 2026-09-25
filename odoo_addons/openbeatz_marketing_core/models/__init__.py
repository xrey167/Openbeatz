from . import ingestion
# Import the base service before the local extensions that use ``_inherit``.
# Odoo registers model classes in import order; registering an extension before
# its base AbstractModel makes a fresh module install fail at registry load.
from . import consent_ledger
from . import delivery
from . import delivery_reply
from . import dedupe_review
from . import external_identity
from . import res_partner
from . import sync_run
from . import sync_checkpoint
from . import source_record

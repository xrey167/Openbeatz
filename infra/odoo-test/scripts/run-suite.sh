#!/usr/bin/env bash
set -euo pipefail

# This script runs inside the official Odoo image.  It deliberately creates no
# host state: PostgreSQL uses tmpfs and Compose removes the containers after a
# run.  Production credentials and production databases are never accepted.

readonly BASE_ADDON_NAMES="openbeatz_marketing_core,openbeatz_event_marketing,openbeatz_marketing_campaigns,openbeatz_marketing_forms"
readonly ADDON_NAMES="${BASE_ADDON_NAMES},openbeatz_marketing_workspace,openbeatz_marketing_inventory,openbeatz_ai_oauth,openbeatz_analytics"
readonly ODOO_BIN="${ODOO_BIN:-odoo}"
readonly DB_NAME="${ODOO_TEST_DATABASE:-openbeatz_marketing_test}"
readonly DB_HOST="${DB_HOST:-postgres}"
readonly DB_PORT="${DB_PORT:-5432}"
readonly DB_USER="${DB_USER:-odoo}"
readonly DB_PASSWORD="${DB_PASSWORD:?DB_PASSWORD is required}"

addon_path="/usr/lib/python3/dist-packages/odoo/addons"
if [[ -n "${ODOO_ENTERPRISE_ADDONS_PATH:-}" ]]; then
  addon_path="${addon_path},${ODOO_ENTERPRISE_ADDONS_PATH}"
fi
addon_path="${addon_path},/workspace/odoo_addons"

odoo_args=(
  --database "${DB_NAME}"
  --db_host "${DB_HOST}"
  --db_port "${DB_PORT}"
  --db_user "${DB_USER}"
  --db_password "${DB_PASSWORD}"
  --without-demo all
)

wait_for_postgres() {
  for attempt in $(seq 1 30); do
    if python3 - <<'PY'
import os
import psycopg2

connection = psycopg2.connect(
    host=os.environ["DB_HOST"],
    port=os.environ["DB_PORT"],
    user=os.environ["DB_USER"],
    password=os.environ["DB_PASSWORD"],
    dbname="postgres",
)
connection.close()
PY
    then
      return
    fi
    sleep 1
  done
  echo "PostgreSQL did not become ready" >&2
  exit 1
}

run_fresh() {
  "${ODOO_BIN}" "${odoo_args[@]}" --addons-path "${addon_path}" -i "${ADDON_NAMES}" --test-enable --stop-after-init --log-level=test
}

run_upgrade() {
  if [[ -z "${ODOO_LEGACY_REF:-}" ]]; then
    echo "ODOO_LEGACY_REF is required for TEST_SUITE=upgrade (for example a signed release tag)." >&2
    exit 2
  fi
  if ! git -C /workspace cat-file -e "${ODOO_LEGACY_REF}^{commit}"; then
    echo "ODOO_LEGACY_REF does not resolve to a commit: ${ODOO_LEGACY_REF}" >&2
    exit 2
  fi

  # A release checkout makes the old schema real.  The write is confined to
  # /tmp and is removed even when Odoo fails.
  legacy_workspace="$(mktemp -d)"
  trap 'rm -rf "${legacy_workspace}"' EXIT
  # /workspace is read-only in Compose.  A shared clone creates all Git
  # metadata in /tmp while reusing the checked-out repository's objects.
  git clone --quiet --shared --no-checkout /workspace "${legacy_workspace}"
  git -C "${legacy_workspace}" checkout --quiet --detach "${ODOO_LEGACY_REF}"

  legacy_addon_path="/usr/lib/python3/dist-packages/odoo/addons"
  if [[ -n "${ODOO_ENTERPRISE_ADDONS_PATH:-}" ]]; then
    legacy_addon_path="${legacy_addon_path},${ODOO_ENTERPRISE_ADDONS_PATH}"
  fi
  legacy_addon_path="${legacy_addon_path},${legacy_workspace}/odoo_addons"

  legacy_addons="${BASE_ADDON_NAMES}"
  current_upgrade_addons="${BASE_ADDON_NAMES}"
  current_install_addons="openbeatz_marketing_workspace,openbeatz_ai_oauth,openbeatz_analytics"
  if [[ -d "${legacy_workspace}/odoo_addons/openbeatz_marketing_inventory" ]]; then
    legacy_addons="${legacy_addons},openbeatz_marketing_inventory"
    current_upgrade_addons="${current_upgrade_addons},openbeatz_marketing_inventory"
  else
    current_install_addons="${current_install_addons},openbeatz_marketing_inventory"
  fi

  "${ODOO_BIN}" "${odoo_args[@]}" --addons-path "${legacy_addon_path}" -i "${legacy_addons}" --stop-after-init
  "${ODOO_BIN}" "${odoo_args[@]}" --addons-path "${addon_path}" -u "${current_upgrade_addons}" -i "${current_install_addons}" --test-enable --stop-after-init --log-level=test
}

wait_for_postgres
case "${TEST_SUITE:-fresh}" in
  fresh) run_fresh ;;
  upgrade) run_upgrade ;;
  *)
    echo "Unknown TEST_SUITE=${TEST_SUITE}. Expected fresh or upgrade." >&2
    exit 2
    ;;
esac

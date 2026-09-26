#!/usr/bin/env sh
# PostgreSQL image init hook for a *new* local Compose volume.
#
# This intentionally derives its work from Drizzle's journal instead of listing
# individual SQL files. A newly journaled 000N_*.sql migration is therefore
# applied on the next clean-volume bootstrap without another Compose edit.

set -eu

export LC_ALL=C

bootstrap_path="/opt/openbeatz/bootstrap/bootstrap-roles.sql"
migrations_dir="/opt/openbeatz/migrations"
journal_path="$migrations_dir/meta/_journal.json"

fail() {
  printf '%s\n' "TicketPAY analytics bootstrap: $*" >&2
  exit 1
}

run_psql() {
  psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1 "$@"
}

[ -r "$bootstrap_path" ] || fail "role bootstrap file is unavailable"
[ -r "$journal_path" ] || fail "Drizzle journal is unavailable"

manifest_file="$(mktemp)"
bootstrap_sql_file="$(mktemp)"

cleanup() {
  rm -f "$manifest_file" "$bootstrap_sql_file"
}
trap cleanup EXIT HUP INT TERM

# Drizzle's journal writes `when` before `tag` for each entry. Keep this parser
# deliberately narrow: an unexpected journal format should fail initialization
# instead of silently applying an incomplete migration set.
if ! awk '
  /"when"[[:space:]]*:/ {
    value = $0
    sub(/^.*"when"[[:space:]]*:[[:space:]]*/, "", value)
    sub(/,.*/, "", value)
    if (value !~ /^[0-9]+$/) {
      invalid = 1
      exit
    }
    current_when = value
    next
  }
  /"tag"[[:space:]]*:/ {
    value = $0
    sub(/^.*"tag"[[:space:]]*:[[:space:]]*"/, "", value)
    sub(/".*$/, "", value)
    if (current_when == "" || value !~ /^[0-9][0-9][0-9][0-9]_[A-Za-z0-9_]+$/) {
      invalid = 1
      exit
    }
    print current_when "\t" value
    current_when = ""
    entries += 1
  }
  END {
    if (invalid || entries == 0 || current_when != "") {
      exit 1
    }
  }
' "$journal_path" > "$manifest_file"; then
  rm -f "$manifest_file"
  fail "journal cannot be parsed safely"
fi

if [ ! -s "$manifest_file" ]; then
  rm -f "$manifest_file"
  fail "journal does not contain migrations"
fi

# A root-level migration file not represented in the journal would otherwise
# never reach a clean volume. Fail before applying anything in that situation.
for migration_path in "$migrations_dir"/[0-9][0-9][0-9][0-9]_*.sql; do
  [ -e "$migration_path" ] || continue
  migration_tag="$(basename "$migration_path" .sql)"
  if ! awk -F '\t' -v tag="$migration_tag" '$2 == tag { found = 1 } END { exit !found }' "$manifest_file"; then
    rm -f "$manifest_file"
    fail "migration $migration_tag is missing from the Drizzle journal"
  fi
done

# The role bootstrap must precede migration 0001 because the live-locator
# migration transfers fixed SECURITY DEFINER functions to its guard role.
if ! run_psql --set="analytics_migration_owner=$POSTGRES_USER" --file="$bootstrap_path"; then
  fail "role bootstrap failed"
fi

journal_hash="$(sha256sum "$journal_path" | awk '{ print $1 }')"
migration_count="$(awk 'END { print NR }' "$manifest_file")"
case "$migration_count" in
  ''|*[!0-9]*) fail "journal migration count is invalid" ;;
esac

# Build one psql input file with the complete migration chain inside one outer
# transaction. If a later migration fails, PostgreSQL rolls back the earlier
# files and their Drizzle records too. The completion marker is inserted last,
# so Compose cannot report this volume healthy after a partial chain.
{
  printf '%s\n' "BEGIN;"
  cat <<'SQL'
CREATE SCHEMA IF NOT EXISTS drizzle;
CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
  id SERIAL PRIMARY KEY,
  hash TEXT NOT NULL,
  created_at BIGINT
);
CREATE TABLE drizzle.analytics_bootstrap_state (
  bootstrap_name TEXT PRIMARY KEY CHECK (bootstrap_name = 'analytics_store'),
  journal_sha256 TEXT NOT NULL CHECK (journal_sha256 ~ '^[a-f0-9]{64}$'),
  migration_count INTEGER NOT NULL CHECK (migration_count > 0),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
SQL

  while IFS="$(printf '\t')" read -r migration_millis migration_tag; do
    case "$migration_millis" in
      ''|*[!0-9]*) fail "invalid migration timestamp for $migration_tag" ;;
    esac

    migration_path="$migrations_dir/$migration_tag.sql"
    if [ ! -r "$migration_path" ]; then
      fail "journaled migration $migration_tag is unavailable"
    fi

    # The outer transaction is the only transaction owner. A migration that
    # declares its own boundary could commit an incomplete chain early.
    if grep -Eiq '^[[:space:]]*(BEGIN|COMMIT)[[:space:]]*;' "$migration_path"; then
      fail "migration $migration_tag must not declare BEGIN or COMMIT"
    fi

    migration_hash="$(sha256sum "$migration_path" | awk '{ print $1 }')"
    printf '\\i %s\n' "$migration_path"
    printf "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('%s', %s);\n" \
      "$migration_hash" "$migration_millis"
  done < "$manifest_file"

  printf "INSERT INTO drizzle.analytics_bootstrap_state (bootstrap_name, journal_sha256, migration_count) VALUES ('analytics_store', '%s', %s);\n" \
    "$journal_hash" "$migration_count"
  printf '%s\n' "COMMIT;"
} > "$bootstrap_sql_file"

if ! run_psql --file="$bootstrap_sql_file"; then
  fail "migration chain did not apply atomically"
fi

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const migrationsDirectory = resolve(root, "packages/analytics-store/migrations");
const journalPath = resolve(migrationsDirectory, "meta/_journal.json");
const composePath = resolve(root, "infra/analytics/compose.yml");
const initHookPath = resolve(root, "infra/analytics/init-analytics-store.sh");
const environmentExamplePath = resolve(root, "infra/analytics/.env.example");
const composeReadmePath = resolve(root, "infra/analytics/README.md");
const storeReadmePath = resolve(root, "packages/analytics-store/README.md");
const operationsRunbookPath = resolve(
  root,
  "docs/runbooks/ticketpay-analytics-store-operations.md"
);
const drizzleConfigPath = resolve(root, "packages/analytics-store/drizzle.config.ts");
const hardenDatabaseAccessPath = resolve(root, "infra/analytics/harden-database-access.sql");
const provisionApplicationLoginPath = resolve(
  root,
  "infra/analytics/provision-application-login.sql"
);
const purgeTerminalProjectionsPath = resolve(
  root,
  "infra/analytics/purge-terminal-ingest-projections.sql"
);

const fail = (message) => {
  throw new Error(`Analytics migration layout: ${message}`);
};

const readText = (path) => readFileSync(path, "utf8");
const journal = JSON.parse(readText(journalPath));

if (journal.dialect !== "postgresql") fail("journal dialect must be postgresql");
if (!Array.isArray(journal.entries) || journal.entries.length === 0)
  fail("journal must have at least one entry");

const tagPattern = /^\d{4}_[a-z0-9_]+$/;
const journalTags = new Set();
const journalTimes = new Set();
let previousTimestamp = -1;
const hashes = [];

for (const [position, entry] of journal.entries.entries()) {
  if (entry.idx !== position) fail(`entry ${position} must have idx ${position}`);
  if (typeof entry.tag !== "string" || !tagPattern.test(entry.tag))
    fail(`entry ${position} has an unsafe migration tag`);
  if (!Number.isSafeInteger(entry.when) || entry.when <= previousTimestamp)
    fail(`entry ${entry.tag} must have a strictly increasing safe timestamp`);
  if (journalTags.has(entry.tag)) fail(`migration tag ${entry.tag} is duplicated`);
  if (journalTimes.has(entry.when)) fail(`migration timestamp ${entry.when} is duplicated`);

  const migrationPath = resolve(migrationsDirectory, `${entry.tag}.sql`);
  const migration = readText(migrationPath);
  if (/^\s*(?:BEGIN|COMMIT)\s*;/im.test(migration))
    fail(`${entry.tag} owns a transaction; Drizzle and the Compose hook own it instead`);

  hashes.push(`${entry.tag}:${createHash("sha256").update(migration).digest("hex")}`);
  journalTags.add(entry.tag);
  journalTimes.add(entry.when);
  previousTimestamp = entry.when;
}

const migrationFiles = readdirSync(migrationsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /^\d{4}_[a-z0-9_]+\.sql$/.test(entry.name))
  .map((entry) => entry.name.slice(0, -4))
  .sort();

for (const tag of migrationFiles) {
  if (!journalTags.has(tag)) fail(`${tag}.sql exists but is not in meta/_journal.json`);
}
for (const tag of journalTags) {
  if (!migrationFiles.includes(tag)) fail(`${tag} is journaled but has no SQL file`);
}

const compose = readText(composePath);
for (const requiredSnippet of [
  "./init-analytics-store.sh:/docker-entrypoint-initdb.d/00-init-analytics-store.sh:ro",
  "./bootstrap-roles.sql:/opt/openbeatz/bootstrap/bootstrap-roles.sql:ro",
  "../../packages/analytics-store/migrations:/opt/openbeatz/migrations:ro"
]) {
  if (!compose.includes(requiredSnippet)) fail(`Compose is missing ${requiredSnippet}`);
}
if (/migrations\/000\d_/i.test(compose))
  fail("Compose must not hard-code individual migration filenames");
if (!compose.includes("drizzle.analytics_bootstrap_state"))
  fail("Compose health check must require a completed analytics bootstrap marker");

const initHook = readText(initHookPath);
for (const requiredSnippet of [
  "drizzle.__drizzle_migrations",
  "sha256sum",
  'journal_path="$migrations_dir/meta/_journal.json"',
  "printf '\\\\i %s\\n' \"$migration_path\"",
  "must not declare BEGIN or COMMIT",
  'bootstrap_sql_file="$(mktemp)"',
  "CREATE TABLE drizzle.analytics_bootstrap_state",
  "INSERT INTO drizzle.analytics_bootstrap_state",
  'run_psql --file="$bootstrap_sql_file"'
]) {
  if (!initHook.includes(requiredSnippet)) fail(`init hook is missing ${requiredSnippet}`);
}
if (initHook.includes('run_psql --set="migration_hash='))
  fail("init hook must apply the entire migration chain through one psql transaction");

const environmentExample = readText(environmentExamplePath);
for (const requiredKey of ["POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_PORT"]) {
  if (!new RegExp(`^${requiredKey}=.+$`, "m").test(environmentExample))
    fail(`environment example is missing ${requiredKey}`);
}

const drizzleConfig = readText(drizzleConfigPath);
if (!drizzleConfig.includes("ANALYTICS_MIGRATIONS_DATABASE_URL"))
  fail("Drizzle config must require a dedicated migration-owner URL");

for (const [label, documentation] of [
  ["Compose README", readText(composeReadmePath)],
  ["store README", readText(storeReadmePath)]
]) {
  if (!documentation.includes("ANALYTICS_MIGRATIONS_DATABASE_URL"))
    fail(`${label} must name the migration-owner URL`);
}

const reportingAndRetentionMigration = readText(
  resolve(migrationsDirectory, "0007_reporting_health_and_retention.sql")
);
for (const requiredSnippet of [
  "shop_display_name",
  "checked_in_ticket_count",
  "data_freshness_at",
  "latest_cycle_status",
  "expected_event_count",
  "discovered_event_count",
  "CREATE TABLE security.maintenance_audit",
  "CREATE OR REPLACE FUNCTION analytics.purge_terminal_ingest_projections",
  "SECURITY DEFINER",
  "REVOKE ALL ON FUNCTION analytics.purge_terminal_ingest_projections"
]) {
  if (!reportingAndRetentionMigration.includes(requiredSnippet))
    fail(`0007 reporting/retention migration is missing ${requiredSnippet}`);
}
if (
  reportingAndRetentionMigration.includes(
    "GRANT EXECUTE ON FUNCTION analytics.purge_terminal_ingest_projections"
  )
)
  fail("0007 must not grant the owner-only terminal staging purge to an application role");

const financePeriodMigration = readText(
  resolve(migrationsDirectory, "0008_finance_period_observed.sql")
);
for (const requiredSnippet of [
  "analytics.ticketpay_provider_observed_amount",
  "provider.period_start >= p_period_start",
  "provider.period_end <= p_period_end",
  "SECURITY INVOKER",
  "REVOKE ALL ON FUNCTION analytics.ticketpay_provider_observed_amount",
  "GRANT EXECUTE ON FUNCTION analytics.ticketpay_provider_observed_amount",
  "TO analytics_admin_api"
]) {
  if (!financePeriodMigration.includes(requiredSnippet))
    fail(`0008 finance-period migration is missing ${requiredSnippet}`);
}

const authEpochMigration = readText(
  resolve(migrationsDirectory, "0010_auth_epoch_login_completion.sql")
);
for (const requiredSnippet of [
  "ADD COLUMN auth_epoch BIGINT NOT NULL DEFAULT 1",
  "CHECK (auth_epoch >= 1)",
  "Monotonic credential epoch"
]) {
  if (!authEpochMigration.includes(requiredSnippet))
    fail(`0010 auth-epoch migration is missing ${requiredSnippet}`);
}

const sessionAuthEpochMigration = readText(
  resolve(migrationsDirectory, "0011_session_auth_epoch_revocation.sql")
);
for (const requiredSnippet of [
  "ADD COLUMN auth_epoch BIGINT NOT NULL DEFAULT 1",
  "CHECK (auth_epoch >= 1)",
  "session lookup requires equality"
]) {
  if (!sessionAuthEpochMigration.includes(requiredSnippet))
    fail(`0011 session-auth-epoch migration is missing ${requiredSnippet}`);
}

const allVisibleScopeMigration = readText(
  resolve(migrationsDirectory, "0013_restore_all_visible_event_scope.sql")
);
for (const requiredSnippet of [
  "ALTER COLUMN event_scope SET DEFAULT 'all_visible_events'",
  "Existing policy rows retain their recorded event",
  "GRANT USAGE ON SCHEMA security TO analytics_writer"
]) {
  if (!allVisibleScopeMigration.includes(requiredSnippet))
    fail(`0013 all-visible scope migration is missing ${requiredSnippet}`);
}
if (allVisibleScopeMigration.includes("UPDATE analytics.tp_scope_policy"))
  fail("0013 must preserve historical scope-policy rows instead of rewriting them");

const hardeningScript = readText(hardenDatabaseAccessPath);
for (const requiredSnippet of [
  'REVOKE ALL ON DATABASE :"analytics_database" FROM PUBLIC',
  'GRANT CONNECT ON DATABASE :"analytics_database"',
  "analytics_writer, analytics_reader, analytics_admin_api, analytics_live_proxy"
]) {
  if (!hardeningScript.includes(requiredSnippet))
    fail(`database hardening script is missing ${requiredSnippet}`);
}

const provisionLoginScript = readText(provisionApplicationLoginPath);
for (const requiredSnippet of [
  'CREATE ROLE :"analytics_application_login"',
  "NOBYPASSRLS",
  'REVOKE ALL ON DATABASE :"analytics_database" FROM :"analytics_application_login"',
  'GRANT :"analytics_application_role" TO :"analytics_application_login"',
  '\\password :"analytics_application_login"'
]) {
  if (!provisionLoginScript.includes(requiredSnippet))
    fail(`application login provisioning script is missing ${requiredSnippet}`);
}

const retentionScript = readText(purgeTerminalProjectionsPath);
for (const requiredSnippet of [
  "caller_owns_routine",
  "analytics.purge_terminal_ingest_projections",
  "analytics_maintenance_script_sha256"
]) {
  if (!retentionScript.includes(requiredSnippet))
    fail(`terminal projection retention script is missing ${requiredSnippet}`);
}

const operationsRunbook = readText(operationsRunbookPath);
for (const requiredSnippet of [
  "ANALYTICS_MIGRATIONS_DATABASE_URL",
  "harden-database-access.sql",
  "purge-terminal-ingest-projections.sql",
  "security.maintenance_audit"
]) {
  if (!operationsRunbook.includes(requiredSnippet))
    fail(`operations runbook is missing ${requiredSnippet}`);
}

process.stdout.write(
  `Validated ${journal.entries.length} journaled PostgreSQL migrations and Compose bootstrap metadata.\n${hashes.join("\n")}\n`
);

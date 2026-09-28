import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationPath = (name: string) => resolve(packageRoot, "migrations", name);

describe("independent OpenBeatz Store migrations", () => {
  it("creates canonical master, link, ledger, analytics, and sync layers without direct GET/TicketPAY database dependencies", async () => {
    const foundation = await readFile(migrationPath("0000_openbeatz_store.sql"), "utf8");

    for (const table of [
      "ob_customer",
      "ob_item",
      "ob_event",
      "ob_source_observation",
      "ob_customer_source_link",
      "ob_item_source_link",
      "ob_posting_line"
    ])
      expect(foundation).toContain(
        `"${table.startsWith("ob_posting") ? "openbeatz_ledger" : table.startsWith("ob_source") || table.includes("source_link") ? "openbeatz_link" : "openbeatz"}"."${table}"`
      );

    const sourceRelations = await readFile(migrationPath("0003_source_relationships.sql"), "utf8");

    expect(sourceRelations).toContain('"openbeatz_link"."ob_source_relation"');
    expect(foundation).toContain('CREATE SEQUENCE "openbeatz"."ob_customer_no_seq"');
    expect(foundation).toContain(
      'CREATE SEQUENCE "openbeatz_ledger"."ob_posting_line_entry_no_seq"'
    );
    const allMigrations = await Promise.all(
      [
        "0000_openbeatz_store.sql",
        "0001_openbeatz_store_operational_guards.sql",
        "0002_openbeatz_store_reader_view_permissions.sql",
        "0003_source_relationships.sql",
        "0004_null_distinct_keys.sql",
        "0005_source_bridge.sql",
        "0006_identity_resolution.sql"
      ].map((name) => readFile(migrationPath(name), "utf8"))
    );
    const migrationSql = allMigrations.join("\n");

    expect(migrationSql).not.toContain('REFERENCES "get"');
    expect(migrationSql).not.toContain('REFERENCES "ticketpay"');
  });

  it("installs reviewable master links, RLS, append-only postings, and controlled unified views", async () => {
    const guards = await readFile(
      migrationPath("0001_openbeatz_store_operational_guards.sql"),
      "utf8"
    );

    expect(guards).toContain("ob_customer_no_seq");
    expect(guards).toContain("ob_posting_line_entry_no_seq");
    expect(guards).toContain("ob_active_customer_source_link_unique");
    const sourceRelations = await readFile(migrationPath("0003_source_relationships.sql"), "utf8");
    expect(sourceRelations).toContain("ob_posting_line_canonical_link_valid");
    expect(sourceRelations).toContain("ob_source_capability_import_valid");
    expect(guards).toContain("ENABLE ROW LEVEL SECURITY");
    expect(guards).toContain("openbeatz_ledger.reject_posting_mutation");
    expect(guards).toContain("v_openbeatz_customer_overview");
    expect(guards).toContain("v_openbeatz_finance_report");
    expect(guards).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("allows the one controlled TicketPAY-to-GET ticket bridge and nothing broader", async () => {
    const bridge = await readFile(migrationPath("0005_source_bridge.sql"), "utf8");
    const relations = await readFile(migrationPath("0003_source_relationships.sql"), "utf8");

    expect(bridge).toContain('CREATE TABLE "openbeatz_link"."ob_source_bridge"');
    expect(bridge).toContain("from ticketpay:tickets to get:tickets");
    expect(bridge).toContain("ob_active_source_bridge_from_unique");
    expect(bridge).toContain("ob_source_bridge_manual_evidence_valid");
    expect(bridge).toContain(
      "ALTER TABLE openbeatz_link.ob_source_bridge FORCE ROW LEVEL SECURITY"
    );
    expect(bridge).toContain("openbeatz_link.has_bridged_master_link");
    expect(bridge).toContain("'get:transaction_items'");
    // Source-internal relations keep rejecting any cross-system edge.
    expect(relations).toContain("A source relation may not cross source systems");
    expect(bridge).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("adds the identity-resolution layer with rule-verified links and a restricted schema", async () => {
    const identity = await readFile(migrationPath("0006_identity_resolution.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    for (const table of [
      "ob_identity_observation",
      "ob_identity_key",
      "ob_identity_key_stat",
      "ob_identity_edge",
      "ob_identity_cannot_link",
      "ob_identity_cluster",
      "ob_identity_cluster_member",
      "ob_customer_merge_log"
    ])
      expect(identity).toContain(`"openbeatz_identity"."${table}"`);
    expect(identity).toContain('"openbeatz"."ob_customer_identity"');
    expect(identity).toContain("ob_customer_source_link_rule_evidence_valid");
    expect(identity).toContain("'^identity-member:[0-9a-f-]{36}$'");
    expect(identity).toContain("ob_customer_merged_into_valid");
    expect(identity).toContain("ob_active_identity_observation_unique");
    expect(identity).toContain("ob_active_customer_identity_hmac_unique");
    expect(identity).toContain("ob_identity_edge_append_only");
    expect(identity).toContain("WHEN 'sso' THEN resource_value = 'sso:users'");
    expect(identity).toContain("v_openbeatz_identity_review_queue");
    expect(identity).toContain("v_openbeatz_customer_resolved");
    // The strict source_verified branch of the posting check stays unchanged.
    expect(identity).toContain(
      "($3 = ''source_verified'' AND relation.relation_method = ''source_verified'' AND link.link_method = ''source_verified'')"
    );
    // GDPR erasure is the only (tenant-scoped, definer) path that deletes identity keys.
    expect(identity).toContain(
      "FUNCTION openbeatz_identity.erase_observation(p_observation_row_id UUID)"
    );
    expect(identity).toContain(
      "FUNCTION openbeatz_identity.erase_customer(p_customer_row_id UUID)"
    );
    expect(identity).toContain("SECURITY DEFINER");
    expect(roles).toContain("GRANT EXECUTE ON FUNCTION openbeatz_identity.erase_observation(UUID)");
    // Retiring a link never needs its evidence any more.
    expect(identity).toContain("IF TG_OP = 'UPDATE' AND NEW.link_status <> 'active'");
    expect(identity).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    expect(roles).toContain("GRANT USAGE ON SCHEMA openbeatz_identity TO openbeatz_store_writer");
    expect(roles).not.toMatch(
      /(SCHEMA|IN SCHEMA) openbeatz_identity[^;]*TO openbeatz_store_reader/
    );
  });

  it("makes nullable analytics dimensions idempotent", async () => {
    const idempotency = await readFile(migrationPath("0004_null_distinct_keys.sql"), "utf8");

    expect(idempotency).toContain("UNIQUE NULLS NOT DISTINCT");
    expect(idempotency).toContain(
      "ob_item_daily_metric_tenant_date_item_event_system_currency_unique"
    );
    expect(idempotency).toContain(
      "ob_finance_reconciliation_tenant_event_system_period_revision_unique"
    );
  });

  it("ships independent reader and writer roles with views instead of broad reader table grants", async () => {
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");
    const readerViews = await readFile(
      migrationPath("0002_openbeatz_store_reader_view_permissions.sql"),
      "utf8"
    );

    expect(roles).toContain("openbeatz_store_writer");
    expect(roles).toContain("openbeatz_store_reader");
    expect(roles).toContain("v_openbeatz_customer_overview");
    expect(roles).not.toContain(
      "GRANT SELECT ON ALL TABLES IN SCHEMA openbeatz TO openbeatz_store_reader"
    );
    expect(readerViews).toContain("security_invoker = false");
  });
});

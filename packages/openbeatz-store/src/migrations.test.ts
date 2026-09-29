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
        "0006_identity_resolution.sql",
        "0007_event_master.sql",
        "0008_item_catalog.sql"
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
    // Since 0011 the writer no longer erases directly; the privacy officer runs requests.
    expect(roles).not.toMatch(/GRANT EXECUTE ON FUNCTION openbeatz_identity\.erase_observation/);
    expect(roles).toContain(
      "REVOKE EXECUTE ON FUNCTION openbeatz_identity.erase_observation(UUID)"
    );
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

  it("keeps the migration journal and snapshots consistent", async () => {
    const journal = JSON.parse(
      await readFile(resolve(packageRoot, "migrations/meta/_journal.json"), "utf8")
    ) as { entries: { idx: number; tag: string; when: number }[] };
    expect(journal.entries.map((entry) => entry.idx)).toEqual(
      journal.entries.map((_, index) => index)
    );
    expect(journal.entries.slice(-4).map((entry) => entry.tag)).toEqual([
      "0008_item_catalog",
      "0009_multi_hop_links",
      "0010_analytics_foundation",
      "0011_customer_card"
    ]);
    const whens = journal.entries.map((entry) => entry.when);
    expect([...whens].sort((a, b) => a - b)).toEqual(whens);
    for (const entry of journal.entries)
      await expect(readFile(migrationPath(`${entry.tag}.sql`), "utf8")).resolves.toBeTruthy();

    const snapshot = async (tag: string) =>
      JSON.parse(await readFile(migrationPath(`meta/${tag}_snapshot.json`), "utf8")) as {
        id: string;
        prevId: string;
        tables: Record<string, { columns: Record<string, unknown> }>;
      };
    const [identity, eventMaster, itemCatalog, multiHop, analyticsFoundation, customerCard] =
      await Promise.all(["0006", "0007", "0008", "0009", "0010", "0011"].map(snapshot));
    expect(eventMaster?.prevId).toBe(identity?.id);
    expect(itemCatalog?.prevId).toBe(eventMaster?.id);
    expect(multiHop?.prevId).toBe(itemCatalog?.id);
    expect(analyticsFoundation?.prevId).toBe(multiHop?.id);
    expect(customerCard?.prevId).toBe(analyticsFoundation?.id);
    expect(Object.keys(customerCard?.tables ?? {})).toEqual(
      expect.arrayContaining([
        "openbeatz.ob_customer_attribute_entry",
        "openbeatz_identity.ob_observation_attribute",
        "openbeatz_link.ob_customer_odoo_link"
      ])
    );
    expect(Object.keys(analyticsFoundation?.tables ?? {})).toEqual(
      expect.arrayContaining([
        "openbeatz_sync.ob_calc_run",
        "openbeatz_analytics.ob_fact_sales_order",
        "openbeatz_analytics.ob_calc_partition_current"
      ])
    );
    expect(Object.keys(multiHop?.tables ?? {})).toContain("openbeatz.ob_chip_session");
    expect(Object.keys(itemCatalog?.tables["openbeatz.ob_item"]?.columns ?? {})).not.toContain(
      "base_unit"
    );
  });

  it("adds the event master with edition checks and a GiST exclusion (0007)", async () => {
    const events = await readFile(migrationPath("0007_event_master.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    for (const table of ["ob_festival", "ob_venue", "ob_event_day"])
      expect(events).toContain(`"openbeatz"."${table}"`);
    expect(events).toContain('"openbeatz_link"."ob_event_reference"');
    expect(events).toContain("CREATE EXTENSION IF NOT EXISTS btree_gist");
    expect(events).toContain("ob_event_reference_active_window_excl");
    expect(events).toContain("ob_event_festival_edition_valid");
    expect(events).toContain("ob_event_edition_code_unique");
    expect(events).toContain("ob_event_reference_rule_evidence_valid");
    expect(events).toContain("'^rule:[^[:space:]]'");
    expect(events).toMatch(/\('openbeatz_link', 'ob_event_reference'\)/);
    expect(events).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    expect(roles).toContain("openbeatz_analytics.v_openbeatz_event_reference");
  });

  it("adds the item catalog with reference rules, split resolution and posting matrices (0008)", async () => {
    const catalog = await readFile(migrationPath("0008_item_catalog.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    for (const table of [
      "ob_item_variant",
      "ob_item_category",
      "ob_item_attribute",
      "ob_item_attribute_value",
      "ob_item_variant_attribute",
      "ob_item_sales_price",
      "ob_item_package_component",
      "ob_price_phase",
      "ob_allotment",
      "ob_unit_of_measure",
      "ob_issue_type"
    ])
      expect(catalog).toContain(`"openbeatz"."${table}"`);
    for (const table of [
      "ob_item_reference",
      "ob_item_mapping_rule",
      "ob_item_mapping_review",
      "ob_source_category_map"
    ])
      expect(catalog).toContain(`"openbeatz_link"."${table}"`);
    for (const table of [
      "ob_product_posting_group",
      "ob_vat_product_posting_group",
      "ob_business_posting_group",
      "ob_vat_business_posting_group",
      "ob_general_posting_setup",
      "ob_vat_posting_setup"
    ])
      expect(catalog).toContain(`"openbeatz_ledger"."${table}"`);
    // Plan corrections: separate item resolution, rule_verified, reference path, review status.
    expect(catalog).toContain("ob_posting_line_item_resolution_valid");
    expect(catalog).toContain(
      "ob_item_status_valid CHECK (status IN ('active', 'inactive', 'archived', 'review'))"
    );
    expect(catalog).toContain("ob_item_mapping_rule_auto_link_valid");
    expect(catalog).toContain("ob_item_reference_rule_evidence_valid");
    expect(catalog).toContain("ob_item_reference_live_key_unique");
    expect(catalog).toContain("openbeatz_ledger.item_reference_proves_line");
    expect(catalog).toContain("CREATE FUNCTION openbeatz_link.has_master_link(");
    expect(catalog).toContain("'get:position_keys', 'get:ticket_types'");
    expect(catalog).toContain("CREATE CONSTRAINT TRIGGER ob_item_variant_rules");
    expect(catalog).toContain("openbeatz.category_allows_admission");
    // The strict source_verified tier of the master-link check stays unchanged.
    expect(catalog).toContain(
      "($3 = ''source_verified'' AND relation.relation_method = ''source_verified'' AND link.link_method = ''source_verified'')"
    );
    expect(catalog).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    expect(roles).toContain("openbeatz_ledger.ob_general_posting_setup");
    expect(roles).toContain("openbeatz_analytics.v_openbeatz_item_catalog");
    expect(roles).not.toMatch(
      /ON ALL TABLES IN SCHEMA openbeatz(_link|_ledger)? TO openbeatz_store_reader/
    );
  });

  it("checks master links along whitelisted multi-hop paths (0009)", async () => {
    const links = await readFile(migrationPath("0009_multi_hop_links.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    expect(links).toContain('"openbeatz"."ob_chip_session"');
    expect(links).toContain("'tag_session'");
    expect(links).toContain("CREATE OR REPLACE FUNCTION openbeatz_link.master_link_path_steps()");
    expect(links).toContain("CREATE OR REPLACE FUNCTION openbeatz_link.has_master_link(");
    expect(links).toContain("WHERE walk.step_no < 4");
    expect(links).toContain("step.hop = ''bridge''");
    expect(links).toContain(
      "openbeatz_link.link_path_tier_ok($3, walk.hop_methods, link.link_method)"
    );
    // The whitelist names the four chains of the audit (B4).
    for (const path of ["TP-TICKET-ORDER", "TP-FEE-ORDER", "GET-ITEM-CHIP", "GET-TX-CHIP"])
      expect(links).toContain(`'${path}'`);
    expect(links).toContain("CREATE TRIGGER ob_source_bridge_event_valid");
    expect(links).toContain("CREATE TRIGGER ob_event_source_link_bridge_event_valid");
    expect(links).toContain("ALTER TABLE openbeatz.ob_chip_session FORCE ROW LEVEL SECURITY");
    expect(links).toContain("transaction_relation.relation_kind = 'tag_session'");
    expect(links).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    expect(roles).toContain("openbeatz_analytics.v_openbeatz_chip_session");
  });

  it("adds the analytics foundation with fenced runs, gated publication and immutable facts (0010)", async () => {
    const foundation = await readFile(migrationPath("0010_analytics_foundation.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    for (const table of [
      "ob_fact_sales_order",
      "ob_fact_ticket_line",
      "ob_fact_fee_line",
      "ob_fact_payment",
      "ob_fact_pos_line",
      "ob_fact_credit_movement",
      "ob_fact_checkin_event",
      "ob_fact_admission",
      "ob_fact_chip_session",
      "ob_calc_partition_current",
      "ob_kpi_calc_version",
      "ob_kpi_calc_version_rfm_map",
      "ob_kpi_definition",
      "ob_quality_check",
      "ob_quality_check_result",
      "ob_source_control_total",
      "ob_edition_data_coverage",
      "ob_dim_date",
      "ob_dim_hour"
    ])
      expect(foundation).toContain(`"openbeatz_analytics"."${table}"`);
    for (const table of ["ob_calc_run", "ob_calc_run_partition"])
      expect(foundation).toContain(`"openbeatz_sync"."${table}"`);
    expect(foundation).toContain('"openbeatz"."ob_amount_type"');
    expect(foundation).toContain(
      "CREATE OR REPLACE FUNCTION openbeatz_analytics.publish_calc_run("
    );
    expect(foundation).toContain("CREATE OR REPLACE FUNCTION openbeatz_analytics.purge_calc_run(");
    expect(foundation).toContain(
      "CREATE OR REPLACE FUNCTION openbeatz_analytics.ob_business_date("
    );
    expect(foundation).toContain("ob_kpi_calc_version_default_unique");
    expect(foundation).toContain("ob_event_business_day_cutoff_check");
    expect(foundation).toContain("security_barrier = true, security_invoker = false");
    expect(foundation).toContain("ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY");
    expect(foundation).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    for (const role of [
      "openbeatz_analytics_job",
      "openbeatz_analytics_reader",
      "openbeatz_report_reader"
    ])
      expect(roles).toContain(role);
    expect(roles).toContain("openbeatz_analytics.v_fact_sales_order");
    expect(roles).toMatch(/REVOKE INSERT, UPDATE ON openbeatz_analytics\.ob_fact_sales_order/);
  });
  it("adds the customer card with guarded privacy fields, ledgers and views (0011)", async () => {
    const card = await readFile(migrationPath("0011_customer_card.sql"), "utf8");
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    for (const table of [
      "openbeatz_identity.ob_observation_attribute",
      "openbeatz.ob_customer_attribute_entry",
      "openbeatz.ob_customer_consent_projection",
      "openbeatz.ob_customer_engagement_entry",
      "openbeatz.ob_privacy_request"
    ]) {
      const [schema, name] = table.split(".");
      expect(card).toContain(`"${schema}"."${name}"`);
      expect(card).toContain(`('${schema}', '${name}')`);
    }
    expect(card).toContain("FORCE ROW LEVEL SECURITY");
    expect(card).toContain("CREATE POLICY tenant_isolation");
    for (const fragment of [
      "FUNCTION openbeatz.execute_privacy_request(p_request_row_id UUID)",
      "FUNCTION openbeatz.build_access_report(p_customer_no BIGINT)",
      "FUNCTION openbeatz_identity.derive_customer_attribute_candidates(p_calc_run_row_id UUID)",
      "FUNCTION openbeatz.privacy_request_active()",
      "v_customer_card",
      "v_customer_card_restricted",
      "v_customer_consent_current",
      "v_customer_reachability_preview",
      "v_customer_engagement_current",
      "v_customer_kpi_latest",
      "v_customer_edition_timeline"
    ])
      expect(card).toContain(fragment);
    expect(card).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
    // No view of the card exposes identity keys.
    expect(card).not.toMatch(/key_hmac[^;]*FROM openbeatz_analytics\.v_customer_card/);

    for (const role of [
      "openbeatz_profile_writer",
      "openbeatz_consent_projector",
      "openbeatz_segment_admin",
      "openbeatz_marketing_reader",
      "openbeatz_privacy_officer"
    ])
      expect(roles).toContain(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER`);
    expect(roles).toMatch(
      /REVOKE INSERT, UPDATE ON openbeatz\.ob_customer_attribute_entry[\s\S]*FROM openbeatz_store_writer/
    );
    expect(roles).toContain("GRANT EXECUTE ON FUNCTION openbeatz.execute_privacy_request(UUID)");
    expect(roles).not.toMatch(/v_customer_card_restricted TO openbeatz_marketing_reader/);
    // The revokes follow the blanket grants, so they win.
    expect(
      roles.indexOf("REVOKE INSERT, UPDATE ON openbeatz.ob_customer_attribute_entry")
    ).toBeGreaterThan(roles.lastIndexOf("GRANT SELECT, INSERT, UPDATE ON ALL TABLES"));
  });
});

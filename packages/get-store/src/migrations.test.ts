import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationPath = (name: string) => resolve(packageRoot, "migrations", name);

describe("independent GET Store migrations", () => {
  it("creates source, history, ledger, analytics, and sync layers without Odoo or TicketPAY schemas", async () => {
    const foundation = await readFile(migrationPath("0000_get_store.sql"), "utf8");

    for (const table of [
      "get_project",
      "get_company",
      "get_product",
      "get_ticket",
      "get_transaction",
      "get_tag_assignment",
      "get_ticket_validation",
      "get_tag_state",
      "get_tag_overview"
    ])
      expect(foundation).toContain(`"get"."${table}"`);

    expect(foundation).toContain('CREATE SCHEMA "get_history"');
    expect(foundation).toContain('CREATE SCHEMA "get_ledger"');
    expect(foundation).toContain('CREATE SEQUENCE "get_ledger"."get_posting_line_entry_no_seq"');
    expect(foundation).not.toContain('CREATE SCHEMA "ticketpay"');
    expect(foundation).not.toContain('CREATE SCHEMA "analytics"');
  });

  it("installs restricted-scope checks, RLS, append-only postings, and controlled views", async () => {
    const guards = await readFile(migrationPath("0001_get_store_operational_guards.sql"), "utf8");

    expect(guards).toContain("get_posting_line_entry_no_seq");
    expect(guards).toContain("restricted_fetch_verified");
    expect(guards).toContain("get_resource_capability_import_valid");
    const selectorPolicy = await readFile(
      migrationPath("0003_sensitive_selector_policy.sql"),
      "utf8"
    );
    expect(selectorPolicy).toContain("get_resource_capability_sensitive_selector_valid");
    expect(guards).toContain("ENABLE ROW LEVEL SECURITY");
    expect(guards).toContain("get_ledger.reject_posting_mutation");
    expect(guards).toContain("v_get_project_overview");
    expect(guards).toContain("v_get_finance_daily");
    expect(guards).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("makes nullable scope and currency keys idempotent", async () => {
    const idempotency = await readFile(migrationPath("0004_null_distinct_keys.sql"), "utf8");

    expect(idempotency).toContain("UNIQUE NULLS NOT DISTINCT");
    expect(idempotency).toContain("get_sync_cursor_tenant_resource_project_unique");
    expect(idempotency).toContain("get_project_daily_metric_tenant_date_project_currency_unique");
  });

  it("mirrors documented transaction positions with tenant isolation", async () => {
    const items = await readFile(migrationPath("0005_transaction_items.sql"), "utf8");

    expect(items).toContain('CREATE TABLE "get"."get_transaction_item"');
    expect(items).toContain('ADD COLUMN "tag_session_hmac" text');
    expect(items).toContain("get_transaction_tag_session_hmac_valid");
    expect(items).toMatch(/get_source_record_resource_valid[\s\S]*'transaction_items'/);
    expect(items).toContain("ALTER TABLE get.get_transaction_item FORCE ROW LEVEL SECURITY");
    expect(items).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("marks master data derived from movements and keeps provider rows strict", async () => {
    const derived = await readFile(migrationPath("0006_derived_master_data.sql"), "utf8");

    for (const table of ["get_product", "get_product_variant", "get_site", "get_unit"])
      expect(derived).toContain(
        `ALTER TABLE "get"."${table}" ADD COLUMN "derivation" text DEFAULT 'provider' NOT NULL`
      );
    expect(derived).toContain("CHECK (derivation IN ('provider', 'transaction_items'))");
    expect(derived).toContain("CHECK (derivation IN ('provider', 'transactions'))");
    expect(derived).toContain("get_product_variant_provider_flags_check");
    expect(derived).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("links account-wide tax rates to every project that uses them", async () => {
    const rates = await readFile(migrationPath("0007_tax_rate_projects.sql"), "utf8");

    expect(rates).toContain('CREATE TABLE "get"."get_tax_rate_project"');
    expect(rates).toContain("get_tax_rate_project_tenant_pair_unique");
    expect(rates.indexOf('INSERT INTO "get"."get_tax_rate_project"')).toBeLessThan(
      rates.indexOf('DROP COLUMN "project_source_id"')
    );
    expect(rates).toContain("ALTER TABLE get.get_tax_rate_project FORCE ROW LEVEL SECURITY");
    // The copy reads get_tax_rate: FORCE is lifted before it and restored before the column goes away (audit M2).
    expect(rates).toContain("SET LOCAL lock_timeout");
    expect(rates.indexOf("ALTER TABLE get.get_tax_rate NO FORCE ROW LEVEL SECURITY")).toBeLessThan(
      rates.indexOf('INSERT INTO "get"."get_tax_rate_project"')
    );
    expect(rates.indexOf("ALTER TABLE get.get_tax_rate FORCE ROW LEVEL SECURITY")).toBeLessThan(
      rates.indexOf('DROP COLUMN "project_source_id"')
    );
  });

  it("repairs tax rate links lost by a 0007 that ran under forced RLS (audit M2)", async () => {
    const repair = await readFile(
      migrationPath("0009_tax_rate_project_backfill_repair.sql"),
      "utf8"
    );

    expect(repair).toContain("SET LOCAL lock_timeout");
    for (const table of ["get_tax_rate", "get_tax_rate_project", "get_project"]) {
      expect(repair.indexOf(`ALTER TABLE get.${table} NO FORCE ROW LEVEL SECURITY`)).toBeLessThan(
        repair.indexOf("INSERT INTO get.get_tax_rate_project")
      );
      expect(repair.indexOf(`ALTER TABLE get.${table} FORCE ROW LEVEL SECURITY`)).toBeGreaterThan(
        repair.indexOf("RAISE WARNING")
      );
    }
    expect(repair).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("removes plain text from tickets and positions and stores payments (audit H1, B7)", async () => {
    const fields = await readFile(migrationPath("0008_ticket_transaction_fields.sql"), "utf8");

    expect(fields).toContain('ADD COLUMN "ticket_barcode_hmac" text');
    expect(fields).toContain("get_transaction_item_tenant_ticket_barcode_idx");
    expect(fields).toContain("get_transaction_item_validation_without_ean");
    expect(fields).toContain("get_transaction_item_name_without_tag_number");
    expect(fields).toContain("get_ticket_source_name_valid");
    expect(fields).toContain("get_ticket_type_name_integration_only");
    for (const column of ["payment_name", "payment_provider", "payment_brand", "payment_variant"])
      expect(fields).toContain(`ADD COLUMN "${column}" text`);
    // The flag is filled before the clear company name disappears.
    expect(fields.indexOf("SET has_company_name")).toBeLessThan(
      fields.indexOf('DROP COLUMN "holder_company_name"')
    );
    expect(fields.indexOf("SET source_name = 'manual'")).toBeLessThan(
      fields.indexOf("get_ticket_source_name_valid")
    );
    // Backfills lift FORCE RLS for the owner and restore it (owner without BYPASSRLS).
    for (const table of ["get_ticket", "get_transaction_item"]) {
      expect(fields.indexOf(`ALTER TABLE get.${table} NO FORCE ROW LEVEL SECURITY`)).toBeLessThan(
        fields.indexOf("UPDATE get.")
      );
      expect(fields.indexOf(`ALTER TABLE get.${table} FORCE ROW LEVEL SECURITY`)).toBeGreaterThan(
        fields.lastIndexOf("UPDATE get.")
      );
    }
    // Chip numbers are scrubbed only in chip positions; clear EANs only on products.
    expect(fields).toContain("get_transaction_item_product_ean_types");
    expect(fields).toMatch(
      /item_type IN \('MoneyTransfer', 'TagRestoreToNewTagDest', 'TagRestoreToNewTagSrc'\)\s+AND name ~/
    );
    expect(fields).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("ships independent reader and writer roles without a direct base-table reader grant", async () => {
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");
    const readerViews = await readFile(
      migrationPath("0002_get_store_reader_view_permissions.sql"),
      "utf8"
    );

    expect(roles).toContain("get_store_writer");
    expect(roles).toContain("get_store_reader");
    expect(roles).toContain("v_get_project_overview");
    expect(roles).not.toContain("GRANT SELECT ON ALL TABLES IN SCHEMA get TO get_store_reader");
    expect(readerViews).toContain("security_invoker = false");
  });
});

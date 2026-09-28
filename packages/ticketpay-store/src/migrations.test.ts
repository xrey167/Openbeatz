import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationPath = (name: string) => resolve(packageRoot, "migrations", name);

describe("independent TicketPAY Store migrations", () => {
  it("creates source, history, ledger, analytics, and sync layers without the legacy analytics schema", async () => {
    const foundation = await readFile(migrationPath("0000_ticketpay_store.sql"), "utf8");

    for (const table of [
      "tp_shop",
      "tp_event",
      "tp_product",
      "tp_campaign",
      "tp_shop_order",
      "tp_transaction",
      "tp_ticket",
      "tp_sold_article",
      "tp_cancellation",
      "tp_visitor_snapshot",
      "tp_employee",
      "tp_voucher",
      "tp_donation",
      "tp_fee"
    ])
      expect(foundation).toContain(`"ticketpay"."${table}"`);

    expect(foundation).toContain('CREATE SCHEMA "ticketpay_ledger"');
    expect(foundation).toContain('CREATE SCHEMA "ticketpay_analytics"');
    expect(foundation).not.toContain('CREATE SCHEMA "analytics"');
  });

  it("installs tenant isolation, immutable entries, generated entry numbers, and controlled analytics views", async () => {
    const guards = await readFile(
      migrationPath("0001_ticketpay_store_operational_guards.sql"),
      "utf8"
    );

    expect(guards).toContain("tp_posting_line_entry_no_seq");
    expect(guards).toContain("ENABLE ROW LEVEL SECURITY");
    expect(guards).toContain("ticketpay_ledger.reject_posting_mutation");
    expect(guards).toContain("v_ticketpay_event_overview");
    expect(guards).toContain("v_ticketpay_finance_daily");
    expect(guards).toContain("v_ticketpay_ticket_lifecycle_day");
    expect(guards).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("adds finance reconciliation as a revisioned reporting layer", async () => {
    const reconciliation = await readFile(
      migrationPath("0002_ticketpay_store_finance_reconciliation.sql"),
      "utf8"
    );

    expect(reconciliation).toContain('"tp_finance_reconciliation"');
    expect(reconciliation).toContain("ENABLE ROW LEVEL SECURITY");
    expect(reconciliation).toContain("reject_reconciliation_mutation");
    expect(reconciliation).toContain("v_ticketpay_finance_report");
  });

  it("stores the ticket barcode only as a format-checked HMAC", async () => {
    const barcode = await readFile(
      migrationPath("0006_ticketpay_store_ticket_barcode_hmac.sql"),
      "utf8"
    );

    expect(barcode).toContain('ADD COLUMN "barcode_hmac" text');
    expect(barcode).toContain("tp_ticket_tenant_barcode_hmac_idx");
    expect(barcode).toContain("barcode_hmac ~ '^[a-f0-9]{64}$'");
  });

  it("adds the commercial order and ticket fields, parent indexes and the H16 backfill", async () => {
    const fields = await readFile(
      migrationPath("0007_ticketpay_store_order_ticket_commercial_fields.sql"),
      "utf8"
    );

    for (const column of [
      "payment_method_code",
      "used_code_hmac",
      "bill_number_hmac",
      "campaign_code",
      "language_code",
      "parent_ticket_source_id",
      "parent_ticket_row_id",
      "personalize_status",
      "personalization_due",
      "original_price_cents",
      "ticket_fee_cents",
      "vat_percentage",
      "ticket_name",
      "external_ticket_id_hmac",
      "percentage"
    ])
      expect(fields).toContain(`ADD COLUMN "${column}"`);
    expect(fields).toContain('RENAME COLUMN "payment_handle_type" TO "payment_method_label"');
    expect(fields).toContain('DROP COLUMN "bill_number"');
    // Backfills lift FORCE RLS for the owner and restore it (owner without BYPASSRLS).
    for (const table of ["tp_shop_order", "tp_ticket", "tp_cancellation", "tp_campaign"]) {
      const lifted = fields.indexOf(`ALTER TABLE ticketpay.${table} NO FORCE ROW LEVEL SECURITY`);
      const restored = fields.indexOf(`ALTER TABLE ticketpay.${table} FORCE ROW LEVEL SECURITY`);
      expect(lifted).toBeGreaterThan(-1);
      expect(restored).toBeGreaterThan(fields.lastIndexOf("UPDATE ticketpay."));
    }
    expect(fields.indexOf("NO FORCE ROW LEVEL SECURITY")).toBeLessThan(
      fields.indexOf("UPDATE ticketpay.")
    );
    expect(fields).toContain("payment_method_code ~ '^[A-Z]{2,8}$'");
    for (const index of [
      "tp_ticket_tenant_order_idx",
      "tp_fee_tenant_order_idx",
      "tp_cancellation_tenant_related_source_idx",
      "tp_ticket_tenant_parent_ticket_idx"
    ])
      expect(fields).toContain(`CREATE INDEX "${index}"`);
    expect(fields).toContain("SET related_record_row_id = t.row_id");
    expect(fields).toContain("round(revenue) / 100");
    expect(fields).not.toMatch(/\bBEGIN\s*;|\bCOMMIT\s*;/i);
  });

  it("removes unsafe raw fields and adds parent-child origin consistency in dependency order", async () => {
    const guards = await readFile(
      migrationPath("0004_ticketpay_store_ledger_origin_and_privacy_guards.sql"),
      "utf8"
    );
    const sourceRevisionUnique = guards.indexOf("tp_source_revision_tenant_row_record_unique");
    const postingGroupUnique = guards.indexOf("tp_posting_group_tenant_row_origin_unique");
    const postingGroupOriginForeignKey = guards.indexOf(
      'ADD CONSTRAINT "tp_posting_group_revision_tenant_fk"'
    );
    const postingLineOriginForeignKey = guards.indexOf(
      'ADD CONSTRAINT "tp_posting_line_group_origin_tenant_fk"'
    );

    expect(guards).toContain('DROP COLUMN "projection"');
    expect(guards).toContain('DROP COLUMN "payment_handle"');
    expect(guards).toContain(
      "Cannot remove tp_source_revision.projection while non-empty data exists"
    );
    expect(guards).toContain("Cannot remove tp_transaction.payment_handle while data exists");
    expect(sourceRevisionUnique).toBeGreaterThan(-1);
    expect(postingGroupUnique).toBeGreaterThan(-1);
    expect(postingGroupOriginForeignKey).toBeGreaterThan(sourceRevisionUnique);
    expect(postingLineOriginForeignKey).toBeGreaterThan(postingGroupUnique);
  });

  it("ships independent reader and writer role grants without relying on legacy analytics roles", async () => {
    const roles = await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8");

    expect(roles).toContain("ticketpay_store_writer");
    expect(roles).toContain("ticketpay_store_reader");
    expect(roles).toContain("v_ticketpay_event_overview");
    expect(roles).not.toContain("analytics_writer");
  });

  it("lets the reader role use protected views without direct base-table grants", async () => {
    const readerViews = await readFile(
      migrationPath("0005_ticketpay_store_reader_view_permissions.sql"),
      "utf8"
    );

    expect(readerViews).toContain("security_invoker = false");
    expect(readerViews).toContain("v_ticketpay_event_overview");
    expect(readerViews).toContain("v_ticketpay_finance_report");
  });
});

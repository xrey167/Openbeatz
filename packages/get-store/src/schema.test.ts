import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  getStoreSchema,
  postingLine,
  sourceRecord,
  sourceRevision,
  transaction,
  getTransactionItem,
  getCompany,
  getProduct,
  getProject,
  getTagAssignment,
  getTicket,
  getTicketValidation
} from "./index.js";

const columnNames = (table: Parameters<typeof getTableConfig>[0]): readonly string[] =>
  getTableConfig(table).columns.map((column) => column.name);

const foreignKeyPairs = (table: Parameters<typeof getTableConfig>[0]): readonly string[] =>
  getTableConfig(table).foreignKeys.map(
    (foreignKey) =>
      `${foreignKey
        .reference()
        .columns.map((column) => column.name)
        .join(",")}->${foreignKey
        .reference()
        .foreignColumns.map((column) => column.name)
        .join(",")}`
  );

describe("independent GET store Drizzle schema", () => {
  it("models each contract-backed GET export as a physical current-mirror table", () => {
    const sourceTables = [
      "get_project",
      "get_site",
      "get_area",
      "get_company",
      "get_unit",
      "get_field",
      "get_product_list",
      "get_product",
      "get_product_variant",
      "get_accounting_category",
      "get_ticket",
      "get_transaction",
      "get_transaction_item",
      "get_tax_rate",
      "get_tax_rate_project",
      "get_tag_assignment",
      "get_tag_blacklist",
      "get_tag_change",
      "get_tag_change_item",
      "get_ticket_change",
      "get_ticket_change_item",
      "get_ticket_change_apply",
      "get_work_time_stamp",
      "get_work_time",
      "get_ticket_validation",
      "get_tag_state",
      "get_tag_overview"
    ];

    expect(
      Object.values(getStoreSchema)
        .filter((table) => getTableConfig(table).schema === "get")
        .map((table) => getTableConfig(table).name)
        .sort()
    ).toEqual(sourceTables.sort());
  });

  it("keeps provider identity and revision history separate from redacted current mirrors", () => {
    expect(getTableConfig(sourceRecord).schema).toBe("get_history");
    expect(columnNames(sourceRecord)).toEqual(
      expect.arrayContaining([
        "tenant_key",
        "resource",
        "source_id",
        "source_hmac",
        "first_observed_at",
        "last_observed_at"
      ])
    );
    expect(columnNames(sourceRevision)).toEqual(
      expect.arrayContaining(["source_record_row_id", "projection_hash", "changed_fields"])
    );
    expect(columnNames(sourceRevision)).not.toContain("projection");
    expect(columnNames(getTicket)).not.toContain("barcode");
    expect(columnNames(getTagAssignment)).not.toContain("email");
    expect(columnNames(getCompany)).not.toContain("contact_email");
    expect(columnNames(getTicket)).not.toContain("holder_company_name");
    expect(columnNames(getTicket)).toEqual(
      expect.arrayContaining([
        "has_company_name",
        "ticket_type_name_hmac",
        "ticket_type_alias",
        "real_credits",
        "gift_credits"
      ])
    );
    expect(columnNames(getTransactionItem)).toEqual(
      expect.arrayContaining(["product_ean", "ticket_barcode_hmac"])
    );
    expect(columnNames(transaction)).toEqual(
      expect.arrayContaining([
        "payment_name",
        "payment_provider",
        "payment_brand",
        "payment_variant"
      ])
    );
  });

  it("links account-wide tax rates to projects instead of owning one project", () => {
    expect(columnNames(getStoreSchema.getTaxRate)).not.toContain("project_row_id");
    expect(foreignKeyPairs(getStoreSchema.getTaxRateProject)).toEqual(
      expect.arrayContaining([
        "tenant_key,tax_rate_row_id->tenant_key,row_id",
        "tenant_key,project_row_id->tenant_key,row_id"
      ])
    );
  });

  it("uses tenant-safe foreign keys only where the GET contract or request scope proves a relation", () => {
    expect(foreignKeyPairs(getProduct)).toEqual(
      expect.arrayContaining([
        "tenant_key,project_row_id->tenant_key,row_id",
        "tenant_key,product_list_row_id->tenant_key,row_id"
      ])
    );
    expect(foreignKeyPairs(transaction)).toEqual(
      expect.arrayContaining([
        "tenant_key,project_row_id->tenant_key,row_id",
        "tenant_key,site_row_id->tenant_key,row_id",
        "tenant_key,unit_row_id->tenant_key,row_id"
      ])
    );
    expect(foreignKeyPairs(getTransactionItem)).toEqual(
      expect.arrayContaining([
        "tenant_key,transaction_row_id->tenant_key,row_id",
        "tenant_key,product_row_id->tenant_key,row_id",
        "tenant_key,product_variant_row_id->tenant_key,row_id",
        "tenant_key,accounting_category_row_id->tenant_key,row_id"
      ])
    );
    expect(columnNames(getTransactionItem)).toEqual(
      expect.arrayContaining(["item_type", "item_count", "item_real_credits_gross", "tax_rate"])
    );
    expect(columnNames(transaction)).toContain("tag_session_hmac");
    expect(columnNames(transaction)).not.toContain("tag_session");
    expect(foreignKeyPairs(getTicketValidation)).toEqual(
      expect.arrayContaining(["tenant_key,ticket_row_id->tenant_key,row_id"])
    );
    expect(columnNames(getTicket)).toEqual(
      expect.arrayContaining(["barcode_hmac", "external_id_hmac"])
    );
  });

  it("provides immutable Navision-style movement lines without inventing unsupported sales-item relations", () => {
    expect(getTableConfig(postingLine).schema).toBe("get_ledger");
    expect(columnNames(postingLine)).toEqual(
      expect.arrayContaining([
        "entry_no",
        "posting_group_row_id",
        "posting_kind",
        "ticket_delta",
        "credit_delta",
        "currency_value_gross",
        "work_seconds_delta",
        "financial_status",
        "effective_at",
        "observed_at"
      ])
    );
    expect(columnNames(postingLine)).not.toContain("product_amount");
    expect(foreignKeyPairs(postingLine)).toEqual(
      expect.arrayContaining([
        "tenant_key,posting_group_row_id->tenant_key,row_id",
        "tenant_key,source_record_row_id->tenant_key,row_id",
        "tenant_key,transaction_row_id->tenant_key,row_id"
      ])
    );
  });

  it("keeps the source-fetch boundary explicit in the sync scope", () => {
    expect(columnNames(getProject)).toEqual(
      expect.arrayContaining(["source_id", "source_updated_at", "last_revision_row_id"])
    );
  });
});

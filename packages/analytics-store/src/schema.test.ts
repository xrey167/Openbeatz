import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  analyticsStoreSchema,
  secureSourceLocator,
  securityAccount,
  securityMaintenanceAudit,
  securitySession,
  tpEventDim,
  tpIngestProjection,
  tpOrderFact,
  tpSyncCursor,
  type AnalyticsStoreSchema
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

describe("analytics store Drizzle schema", () => {
  it("exports every SQL-first analytics and security table under its real schema", () => {
    const analyticsTables = [
      "tp_scope_policy",
      "tp_sync_cycle",
      "tp_sync_lease",
      "tp_shop_dim",
      "tp_event_dim",
      "tp_product_dim",
      "tp_campaign_dim",
      "tp_campaign_metric_snapshot",
      "tp_order_fact",
      "tp_transaction_fact",
      "tp_ticket_fact",
      "tp_sold_article_fact",
      "tp_cancellation_fact",
      "tp_visitor_snapshot",
      "tp_employee_summary",
      "tp_voucher_snapshot",
      "tp_donation_fact",
      "tp_fee_fact",
      "tp_sync_run",
      "tp_sync_cursor",
      "tp_ingest_projection",
      "finance_reconciliation"
    ];
    const securityTables = [
      "account",
      "password_credential",
      "session",
      "secure_source_locator",
      "auth_audit",
      "live_access_audit",
      "maintenance_audit"
    ];

    const tables = Object.values(analyticsStoreSchema);
    expect(tables).toHaveLength(analyticsTables.length + securityTables.length);
    expect(
      tables
        .filter((table) => getTableConfig(table).schema === "analytics")
        .map((table) => getTableConfig(table).name)
        .sort()
    ).toEqual(analyticsTables.sort());
    expect(
      tables
        .filter((table) => getTableConfig(table).schema === "security")
        .map((table) => getTableConfig(table).name)
        .sort()
    ).toEqual(securityTables.sort());
  });

  it("keeps queryable column names and tenant-safe composite foreign keys aligned with the migration", () => {
    expect(columnNames(tpEventDim)).toEqual(
      expect.arrayContaining([
        "row_id",
        "tenant_key",
        "source_id",
        "shop_row_id",
        "starts_at",
        "last_published_cycle_row_id"
      ])
    );
    expect(foreignKeyPairs(tpEventDim)).toEqual(
      expect.arrayContaining([
        "tenant_key,shop_row_id->tenant_key,row_id",
        "tenant_key,last_published_cycle_row_id->tenant_key,row_id"
      ])
    );

    expect(columnNames(tpOrderFact)).toEqual(
      expect.arrayContaining([
        "source_hmac",
        "event_row_id",
        "shop_row_id",
        "amount_cents",
        "last_published_cycle_row_id"
      ])
    );
    expect(foreignKeyPairs(tpOrderFact)).toEqual(
      expect.arrayContaining([
        "tenant_key,event_row_id->tenant_key,row_id",
        "tenant_key,shop_row_id->tenant_key,row_id"
      ])
    );

    expect(columnNames(tpSyncCursor)).toEqual(
      expect.arrayContaining([
        "resource",
        "event_row_id",
        "cursor_value",
        "last_published_cycle_row_id"
      ])
    );
    expect(columnNames(tpIngestProjection)).toEqual(
      expect.arrayContaining(["projected_rows", "source_locators"])
    );
    expect(columnNames(secureSourceLocator)).toEqual(
      expect.arrayContaining(["subject_hmac", "ciphertext", "nonce", "auth_tag", "key_version"])
    );
    expect(columnNames(securityAccount)).toEqual(
      expect.arrayContaining([
        "role",
        "auth_epoch",
        "failed_login_count",
        "locked_until",
        "disabled_at"
      ])
    );
    expect(columnNames(securitySession)).toEqual(expect.arrayContaining(["auth_epoch"]));
    expect(columnNames(securityMaintenanceAudit)).toEqual(
      expect.arrayContaining([
        "retention_before",
        "deleted_projection_count",
        "ticket_reference",
        "script_sha256",
        "invoked_by",
        "routine_owner"
      ])
    );
  });

  it("has a typed schema object consumable by drizzle(nodePgPool, { schema })", () => {
    const schema: AnalyticsStoreSchema = analyticsStoreSchema;
    expect(schema.tpEventDim).toBe(tpEventDim);
    expect(schema.tpOrderFact).toBe(tpOrderFact);
  });
});

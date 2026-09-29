import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  analyticsEventDailyMetric,
  financeReconciliation,
  postingLine,
  sourceRecord,
  sourceRevision,
  syncRun,
  ticketpayStoreSchema,
  tpCampaign,
  tpCancellation,
  tpDonation,
  tpEmployee,
  tpEvent,
  tpFee,
  tpProduct,
  tpShop,
  tpShopOrder,
  tpSoldArticle,
  tpTicket,
  tpTransaction,
  tpVisitorSnapshot,
  tpVoucher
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

describe("independent TicketPAY store Drizzle schema", () => {
  it("models every currently mirrored TicketPAY resource as a physical source table", () => {
    const sourceTables = [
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
    ];

    const tables = Object.values(ticketpayStoreSchema);
    expect(
      tables
        .filter((table) => getTableConfig(table).schema === "ticketpay")
        .map((table) => getTableConfig(table).name)
        .sort()
    ).toEqual(sourceTables.sort());

    expect([
      tpShop,
      tpEvent,
      tpProduct,
      tpCampaign,
      tpShopOrder,
      tpTransaction,
      tpTicket,
      tpSoldArticle,
      tpCancellation,
      tpVisitorSnapshot,
      tpEmployee,
      tpVoucher,
      tpDonation,
      tpFee
    ]).toHaveLength(sourceTables.length);
  });

  it("keeps a source identity and revision trail separate from the current mirror", () => {
    expect(getTableConfig(sourceRecord).schema).toBe("ticketpay_history");
    expect(columnNames(sourceRecord)).toEqual(
      expect.arrayContaining([
        "row_id",
        "tenant_key",
        "resource",
        "source_id",
        "source_hmac",
        "first_observed_at",
        "last_observed_at"
      ])
    );

    expect(getTableConfig(sourceRevision).schema).toBe("ticketpay_history");
    expect(columnNames(sourceRevision)).toEqual(
      expect.arrayContaining([
        "source_record_row_id",
        "sync_run_row_id",
        "projection_hash",
        "changed_fields",
        "observed_at"
      ])
    );
    expect(columnNames(sourceRevision)).not.toContain("projection");
    expect(foreignKeyPairs(sourceRevision)).toEqual(
      expect.arrayContaining(["tenant_key,source_record_row_id->tenant_key,row_id"])
    );
  });

  it("links operational data through tenant-safe foreign keys without guessing unresolved relations", () => {
    expect(foreignKeyPairs(tpEvent)).toEqual(
      expect.arrayContaining(["tenant_key,shop_row_id->tenant_key,row_id"])
    );
    expect(foreignKeyPairs(tpProduct)).toEqual(
      expect.arrayContaining([
        "tenant_key,event_row_id->tenant_key,row_id",
        "tenant_key,shop_row_id->tenant_key,row_id"
      ])
    );
    expect(foreignKeyPairs(tpTicket)).toEqual(
      expect.arrayContaining([
        "tenant_key,order_row_id->tenant_key,row_id",
        "tenant_key,event_row_id->tenant_key,row_id"
      ])
    );
    expect(columnNames(tpCancellation)).toEqual(
      expect.arrayContaining(["related_source_id", "related_resource", "related_record_row_id"])
    );
    expect(columnNames(tpTransaction)).not.toContain("payment_handle");
    expect(columnNames(tpTransaction)).toEqual(
      expect.arrayContaining(["payment_method_code", "payment_method_label"])
    );
    expect(columnNames(tpTransaction)).not.toContain("payment_handle_type");
    expect(foreignKeyPairs(tpTicket)).toEqual(
      expect.arrayContaining(["tenant_key,parent_ticket_row_id->tenant_key,row_id"])
    );
    expect(foreignKeyPairs(tpShopOrder)).toEqual(
      expect.arrayContaining(["tenant_key,campaign_row_id->tenant_key,row_id"])
    );
    expect(columnNames(tpShopOrder)).not.toContain("bill_number");
    expect(columnNames(tpShopOrder)).toEqual(
      expect.arrayContaining(["bill_number_hmac", "used_code_hmac", "payment_method_code"])
    );
  });

  it("provides immutable Navision-style posting lines and independently refreshable analytics", () => {
    expect(getTableConfig(postingLine).schema).toBe("ticketpay_ledger");
    expect(columnNames(postingLine)).toEqual(
      expect.arrayContaining([
        "entry_no",
        "posting_group_row_id",
        "posting_kind",
        "posting_leg",
        "ticket_delta",
        "check_in_delta",
        "gross_amount_cents",
        "fee_amount_cents",
        "donation_amount_cents",
        "currency_code",
        "financial_status",
        "reversal_of_row_id",
        "effective_at",
        "observed_at"
      ])
    );
    expect(foreignKeyPairs(postingLine)).toEqual(
      expect.arrayContaining([
        "tenant_key,posting_group_row_id->tenant_key,row_id",
        "tenant_key,posting_group_row_id,source_record_row_id,source_revision_row_id->tenant_key,row_id,source_record_row_id,source_revision_row_id",
        "tenant_key,ticket_row_id->tenant_key,row_id",
        "tenant_key,reversal_of_row_id->tenant_key,row_id"
      ])
    );

    expect(getTableConfig(analyticsEventDailyMetric).schema).toBe("ticketpay_analytics");
    expect(columnNames(analyticsEventDailyMetric)).toEqual(
      expect.arrayContaining([
        "metric_date",
        "event_row_id",
        "order_count",
        "ticket_issued_count",
        "ticket_cancelled_count",
        "check_in_count",
        "gross_amount_cents",
        "currency_code",
        "calculated_at"
      ])
    );
    expect(getTableConfig(financeReconciliation).schema).toBe("ticketpay_analytics");
    expect(columnNames(financeReconciliation)).toEqual(
      expect.arrayContaining([
        "period_start",
        "period_end",
        "source_amount_cents",
        "reconciled_amount_cents",
        "variance_amount_cents",
        "financial_status",
        "approval_status",
        "evidence_reference",
        "revision"
      ])
    );
    expect(getTableConfig(syncRun).schema).toBe("ticketpay_sync");
  });
});

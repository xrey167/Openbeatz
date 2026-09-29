import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  customer,
  customerMergeLog,
  customerSourceLink,
  event,
  eventSourceLink,
  identityEdge,
  identityKey,
  identityObservation,
  eventDay,
  eventReference,
  item,
  itemReference,
  itemSourceLink,
  itemVariant,
  openbeatzAnalyticsFoundationTables,
  openbeatzCustomerCardTables,
  openbeatzEventMasterTables,
  openbeatzIdentityTables,
  openbeatzItemCatalogTables,
  openbeatzItemKindValues,
  openbeatzSourceResourceValues,
  openbeatzStoreSchema,
  postingLine,
  sourceBridge,
  sourceRelation,
  sourceRecord,
  sourceObservation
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

describe("independent OpenBeatz canonical Store Drizzle schema", () => {
  it("owns canonical customer, item, and event master data without cross-database foreign keys", () => {
    expect(
      Object.values(openbeatzStoreSchema)
        .filter((table) => getTableConfig(table).schema === "openbeatz")
        .map((table) => getTableConfig(table).name)
        .sort()
    ).toEqual(["ob_customer", "ob_event", "ob_item"]);

    expect(columnNames(customer)).toEqual(
      expect.arrayContaining(["customer_no", "display_name", "customer_kind", "status"])
    );
    expect(columnNames(item)).toEqual(
      expect.arrayContaining(["item_no", "display_name", "item_kind", "status"])
    );
    expect(columnNames(event)).toEqual(
      expect.arrayContaining(["event_no", "display_name", "starts_at", "ends_at"])
    );
    expect(columnNames(customer)).not.toContain("get_company_row_id");
    expect(columnNames(item)).not.toContain("ticketpay_product_row_id");
  });

  it("makes source-to-master joins explicit, reviewable, and tenant-safe", () => {
    expect(getTableConfig(sourceObservation).schema).toBe("openbeatz_link");
    expect(columnNames(sourceObservation)).toEqual(
      expect.arrayContaining([
        "source_record_row_id",
        "source_system",
        "source_revision_hash",
        "import_run_row_id"
      ])
    );
    expect(columnNames(sourceRecord)).toEqual(
      expect.arrayContaining(["source_system", "source_resource", "source_record_hmac"])
    );
    expect(getTableConfig(sourceRelation).schema).toBe("openbeatz_link");
    expect(columnNames(sourceRelation)).toEqual(
      expect.arrayContaining([
        "from_source_record_row_id",
        "to_source_record_row_id",
        "relation_kind",
        "relation_method",
        "evidence_reference"
      ])
    );

    expect(getTableConfig(sourceBridge).schema).toBe("openbeatz_link");
    expect(columnNames(sourceBridge)).toEqual(
      expect.arrayContaining([
        "from_source_record_row_id",
        "to_source_record_row_id",
        "bridge_key_type",
        "bridge_key_hmac",
        "relation_method",
        "evidence_reference"
      ])
    );
    expect(foreignKeyPairs(sourceBridge)).toEqual([
      "tenant_key,from_source_record_row_id->tenant_key,row_id",
      "tenant_key,to_source_record_row_id->tenant_key,row_id"
    ]);

    for (const link of [customerSourceLink, itemSourceLink, eventSourceLink]) {
      expect(columnNames(link)).toEqual(
        expect.arrayContaining([
          "source_record_row_id",
          "link_method",
          "link_status",
          "evidence_reference"
        ])
      );
      expect(foreignKeyPairs(link)).toEqual(
        expect.arrayContaining(["tenant_key,source_record_row_id->tenant_key,row_id"])
      );
    }
  });

  it("keeps the identity resolution in its own schema with HMAC keys only", () => {
    expect(
      Object.values(openbeatzIdentityTables)
        .map((table) => `${getTableConfig(table).schema}.${getTableConfig(table).name}`)
        .sort()
    ).toEqual([
      "openbeatz.ob_customer_identity",
      "openbeatz_identity.ob_customer_merge_log",
      "openbeatz_identity.ob_identity_cannot_link",
      "openbeatz_identity.ob_identity_cluster",
      "openbeatz_identity.ob_identity_cluster_member",
      "openbeatz_identity.ob_identity_edge",
      "openbeatz_identity.ob_identity_key",
      "openbeatz_identity.ob_identity_key_stat",
      "openbeatz_identity.ob_identity_observation"
    ]);
    expect(columnNames(identityKey)).toEqual([
      "tenant_key",
      "observation_row_id",
      "key_domain",
      "key_hmac",
      "key_use",
      "normalizer_version"
    ]);
    expect(columnNames(identityObservation)).not.toEqual(
      expect.arrayContaining(["email", "given_name", "family_name", "birthday"])
    );
    expect(columnNames(identityEdge)).toEqual(
      expect.arrayContaining([
        "rule_id",
        "matched_key_domains",
        "decision",
        "guard_reason",
        "review_status"
      ])
    );
    expect(columnNames(customer)).toContain("merged_into_row_id");
    expect(columnNames(customerSourceLink)).toEqual(
      expect.arrayContaining(["identity_member_row_id", "identity_role"])
    );
    expect(foreignKeyPairs(customerMergeLog)).toEqual(
      expect.arrayContaining(["tenant_key,surviving_customer_row_id->tenant_key,row_id"])
    );
  });

  it("uses a single append-only posting ledger with explicit source provenance", () => {
    expect(getTableConfig(postingLine).schema).toBe("openbeatz_ledger");
    expect(columnNames(postingLine)).toEqual(
      expect.arrayContaining([
        "entry_no",
        "source_system",
        "source_resource",
        "source_observation_row_id",
        "customer_row_id",
        "item_row_id",
        "event_row_id",
        "relation_resolution",
        "item_quantity_delta",
        "ticket_delta",
        "source_amount",
        "normalized_amount_cents",
        "financial_status",
        "reversal_of_row_id"
      ])
    );
    expect(foreignKeyPairs(postingLine)).toEqual(
      expect.arrayContaining([
        "tenant_key,customer_row_id->tenant_key,row_id",
        "tenant_key,item_row_id->tenant_key,row_id",
        "tenant_key,event_row_id->tenant_key,row_id",
        "tenant_key,source_observation_row_id->tenant_key,row_id"
      ])
    );
  });

  it("adds the event master with editions, days and references (0007)", () => {
    expect(
      Object.values(openbeatzEventMasterTables)
        .map((table) => `${getTableConfig(table).schema}.${getTableConfig(table).name}`)
        .sort()
    ).toEqual([
      "openbeatz.ob_event",
      "openbeatz.ob_event_day",
      "openbeatz.ob_festival",
      "openbeatz.ob_venue",
      "openbeatz_link.ob_event_reference"
    ]);
    expect(columnNames(event)).toEqual(
      expect.arrayContaining([
        "festival_code",
        "edition_year",
        "edition_code",
        "event_kind",
        "venue_code",
        "timezone",
        "presale_starts_at",
        "presale_ends_at"
      ])
    );
    expect(columnNames(eventDay)).toEqual(
      expect.arrayContaining(["day_date", "day_code", "day_no", "weekday", "is_festival_day"])
    );
    expect(columnNames(eventReference)).toEqual(
      expect.arrayContaining([
        "reference_system",
        "reference_no",
        "role",
        "is_primary",
        "valid_from",
        "valid_to",
        "link_method",
        "evidence_reference"
      ])
    );
    expect(foreignKeyPairs(eventReference)).toEqual(
      expect.arrayContaining(["tenant_key,event_row_id->tenant_key,row_id"])
    );
  });

  it("adds the item catalog with tenant-safe composite keys (0008)", () => {
    const tables = Object.values(openbeatzItemCatalogTables).map(
      (table) => `${getTableConfig(table).schema}.${getTableConfig(table).name}`
    );
    expect(tables).toHaveLength(23);
    expect(tables).toEqual(
      expect.arrayContaining([
        "openbeatz.ob_item_variant",
        "openbeatz_link.ob_item_reference",
        "openbeatz.ob_item_category",
        "openbeatz_link.ob_item_mapping_rule",
        "openbeatz_link.ob_item_mapping_review",
        "openbeatz_link.ob_source_category_map",
        "openbeatz.ob_item_sales_price",
        "openbeatz_ledger.ob_general_posting_setup",
        "openbeatz_ledger.ob_vat_posting_setup"
      ])
    );
    for (const table of Object.values(openbeatzItemCatalogTables)) {
      expect(columnNames(table)).toContain("tenant_key");
      for (const pair of foreignKeyPairs(table)) expect(pair.startsWith("tenant_key,")).toBe(true);
    }
    expect(columnNames(item)).toEqual(
      expect.arrayContaining([
        "item_code",
        "item_category_row_id",
        "product_posting_group_code",
        "vat_product_posting_group_code",
        "base_unit_code",
        "admission_relevant",
        "odoo_sync_level",
        "edition_event_row_id",
        "blocked"
      ])
    );
    expect(columnNames(item)).not.toContain("base_unit");
    expect(openbeatzItemKindValues).toEqual(
      expect.arrayContaining(["admission", "accreditation", "fee_customer"])
    );
    expect(foreignKeyPairs(itemReference)).toEqual(
      expect.arrayContaining([
        "tenant_key,item_row_id,item_variant_row_id->tenant_key,item_row_id,row_id"
      ])
    );
    expect(columnNames(itemVariant)).toEqual(
      expect.arrayContaining(["variant_code", "festival_day_mask", "status"])
    );
    expect(columnNames(itemSourceLink)).toEqual(
      expect.arrayContaining(["item_variant_row_id", "item_reference_row_id"])
    );
    expect(columnNames(postingLine)).toEqual(
      expect.arrayContaining([
        "item_resolution",
        "item_variant_row_id",
        "item_reference_row_id",
        "issue_type_code",
        "business_posting_group_code",
        "item_category_code_snapshot",
        "applies_to_posting_line_row_id",
        "value_reason_code"
      ])
    );
    expect(openbeatzSourceResourceValues).toEqual(
      expect.arrayContaining(["get:position_keys", "get:ticket_types"])
    );
  });

  it("keeps every analytics foundation table tenant-scoped with a tenant-unique key", () => {
    const tables = Object.values(openbeatzAnalyticsFoundationTables);
    expect(tables).toHaveLength(22);
    for (const table of tables) {
      const config = getTableConfig(table);
      expect(columnNames(table), config.name).toContain("tenant_key");
      expect(
        config.uniqueConstraints.some(
          (constraint) =>
            constraint.columns.map((column) => column.name).join(",") === "tenant_key,row_id"
        ) ||
          config.name === "ob_dim_date" ||
          config.name === "ob_dim_hour",
        config.name
      ).toBe(true);
    }
  });

  it("keeps every customer card table tenant-scoped with a tenant-unique key", () => {
    const tables = Object.values(openbeatzCustomerCardTables);
    expect(tables).toHaveLength(12);
    for (const table of tables) {
      const config = getTableConfig(table);
      expect(columnNames(table), config.name).toContain("tenant_key");
      expect(
        config.uniqueConstraints.some(
          (constraint) =>
            constraint.columns.map((column) => column.name).join(",") === "tenant_key,row_id"
        ),
        config.name
      ).toBe(true);
    }
  });

  it("gives every fact table the shared lineage columns and its own object number", () => {
    const factTables = Object.entries(openbeatzAnalyticsFoundationTables).filter(([name]) =>
      name.startsWith("fact")
    );
    expect(factTables).toHaveLength(9);
    for (const [, table] of factTables)
      expect(columnNames(table)).toEqual(
        expect.arrayContaining([
          "calc_run_row_id",
          "calc_version_code",
          "edition_event_row_id",
          "row_hash",
          "leg_no",
          "is_excluded",
          "exclusion_reason",
          "occurred_at_quality"
        ])
      );
  });
});

import type {
  GetAccountingCategory,
  GetProject,
  GetTagAssignment,
  GetTaxRate,
  GetTicket,
  GetTransaction,
  GetTransactionItem
} from "@openbeatz/get-client";

import type { MirrorRow } from "./mirror.js";
import type { Pseudonymizer } from "./pseudonym.js";
import {
  decimal,
  requireSourceId,
  sourceId,
  text,
  timestamp,
  withoutTagNumbers
} from "./values.js";

/**
 * Allowlisted GET projections for `@openbeatz/get-store`. Holder names,
 * e-mail, phone, address, birth date, free-form assignment data, invoice URLs
 * and raw barcodes, tag numbers or receipt numbers never reach the store;
 * matching keys are stored as domain-separated HMACs. The barcode a
 * `TicketValidation` position carries in `productEan` is stored only as
 * `ticket_barcode_hmac`, chip numbers in position names become `[tag]`.
 */
const project = (projectId: string) => ({
  columns: { project_source_id: projectId },
  requiredParents: [{ column: "project_row_id", table: "get.get_project", sourceId: projectId }]
});

const identity = (resource: string, id: string, pseudonyms: Pseudonymizer, updatedAt: unknown) => ({
  sourceId: id,
  sourceHmac: pseudonyms.hmac(`source:get:${resource}`, id),
  sourceCreatedAt: null,
  sourceUpdatedAt: timestamp(updatedAt)
});

export const getProjectRow = (record: GetProject, pseudonyms: Pseudonymizer): MirrorRow => ({
  ...identity("projects", record.id, pseudonyms, record.updateDate),
  columns: {
    name: text(record.name),
    short_id: text(record.shortId),
    currency_symbol: text(record.currencySymbol),
    begins_at: timestamp(record.beginDate),
    ends_at: timestamp(record.endDate)
  }
});

export const getAccountingCategoryRow = (
  record: GetAccountingCategory,
  pseudonyms: Pseudonymizer
): MirrorRow => ({
  ...identity("accounting_categories", record.id, pseudonyms, record.updateDate),
  columns: { category_key: text(record.key), name: text(record.name) }
});

/** Tax rates are account-wide in GET; the project link lives in `get_tax_rate_project`. */
export const getTaxRateRow = (record: GetTaxRate, pseudonyms: Pseudonymizer): MirrorRow => ({
  ...identity("tax_rates", record.id, pseudonyms, record.updateDate),
  columns: { name: text(record.name), rate: decimal(record.rate) }
});

/**
 * GET's `sourceName` names the importing integration (`TicketpayNewApi_<event>`)
 * or, for tickets created by hand, the staff member ("Added by <name>"). Only
 * the integration name is kept; manual entries are stored as `manual`.
 */
export const ticketSourceName = (value: unknown): string | null => {
  const name = text(value);
  if (name === null) return null;
  return INTEGRATION_SOURCE_NAME.test(name) ? name : "manual";
};

/** Name of an importing integration, e.g. `TicketpayNewApi_118605`. */
export const INTEGRATION_SOURCE_NAME = /^[A-Za-z]+Api_\d+$/;

export const getTicketRow = (
  record: GetTicket,
  pseudonyms: Pseudonymizer,
  projectId: string
): MirrorRow => {
  const scope = project(projectId);
  const sourceName = ticketSourceName(record.sourceName);
  // Type names of hand-made tickets can name a company or a person (audit H1/M11).
  const fromIntegration = sourceName !== null && sourceName !== "manual";
  return {
    ...identity("tickets", record.id, pseudonyms, record.updateDate),
    columns: {
      ...scope.columns,
      external_id_hmac: pseudonyms.optional("ticket-external-id", record.externalId),
      barcode_hmac: pseudonyms.optional("ticket-barcode", record.barcode),
      master_barcode_hmac: pseudonyms.optional("ticket-barcode", record.masterBarcode),
      ticket_type_name: fromIntegration ? text(record.ticketTypeName) : null,
      ticket_type_name_hmac: pseudonyms.optional("ticket-type-name", record.ticketTypeName),
      ticket_type_alias: fromIntegration ? text(record.ticketTypeAlias) : null,
      cancelled: record.cancelled,
      has_company_name: text(record.companyName) !== null,
      source_name: sourceName,
      real_credits: decimal(record.realCredits),
      gift_credits: decimal(record.giftCredits)
    },
    requiredParents: scope.requiredParents
  };
};

export const getTagAssignmentRow = (
  record: GetTagAssignment,
  pseudonyms: Pseudonymizer,
  projectId: string
): MirrorRow => {
  const scope = project(projectId);
  return {
    ...identity("tag_assignments", record.id, pseudonyms, record.updateDate),
    columns: {
      ...scope.columns,
      ticket_source_id: sourceId(record.ticketId),
      tag_session_hmac: pseudonyms.optional("tag-session", record.tagSession),
      external_ticket_id_hmac: pseudonyms.optional("ticket-external-id", record.externalTicketId),
      assignment_type: record.type,
      status: record.status,
      is_identity_provider: record.isIdentityProvider,
      is_primary_identity: record.isPrimaryIdentity,
      ticket_type_id_hmac: pseudonyms.optional("ticket-type-id", record.ticketTypeId),
      ticket_type_key: text(record.ticketTypeKey)
    },
    requiredParents: scope.requiredParents
  };
};

export const getTransactionRow = (
  record: GetTransaction,
  pseudonyms: Pseudonymizer,
  projectId: string
): MirrorRow => {
  const scope = project(projectId);
  return {
    ...identity("transactions", record.id, pseudonyms, record.updateDate),
    columns: {
      ...scope.columns,
      site_source_id: sourceId(record.siteId),
      unit_source_id: sourceId(record.unitId),
      site_name: text(record.siteName),
      unit_name: text(record.unitName),
      total_credits_gross: decimal(record.totalCreditsGross) ?? "0",
      real_credits_gross: decimal(record.realCreditsGross) ?? "0",
      gift_credits_gross: decimal(record.giftCreditsGross) ?? "0",
      currency_value_gross: decimal(record.currencyValueGross) ?? "0",
      status: record.status,
      transaction_at: timestamp(record.transactionDate),
      server_received_at: timestamp(record.serverReceiveDate),
      receipt_number_hmac: pseudonyms.optional("receipt-number", record.receiptNr),
      transaction_type: record.type,
      tag_session_hmac: pseudonyms.optional("tag-session", record.tagSession),
      payment_name: paymentLabel(record.payment?.name),
      payment_provider: paymentLabel(record.payment?.provider),
      payment_brand: paymentLabel(record.payment?.brand),
      payment_variant: paymentLabel(record.payment?.variant)
    },
    requiredParents: scope.requiredParents
  };
};

const paymentLabel = (value: unknown): string | null => {
  const label = text(value);
  return label === null || label.length > 100 ? null : label;
};

/** Position type whose `productEan` is the scanned ticket's barcode, not a product EAN. */
export const TICKET_VALIDATION_ITEM_TYPE = "TicketValidation";

/**
 * Position types whose `productEan` is a product identifier (GTIN or PLU of a
 * sold good or top-up product) and is kept in clear text (audit H1, decision
 * in 5.3). Any other type, including types GET adds later, gets no clear EAN;
 * the get-store CHECK `get_transaction_item_product_ean_types` enforces it.
 */
export const PRODUCT_EAN_ITEM_TYPES: ReadonlySet<string> = new Set(["SellProduct", "TopupProduct"]);

export const getTransactionItemRow = (
  item: GetTransactionItem,
  ordinal: number,
  transaction: GetTransaction,
  pseudonyms: Pseudonymizer
): MirrorRow => {
  const validation = item.type === TICKET_VALIDATION_ITEM_TYPE;
  return {
    ...identity(
      "transaction_items",
      requireSourceId(item.id, "GET transaction item"),
      pseudonyms,
      transaction.updateDate
    ),
    columns: {
      transaction_source_id: transaction.id,
      item_ordinal: ordinal,
      item_type: item.type,
      product_source_id: sourceId(item.productId),
      product_variant_source_id: sourceId(item.productVariantId),
      product_key: text(item.productKey),
      product_variant_key: text(item.productVariantKey),
      product_ean: PRODUCT_EAN_ITEM_TYPES.has(item.type) ? text(item.productEan) : null,
      ticket_barcode_hmac: validation
        ? pseudonyms.optional("ticket-barcode", item.productEan)
        : null,
      name: withoutTagNumbers(item.name, item.type),
      item_count: typeof item.count === "number" ? String(item.count) : null,
      item_total_credits_gross: decimal(item.itemTotalCreditsGross),
      item_real_credits_gross: decimal(item.itemRealCreditsGross),
      item_gift_credits_gross: decimal(item.itemGiftCreditsGross),
      item_currency_value_gross: decimal(item.itemCurrencyValueGross),
      tax_rate: decimal(item.taxRateRate),
      tax_rate_name: text(item.taxRateName),
      accounting_category_source_id: sourceId(item.accountingCategoryId),
      accounting_category_name: text(item.accountingCategoryName)
    },
    requiredParents: [
      { column: "transaction_row_id", table: "get.get_transaction", sourceId: transaction.id }
    ]
  };
};

/**
 * GET master data derived from mirrored movements. The project's key sees no
 * units, sites, product lists or products, so the store reconstructs them from
 * the ids and names that every transaction and position carries. Rows are
 * marked with `derivation` and never replace a row read from the provider.
 */
export interface DerivedGetUnit {
  readonly unitId: string;
  readonly projectId: string;
  readonly name: string | null;
}

export interface DerivedGetSite {
  readonly siteId: string;
  readonly projectId: string;
  readonly unitId: string | null;
  readonly name: string | null;
}

export interface DerivedGetProduct {
  readonly productId: string;
  readonly projectId: string;
  readonly name: string | null;
  readonly productKey: string | null;
  readonly ean: string | null;
  readonly itemType: string;
}

export interface DerivedGetProductVariant {
  readonly variantId: string;
  readonly productId: string;
  readonly ordinal: number;
  readonly variantKey: string | null;
  readonly taxRate: string | null;
  readonly accountingCategoryName: string | null;
}

/** Position types that sell a product debit the chip; top-up products credit it. */
const productTypeByItemType: Readonly<Record<string, "Debit" | "Credit">> = {
  SellProduct: "Debit",
  TopupProduct: "Credit"
};

const derived = (resource: string, id: string, pseudonyms: Pseudonymizer) => ({
  sourceId: id,
  sourceHmac: pseudonyms.hmac(`source:get:${resource}`, id),
  sourceCreatedAt: null,
  sourceUpdatedAt: null
});

export const getDerivedUnitRow = (record: DerivedGetUnit, pseudonyms: Pseudonymizer): MirrorRow => {
  const scope = project(record.projectId);
  return {
    ...derived("units", record.unitId, pseudonyms),
    columns: { ...scope.columns, name: text(record.name), derivation: "transactions" },
    requiredParents: scope.requiredParents
  };
};

export const getDerivedSiteRow = (record: DerivedGetSite, pseudonyms: Pseudonymizer): MirrorRow => {
  const scope = project(record.projectId);
  return {
    ...derived("sites", record.siteId, pseudonyms),
    columns: {
      ...scope.columns,
      unit_source_id: sourceId(record.unitId),
      name: text(record.name),
      status: "Unknown",
      derivation: "transactions"
    },
    requiredParents: scope.requiredParents
  };
};

export const getDerivedProductRow = (
  record: DerivedGetProduct,
  pseudonyms: Pseudonymizer
): MirrorRow => {
  const productType = productTypeByItemType[record.itemType];
  if (productType === undefined)
    throw new TypeError(`no product type for position type ${record.itemType}`);
  const scope = project(record.projectId);
  return {
    ...derived("products", record.productId, pseudonyms),
    columns: {
      ...scope.columns,
      name: text(record.name),
      product_type: productType,
      product_key: text(record.productKey),
      ean_hmac: pseudonyms.optional("product-ean", record.ean),
      derivation: "transaction_items"
    },
    requiredParents: scope.requiredParents
  };
};

export const getDerivedProductVariantRow = (
  record: DerivedGetProductVariant,
  pseudonyms: Pseudonymizer
): MirrorRow => {
  const taxRate = decimal(record.taxRate);
  if (taxRate === null) throw new TypeError("variant without tax rate");
  return {
    ...derived("product_variants", record.variantId, pseudonyms),
    columns: {
      product_source_id: record.productId,
      variant_ordinal: record.ordinal,
      variant_key: text(record.variantKey),
      tax_rate: taxRate,
      accounting_category_name: text(record.accountingCategoryName),
      derivation: "transaction_items"
    },
    requiredParents: [
      { column: "product_row_id", table: "get.get_product", sourceId: record.productId }
    ]
  };
};

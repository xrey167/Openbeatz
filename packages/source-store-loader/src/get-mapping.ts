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
import { decimal, requireSourceId, sourceId, text, timestamp } from "./values.js";

/**
 * Allowlisted GET projections for `@openbeatz/get-store`. Holder names,
 * e-mail, phone, address, birth date, free-form assignment data, invoice URLs
 * and raw barcodes, tag numbers or receipt numbers never reach the store;
 * matching keys are stored as domain-separated HMACs.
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

export const getTaxRateRow = (
  record: GetTaxRate,
  pseudonyms: Pseudonymizer,
  projectId: string
): MirrorRow => {
  const scope = project(projectId);
  return {
    ...identity("tax_rates", record.id, pseudonyms, record.updateDate),
    columns: { ...scope.columns, name: text(record.name), rate: decimal(record.rate) },
    requiredParents: scope.requiredParents
  };
};

export const getTicketRow = (
  record: GetTicket,
  pseudonyms: Pseudonymizer,
  projectId: string
): MirrorRow => {
  const scope = project(projectId);
  return {
    ...identity("tickets", record.id, pseudonyms, record.updateDate),
    columns: {
      ...scope.columns,
      external_id_hmac: pseudonyms.optional("ticket-external-id", record.externalId),
      barcode_hmac: pseudonyms.optional("ticket-barcode", record.barcode),
      master_barcode_hmac: pseudonyms.optional("ticket-barcode", record.masterBarcode),
      ticket_type_name: text(record.ticketTypeName),
      cancelled: record.cancelled,
      holder_company_name: text(record.companyName),
      source_name: text(record.sourceName)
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
      tag_session_hmac: pseudonyms.optional("tag-session", record.tagSession)
    },
    requiredParents: scope.requiredParents
  };
};

export const getTransactionItemRow = (
  item: GetTransactionItem,
  ordinal: number,
  transaction: GetTransaction,
  pseudonyms: Pseudonymizer
): MirrorRow => ({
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
    product_ean: text(item.productEan),
    name: text(item.name),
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
});

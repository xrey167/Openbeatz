/**
 * Validated GET data contracts.
 *
 * These models are separate from the API client so mapping code can depend on
 * stable GET entities without depending on HTTP transport.
 */
export {
  accountingCategorySchema,
  areaSchema,
  companySchema,
  productListSchema,
  productSchema,
  productVariantSchema,
  projectSchema,
  siteSchema,
  ticketSchema,
  transactionSchema,
  type GetAccountingCategory,
  type GetArea,
  type GetCompany,
  type GetProduct,
  type GetProductList,
  type GetProductVariant,
  type GetProject,
  type GetSite,
  type GetTicket,
  type GetTransaction
} from "../api/get-client.js";

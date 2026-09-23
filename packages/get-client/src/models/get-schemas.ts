import { type Page, type PageRequest } from "@openbeatz/integration-core";
import { z } from "zod";

const guidSchema = z.string().uuid();
const dateTimeSchema = z.string().datetime({ offset: true });
const decimalSchema = z.string().or(z.number());
const optionalString = z.string().nullish();

export const projectSchema = z
  .object({
    id: guidSchema,
    name: optionalString,
    updateDate: dateTimeSchema,
    currencySymbol: optionalString,
    beginDate: dateTimeSchema.nullish(),
    endDate: dateTimeSchema.nullish(),
    shortId: optionalString
  })
  .passthrough();
export type GetProject = z.infer<typeof projectSchema>;
export const siteSchema = z.object({ id: guidSchema, updateDate: dateTimeSchema }).passthrough();
export type GetSite = z.infer<typeof siteSchema>;
export const areaSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    unitId: guidSchema.nullish(),
    key: optionalString,
    name: optionalString,
    accessQuery: optionalString,
    maxPaxCount: z.number().int().nullish(),
    countedWorkerTypes: z.array(z.string()).nullish(),
    parentAreaId: guidSchema.nullish(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetArea = z.infer<typeof areaSchema>;
export const companySchema = z
  .object({
    projectId: guidSchema,
    id: guidSchema,
    name: optionalString,
    unitId: guidSchema.nullish(),
    addressStreet: optionalString,
    addressPostalCode: optionalString,
    addressCity: optionalString,
    addressCountryIso: optionalString,
    vatId: optionalString,
    gln: optionalString,
    steuernummer: optionalString,
    contactName: optionalString, // GET promises a string here; email normalization belongs to a mapping workflow.
    contactEmail: z.string().nullish(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetCompany = z.infer<typeof companySchema>;
export const productListSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    unitId: guidSchema.nullish(),
    name: optionalString,
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetProductList = z.infer<typeof productListSchema>;
export const productVariantSchema = z
  .object({
    externalId: optionalString,
    priceInCredits: decimalSchema.nullish(),
    giftPartCredits: decimalSchema.nullish(),
    enableFieldQuery: z.boolean(),
    fieldQuery: optionalString,
    accountingCategoryName: optionalString,
    taxRate: decimalSchema,
    productDefaultVariant: z.boolean()
  })
  .passthrough();
export type GetProductVariant = z.infer<typeof productVariantSchema>;
export const productSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    updateDate: dateTimeSchema,
    name: optionalString,
    color: optionalString,
    ean: optionalString,
    type: z.string(),
    externalId: optionalString,
    productListId: guidSchema.nullish(),
    variants: z.array(productVariantSchema).nullish()
  })
  .passthrough();
export type GetProduct = z.infer<typeof productSchema>;
export const accountingCategorySchema = z
  .object({ id: guidSchema, key: optionalString, name: optionalString, updateDate: dateTimeSchema })
  .passthrough();
export type GetAccountingCategory = z.infer<typeof accountingCategorySchema>;
export const ticketSchema = z
  .object({
    id: guidSchema,
    externalId: optionalString,
    ticketTypeName: optionalString,
    cancelled: z.boolean(),
    updateDate: dateTimeSchema,
    details: optionalString,
    barcode: optionalString,
    givenName: optionalString,
    familyName: optionalString,
    email: z.string().email().nullish(),
    companyName: optionalString,
    role: optionalString,
    phone: optionalString,
    gender: optionalString,
    street: optionalString,
    zipCode: optionalString,
    city: optionalString,
    country: optionalString,
    sourceName: optionalString,
    masterBarcode: optionalString
  })
  .passthrough();
export type GetTicket = z.infer<typeof ticketSchema>;
export const transactionSchema = z
  .object({
    id: guidSchema,
    siteId: guidSchema.nullish(),
    siteName: optionalString,
    unitId: guidSchema.nullish(),
    unitName: optionalString,
    totalCreditsGross: decimalSchema,
    realCreditsGross: decimalSchema,
    giftCreditsGross: decimalSchema,
    currencyValueGross: decimalSchema,
    status: z.string(),
    updateDate: dateTimeSchema,
    transactionDate: dateTimeSchema.nullish(),
    serverReceiveDate: dateTimeSchema,
    receiptNr: optionalString,
    invoiceUrl: optionalString,
    invoicePdfUrl: optionalString,
    type: z.string()
  })
  .passthrough();
export type GetTransaction = z.infer<typeof transactionSchema>;

export const idEntitySchema = z.object({ id: guidSchema }).passthrough();
export const tagOverviewSchema = z.object({}).passthrough();
export const fieldSchema = z.object({ id: guidSchema, updateDate: dateTimeSchema }).passthrough();
export const unitSchema = z
  .object({ projectId: guidSchema, unitId: guidSchema, updateDate: dateTimeSchema })
  .passthrough();
export const tagChangeSchema = z.object({ updateDate: dateTimeSchema }).passthrough();
export const tagStateSchema = z.object({ updateDate: dateTimeSchema }).passthrough();
export const tagBlacklistSchema = z.object({}).passthrough();
export const ticketValidationSchema = z.object({}).passthrough();
export const pageSchema = <T>(itemSchema: z.ZodType<T>) =>
  z.object({
    data: z.array(itemSchema).default([]),
    next: z.string().optional(),
    nextAvailable: z.boolean()
  });

export interface GetTransactionFilter extends PageRequest {
  readonly siteIds?: readonly string[];
  readonly unitIds?: readonly string[];
  readonly transactionItemTypes?: readonly string[];
  readonly receivedFrom?: string;
  readonly receivedUntil?: string;
}
export const isGetTransactionFilter = (
  request: PageRequest | GetTransactionFilter
): request is GetTransactionFilter =>
  "siteIds" in request ||
  "unitIds" in request ||
  "transactionItemTypes" in request ||
  "receivedFrom" in request ||
  "receivedUntil" in request;
export interface GetClientConfig {
  readonly defaultPageSize?: number;
}
export type GetPage<T> = Page<T>;

import {
  isWithSchema,
  parseWithSchema,
  pageRequestSchema,
  type Page,
  type PageRequest
} from "@openbeatz/integration-core";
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
export const parseGetProject = (input: unknown): GetProject =>
  parseWithSchema(projectSchema, input, "GET project");
export const isGetProject = isWithSchema<GetProject>(projectSchema);
export const siteStatusSchema = z.enum(["Unknown", "Initialized", "Active", "Archived"]);
export type GetSiteStatus = z.infer<typeof siteStatusSchema>;
export const parseGetSiteStatus = (input: unknown): GetSiteStatus =>
  parseWithSchema(siteStatusSchema, input, "GET site status");
export const isGetSiteStatus = isWithSchema<GetSiteStatus>(siteStatusSchema);
export const siteSchema = z
  .object({
    id: guidSchema,
    unitId: guidSchema.nullish(),
    projectId: guidSchema,
    name: z.string().optional(),
    updateDate: dateTimeSchema,
    checkInAreaId: guidSchema.nullish(),
    checkOutAreaId: guidSchema.nullish(),
    status: siteStatusSchema
  })
  .passthrough();
export type GetSite = z.infer<typeof siteSchema>;
export const parseGetSite = (input: unknown): GetSite =>
  parseWithSchema(siteSchema, input, "GET site");
export const isGetSite = isWithSchema<GetSite>(siteSchema);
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
export const parseGetArea = (input: unknown): GetArea =>
  parseWithSchema(areaSchema, input, "GET area");
export const isGetArea = isWithSchema<GetArea>(areaSchema);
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
export const parseGetCompany = (input: unknown): GetCompany =>
  parseWithSchema(companySchema, input, "GET company");
export const isGetCompany = isWithSchema<GetCompany>(companySchema);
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
export const parseGetProductList = (input: unknown): GetProductList =>
  parseWithSchema(productListSchema, input, "GET product list");
export const isGetProductList = isWithSchema<GetProductList>(productListSchema);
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
export const parseGetProductVariant = (input: unknown): GetProductVariant =>
  parseWithSchema(productVariantSchema, input, "GET product variant");
export const isGetProductVariant = isWithSchema<GetProductVariant>(productVariantSchema);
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
export const parseGetProduct = (input: unknown): GetProduct =>
  parseWithSchema(productSchema, input, "GET product");
export const isGetProduct = isWithSchema<GetProduct>(productSchema);
export const accountingCategorySchema = z
  .object({ id: guidSchema, key: optionalString, name: optionalString, updateDate: dateTimeSchema })
  .passthrough();
export type GetAccountingCategory = z.infer<typeof accountingCategorySchema>;
export const parseGetAccountingCategory = (input: unknown): GetAccountingCategory =>
  parseWithSchema(accountingCategorySchema, input, "GET accounting category");
export const isGetAccountingCategory =
  isWithSchema<GetAccountingCategory>(accountingCategorySchema);
export const ticketSchema = z
  .object({
    id: guidSchema,
    externalId: optionalString,
    ticketTypeName: optionalString,
    /** Alias of the ticket type; for TicketPAY tickets a copy of the TicketPAY product name. */
    ticketTypeAlias: optionalString,
    cancelled: z.boolean(),
    /** Credits loaded onto the chip with the ticket (real and gift part). */
    realCredits: decimalSchema.nullish(),
    giftCredits: decimalSchema.nullish(),
    updateDate: dateTimeSchema,
    details: optionalString,
    barcode: optionalString,
    givenName: optionalString,
    familyName: optionalString,
    /** GET does not guarantee a normalized address; validation belongs to a mapping step. */
    email: optionalString,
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
export const parseGetTicket = (input: unknown): GetTicket =>
  parseWithSchema(ticketSchema, input, "GET ticket");
export const isGetTicket = isWithSchema<GetTicket>(ticketSchema);
/**
 * One transaction position (`FinanceModel` in the GET OpenAPI contract): the
 * product or variant sold, topped up, refunded or paid out, with its count,
 * credit amounts, tax rate and accounting category.
 */
export const transactionItemSchema = z
  .object({
    id: guidSchema,
    productId: guidSchema.nullish(),
    productVariantId: guidSchema.nullish(),
    productKey: optionalString,
    productVariantKey: optionalString,
    productEan: optionalString,
    name: optionalString,
    itemTotalCreditsGross: decimalSchema.nullish(),
    itemRealCreditsGross: decimalSchema.nullish(),
    itemGiftCreditsGross: decimalSchema.nullish(),
    itemCurrencyValueGross: decimalSchema.nullish(),
    taxRateRate: decimalSchema.nullish(),
    taxRateName: optionalString,
    type: z.string(),
    count: z.number().finite().nullish(),
    accountingCategoryId: guidSchema.nullish(),
    accountingCategoryName: optionalString
  })
  .passthrough();
export type GetTransactionItem = z.infer<typeof transactionItemSchema>;
export const parseGetTransactionItem = (input: unknown): GetTransactionItem =>
  parseWithSchema(transactionItemSchema, input, "GET transaction item");
export const isGetTransactionItem = isWithSchema<GetTransactionItem>(transactionItemSchema);

/** Payment method of a transaction (`PaymentModel`), e.g. card brand at a top-up terminal. */
export const transactionPaymentSchema = z
  .object({
    name: optionalString,
    provider: optionalString,
    brand: optionalString,
    variant: optionalString
  })
  .passthrough();
export type GetTransactionPayment = z.infer<typeof transactionPaymentSchema>;

/** A ticket scanned within a transaction (`TransactionTicketValidationModel`). */
export const transactionTicketValidationSchema = z
  .object({
    id: guidSchema,
    ticketId: guidSchema.nullish(),
    barcode: optionalString,
    ticketTypeId: guidSchema.nullish(),
    ticketValidationId: guidSchema.nullish(),
    ticketValid: z.boolean().nullish()
  })
  .passthrough();
export type GetTransactionTicketValidation = z.infer<typeof transactionTicketValidationSchema>;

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
    /** Chip session the transaction was booked on; the key to a customer's cashless activity. */
    tagSession: optionalString,
    transactionDate: dateTimeSchema.nullish(),
    serverReceiveDate: dateTimeSchema,
    receiptNr: optionalString,
    invoiceUrl: optionalString,
    invoicePdfUrl: optionalString,
    type: z.string(),
    /** Transaction positions; the GET contract marks them required, older payloads may omit them. */
    finances: z.array(transactionItemSchema).default([]),
    ticketValidations: z.array(transactionTicketValidationSchema).default([]),
    payment: transactionPaymentSchema.nullish()
  })
  .passthrough();
export type GetTransaction = z.infer<typeof transactionSchema>;
export const parseGetTransaction = (input: unknown): GetTransaction =>
  parseWithSchema(transactionSchema, input, "GET transaction");
export const isGetTransaction = isWithSchema<GetTransaction>(transactionSchema);

export const tagOverviewSchema = z
  .object({
    tagNr: z.string().optional(),
    availableCredits: decimalSchema,
    lockedCredits: decimalSchema
  })
  .passthrough();
export type GetTagOverview = z.infer<typeof tagOverviewSchema>;
export const parseGetTagOverview = (input: unknown): GetTagOverview =>
  parseWithSchema(tagOverviewSchema, input, "GET tag overview");
export const isGetTagOverview = isWithSchema<GetTagOverview>(tagOverviewSchema);

export const fieldTypeSchema = z.enum(["Unknown", "Flag", "Counter"]);
export type GetFieldType = z.infer<typeof fieldTypeSchema>;
export const parseGetFieldType = (input: unknown): GetFieldType =>
  parseWithSchema(fieldTypeSchema, input, "GET field type");
export const isGetFieldType = isWithSchema<GetFieldType>(fieldTypeSchema);
export const fieldSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    key: z.string().optional(),
    name: z.string().optional(),
    description: z.string().nullish(),
    type: fieldTypeSchema,
    startBit: z.number().int(),
    numBits: z.number().int(),
    minValue: z.number().int(),
    maxValue: z.number().int(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetField = z.infer<typeof fieldSchema>;
export const parseGetField = (input: unknown): GetField =>
  parseWithSchema(fieldSchema, input, "GET field");
export const isGetField = isWithSchema<GetField>(fieldSchema);

export const unitSchema = z
  .object({
    projectId: guidSchema,
    unitId: guidSchema,
    unitName: z.string().optional(),
    updateDate: dateTimeSchema,
    accessNumber: z.number().int().nullish(),
    parentId: guidSchema.nullish(),
    parentName: z.string().nullish(),
    managerQuery: z.string().optional(),
    companyId: guidSchema.nullish(),
    companyName: z.string().nullish()
  })
  .passthrough();
export type GetUnit = z.infer<typeof unitSchema>;
export const parseGetUnit = (input: unknown): GetUnit =>
  parseWithSchema(unitSchema, input, "GET unit");
export const isGetUnit = isWithSchema<GetUnit>(unitSchema);

export const taxRateSchema = z
  .object({
    id: guidSchema,
    name: z.string().optional(),
    rate: decimalSchema,
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetTaxRate = z.infer<typeof taxRateSchema>;
export const parseGetTaxRate = (input: unknown): GetTaxRate =>
  parseWithSchema(taxRateSchema, input, "GET tax rate");
export const isGetTaxRate = isWithSchema<GetTaxRate>(taxRateSchema);

export const tagAssignmentTypeSchema = z.enum(["Accredit", "TicketScan"]);
export const tagAssignmentStatusSchema = z.enum(["Ok", "Revoked"]);
/** GET documents four values; live data also carries `Unspecified`. */
export const genderSchema = z.enum(["Unknown", "Female", "Male", "Various", "Unspecified"]);
export type GetTagAssignmentType = z.infer<typeof tagAssignmentTypeSchema>;
export type GetTagAssignmentStatus = z.infer<typeof tagAssignmentStatusSchema>;
export type GetGender = z.infer<typeof genderSchema>;
export const tagAssignmentSchema = z
  .object({
    id: guidSchema,
    tagSession: z.string().nullish(),
    tagSessions: z.array(z.string()).nullish(),
    type: tagAssignmentTypeSchema,
    status: tagAssignmentStatusSchema,
    updateDate: dateTimeSchema,
    externalTicketId: z.string().nullish(),
    givenName: z.string().nullish(),
    familyName: z.string().nullish(),
    email: z.string().nullish(),
    data: z.string().nullish(),
    isIdentityProvider: z.boolean(),
    isPrimaryIdentity: z.boolean(),
    ticketId: guidSchema.nullish(),
    ticketTypeId: guidSchema.nullish(),
    ticketTypeKey: z.string().nullish(),
    companyName: z.string().nullish(),
    role: z.string().nullish(),
    phone: z.string().nullish(),
    /** Documented as GenderTypeEnum, but live data carries further values. */
    gender: z.string().nullish(),
    street: z.string().nullish(),
    zipCode: z.string().nullish(),
    city: z.string().nullish(),
    country: z.string().nullish(),
    dateOfBirth: z.string().nullish()
  })
  .passthrough();
export type GetTagAssignment = z.infer<typeof tagAssignmentSchema>;
export const parseGetTagAssignment = (input: unknown): GetTagAssignment =>
  parseWithSchema(tagAssignmentSchema, input, "GET tag assignment");
export const isGetTagAssignment = isWithSchema<GetTagAssignment>(tagAssignmentSchema);

export const tagBlacklistSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    updateDate: dateTimeSchema,
    createDate: dateTimeSchema,
    tagNr: z.string().nullish(),
    tagSessionCounter: z.number().int(),
    unitId: guidSchema.nullish(),
    reason: z.string().nullish(),
    blockOnSite: z.boolean().nullish(),
    blockOnline: z.boolean().nullish(),
    note: z.string().nullish()
  })
  .passthrough();
export type GetTagBlacklist = z.infer<typeof tagBlacklistSchema>;
export const parseGetTagBlacklist = (input: unknown): GetTagBlacklist =>
  parseWithSchema(tagBlacklistSchema, input, "GET tag blacklist");
export const isGetTagBlacklist = isWithSchema<GetTagBlacklist>(tagBlacklistSchema);

export const tagChangeStatusSchema = z.enum(["Pending", "Written", "Failed", "Cancelled"]);
export const tagChangeItemChangeSchema = z
  .object({ request: z.string().optional(), results: z.array(z.string()).optional() })
  .passthrough();
export const tagChangeItemSchema = z
  .object({
    reference: z.string().optional(),
    name: z.string().optional(),
    taxRate: decimalSchema,
    accountingCategory: z.string().optional(),
    changes: z.array(tagChangeItemChangeSchema).optional()
  })
  .passthrough();
export const tagChangeSchema = z
  .object({
    externalReference: z.string().optional(),
    updateDate: dateTimeSchema,
    referenceDate: z.string(),
    tagSession: z.string().optional(),
    transactionId: guidSchema,
    tagChangeId: guidSchema,
    unitId: guidSchema,
    siteId: guidSchema,
    cancellationRequested: z.boolean(),
    status: tagChangeStatusSchema,
    items: z.array(tagChangeItemSchema).optional()
  })
  .passthrough();
export type GetTagChange = z.infer<typeof tagChangeSchema>;
export const parseGetTagChange = (input: unknown): GetTagChange =>
  parseWithSchema(tagChangeSchema, input, "GET tag change");
export const isGetTagChange = isWithSchema<GetTagChange>(tagChangeSchema);

export const ticketChangeItemChangeSchema = z
  .object({ changeId: guidSchema, request: z.string().optional() })
  .passthrough();
export const ticketChangeItemSchema = z
  .object({
    reference: z.string().optional(),
    name: z.string().optional(),
    taxRate: decimalSchema,
    accountingCategory: z.string().optional(),
    changes: z.array(ticketChangeItemChangeSchema).optional()
  })
  .passthrough();
export const ticketChangeResultSchema = z
  .object({ changeId: guidSchema, results: z.array(z.string()).optional() })
  .passthrough();
export const ticketChangeApplySchema = z
  .object({
    applyDate: dateTimeSchema,
    tagSession: z.string().optional(),
    destinationTransactionId: guidSchema,
    changeResults: z.array(ticketChangeResultSchema).optional(),
    appliedOnline: z.boolean(),
    tagChangeExternalReference: z.string().optional()
  })
  .passthrough();
export const ticketChangeSchema = z
  .object({
    externalReference: z.string().optional(),
    updateDate: dateTimeSchema,
    barcode: z.string().optional(),
    changeId: guidSchema,
    unitId: guidSchema,
    siteId: guidSchema,
    items: z.array(ticketChangeItemSchema).optional(),
    applies: z.array(ticketChangeApplySchema).optional()
  })
  .passthrough();
export type GetTicketChange = z.infer<typeof ticketChangeSchema>;
export const parseGetTicketChange = (input: unknown): GetTicketChange =>
  parseWithSchema(ticketChangeSchema, input, "GET ticket change");
export const isGetTicketChange = isWithSchema<GetTicketChange>(ticketChangeSchema);

export const workTimeStampTypeSchema = z.enum(["Info", "Begin", "End"]);
export const workTimeStampSchema = z
  .object({
    id: guidSchema,
    updateDate: dateTimeSchema,
    type: workTimeStampTypeSchema,
    recordDate: dateTimeSchema,
    unitId: guidSchema,
    costCenterId: guidSchema.nullish(),
    costCenterName: z.string().nullish(),
    siteId: guidSchema.nullish(),
    siteName: z.string().nullish(),
    workerTagSession: z.string().nullish(),
    workerGivenName: z.string().nullish(),
    workerFamilyName: z.string().nullish(),
    operatorTagSession: z.string().nullish(),
    operatorGivenName: z.string().nullish(),
    operatorFamilyName: z.string().nullish(),
    rating: z.number().int(),
    note: z.string().nullish()
  })
  .passthrough();
export type GetWorkTimeStamp = z.infer<typeof workTimeStampSchema>;
export const parseGetWorkTimeStamp = (input: unknown): GetWorkTimeStamp =>
  parseWithSchema(workTimeStampSchema, input, "GET work time stamp");
export const isGetWorkTimeStamp = isWithSchema<GetWorkTimeStamp>(workTimeStampSchema);

export const workTimeSchema = z
  .object({
    id: guidSchema,
    updateDate: dateTimeSchema,
    unitId: guidSchema,
    workerTagSession: z.string().nullish(),
    beginStampId: guidSchema.nullish(),
    beginDate: dateTimeSchema.nullish(),
    beginCostCenterId: guidSchema.nullish(),
    beginCostCenterName: z.string().nullish(),
    beginSiteId: guidSchema.nullish(),
    beginSiteName: z.string().nullish(),
    beginNote: z.string().nullish(),
    endStampId: guidSchema.nullish(),
    endDate: dateTimeSchema.nullish(),
    endCostCenterId: guidSchema.nullish(),
    endCostCenterName: z.string().nullish(),
    endSiteId: guidSchema.nullish(),
    endSiteName: z.string().nullish(),
    endNote: z.string().nullish(),
    hours: z.number().nullish(),
    seconds: z.number().nullish(),
    rating: z.number().int().nullish()
  })
  .passthrough();
export type GetWorkTime = z.infer<typeof workTimeSchema>;
export const parseGetWorkTime = (input: unknown): GetWorkTime =>
  parseWithSchema(workTimeSchema, input, "GET work time");
export const isGetWorkTime = isWithSchema<GetWorkTime>(workTimeSchema);

export const ticketValidationSchema = z
  .object({
    id: guidSchema,
    ticketId: guidSchema.nullish(),
    barcode: z.string().nullish(),
    ticketTypeId: guidSchema.nullish(),
    ticketDeclaredValid: z.boolean(),
    ticketValid: z.boolean(),
    isReversal: z.boolean().optional(),
    visits: z.number().int(),
    unitId: guidSchema.nullish(),
    siteId: guidSchema.nullish(),
    unitName: z.string().nullish(),
    siteName: z.string().nullish(),
    workerTagNr: z.string().nullish(),
    errorMessage: z.string().nullish(),
    genericData: z.string().nullish(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetTicketValidation = z.infer<typeof ticketValidationSchema>;
export const parseGetTicketValidation = (input: unknown): GetTicketValidation =>
  parseWithSchema(ticketValidationSchema, input, "GET ticket validation");
export const isGetTicketValidation = isWithSchema<GetTicketValidation>(ticketValidationSchema);

export const tagSystemFlagsSchema = z
  .object({
    chipEnabled: z.boolean(),
    postPayEnabled: z.boolean(),
    isBlacklisted: z.boolean(),
    isNotInitialChip: z.boolean(),
    tagPawnPaid: z.boolean(),
    tagPawnDisabled: z.boolean(),
    activationFeePaid: z.boolean(),
    activationFeeDisabled: z.boolean(),
    adminPermission: z.boolean(),
    managerPermission: z.boolean(),
    workerPermission: z.boolean(),
    powerWorkerPermission: z.boolean()
  })
  .passthrough();
export const flagValueFieldSchema = z
  .object({
    key: z.string().optional(),
    name: z.string().optional(),
    description: z.string().optional(),
    booleanValue: z.boolean()
  })
  .passthrough();
export const counterValueFieldSchema = z
  .object({
    key: z.string().optional(),
    name: z.string().optional(),
    description: z.string().optional(),
    integerValue: z.number().int()
  })
  .passthrough();
export const utf8StringValueFieldSchema = z
  .object({
    key: z.string().optional(),
    name: z.string().optional(),
    description: z.string().optional(),
    utf8StringValue: z.string().optional()
  })
  .passthrough();
export const projectFieldsSchema = z
  .object({
    flagValueFields: z.array(flagValueFieldSchema).optional(),
    counterValueFields: z.array(counterValueFieldSchema).optional(),
    utf8StringValueFields: z.array(utf8StringValueFieldSchema).optional()
  })
  .passthrough();
export const publicTagStateSchema = z
  .object({
    timeStamp: dateTimeSchema,
    tagNr: z.string().optional(),
    sessionCounter: z.number().int(),
    managerGroup: z.number().int(),
    normalCredits: decimalSchema,
    pureGiftCredits: decimalSchema,
    preGiftCredits: decimalSchema,
    totalCredits: decimalSchema,
    creditsForPayout: decimalSchema,
    systemFlags: tagSystemFlagsSchema.optional(),
    projectFields: projectFieldsSchema.optional()
  })
  .passthrough();
export const tagStateSchema = z
  .object({
    isRootTag: z.boolean(),
    rootTagNr: z.string().nullish(),
    rootSessionCounter: z.number().int().nullish(),
    isBlocked: z.boolean(),
    blockReason: z.string().nullish(),
    lastKnownTagState: publicTagStateSchema.optional(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetTagState = z.infer<typeof tagStateSchema>;
export const parseGetTagState = (input: unknown): GetTagState =>
  parseWithSchema(tagStateSchema, input, "GET tag state");
export const isGetTagState = isWithSchema<GetTagState>(tagStateSchema);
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
/** GET serves up to 5 000 records per page, above the shared default of 500. */
const getPageRequestSchema = pageRequestSchema.extend({
  limit: z.number().int().min(1).max(5_000)
});

export const getTransactionFilterSchema = getPageRequestSchema.extend({
  siteIds: z.array(z.string().min(1)).optional(),
  unitIds: z.array(z.string().min(1)).optional(),
  transactionItemTypes: z.array(z.string().min(1)).optional(),
  receivedFrom: dateTimeSchema.optional(),
  receivedUntil: dateTimeSchema.optional()
});
export const parseGetTransactionFilter = (input: unknown): GetTransactionFilter =>
  parseWithSchema(
    getTransactionFilterSchema,
    input,
    "GET transaction filter"
  ) as GetTransactionFilter;
export const isGetTransactionFilter = (request: unknown): request is GetTransactionFilter =>
  getTransactionFilterSchema.safeParse(request).success;
export interface GetTagAssignmentFilter extends PageRequest {
  readonly externalTicketId?: string;
}
export const getTagAssignmentFilterSchema = getPageRequestSchema.extend({
  externalTicketId: z.string().min(1).optional()
});
export const parseGetTagAssignmentFilter = (input: unknown): GetTagAssignmentFilter =>
  parseWithSchema(
    getTagAssignmentFilterSchema,
    input,
    "GET tag assignment filter"
  ) as GetTagAssignmentFilter;
export const isGetTagAssignmentFilter = (request: unknown): request is GetTagAssignmentFilter =>
  getTagAssignmentFilterSchema.safeParse(request).success;
export interface GetClientConfig {
  readonly defaultPageSize?: number;
}
export const getClientConfigSchema = z.object({
  defaultPageSize: z.number().int().positive().max(5_000).optional()
});
export const parseGetClientConfig = (input: unknown): GetClientConfig =>
  parseWithSchema(getClientConfigSchema, input, "GET client configuration") as GetClientConfig;
export const isGetClientConfig = isWithSchema<GetClientConfig>(
  getClientConfigSchema as z.ZodType<GetClientConfig>
);
export type GetPage<T> = Page<T>;

import { z } from "zod";

import {
  openbeatzAllocationBasisValues,
  openbeatzAllotmentTypeValues,
  openbeatzCalcGateStatusValues,
  openbeatzCalcJobValues,
  openbeatzCalcPartitionOutcomeValues,
  openbeatzCalcRunStatusValues,
  openbeatzCalcVersionStatusValues,
  openbeatzQualityResultValues,
  openbeatzAutoLinkMatchFieldValues,
  openbeatzDeterministicItemReferenceTypeValues,
  openbeatzEventDayCodeValues,
  openbeatzEventKindValues,
  openbeatzEventReferenceRoleValues,
  openbeatzEventReferenceSystemValues,
  openbeatzFinanceApprovalStatusValues,
  openbeatzFinancialStatusValues,
  openbeatzFinancialTreatmentValues,
  openbeatzIdentityRoleValues,
  openbeatzImportSystemValues,
  openbeatzItemKindValues,
  openbeatzItemReferenceLinkMethodValues,
  openbeatzItemReferenceStatusValues,
  openbeatzItemReferenceSystemValues,
  openbeatzItemReferenceTypeValues,
  openbeatzItemResolutionValues,
  openbeatzItemReviewReasonValues,
  openbeatzItemReviewRoleValues,
  openbeatzItemReviewStatusValues,
  openbeatzItemStatusValues,
  openbeatzItemVariantStatusValues,
  openbeatzLinkMethodValues,
  openbeatzLinkStatusValues,
  openbeatzMappingMatchFieldValues,
  openbeatzMappingMatchOperatorValues,
  openbeatzMappingResultModeValues,
  openbeatzMappingRuleStatusValues,
  openbeatzNormalizerCodeValues,
  openbeatzOdooCreateVariantValues,
  openbeatzOdooSyncLevelValues,
  openbeatzPostingKindValues,
  openbeatzPricePhaseClassValues,
  openbeatzReleaseStatusValues,
  openbeatzRevenueClassValues,
  openbeatzSalesChannelValues,
  openbeatzSourceCategoryKindValues,
  openbeatzSourceCategoryStatusValues,
  openbeatzVatCalculationTypeValues,
  openbeatzSourceBridgeKeyTypeValues,
  openbeatzSourceRelationKindValues,
  openbeatzSourceRelationMethodValues,
  openbeatzSourceRelationStatusValues,
  openbeatzSourceResourceValues,
  openbeatzSourceSystemValues
} from "./schema.js";

const utcTimestampSchema = z.string().datetime({ offset: true });
const uuidSchema = z.string().uuid();
const tenantKeySchema = z.string().trim().min(1).max(128);
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, "Expected a SHA-256 digest");
const sourceNumericSchema = z.union([z.number().finite(), z.string().regex(/^-?\d+(\.\d+)?$/)]);

const parse = <T>(schema: z.ZodType<T>, input: unknown, label: string): T => {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new Error(
    `${label} is invalid: ${result.error.issues.map((issue) => issue.message).join("; ")}`
  );
};

const is =
  <T>(schema: z.ZodType<T>) =>
  (input: unknown): input is T =>
    schema.safeParse(input).success;

const resourceMatchesSystem = (sourceSystem: string, sourceResource: string) =>
  sourceResource.startsWith(`${sourceSystem}:`);

export const openbeatzSourceSystemSchema = z.enum(openbeatzSourceSystemValues);
export type OpenbeatzSourceSystem = z.infer<typeof openbeatzSourceSystemSchema>;
export const parseOpenbeatzSourceSystem = (input: unknown): OpenbeatzSourceSystem =>
  parse(openbeatzSourceSystemSchema, input, "OpenBeatz source system");
export const isOpenbeatzSourceSystem = is<OpenbeatzSourceSystem>(openbeatzSourceSystemSchema);

export const openbeatzImportSystemSchema = z.enum(openbeatzImportSystemValues);
export type OpenbeatzImportSystem = z.infer<typeof openbeatzImportSystemSchema>;
export const parseOpenbeatzImportSystem = (input: unknown): OpenbeatzImportSystem =>
  parse(openbeatzImportSystemSchema, input, "OpenBeatz import system");
export const isOpenbeatzImportSystem = is<OpenbeatzImportSystem>(openbeatzImportSystemSchema);

export const openbeatzSourceResourceSchema = z.enum(openbeatzSourceResourceValues);
export type OpenbeatzSourceResource = z.infer<typeof openbeatzSourceResourceSchema>;
export const parseOpenbeatzSourceResource = (input: unknown): OpenbeatzSourceResource =>
  parse(openbeatzSourceResourceSchema, input, "OpenBeatz source resource");
export const isOpenbeatzSourceResource = is<OpenbeatzSourceResource>(openbeatzSourceResourceSchema);

export const openbeatzSourceRelationKindSchema = z.enum(openbeatzSourceRelationKindValues);
export type OpenbeatzSourceRelationKind = z.infer<typeof openbeatzSourceRelationKindSchema>;
export const parseOpenbeatzSourceRelationKind = (input: unknown): OpenbeatzSourceRelationKind =>
  parse(openbeatzSourceRelationKindSchema, input, "OpenBeatz source relation kind");
export const isOpenbeatzSourceRelationKind = is<OpenbeatzSourceRelationKind>(
  openbeatzSourceRelationKindSchema
);

export const openbeatzPostingKindSchema = z.enum(openbeatzPostingKindValues);
export type OpenbeatzPostingKind = z.infer<typeof openbeatzPostingKindSchema>;
export const parseOpenbeatzPostingKind = (input: unknown): OpenbeatzPostingKind =>
  parse(openbeatzPostingKindSchema, input, "OpenBeatz posting kind");
export const isOpenbeatzPostingKind = is<OpenbeatzPostingKind>(openbeatzPostingKindSchema);

export const openbeatzFinancialStatusSchema = z.enum(openbeatzFinancialStatusValues);
export type OpenbeatzFinancialStatus = z.infer<typeof openbeatzFinancialStatusSchema>;
export const parseOpenbeatzFinancialStatus = (input: unknown): OpenbeatzFinancialStatus =>
  parse(openbeatzFinancialStatusSchema, input, "OpenBeatz financial status");
export const isOpenbeatzFinancialStatus = is<OpenbeatzFinancialStatus>(
  openbeatzFinancialStatusSchema
);

export const openbeatzFinanceApprovalStatusSchema = z.enum(openbeatzFinanceApprovalStatusValues);
export type OpenbeatzFinanceApprovalStatus = z.infer<typeof openbeatzFinanceApprovalStatusSchema>;
export const parseOpenbeatzFinanceApprovalStatus = (
  input: unknown
): OpenbeatzFinanceApprovalStatus =>
  parse(openbeatzFinanceApprovalStatusSchema, input, "OpenBeatz finance approval status");
export const isOpenbeatzFinanceApprovalStatus = is<OpenbeatzFinanceApprovalStatus>(
  openbeatzFinanceApprovalStatusSchema
);

export const openbeatzCustomerSchema = z
  .object({
    tenantKey: tenantKeySchema,
    displayName: z.string().trim().min(1).max(500),
    customerKind: z.enum(["organization", "person", "unknown"]).default("unknown"),
    status: z.enum(["active", "inactive", "archived"]).default("active"),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    sourceOfTruth: z.enum(["manual", "get", "ticketpay", "mixed"]).default("manual"),
    mappingVersion: z.number().int().positive()
  })
  .strict();
export type OpenbeatzCustomer = z.infer<typeof openbeatzCustomerSchema>;
export const parseOpenbeatzCustomer = (input: unknown): OpenbeatzCustomer =>
  parse(openbeatzCustomerSchema, input, "OpenBeatz customer");
export const isOpenbeatzCustomer = is<OpenbeatzCustomer>(openbeatzCustomerSchema);

/** Business codes: upper case, digits and dashes, at most 20 characters. */
const codeSchema = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, "Expected a code (A-Z, 0-9, -)");
const itemCodeSchema = z
  .string()
  .regex(/^AR-[A-Z0-9-]{1,17}$/, "Expected an item code AR-… with at most 20 characters");
const editionCodeSchema = z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,9}$/, "Expected an edition code");
const evidenceSchema = z.string().trim().min(1).max(500);
const ruleEvidenceSchema = z.string().regex(/^rule:\S/, "Rule evidence must start with rule:");
const centsSchema = z.bigint().nonnegative();
const isRuleEvidence = (value: string | undefined) =>
  value !== undefined && ruleEvidenceSchema.safeParse(value).success;

/**
 * 50030 OB Item. `itemCode` is optional: the database assigns `AR-G` + item_no.
 * Only packages are edition-bound; admission must hang under ERL-EIN (checked
 * by the database with the category tree).
 */
export const openbeatzItemSchema = z
  .object({
    tenantKey: tenantKeySchema,
    itemCode: itemCodeSchema.optional(),
    displayName: z.string().trim().min(1).max(500),
    displayNameEn: z.string().trim().min(1).max(500).optional(),
    itemKind: z.enum(openbeatzItemKindValues).default("unknown"),
    status: z.enum(openbeatzItemStatusValues).default("review"),
    itemCategoryRowId: uuidSchema,
    productPostingGroupCode: codeSchema,
    vatProductPostingGroupCode: codeSchema,
    baseUnitCode: codeSchema,
    admissionRelevant: z.boolean().default(false),
    excludedFromCustomerKpi: z.boolean().default(false),
    isSystemItem: z.boolean().default(false),
    hasComponents: z.boolean().default(false),
    saleAllowed: z.boolean().default(false),
    purchaseAllowed: z.boolean().default(false),
    odooSyncLevel: z.enum(openbeatzOdooSyncLevelValues).default("none"),
    collectiveItemRowId: uuidSchema.optional(),
    editionEventRowId: uuidSchema.optional(),
    predecessorItemRowId: uuidSchema.optional(),
    blocked: z.boolean().default(false),
    sourceOfTruth: z.enum(["manual", "get", "ticketpay", "mixed"]).default("manual"),
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.itemKind === "product")
      context.addIssue({
        code: "custom",
        path: ["itemKind"],
        message: "item kind product is deprecated and is not assigned any more"
      });
    if ((value.odooSyncLevel === "collective") !== (value.collectiveItemRowId !== undefined))
      context.addIssue({
        code: "custom",
        path: ["collectiveItemRowId"],
        message: "Exactly collective items name their collective item"
      });
    if (value.editionEventRowId !== undefined && value.itemKind !== "package")
      context.addIssue({
        code: "custom",
        path: ["editionEventRowId"],
        message: "Only packages are bound to an edition"
      });
  });
export type OpenbeatzItem = z.infer<typeof openbeatzItemSchema>;
export const parseOpenbeatzItem = (input: unknown): OpenbeatzItem =>
  parse(openbeatzItemSchema, input, "OpenBeatz item");
export const isOpenbeatzItem = is<OpenbeatzItem>(openbeatzItemSchema);

/** 50020 OB Event: a festival edition names festival, year and edition code. */
export const openbeatzEventSchema = z
  .object({
    tenantKey: tenantKeySchema,
    displayName: z.string().trim().min(1).max(500),
    status: z.enum(["planned", "active", "completed", "cancelled", "unknown"]).default("unknown"),
    startsAt: utcTimestampSchema.optional(),
    endsAt: utcTimestampSchema.optional(),
    eventKind: z.enum(openbeatzEventKindValues).default("other"),
    festivalCode: codeSchema.optional(),
    editionYear: z.number().int().min(2000).max(2100).optional(),
    editionCode: editionCodeSchema.optional(),
    venueCode: codeSchema.optional(),
    timezone: z.string().trim().min(1).max(64).default("Europe/Berlin"),
    presaleStartsAt: utcTimestampSchema.optional(),
    presaleEndsAt: utcTimestampSchema.optional(),
    sourceOfTruth: z.enum(["manual", "get", "ticketpay", "mixed"]).default("manual"),
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.startsAt !== undefined && value.endsAt !== undefined && value.startsAt > value.endsAt)
      context.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "Event end must not precede event start"
      });
    if (
      value.presaleStartsAt !== undefined &&
      value.presaleEndsAt !== undefined &&
      value.presaleStartsAt > value.presaleEndsAt
    )
      context.addIssue({
        code: "custom",
        path: ["presaleEndsAt"],
        message: "Presale end must not precede presale start"
      });
    if (
      value.eventKind === "festival_edition" &&
      (value.festivalCode === undefined ||
        value.editionYear === undefined ||
        value.editionCode === undefined)
    )
      context.addIssue({
        code: "custom",
        path: ["eventKind"],
        message: "A festival edition requires festival code, edition year and edition code"
      });
    if (value.eventKind !== "festival_edition" && value.festivalCode !== undefined)
      context.addIssue({
        code: "custom",
        path: ["festivalCode"],
        message: "Only festival editions belong to a festival"
      });
  });
export type OpenbeatzEvent = z.infer<typeof openbeatzEventSchema>;
export const parseOpenbeatzEvent = (input: unknown): OpenbeatzEvent =>
  parse(openbeatzEventSchema, input, "OpenBeatz event");
export const isOpenbeatzEvent = is<OpenbeatzEvent>(openbeatzEventSchema);

/** A strict manifest from either source store, with no provider raw ID or payload. */
export const openbeatzSourceObservationSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystem: openbeatzSourceSystemSchema,
    sourceResource: openbeatzSourceResourceSchema,
    sourceRecordHmac: sha256Schema,
    sourceRevisionHash: sha256Schema,
    projectionHash: sha256Schema.optional(),
    sourceUpdatedAt: utcTimestampSchema.optional(),
    observedAt: utcTimestampSchema,
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (!resourceMatchesSystem(value.sourceSystem, value.sourceResource))
      context.addIssue({
        code: "custom",
        path: ["sourceResource"],
        message: "Source resource must belong to source system"
      });
  });
export type OpenbeatzSourceObservation = z.infer<typeof openbeatzSourceObservationSchema>;
export const parseOpenbeatzSourceObservation = (input: unknown): OpenbeatzSourceObservation =>
  parse(openbeatzSourceObservationSchema, input, "OpenBeatz source observation");
export const isOpenbeatzSourceObservation = is<OpenbeatzSourceObservation>(
  openbeatzSourceObservationSchema
);

/**
 * Canonical joins are created only by a source-proven foreign identity or a
 * reviewed manual decision. Fuzzy names, e-mail, and date proximity are not
 * available link methods.
 */
export const openbeatzSourceLinkSchema = z
  .object({
    tenantKey: tenantKeySchema,
    masterKind: z.enum(["customer", "item", "event"]),
    masterRowId: uuidSchema,
    sourceRecordRowId: uuidSchema,
    linkMethod: z.enum(openbeatzLinkMethodValues),
    linkStatus: z.enum(openbeatzLinkStatusValues),
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    linkedBy: z.string().trim().min(1).max(256).optional(),
    linkedAt: utcTimestampSchema,
    supersededAt: utcTimestampSchema.optional(),
    mappingVersion: z.number().int().positive().default(1),
    identityMemberRowId: uuidSchema.optional(),
    identityRole: z.enum(openbeatzIdentityRoleValues).optional(),
    /** Item links: the proven variant and the 50032 reference the link was generated from. */
    itemVariantRowId: uuidSchema.optional(),
    itemReferenceRowId: uuidSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.linkMethod === "manual_verified" && value.evidenceReference === undefined)
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Manual verified links require evidence"
      });
    if (
      value.linkMethod === "rule_verified" &&
      value.masterKind === "customer" &&
      (value.identityMemberRowId === undefined ||
        value.evidenceReference !== `identity-member:${value.identityMemberRowId}`)
    )
      context.addIssue({
        code: "custom",
        path: ["identityMemberRowId"],
        message: "Rule verified customer links are evidenced by their identity cluster member"
      });
    if (
      value.linkMethod === "rule_verified" &&
      value.masterKind !== "customer" &&
      (!isRuleEvidence(value.evidenceReference) ||
        value.identityMemberRowId !== undefined ||
        (value.masterKind === "item" && value.itemReferenceRowId === undefined))
    )
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message:
          "Rule verified item and event links carry rule: evidence (items also their item reference)"
      });
    if (
      value.masterKind !== "item" &&
      (value.itemVariantRowId !== undefined || value.itemReferenceRowId !== undefined)
    )
      context.addIssue({
        code: "custom",
        path: ["itemVariantRowId"],
        message: "Only item links name a variant or item reference"
      });
    if (value.linkStatus === "superseded" && value.supersededAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Superseded links require supersededAt"
      });
    if (value.linkStatus !== "superseded" && value.supersededAt !== undefined)
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Only superseded links may have supersededAt"
      });
  });
export type OpenbeatzSourceLink = z.infer<typeof openbeatzSourceLinkSchema>;
export const parseOpenbeatzSourceLink = (input: unknown): OpenbeatzSourceLink =>
  parse(openbeatzSourceLinkSchema, input, "OpenBeatz source link");
export const isOpenbeatzSourceLink = is<OpenbeatzSourceLink>(openbeatzSourceLinkSchema);

/** A source-internal relationship can be provider-proven or reviewed manually. */
export const openbeatzSourceRelationSchema = z
  .object({
    tenantKey: tenantKeySchema,
    fromSourceRecordRowId: uuidSchema,
    toSourceRecordRowId: uuidSchema,
    relationKind: openbeatzSourceRelationKindSchema,
    relationMethod: z.enum(openbeatzSourceRelationMethodValues).default("source_verified"),
    relationStatus: z.enum(openbeatzSourceRelationStatusValues).default("active"),
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    relatedAt: utcTimestampSchema,
    supersededAt: utcTimestampSchema.optional(),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .superRefine((value, context) => {
    if (value.fromSourceRecordRowId === value.toSourceRecordRowId)
      context.addIssue({
        code: "custom",
        path: ["toSourceRecordRowId"],
        message: "Source relation may not point a source record to itself"
      });
    if (value.relationMethod === "manual_verified" && value.evidenceReference === undefined)
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Manual verified source relations require evidence"
      });
    if (value.relationStatus === "superseded" && value.supersededAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Superseded source relations require supersededAt"
      });
    if (value.relationStatus !== "superseded" && value.supersededAt !== undefined)
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Only superseded source relations may have supersededAt"
      });
  });
export type OpenbeatzSourceRelation = z.infer<typeof openbeatzSourceRelationSchema>;
export const parseOpenbeatzSourceRelation = (input: unknown): OpenbeatzSourceRelation =>
  parse(openbeatzSourceRelationSchema, input, "OpenBeatz source relation");
export const isOpenbeatzSourceRelation = is<OpenbeatzSourceRelation>(openbeatzSourceRelationSchema);

/**
 * The only cross-system link: a TicketPAY ticket bridged to the GET ticket
 * issued for it, proven by the same barcode or external-id HMAC on both sides.
 * The database additionally checks the resource pair (`ticketpay:tickets` →
 * `get:tickets`) and allows one active partner per ticket.
 */
export const openbeatzSourceBridgeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    fromSourceRecordRowId: uuidSchema,
    toSourceRecordRowId: uuidSchema,
    bridgeKeyType: z.enum(openbeatzSourceBridgeKeyTypeValues),
    bridgeKeyHmac: sha256Schema,
    relationMethod: z.enum(openbeatzSourceRelationMethodValues).default("source_verified"),
    relationStatus: z.enum(openbeatzSourceRelationStatusValues).default("active"),
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    verifiedAt: utcTimestampSchema,
    supersededAt: utcTimestampSchema.optional(),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .superRefine((value, context) => {
    if (value.fromSourceRecordRowId === value.toSourceRecordRowId)
      context.addIssue({
        code: "custom",
        path: ["toSourceRecordRowId"],
        message: "Source bridge may not point a source record to itself"
      });
    if (value.relationMethod === "manual_verified" && value.evidenceReference === undefined)
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Manual verified source bridges require evidence"
      });
    if ((value.relationStatus === "superseded") !== (value.supersededAt !== undefined))
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Only superseded source bridges have supersededAt, and they require it"
      });
  });
export type OpenbeatzSourceBridge = z.infer<typeof openbeatzSourceBridgeSchema>;
export const parseOpenbeatzSourceBridge = (input: unknown): OpenbeatzSourceBridge =>
  parse(openbeatzSourceBridgeSchema, input, "OpenBeatz source bridge");
export const isOpenbeatzSourceBridge = is<OpenbeatzSourceBridge>(openbeatzSourceBridgeSchema);

/** An immutable unified posting draft before the database assigns an entry number. */
export const openbeatzPostingDraftSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceObservationRowId: uuidSchema,
    sourceSystem: openbeatzSourceSystemSchema,
    sourceResource: openbeatzSourceResourceSchema,
    postingKind: openbeatzPostingKindSchema,
    postingLeg: z.number().int().positive().default(1),
    isOpeningBalance: z.boolean().default(false),
    customerRowId: uuidSchema.optional(),
    itemRowId: uuidSchema.optional(),
    eventRowId: uuidSchema.optional(),
    relationResolution: z.enum([
      "source_verified",
      "manual_verified",
      "rule_verified",
      "unresolved"
    ]),
    customerDelta: z.number().int().default(0),
    itemQuantityDelta: sourceNumericSchema.default(0),
    ticketDelta: z.number().int().default(0),
    validationDelta: z.number().int().default(0),
    creditDelta: sourceNumericSchema.default(0),
    sourceAmount: sourceNumericSchema.nullable().optional(),
    currencyKey: z.string().trim().min(1).max(16).nullable().optional(),
    normalizedAmountCents: z.bigint().nullable().optional(),
    normalizationState: z
      .enum(["not_applicable", "source_only", "normalized_verified"])
      .default("source_only"),
    financialStatus: openbeatzFinancialStatusSchema.default("source_observed"),
    effectiveAt: utcTimestampSchema,
    observedAt: utcTimestampSchema,
    /** Item and variant resolve separately from customer and event. */
    itemResolution: z.enum(openbeatzItemResolutionValues).default("unresolved"),
    itemVariantRowId: uuidSchema.optional(),
    itemReferenceRowId: uuidSchema.optional(),
    /** Source key of the fact the reference path was resolved from; required with a reference. */
    itemReferenceKeyNo: z
      .string()
      .min(1)
      .max(200)
      .refine((key) => !key.includes("@"), "Item reference keys never contain an e-mail address")
      .optional(),
    itemReferenceKeyQualifier: z
      .string()
      .min(1)
      .max(100)
      .refine((key) => !key.includes("@"), "Item reference keys never contain an e-mail address")
      .optional(),
    unitCode: codeSchema.optional(),
    unitPriceCents: z.bigint().nullable().optional(),
    issueTypeCode: codeSchema.optional(),
    businessPostingGroupCode: codeSchema.optional(),
    productPostingGroupCodeSnapshot: codeSchema.optional(),
    vatProductPostingGroupCodeSnapshot: codeSchema.optional(),
    sourceVatRateBasisPoints: z.number().int().min(0).max(10000).optional(),
    itemCategoryCodeSnapshot: codeSchema.optional(),
    pricePhaseClassSnapshot: z.enum(openbeatzPricePhaseClassValues).optional(),
    itemSalesPriceRowId: uuidSchema.optional(),
    reversalOfRowId: uuidSchema.optional(),
    appliesToPostingLineRowId: uuidSchema.optional(),
    valueReasonCode: z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/)
      .optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (!resourceMatchesSystem(value.sourceSystem, value.sourceResource))
      context.addIssue({
        code: "custom",
        path: ["sourceResource"],
        message: "Source resource must belong to source system"
      });
    if (value.isOpeningBalance && value.postingKind !== "opening_balance")
      context.addIssue({
        code: "custom",
        path: ["postingKind"],
        message: "Opening imports must use the opening_balance posting kind"
      });
    if (!value.isOpeningBalance && value.postingKind === "opening_balance")
      context.addIssue({
        code: "custom",
        path: ["isOpeningBalance"],
        message: "opening_balance postings must be marked as an opening balance"
      });

    const hasCanonicalReference =
      value.customerRowId !== undefined || value.eventRowId !== undefined;
    if (hasCanonicalReference && value.relationResolution === "unresolved")
      context.addIssue({
        code: "custom",
        path: ["relationResolution"],
        message: "Canonical customer or event references require a verified relation resolution"
      });
    if (!hasCanonicalReference && value.relationResolution !== "unresolved")
      context.addIssue({
        code: "custom",
        path: ["relationResolution"],
        message: "A verified resolution requires a canonical customer or event"
      });
    const hasItem = value.itemRowId !== undefined;
    if (hasItem && value.itemResolution === "unresolved")
      context.addIssue({
        code: "custom",
        path: ["itemResolution"],
        message: "A canonical item requires a verified item resolution"
      });
    if (
      !hasItem &&
      (value.itemResolution !== "unresolved" ||
        value.itemVariantRowId !== undefined ||
        value.itemReferenceRowId !== undefined)
    )
      context.addIssue({
        code: "custom",
        path: ["itemResolution"],
        message: "An unresolved item has no item, variant or item reference"
      });
    if ((value.itemReferenceRowId === undefined) !== (value.itemReferenceKeyNo === undefined))
      context.addIssue({
        code: "custom",
        path: ["itemReferenceKeyNo"],
        message: "An item reference and the source key it proves come together"
      });
    if (value.itemReferenceKeyQualifier !== undefined && value.itemReferenceKeyNo === undefined)
      context.addIssue({
        code: "custom",
        path: ["itemReferenceKeyQualifier"],
        message: "A key qualifier needs the source key"
      });
    if (
      value.normalizationState === "normalized_verified" &&
      (value.normalizedAmountCents === undefined || value.normalizedAmountCents === null)
    )
      context.addIssue({
        code: "custom",
        path: ["normalizedAmountCents"],
        message: "Verified normalization requires normalizedAmountCents"
      });
    if (
      value.normalizationState !== "normalized_verified" &&
      value.normalizedAmountCents !== undefined &&
      value.normalizedAmountCents !== null
    )
      context.addIssue({
        code: "custom",
        path: ["normalizedAmountCents"],
        message: "Only a verified normalization may contain normalizedAmountCents"
      });
  });
export type OpenbeatzPostingDraft = z.infer<typeof openbeatzPostingDraftSchema>;
export const parseOpenbeatzPostingDraft = (input: unknown): OpenbeatzPostingDraft =>
  parse(openbeatzPostingDraftSchema, input, "OpenBeatz posting draft");
export const isOpenbeatzPostingDraft = is<OpenbeatzPostingDraft>(openbeatzPostingDraftSchema);

export const openbeatzFinanceReconciliationSchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema.optional(),
    sourceSystem: openbeatzImportSystemSchema,
    currencyKey: z.string().trim().min(1).max(16),
    periodStart: z.string().date(),
    periodEnd: z.string().date(),
    sourceAmount: sourceNumericSchema.nullable(),
    reconciledAmount: sourceNumericSchema.nullable(),
    financialStatus: openbeatzFinancialStatusSchema,
    approvalStatus: openbeatzFinanceApprovalStatusSchema,
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    revision: z.number().int().positive(),
    approvedAt: utcTimestampSchema.optional(),
    recordedAt: utcTimestampSchema
  })
  .strict()
  .superRefine((value, context) => {
    if (value.periodStart > value.periodEnd)
      context.addIssue({
        code: "custom",
        path: ["periodEnd"],
        message: "Period end must not precede period start"
      });
    if (
      value.financialStatus === "reconciled" &&
      (value.sourceAmount === null ||
        value.reconciledAmount === null ||
        String(value.sourceAmount) !== String(value.reconciledAmount))
    )
      context.addIssue({
        code: "custom",
        path: ["financialStatus"],
        message: "Reconciled amounts must be present and equal"
      });
    if (value.approvalStatus === "approved" && value.approvedAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Approved reconciliation requires approvedAt"
      });
    if (value.approvalStatus !== "approved" && value.approvedAt !== undefined)
      context.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Only an approved reconciliation may have approvedAt"
      });
    if (
      (value.approvalStatus === "submitted" || value.approvalStatus === "approved") &&
      value.evidenceReference === undefined
    )
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Submitted and approved reconciliations require evidence"
      });
  });
export type OpenbeatzFinanceReconciliation = z.infer<typeof openbeatzFinanceReconciliationSchema>;
export const parseOpenbeatzFinanceReconciliation = (
  input: unknown
): OpenbeatzFinanceReconciliation =>
  parse(openbeatzFinanceReconciliationSchema, input, "OpenBeatz finance reconciliation");
export const isOpenbeatzFinanceReconciliation = is<OpenbeatzFinanceReconciliation>(
  openbeatzFinanceReconciliationSchema
);

// ─── Event master (migration 0007) ───────────────────────────────────────────

/** 50022 OB Venue: business address only. */
export const openbeatzVenueSchema = z
  .object({
    tenantKey: tenantKeySchema,
    venueCode: codeSchema,
    description: z.string().trim().min(1).max(200),
    addressLine: z.string().trim().min(1).max(300).optional(),
    postalCode: z.string().trim().min(1).max(20).optional(),
    city: z.string().trim().min(1).max(200).optional(),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    sourceReference: z.string().trim().min(1).max(500).optional(),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .refine((value) => (value.latitude === undefined) === (value.longitude === undefined), {
    path: ["longitude"],
    message: "Latitude and longitude come together"
  });
export type OpenbeatzVenue = z.infer<typeof openbeatzVenueSchema>;
export const parseOpenbeatzVenue = (input: unknown): OpenbeatzVenue =>
  parse(openbeatzVenueSchema, input, "OpenBeatz venue");

/** 50021 OB Festival. */
export const openbeatzFestivalSchema = z
  .object({
    tenantKey: tenantKeySchema,
    festivalCode: codeSchema,
    description: z.string().trim().min(1).max(200),
    defaultVenueCode: codeSchema.optional(),
    status: z.enum(["active", "inactive"]).default("active"),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict();
export type OpenbeatzFestival = z.infer<typeof openbeatzFestivalSchema>;
export const parseOpenbeatzFestival = (input: unknown): OpenbeatzFestival =>
  parse(openbeatzFestivalSchema, input, "OpenBeatz festival");

const isoWeekday = (dayDate: string) => {
  const day = new Date(`${dayDate}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};
const weekdayOfDayCode: Partial<Record<(typeof openbeatzEventDayCodeValues)[number], number>> = {
  DO: 4,
  FR: 5,
  SA: 6,
  SO: 7
};

/** 50023 OB Event Day: `dayNo` counts from the first festival day (0). */
export const openbeatzEventDaySchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema,
    dayDate: z.string().date(),
    dayCode: z.enum(openbeatzEventDayCodeValues),
    dayNo: z.number().int().min(-14).max(30),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .transform((value) => ({
    ...value,
    weekday: isoWeekday(value.dayDate),
    isFestivalDay: weekdayOfDayCode[value.dayCode] !== undefined
  }))
  .superRefine((value, context) => {
    const expected = weekdayOfDayCode[value.dayCode];
    if (expected !== undefined && expected !== value.weekday)
      context.addIssue({
        code: "custom",
        path: ["dayCode"],
        message: `Day code ${value.dayCode} does not match the weekday of ${value.dayDate}`
      });
    if (value.dayCode === "ANREISE" && value.dayNo >= 0)
      context.addIssue({ code: "custom", path: ["dayNo"], message: "Arrival lies before day 0" });
    if (value.dayCode === "ABREISE" && value.dayNo <= 0)
      context.addIssue({ code: "custom", path: ["dayNo"], message: "Departure lies after day 0" });
    if (value.isFestivalDay && value.dayNo < 0)
      context.addIssue({
        code: "custom",
        path: ["dayNo"],
        message: "Festival days count from day 0"
      });
  });
export type OpenbeatzEventDay = z.infer<typeof openbeatzEventDaySchema>;
export const parseOpenbeatzEventDay = (input: unknown): OpenbeatzEventDay =>
  parse(openbeatzEventDaySchema, input, "OpenBeatz event day");

const referenceNoPatterns: Partial<
  Record<(typeof openbeatzEventReferenceSystemValues)[number], RegExp>
> = {
  ticketpay_event: /^[0-9]{1,12}$/,
  ticketpay_shop: /^[0-9]{1,12}$/,
  get_project: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
};

/**
 * 50024 OB Event Reference: an external ID of one event (IDs of events and
 * projects are not personal data). `rule_verified` needs `rule:` evidence.
 */
export const openbeatzEventReferenceSchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema,
    referenceSystem: z.enum(openbeatzEventReferenceSystemValues),
    referenceNo: z.string().trim().min(1).max(200),
    referenceLabel: z.string().min(1).max(500).optional(),
    role: z.enum(openbeatzEventReferenceRoleValues),
    isPrimary: z.boolean().default(false),
    validFrom: utcTimestampSchema.optional(),
    validTo: utcTimestampSchema.optional(),
    sourceRecordRowId: uuidSchema.optional(),
    linkMethod: z.enum(openbeatzLinkMethodValues),
    evidenceReference: evidenceSchema.optional(),
    linkStatus: z.enum(openbeatzLinkStatusValues).default("active"),
    linkedBy: z.string().trim().min(1).max(256).optional(),
    linkedAt: utcTimestampSchema,
    supersededAt: utcTimestampSchema.optional(),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .superRefine((value, context) => {
    const pattern = referenceNoPatterns[value.referenceSystem];
    if (pattern !== undefined && !pattern.test(value.referenceNo))
      context.addIssue({
        code: "custom",
        path: ["referenceNo"],
        message: `Unexpected ${value.referenceSystem} reference number`
      });
    if (value.linkMethod === "manual_verified" && value.evidenceReference === undefined)
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Manual verified references require evidence"
      });
    if (value.linkMethod === "rule_verified" && !isRuleEvidence(value.evidenceReference))
      context.addIssue({
        code: "custom",
        path: ["evidenceReference"],
        message: "Rule verified references require rule: evidence"
      });
    if (
      value.linkMethod === "source_verified" &&
      !["ticketpay_event", "ticketpay_shop", "get_project"].includes(value.referenceSystem)
    )
      context.addIssue({
        code: "custom",
        path: ["linkMethod"],
        message: "Only TicketPAY and GET references can be source verified"
      });
    if (
      value.validFrom !== undefined &&
      value.validTo !== undefined &&
      value.validFrom >= value.validTo
    )
      context.addIssue({
        code: "custom",
        path: ["validTo"],
        message: "Validity must end after it starts"
      });
    if ((value.linkStatus === "superseded") !== (value.supersededAt !== undefined))
      context.addIssue({
        code: "custom",
        path: ["supersededAt"],
        message: "Only superseded references have supersededAt, and they require it"
      });
  });
export type OpenbeatzEventReference = z.infer<typeof openbeatzEventReferenceSchema>;
export const parseOpenbeatzEventReference = (input: unknown): OpenbeatzEventReference =>
  parse(openbeatzEventReferenceSchema, input, "OpenBeatz event reference");
export const isOpenbeatzEventReference = is<OpenbeatzEventReference>(openbeatzEventReferenceSchema);

// ─── Item catalog (migration 0008) ───────────────────────────────────────────

/** 50033 OB Item Category: level 1 has no parent; defaults only pre-fill items. */
export const openbeatzItemCategorySchema = z
  .object({
    tenantKey: tenantKeySchema,
    categoryCode: codeSchema,
    parentCategoryRowId: uuidSchema.optional(),
    level: z.number().int().min(1).max(4),
    description: z.string().trim().min(1).max(200),
    descriptionEn: z.string().trim().min(1).max(200).optional(),
    defaultItemKind: z.enum(openbeatzItemKindValues).optional(),
    defaultProductPostingGroupCode: codeSchema.optional(),
    defaultVatProductPostingGroupCode: codeSchema.optional(),
    defaultBaseUnitCode: codeSchema.optional(),
    admissionRelevantDefault: z.boolean().default(false),
    revenueClass: z.enum(openbeatzRevenueClassValues).optional(),
    odooCategoryPath: z.string().trim().min(1).max(300).optional(),
    requiresAnalytic: z.boolean().default(false),
    segmentable: z.boolean().default(true),
    validFrom: z.string().date().optional(),
    validUntil: z.string().date().optional(),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .refine((value) => (value.level === 1) === (value.parentCategoryRowId === undefined), {
    path: ["parentCategoryRowId"],
    message: "Exactly the level-1 categories have no parent"
  });
export type OpenbeatzItemCategory = z.infer<typeof openbeatzItemCategorySchema>;
export const parseOpenbeatzItemCategory = (input: unknown): OpenbeatzItemCategory =>
  parse(openbeatzItemCategorySchema, input, "OpenBeatz item category");

/** 50031 OB Item Variant: finance-neutral; edition and price stage are not variants. */
export const openbeatzItemVariantSchema = z
  .object({
    tenantKey: tenantKeySchema,
    itemRowId: uuidSchema,
    variantCode: codeSchema,
    description: z.string().trim().min(1).max(300).optional(),
    descriptionEn: z.string().trim().min(1).max(300).optional(),
    defaultLocationCode: codeSchema.optional(),
    festivalDayMask: z
      .string()
      .regex(/^[01]{7}$/, "Expected seven day bits")
      .optional(),
    status: z.enum(openbeatzItemVariantStatusValues).default("active"),
    sortOrder: z.number().int().nonnegative().default(0),
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict();
export type OpenbeatzItemVariant = z.infer<typeof openbeatzItemVariantSchema>;
export const parseOpenbeatzItemVariant = (input: unknown): OpenbeatzItemVariant =>
  parse(openbeatzItemVariantSchema, input, "OpenBeatz item variant");

/** 50034 OB Item Attribute with its closed value list (50035). */
export const openbeatzItemAttributeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    attributeCode: codeSchema,
    description: z.string().trim().min(1).max(200),
    odooCreateVariant: z.enum(openbeatzOdooCreateVariantValues).default("dynamic"),
    values: z
      .array(z.object({ valueCode: codeSchema, description: z.string().trim().min(1).max(200) }))
      .default([])
  })
  .strict()
  .refine(
    (value) => new Set(value.values.map((entry) => entry.valueCode)).size === value.values.length,
    { path: ["values"], message: "Attribute value codes must be unique" }
  );
export type OpenbeatzItemAttribute = z.infer<typeof openbeatzItemAttributeSchema>;
export const parseOpenbeatzItemAttribute = (input: unknown): OpenbeatzItemAttribute =>
  parse(openbeatzItemAttributeSchema, input, "OpenBeatz item attribute");

/** 50039 OB Item Variant Attribute. */
export const openbeatzItemVariantAttributeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    itemRowId: uuidSchema,
    itemVariantRowId: uuidSchema,
    attributeCode: codeSchema,
    valueCode: codeSchema
  })
  .strict();
export type OpenbeatzItemVariantAttribute = z.infer<typeof openbeatzItemVariantAttributeSchema>;
export const parseOpenbeatzItemVariantAttribute = (input: unknown): OpenbeatzItemVariantAttribute =>
  parse(openbeatzItemVariantAttributeSchema, input, "OpenBeatz item variant attribute");

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const itemReferenceNoPatterns: Partial<
  Record<(typeof openbeatzItemReferenceTypeValues)[number], RegExp>
> = {
  tp_product: /^[0-9]{1,12}$/,
  tp_ticket: /^[0-9]{1,12}$/,
  tp_voucher_pool: /^[0-9]{1,12}$/,
  tp_donation: /^[0-9]{1,12}$/,
  tp_sold_article: /^[0-9]{1,12}$/,
  tp_fee_type: /^[a-z][a-z0-9_]{0,63}$/,
  get_product: uuidPattern,
  get_product_variant: uuidPattern,
  get_item_type: /^[A-Za-z][A-Za-z0-9]{0,63}$/,
  get_system_key: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/
};
const referenceTypeSystem = (referenceType: string) =>
  referenceType.startsWith("tp_")
    ? "ticketpay"
    : referenceType.startsWith("get_")
      ? "get"
      : referenceType.startsWith("odoo_")
        ? "odoo"
        : "manual";
const editionBoundReferenceTypes = new Set([
  "tp_product",
  "tp_voucher_pool",
  "tp_donation",
  "tp_sold_article",
  "get_product",
  "get_product_variant",
  "get_ticket_type"
]);
const variantBoundReferenceTypes = new Set([
  "tp_product",
  "tp_ticket",
  "tp_sold_article",
  "get_product",
  "get_product_variant"
]);
const deterministicReferenceTypes = new Set<string>(openbeatzDeterministicItemReferenceTypeValues);

/**
 * 50032 OB Item Reference: a source key mapped to an item (and variant) per
 * edition. Never a barcode, chip id, voucher code or e-mail address; name
 * rules only propose, deterministic keys may be rule verified.
 */
export const openbeatzItemReferenceSchema = z
  .object({
    tenantKey: tenantKeySchema,
    itemRowId: uuidSchema,
    itemVariantRowId: uuidSchema.optional(),
    sourceSystemCode: z.enum(openbeatzItemReferenceSystemValues),
    referenceType: z.enum(openbeatzItemReferenceTypeValues),
    referenceNo: z.string().trim().min(1).max(200),
    referenceQualifier: z.string().trim().min(1).max(100).optional(),
    eventRowId: uuidSchema.optional(),
    sourceRecordRowId: uuidSchema.optional(),
    issueTypeCode: codeSchema.optional(),
    sourceNameSnapshot: z.string().min(1).max(500).optional(),
    observedNameHash: sha256Schema.optional(),
    linkMethod: z.enum(openbeatzItemReferenceLinkMethodValues),
    mappingRuleRowId: uuidSchema.optional(),
    status: z.enum(openbeatzItemReferenceStatusValues).default("proposed"),
    validFrom: utcTimestampSchema.optional(),
    supersededAt: utcTimestampSchema.optional(),
    evidenceReference: evidenceSchema.optional(),
    linkedBy: z.string().trim().min(1).max(256).optional(),
    linkedAt: utcTimestampSchema,
    mappingVersion: z.number().int().positive().default(1)
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (referenceTypeSystem(value.referenceType) !== value.sourceSystemCode)
      issue("referenceType", "Reference type must belong to the source system");
    const pattern = itemReferenceNoPatterns[value.referenceType];
    if (
      value.referenceNo.includes("@") ||
      (pattern !== undefined && !pattern.test(value.referenceNo))
    )
      issue("referenceNo", `Reference number is not a ${value.referenceType} source key`);
    if (value.referenceQualifier?.includes("@") === true)
      issue("referenceQualifier", "Reference qualifiers carry no e-mail address");
    if (
      value.sourceNameSnapshot !== undefined &&
      (value.sourceNameSnapshot.includes("@") || /[0-9A-Fa-f]{14,}/.test(value.sourceNameSnapshot))
    )
      issue("sourceNameSnapshot", "Name snapshots carry no e-mail address or chip id; mask them");
    if (
      (value.referenceType === "get_ticket_type" || value.referenceType === "manual") &&
      /[0-9A-Fa-f]{14,}/.test(value.referenceNo)
    )
      issue("referenceNo", "Ticket-type and manual keys are masked names (no chip id)");
    if (value.status === "active" && value.linkMethod === "rule_proposed")
      issue("status", "A rule proposal is never active");
    if (value.status === "proposed" && value.linkMethod !== "rule_proposed")
      issue("status", "Only rule proposals have the status proposed");
    if (value.linkMethod === "manual_verified" && value.evidenceReference === undefined)
      issue("evidenceReference", "Manual verified references require evidence");
    if (
      (value.linkMethod === "rule_verified" || value.linkMethod === "rule_proposed") &&
      (!isRuleEvidence(value.evidenceReference) || value.mappingRuleRowId === undefined)
    )
      issue("evidenceReference", "Rule references require their rule and rule:<code>@<version>");
    if (
      value.linkMethod === "rule_verified" &&
      !deterministicReferenceTypes.has(value.referenceType)
    )
      issue("linkMethod", "Only deterministic keys can be rule verified; name rules only propose");
    if (
      value.linkMethod === "source_verified" &&
      !["get_product", "get_product_variant", "odoo_template", "odoo_product"].includes(
        value.referenceType
      )
    )
      issue("linkMethod", "Source verified references are GET products, variants or Odoo objects");
    if (value.referenceType === "manual" && value.linkMethod !== "manual_verified")
      issue("linkMethod", "Manual references are manual verified");
    if (editionBoundReferenceTypes.has(value.referenceType) && value.eventRowId === undefined)
      issue("eventRowId", "This reference type is bound to an edition");
    if (
      value.status === "active" &&
      variantBoundReferenceTypes.has(value.referenceType) &&
      value.itemVariantRowId === undefined
    )
      issue("itemVariantRowId", "A source product always points at a variant");
    if ((value.status === "superseded") !== (value.supersededAt !== undefined))
      issue("supersededAt", "Only superseded references have supersededAt, and they require it");
  });
export type OpenbeatzItemReference = z.infer<typeof openbeatzItemReferenceSchema>;
export const parseOpenbeatzItemReference = (input: unknown): OpenbeatzItemReference =>
  parse(openbeatzItemReferenceSchema, input, "OpenBeatz item reference");
export const isOpenbeatzItemReference = is<OpenbeatzItemReference>(openbeatzItemReferenceSchema);

const autoLinkFields = new Set<string>(openbeatzAutoLinkMatchFieldValues);

/** 50036 OB Item Mapping Rule: versioned data, four-eyes release per edition. */
export const openbeatzItemMappingRuleSchema = z
  .object({
    tenantKey: tenantKeySchema,
    ruleCode: codeSchema,
    version: z.number().int().positive().default(1),
    priority: z.number().int().nonnegative(),
    sourceSystemCode: z.enum(["ticketpay", "get"]),
    referenceType: z.enum(openbeatzItemReferenceTypeValues),
    eventScopeRowId: uuidSchema.optional(),
    matchField: z.enum(openbeatzMappingMatchFieldValues),
    matchOperator: z.enum(openbeatzMappingMatchOperatorValues),
    matchPattern: z.string().min(1).max(1000),
    normalizerCode: z.enum(openbeatzNormalizerCodeValues).optional(),
    guard: z.record(z.string(), z.unknown()).default({}),
    expectedVatBasisPoints: z.number().int().min(0).max(10000).optional(),
    targetItemRowId: uuidSchema.optional(),
    variantTemplate: z.string().min(1).max(200).optional(),
    attributeExtraction: z.record(z.string(), z.unknown()).default({}),
    priceStageExtraction: z.record(z.string(), z.unknown()).optional(),
    issueTypeExtraction: z.record(z.string(), z.unknown()).optional(),
    salesChannelExtraction: z.record(z.string(), z.unknown()).optional(),
    resultMode: z.enum(openbeatzMappingResultModeValues),
    status: z.enum(openbeatzMappingRuleStatusValues).default("draft"),
    createdBy: z.string().trim().min(1).max(256),
    approvedBy: z.string().trim().min(1).max(256).optional(),
    approvedAt: utcTimestampSchema.optional(),
    validFromMappingVersion: z.number().int().positive().default(1),
    validUntilMappingVersion: z.number().int().positive().optional()
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (referenceTypeSystem(value.referenceType) !== value.sourceSystemCode)
      issue("referenceType", "Reference type must belong to the source system");
    if (value.resultMode === "auto_link" && !autoLinkFields.has(value.matchField))
      issue("resultMode", "Only deterministic keys may auto-link");
    if (value.eventScopeRowId === undefined && !autoLinkFields.has(value.matchField))
      issue("eventScopeRowId", "Name, group and ticket type rules apply per edition");
    if (
      value.status === "draft" &&
      (value.approvedBy !== undefined || value.approvedAt !== undefined)
    )
      issue("status", "Draft rules are not approved");
    if (
      value.status !== "draft" &&
      (value.approvedBy === undefined || value.approvedAt === undefined)
    )
      issue("approvedBy", "Approved rules name approver and time");
    if (value.approvedBy !== undefined && value.approvedBy === value.createdBy)
      issue("approvedBy", "Four-eyes principle: the approver must not be the author");
    if (
      value.validUntilMappingVersion !== undefined &&
      value.validUntilMappingVersion < value.validFromMappingVersion
    )
      issue("validUntilMappingVersion", "Mapping version range is inverted");
  });
export type OpenbeatzItemMappingRule = z.infer<typeof openbeatzItemMappingRuleSchema>;
export const parseOpenbeatzItemMappingRule = (input: unknown): OpenbeatzItemMappingRule =>
  parse(openbeatzItemMappingRuleSchema, input, "OpenBeatz item mapping rule");

/**
 * Observed metrics of a review entry: counts and amounts only, never free
 * text. Mirrors ob_item_mapping_review_metrics_valid.
 */
export const openbeatzItemReviewMetricsSchema = z
  .object({
    line_count: z.number().finite(),
    quantity: z.number().finite(),
    amount_cents: z.number().finite(),
    vat_rate_basis_points: z.number().finite(),
    price_min_cents: z.number().finite(),
    price_max_cents: z.number().finite()
  })
  .partial()
  .strict();

/** 50037 OB Item Mapping Review Entry: one per source key and reason, masked labels. */
export const openbeatzItemMappingReviewSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystemCode: z.enum(openbeatzItemReferenceSystemValues),
    referenceType: z.string().regex(/^[a-z][a-z_]{1,39}$/),
    referenceNo: z.string().trim().min(1).max(200),
    referenceQualifier: z.string().min(1).max(100).optional(),
    eventRowId: uuidSchema.optional(),
    sourceLabel: z.string().min(1).max(500).optional(),
    observedMetrics: openbeatzItemReviewMetricsSchema.default({}),
    affectedAmountCents: z.bigint().optional(),
    affectedCredits: sourceNumericSchema.optional(),
    proposedItemRowId: uuidSchema.optional(),
    proposedVariantCode: codeSchema.optional(),
    proposedIssueTypeCode: codeSchema.optional(),
    proposedCategoryCode: codeSchema.optional(),
    proposedByRuleRowId: uuidSchema.optional(),
    reasonCode: z.enum(openbeatzItemReviewReasonValues),
    status: z.enum(openbeatzItemReviewStatusValues).default("open"),
    assignedRole: z.enum(openbeatzItemReviewRoleValues).optional(),
    decidedBy: z.string().trim().min(1).max(256).optional(),
    decidedAt: utcTimestampSchema.optional(),
    decisionNote: z.string().min(1).max(2000).optional(),
    resultingReferenceRowId: uuidSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    for (const [path, text] of [
      ["referenceNo", value.referenceNo],
      ["referenceQualifier", value.referenceQualifier],
      ["sourceLabel", value.sourceLabel]
    ] as const)
      if (text !== undefined && (text.includes("@") || /[0-9A-Fa-f]{14,}/.test(text)))
        issue(path, "Review entries carry no e-mail address or chip id; mask the label");
    if (
      ["get_product", "get_product_variant"].includes(value.referenceType) &&
      !uuidPattern.test(value.referenceNo)
    )
      issue("referenceNo", "GET product keys are UUIDs (never a barcode)");
    const decided = value.status === "accepted" || value.status === "rejected";
    if (decided !== (value.decidedBy !== undefined && value.decidedAt !== undefined))
      issue("decidedBy", "Exactly accepted and rejected entries name decider and time");
    if (value.status === "accepted" && value.resultingReferenceRowId === undefined)
      issue("resultingReferenceRowId", "An accepted entry names the resulting reference");
  });
export type OpenbeatzItemMappingReview = z.infer<typeof openbeatzItemMappingReviewSchema>;
export const parseOpenbeatzItemMappingReview = (input: unknown): OpenbeatzItemMappingReview =>
  parse(openbeatzItemMappingReviewSchema, input, "OpenBeatz item mapping review entry");

/** 50038 OB Source Category Mapping: category-level source keys, pre-fill only. */
export const openbeatzSourceCategoryMapSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceSystemCode: z.enum(["ticketpay", "get"]),
    sourceKind: z.enum(openbeatzSourceCategoryKindValues),
    sourceKey: z.string().trim().min(1).max(200),
    sourceQualifier: z.string().trim().min(1).max(100).optional(),
    itemCategoryRowId: uuidSchema.optional(),
    revenueClass: z.enum(openbeatzRevenueClassValues).optional(),
    issueTypeCode: codeSchema.optional(),
    linkMethod: z.enum(openbeatzLinkMethodValues),
    evidenceReference: evidenceSchema.optional(),
    status: z.enum(openbeatzSourceCategoryStatusValues).default("proposed"),
    supersededAt: utcTimestampSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (value.sourceKind.startsWith("tp_") !== (value.sourceSystemCode === "ticketpay"))
      issue("sourceKind", "Source kind must belong to the source system");
    if (value.sourceKind === "tp_article_group" && !/^[0-9]{1,12}$/.test(value.sourceKey))
      issue("sourceKey", "TicketPAY article groups are addressed by their id");
    if (value.itemCategoryRowId === undefined && value.issueTypeCode === undefined)
      issue("itemCategoryRowId", "A mapping sets a category or an issue type");
    if (value.issueTypeCode !== undefined && value.sourceKind !== "tp_article_group")
      issue("issueTypeCode", "Only a TicketPAY article group sets an issue type");
    if (value.linkMethod === "manual_verified" && value.evidenceReference === undefined)
      issue("evidenceReference", "Manual verified mappings require evidence");
    if (value.linkMethod === "rule_verified" && !isRuleEvidence(value.evidenceReference))
      issue("evidenceReference", "Rule verified mappings require rule: evidence");
    if ((value.status === "superseded") !== (value.supersededAt !== undefined))
      issue("supersededAt", "Only superseded mappings have supersededAt, and they require it");
  });
export type OpenbeatzSourceCategoryMap = z.infer<typeof openbeatzSourceCategoryMapSchema>;
export const parseOpenbeatzSourceCategoryMap = (input: unknown): OpenbeatzSourceCategoryMap =>
  parse(openbeatzSourceCategoryMapSchema, input, "OpenBeatz source category mapping");

/** 50043 OB Price Phase: relative position and class are derived by the database. */
export const openbeatzPricePhaseSchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema,
    schemaCode: z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,9}$/),
    phaseNo: z.number().int().positive(),
    phaseCount: z.number().int().min(1).max(50),
    isBoxOffice: z.boolean().default(false),
    firstSalesStart: utcTimestampSchema.optional(),
    lastSalesEnd: utcTimestampSchema.optional()
  })
  .strict()
  .refine(
    (value) =>
      value.isBoxOffice
        ? value.phaseNo === value.phaseCount + 1
        : value.phaseNo <= value.phaseCount,
    { path: ["phaseNo"], message: "Phase n of N; the box office follows as N + 1" }
  );
export type OpenbeatzPricePhase = z.infer<typeof openbeatzPricePhaseSchema>;
export const parseOpenbeatzPricePhase = (input: unknown): OpenbeatzPricePhase =>
  parse(openbeatzPricePhaseSchema, input, "OpenBeatz price phase");

/** Phase class as derived in the database (plan §3.2, 50043). */
export const derivePricePhaseClass = (
  phaseNo: number,
  phaseCount: number,
  isBoxOffice = false
): {
  readonly relativePosition: number;
  readonly phaseClass: (typeof openbeatzPricePhaseClassValues)[number];
} => {
  if (isBoxOffice) return { relativePosition: 1.01, phaseClass: "TAGESKASSE" };
  const position = phaseCount <= 1 ? 0 : (phaseNo - 1) / (phaseCount - 1);
  const phaseClass =
    phaseNo === 1
      ? "FRUEHBUCHER"
      : phaseNo === phaseCount
        ? "LETZTE"
        : position <= 0.34
          ? "FRUEH"
          : position <= 0.67
            ? "MITTE"
            : "SPAET";
  return { relativePosition: Math.round(position * 1000) / 1000, phaseClass };
};

/** 50044 OB Allotment: planned quantities are maintained manually. */
export const openbeatzAllotmentSchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema,
    allotmentCode: codeSchema,
    allotmentType: z.enum(openbeatzAllotmentTypeValues),
    description: z.string().trim().min(1).max(200).optional(),
    parentAllotmentRowId: uuidSchema.optional(),
    plannedQuantity: sourceNumericSchema.optional(),
    unitCode: codeSchema
  })
  .strict();
export type OpenbeatzAllotment = z.infer<typeof openbeatzAllotmentSchema>;
export const parseOpenbeatzAllotment = (input: unknown): OpenbeatzAllotment =>
  parse(openbeatzAllotmentSchema, input, "OpenBeatz allotment");

/** 50041 OB Item Sales Price: list values, never revenue. */
export const openbeatzItemSalesPriceSchema = z
  .object({
    tenantKey: tenantKeySchema,
    itemRowId: uuidSchema,
    itemVariantRowId: uuidSchema,
    eventRowId: uuidSchema,
    salesChannel: z.enum(openbeatzSalesChannelValues),
    issueTypeCode: codeSchema,
    customerPriceGroupCode: z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9_-]{0,29}$/)
      .optional(),
    pricePhaseRowId: uuidSchema.optional(),
    priceStageNo: z.number().int().positive().optional(),
    priceStageCount: z.number().int().min(1).max(50).optional(),
    priceStageLabelSource: z.string().min(1).max(200).optional(),
    unitPriceGrossCents: centsSchema.optional(),
    posPriceGrossCents: centsSchema.optional(),
    customerFeeGrossCents: centsSchema.optional(),
    currencyKey: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    salesStart: utcTimestampSchema.optional(),
    salesEnd: utcTimestampSchema.optional(),
    validFrom: utcTimestampSchema.optional(),
    validUntil: utcTimestampSchema.optional(),
    allotmentRowId: uuidSchema.optional(),
    itemReferenceRowId: uuidSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.priceStageNo === undefined) !== (value.priceStageCount === undefined))
      context.addIssue({
        code: "custom",
        path: ["priceStageCount"],
        message: "Price stage number and count come together"
      });
    if (
      value.priceStageNo !== undefined &&
      value.priceStageCount !== undefined &&
      value.priceStageNo > value.priceStageCount
    )
      context.addIssue({
        code: "custom",
        path: ["priceStageNo"],
        message: "Price stage n of N"
      });
  });
export type OpenbeatzItemSalesPrice = z.infer<typeof openbeatzItemSalesPriceSchema>;
export const parseOpenbeatzItemSalesPrice = (input: unknown): OpenbeatzItemSalesPrice =>
  parse(openbeatzItemSalesPriceSchema, input, "OpenBeatz item sales price");

/** 50042 OB Item Package Component. */
export const openbeatzItemPackageComponentSchema = z
  .object({
    tenantKey: tenantKeySchema,
    packageItemRowId: uuidSchema,
    componentItemRowId: uuidSchema,
    componentVariantRowId: uuidSchema.optional(),
    quantity: sourceNumericSchema.default(1),
    allocationBasis: z.enum(openbeatzAllocationBasisValues),
    allocationValue: z.bigint().nonnegative().optional(),
    eventRowId: uuidSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.packageItemRowId === value.componentItemRowId)
      context.addIssue({
        code: "custom",
        path: ["componentItemRowId"],
        message: "A package is not its own component"
      });
    if ((value.allocationBasis === "standalone_price") !== (value.allocationValue === undefined))
      context.addIssue({
        code: "custom",
        path: ["allocationValue"],
        message: "Fixed amounts and shares need a value; standalone prices have none"
      });
    if (
      value.allocationBasis === "share_basis_points" &&
      value.allocationValue !== undefined &&
      value.allocationValue > 10000n
    )
      context.addIssue({
        code: "custom",
        path: ["allocationValue"],
        message: "A share is at most 10000 basis points"
      });
  });
export type OpenbeatzItemPackageComponent = z.infer<typeof openbeatzItemPackageComponentSchema>;
export const parseOpenbeatzItemPackageComponent = (input: unknown): OpenbeatzItemPackageComponent =>
  parse(openbeatzItemPackageComponentSchema, input, "OpenBeatz item package component");

const releaseRefinement = (
  value: {
    readonly releaseStatus: string;
    readonly approvedBy?: string | undefined;
    readonly approvedAt?: string | undefined;
  },
  context: z.RefinementCtx
) => {
  if (
    (value.releaseStatus === "freigegeben") !==
    (value.approvedBy !== undefined && value.approvedAt !== undefined)
  )
    context.addIssue({
      code: "custom",
      path: ["approvedBy"],
      message: "Exactly released rows name approver and time"
    });
};

/** 50055 OB Product Posting Group. */
export const openbeatzProductPostingGroupSchema = z
  .object({
    tenantKey: tenantKeySchema,
    productPostingGroupCode: codeSchema,
    description: z.string().trim().min(1).max(200),
    financialTreatment: z.enum(openbeatzFinancialTreatmentValues),
    requiresFinanceApproval: z.boolean().default(true),
    releaseStatus: z.enum(openbeatzReleaseStatusValues).default("pruefung"),
    approvedBy: z.string().trim().min(1).max(256).optional(),
    approvedAt: utcTimestampSchema.optional()
  })
  .strict()
  .superRefine(releaseRefinement);
export type OpenbeatzProductPostingGroup = z.infer<typeof openbeatzProductPostingGroupSchema>;
export const parseOpenbeatzProductPostingGroup = (input: unknown): OpenbeatzProductPostingGroup =>
  parse(openbeatzProductPostingGroupSchema, input, "OpenBeatz product posting group");

/** 50059 OB General Posting Setup (Buchungsmatrix); no edition = default. */
export const openbeatzGeneralPostingSetupSchema = z
  .object({
    tenantKey: tenantKeySchema,
    businessPostingGroupCode: codeSchema,
    productPostingGroupCode: codeSchema,
    eventRowId: uuidSchema.optional(),
    odooIncomeAccountCode: z.string().min(1).max(64).optional(),
    odooExpenseAccountCode: z.string().min(1).max(64).optional(),
    odooLiabilityAccountCode: z.string().min(1).max(64).optional(),
    analyticPlanCode: z.string().min(1).max(64).optional(),
    revenuePositionCode: z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9-]{0,29}$/)
      .optional(),
    releaseStatus: z.enum(openbeatzReleaseStatusValues).default("pruefung"),
    approvedBy: z.string().trim().min(1).max(256).optional(),
    approvedAt: utcTimestampSchema.optional()
  })
  .strict()
  .superRefine(releaseRefinement);
export type OpenbeatzGeneralPostingSetup = z.infer<typeof openbeatzGeneralPostingSetupSchema>;
export const parseOpenbeatzGeneralPostingSetup = (input: unknown): OpenbeatzGeneralPostingSetup =>
  parse(openbeatzGeneralPostingSetupSchema, input, "OpenBeatz general posting setup");

/** 50060 OB VAT Posting Setup (Umsatzsteuer-Buchungsmatrix). */
export const openbeatzVatPostingSetupSchema = z
  .object({
    tenantKey: tenantKeySchema,
    vatBusinessPostingGroupCode: codeSchema,
    vatProductPostingGroupCode: codeSchema,
    vatPercent: z.number().min(0).max(100).optional(),
    vatCalculationType: z.enum(openbeatzVatCalculationTypeValues),
    odooSaleTaxXmlid: z.string().min(1).max(200).optional(),
    odooPurchaseTaxXmlid: z.string().min(1).max(200).optional(),
    odooFiscalPositionXmlid: z.string().min(1).max(200).optional(),
    releaseStatus: z.enum(openbeatzReleaseStatusValues).default("pruefung"),
    approvedBy: z.string().trim().min(1).max(256).optional(),
    approvedAt: utcTimestampSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    releaseRefinement(value, context);
    const valid =
      value.vatCalculationType === "normal"
        ? value.vatPercent !== undefined
        : value.vatCalculationType === "none"
          ? value.vatPercent === undefined || value.vatPercent === 0
          : value.vatPercent === undefined;
    if (!valid)
      context.addIssue({
        code: "custom",
        path: ["vatPercent"],
        message: "normal needs a percentage, none has 0 or none, follow_main_line has none"
      });
  });
export type OpenbeatzVatPostingSetup = z.infer<typeof openbeatzVatPostingSetupSchema>;
export const parseOpenbeatzVatPostingSetup = (input: unknown): OpenbeatzVatPostingSetup =>
  parse(openbeatzVatPostingSetupSchema, input, "OpenBeatz VAT posting setup");

/** Calc version code, e.g. KPI-2026.1 (plan §6.1, 50047). */
const calcVersionCodeSchema = z
  .string()
  .regex(
    /^[A-Z0-9][A-Z0-9._-]{0,19}$/,
    "Expected a calc version code (A-Z, 0-9, dot, dash, underscore)"
  );
const bigintTextSchema = z.union([z.bigint().nonnegative(), z.string().regex(/^\d+$/)]);

const strictlyAscending = (values: readonly number[]) =>
  values.every((value, index) => index === 0 || value > (values[index - 1] as number));
const strictlyDescending = (values: readonly number[]) =>
  values.every((value, index) => index === 0 || value < (values[index - 1] as number));

const fourThresholds = z.array(z.number().int()).length(4);

export const openbeatzKpiCalcVersionSchema = z
  .object({
    tenantKey: tenantKeySchema,
    calcVersionCode: calcVersionCodeSchema,
    description: z.string().trim().min(1).max(1000).optional(),
    /** Days since the last purchase; ascending, score 5 up to the first bound. */
    recencyThresholds: fourThresholds,
    /** Purchases; descending, score 5 from the first bound. */
    frequencyThresholds: fourThresholds,
    /** Euro cents; descending, score 5 from the first bound. */
    monetaryThresholdsCents: z.array(z.number().int().nonnegative()).length(4),
    monetaryWindowEditions: z.number().int().min(1).max(20).default(3),
    earlyBirdDaysAfterPresaleStart: z.number().int().min(0).default(30),
    groupMinTickets: z.number().int().min(2).default(4),
    creditCentFactor: z.number().int().min(1).max(1_000_000).default(100),
    earlyBirdMaxPriceTierRelative: z.number().min(0).max(1).default(0.5),
    minCellSize: z.number().int().min(1).max(1000).default(5),
    minPatternSize: z.number().int().min(1).default(10),
    clvHorizonEditions: z.number().int().min(1).max(20).default(3),
    status: z.enum(openbeatzCalcVersionStatusValues).default("draft"),
    isDefault: z.boolean().default(false),
    approvedBy: z.string().trim().min(1).max(256).optional(),
    approvedAt: utcTimestampSchema.optional(),
    approvalEvidence: z.string().trim().min(1).max(2000).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (!strictlyAscending(value.recencyThresholds))
      context.addIssue({
        code: "custom",
        path: ["recencyThresholds"],
        message: "Recency thresholds must be strictly ascending"
      });
    if (!strictlyDescending(value.frequencyThresholds))
      context.addIssue({
        code: "custom",
        path: ["frequencyThresholds"],
        message: "Frequency thresholds must be strictly descending"
      });
    if (!strictlyDescending(value.monetaryThresholdsCents))
      context.addIssue({
        code: "custom",
        path: ["monetaryThresholdsCents"],
        message: "Monetary thresholds must be strictly descending"
      });
    if (value.minPatternSize < value.minCellSize)
      context.addIssue({
        code: "custom",
        path: ["minPatternSize"],
        message: "The pattern size must not be smaller than the cell size"
      });
    if (
      value.status === "approved" &&
      (value.approvedBy === undefined ||
        value.approvedAt === undefined ||
        value.approvalEvidence === undefined)
    )
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "An approved calc version needs approver, approval time and evidence"
      });
    if (value.isDefault && value.status !== "approved")
      context.addIssue({
        code: "custom",
        path: ["isDefault"],
        message: "Only an approved calc version can be the default"
      });
  });
export type OpenbeatzKpiCalcVersion = z.infer<typeof openbeatzKpiCalcVersionSchema>;
export const parseOpenbeatzKpiCalcVersion = (input: unknown): OpenbeatzKpiCalcVersion =>
  parse(openbeatzKpiCalcVersionSchema, input, "OpenBeatz KPI calc version");

/** 50008: one run of one analytics job; the fence is assigned by the database. */
export const openbeatzCalcRunSchema = z
  .object({
    tenantKey: tenantKeySchema,
    jobCode: z.enum(openbeatzCalcJobValues),
    fenceScope: z.string().trim().min(1).max(200),
    inputSourceRuns: z.array(z.string().trim().min(1).max(200)).default([]),
    inputImportRunRowIds: z.array(uuidSchema).default([]),
    inputCalcRunRowIds: z.array(uuidSchema).default([]),
    identityGeneration: z.number().int().nonnegative().optional(),
    asOf: utcTimestampSchema,
    calcVersionCode: calcVersionCodeSchema.optional(),
    inputFingerprint: sha256Schema.optional(),
    jobVersion: z.string().trim().min(1).max(64),
    errorCode: z.string().trim().min(1).max(64).optional(),
    status: z.enum(openbeatzCalcRunStatusValues).default("running"),
    startedAt: utcTimestampSchema,
    finishedAt: utcTimestampSchema.optional(),
    publishedAt: utcTimestampSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === "published" && value.publishedAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["publishedAt"],
        message: "A published run needs its publication time"
      });
    if (value.status === "failed" && value.errorCode === undefined)
      context.addIssue({
        code: "custom",
        path: ["errorCode"],
        message: "A failed run needs an error code"
      });
    if (value.status !== "running" && value.finishedAt === undefined)
      context.addIssue({
        code: "custom",
        path: ["finishedAt"],
        message: "A finished run needs its finish time"
      });
  });
export type OpenbeatzCalcRun = z.infer<typeof openbeatzCalcRunSchema>;
export const parseOpenbeatzCalcRun = (input: unknown): OpenbeatzCalcRun =>
  parse(openbeatzCalcRunSchema, input, "OpenBeatz calc run");

/** 50009: one object of one edition produced by a run; published only when the gate passed. */
export const openbeatzCalcRunPartitionSchema = z
  .object({
    tenantKey: tenantKeySchema,
    calcRunRowId: uuidSchema,
    objectNo: z.number().int().min(50000),
    editionEventRowId: uuidSchema,
    sourceWatermark: utcTimestampSchema.optional(),
    sourceRowCount: bigintTextSchema.optional(),
    rowCount: bigintTextSchema.default("0"),
    contentHash: z
      .string()
      .regex(/^[0-9a-f]{32,64}$/, "Expected a lowercase hex content hash")
      .optional(),
    gateStatus: z.enum(openbeatzCalcGateStatusValues).default("pending"),
    outcome: z.enum(openbeatzCalcPartitionOutcomeValues).default("built")
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.gateStatus === "passed" &&
      value.outcome === "built" &&
      value.contentHash === undefined
    )
      context.addIssue({
        code: "custom",
        path: ["contentHash"],
        message: "A built partition with a passed gate needs its content hash"
      });
  });
export type OpenbeatzCalcRunPartition = z.infer<typeof openbeatzCalcRunPartitionSchema>;
export const parseOpenbeatzCalcRunPartition = (input: unknown): OpenbeatzCalcRunPartition =>
  parse(openbeatzCalcRunPartitionSchema, input, "OpenBeatz calc run partition");

/** Quality check result of one run (append-only in the database). */
export const openbeatzQualityCheckResultSchema = z
  .object({
    tenantKey: tenantKeySchema,
    calcRunRowId: uuidSchema,
    checkCode: z
      .string()
      .regex(/^[QR](-[A-Z]+)?-\d{2}$/, "Expected a check code such as Q-01 or R-TP-01"),
    editionEventRowId: uuidSchema.optional(),
    dimensionKey: z.string().max(200).default(""),
    leftValue: sourceNumericSchema.optional(),
    rightValue: sourceNumericSchema.optional(),
    difference: sourceNumericSchema.optional(),
    unit: z.string().trim().min(1).max(32).optional(),
    result: z.enum(openbeatzQualityResultValues),
    reasonCode: z.string().trim().min(1).max(64).optional(),
    checkedRowCount: bigintTextSchema.optional(),
    failedRowCount: bigintTextSchema.optional()
  })
  .strict();
export type OpenbeatzQualityCheckResult = z.infer<typeof openbeatzQualityCheckResultSchema>;
export const parseOpenbeatzQualityCheckResult = (input: unknown): OpenbeatzQualityCheckResult =>
  parse(openbeatzQualityCheckResultSchema, input, "OpenBeatz quality check result");

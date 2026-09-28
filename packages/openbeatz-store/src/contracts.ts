import { z } from "zod";

import {
  openbeatzFinanceApprovalStatusValues,
  openbeatzFinancialStatusValues,
  openbeatzIdentityRoleValues,
  openbeatzImportSystemValues,
  openbeatzPostingKindValues,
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

export const openbeatzItemSchema = z
  .object({
    tenantKey: tenantKeySchema,
    displayName: z.string().trim().min(1).max(500),
    itemKind: z.enum(["product", "admission", "service", "credit", "unknown"]).default("unknown"),
    status: z.enum(["active", "inactive", "archived"]).default("active"),
    baseUnit: z.string().trim().min(1).max(32).optional(),
    sourceOfTruth: z.enum(["manual", "get", "ticketpay", "mixed"]).default("manual"),
    mappingVersion: z.number().int().positive()
  })
  .strict();
export type OpenbeatzItem = z.infer<typeof openbeatzItemSchema>;
export const parseOpenbeatzItem = (input: unknown): OpenbeatzItem =>
  parse(openbeatzItemSchema, input, "OpenBeatz item");
export const isOpenbeatzItem = is<OpenbeatzItem>(openbeatzItemSchema);

export const openbeatzEventSchema = z
  .object({
    tenantKey: tenantKeySchema,
    displayName: z.string().trim().min(1).max(500),
    status: z.enum(["planned", "active", "completed", "cancelled", "unknown"]).default("unknown"),
    startsAt: utcTimestampSchema.optional(),
    endsAt: utcTimestampSchema.optional(),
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
    linkMethod: z.enum(["source_verified", "manual_verified", "rule_verified"]),
    linkStatus: z.enum(["active", "superseded", "rejected"]),
    evidenceReference: z.string().trim().min(1).max(500).optional(),
    linkedBy: z.string().trim().min(1).max(256).optional(),
    linkedAt: utcTimestampSchema,
    supersededAt: utcTimestampSchema.optional(),
    mappingVersion: z.number().int().positive().default(1),
    identityMemberRowId: uuidSchema.optional(),
    identityRole: z.enum(openbeatzIdentityRoleValues).optional()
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
      (value.masterKind !== "customer" ||
        value.identityMemberRowId === undefined ||
        value.evidenceReference !== `identity-member:${value.identityMemberRowId}`)
    )
      context.addIssue({
        code: "custom",
        path: ["identityMemberRowId"],
        message: "Rule verified links are customer links evidenced by their identity cluster member"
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
    observedAt: utcTimestampSchema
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
      value.customerRowId !== undefined ||
      value.itemRowId !== undefined ||
      value.eventRowId !== undefined;
    if (hasCanonicalReference && value.relationResolution === "unresolved")
      context.addIssue({
        code: "custom",
        path: ["relationResolution"],
        message: "Canonical references require a verified relation resolution"
      });
    if (!hasCanonicalReference && value.relationResolution !== "unresolved")
      context.addIssue({
        code: "custom",
        path: ["relationResolution"],
        message: "A verified resolution requires at least one canonical reference"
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

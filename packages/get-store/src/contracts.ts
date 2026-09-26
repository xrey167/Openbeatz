import { z } from "zod";

import {
  getFinanceApprovalStatusValues,
  getFinancialStatusValues,
  getPostingKindValues,
  getResourceValues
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

export const getStoreResourceSchema = z.enum(getResourceValues);
export type GetStoreResource = z.infer<typeof getStoreResourceSchema>;
export const parseGetStoreResource = (input: unknown): GetStoreResource =>
  parse(getStoreResourceSchema, input, "GET store resource");
export const isGetStoreResource = is<GetStoreResource>(getStoreResourceSchema);

export const getStorePostingKindSchema = z.enum(getPostingKindValues);
export type GetStorePostingKind = z.infer<typeof getStorePostingKindSchema>;
export const parseGetStorePostingKind = (input: unknown): GetStorePostingKind =>
  parse(getStorePostingKindSchema, input, "GET store posting kind");
export const isGetStorePostingKind = is<GetStorePostingKind>(getStorePostingKindSchema);

export const getStoreFinancialStatusSchema = z.enum(getFinancialStatusValues);
export type GetStoreFinancialStatus = z.infer<typeof getStoreFinancialStatusSchema>;
export const parseGetStoreFinancialStatus = (input: unknown): GetStoreFinancialStatus =>
  parse(getStoreFinancialStatusSchema, input, "GET store financial status");
export const isGetStoreFinancialStatus = is<GetStoreFinancialStatus>(getStoreFinancialStatusSchema);

export const getStoreFinanceApprovalStatusSchema = z.enum(getFinanceApprovalStatusValues);
export type GetStoreFinanceApprovalStatus = z.infer<typeof getStoreFinanceApprovalStatusSchema>;
export const parseGetStoreFinanceApprovalStatus = (input: unknown): GetStoreFinanceApprovalStatus =>
  parse(getStoreFinanceApprovalStatusSchema, input, "GET store finance approval status");
export const isGetStoreFinanceApprovalStatus = is<GetStoreFinanceApprovalStatus>(
  getStoreFinanceApprovalStatusSchema
);

/** A strict, redacted projection envelope; the provider response never crosses this boundary. */
export const getStoreSourceProjectionSchema = z
  .object({
    tenantKey: tenantKeySchema,
    resource: getStoreResourceSchema,
    sourceId: z.string().trim().min(1).max(500),
    sourceHmac: sha256Schema,
    sourceUpdatedAt: utcTimestampSchema.optional(),
    observedAt: utcTimestampSchema,
    projectionHash: sha256Schema,
    changedFields: z.array(z.string().trim().min(1).max(128)).default([]),
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.changedFields).size !== value.changedFields.length)
      context.addIssue({
        code: "custom",
        path: ["changedFields"],
        message: "Changed fields must not contain duplicates"
      });
  });
export type GetStoreSourceProjection = z.infer<typeof getStoreSourceProjectionSchema>;
export const parseGetStoreSourceProjection = (input: unknown): GetStoreSourceProjection =>
  parse(getStoreSourceProjectionSchema, input, "GET store source projection");
export const isGetStoreSourceProjection = is<GetStoreSourceProjection>(
  getStoreSourceProjectionSchema
);

/**
 * GET project sync must not fetch a broad project list and filter afterwards.
 * The caller attests that its GET request is already restricted to this list.
 */
export const getStoreSyncScopeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    discoveryMode: z.literal("configured_project_allowlist"),
    scopeHash: sha256Schema,
    allowedProjectSourceIds: z.array(uuidSchema).min(1),
    restrictedFetchVerified: z.boolean(),
    activeResources: z.array(getStoreResourceSchema).min(1),
    discoveredAt: utcTimestampSchema,
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.restrictedFetchVerified)
      context.addIssue({
        code: "custom",
        path: ["restrictedFetchVerified"],
        message: "Restricted GET fetch must be verified before import"
      });
    if (new Set(value.allowedProjectSourceIds).size !== value.allowedProjectSourceIds.length)
      context.addIssue({
        code: "custom",
        path: ["allowedProjectSourceIds"],
        message: "Allowed projects must not contain duplicates"
      });
    if (new Set(value.activeResources).size !== value.activeResources.length)
      context.addIssue({
        code: "custom",
        path: ["activeResources"],
        message: "Active resources must not contain duplicates"
      });
  });
export type GetStoreSyncScope = z.infer<typeof getStoreSyncScopeSchema>;
export const parseGetStoreSyncScope = (input: unknown): GetStoreSyncScope =>
  parse(getStoreSyncScopeSchema, input, "GET store sync scope");
export const isGetStoreSyncScope = is<GetStoreSyncScope>(getStoreSyncScopeSchema);

/**
 * Input contract for a Navision-style movement before it is written. First
 * import snapshots must be named `opening_balance`, not reinterpreted as past
 * ticket, payment, or tag events.
 */
export const getStorePostingDraftSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceRecordRowId: uuidSchema,
    sourceRevisionRowId: uuidSchema,
    postingKind: getStorePostingKindSchema,
    postingLeg: z.number().int().positive().default(1),
    isOpeningBalance: z.boolean().default(false),
    ticketDelta: z.number().int().default(0),
    validationDelta: z.number().int().default(0),
    creditDelta: sourceNumericSchema.default(0),
    currencyValueGross: sourceNumericSchema.nullable().optional(),
    workSecondsDelta: z.number().int().default(0),
    currencySymbol: z.string().trim().min(1).max(16).nullable().optional(),
    financialStatus: getStoreFinancialStatusSchema.default("source_observed"),
    effectiveAt: utcTimestampSchema,
    observedAt: utcTimestampSchema
  })
  .strict()
  .superRefine((value, context) => {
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
  });
export type GetStorePostingDraft = z.infer<typeof getStorePostingDraftSchema>;
export const parseGetStorePostingDraft = (input: unknown): GetStorePostingDraft =>
  parse(getStorePostingDraftSchema, input, "GET store posting draft");
export const isGetStorePostingDraft = is<GetStorePostingDraft>(getStorePostingDraftSchema);

export const getStoreFinanceReconciliationSchema = z
  .object({
    tenantKey: tenantKeySchema,
    projectRowId: uuidSchema,
    currencySymbol: z.string().trim().min(1).max(16),
    periodStart: z.string().date(),
    periodEnd: z.string().date(),
    sourceAmount: sourceNumericSchema.nullable(),
    reconciledAmount: sourceNumericSchema.nullable(),
    financialStatus: getStoreFinancialStatusSchema,
    approvalStatus: getStoreFinanceApprovalStatusSchema,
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
export type GetStoreFinanceReconciliation = z.infer<typeof getStoreFinanceReconciliationSchema>;
export const parseGetStoreFinanceReconciliation = (input: unknown): GetStoreFinanceReconciliation =>
  parse(getStoreFinanceReconciliationSchema, input, "GET store finance reconciliation");
export const isGetStoreFinanceReconciliation = is<GetStoreFinanceReconciliation>(
  getStoreFinanceReconciliationSchema
);

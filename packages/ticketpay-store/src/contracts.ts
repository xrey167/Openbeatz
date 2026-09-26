import { z } from "zod";

import {
  ticketpayFinanceApprovalStatusValues,
  ticketpayFinancialStatusValues,
  ticketpayPostingKindValues,
  ticketpayResourceValues
} from "./schema.js";

const utcTimestampSchema = z.string().datetime({ offset: true });
const uuidSchema = z.string().uuid();
const tenantKeySchema = z.string().trim().min(1).max(128);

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

export const ticketpayStoreResourceSchema = z.enum(ticketpayResourceValues);
export type TicketpayStoreResource = z.infer<typeof ticketpayStoreResourceSchema>;
export const parseTicketpayStoreResource = (input: unknown): TicketpayStoreResource =>
  parse(ticketpayStoreResourceSchema, input, "TicketPAY store resource");
export const isTicketpayStoreResource = is<TicketpayStoreResource>(ticketpayStoreResourceSchema);

export const ticketpayStorePostingKindSchema = z.enum(ticketpayPostingKindValues);
export type TicketpayStorePostingKind = z.infer<typeof ticketpayStorePostingKindSchema>;
export const parseTicketpayStorePostingKind = (input: unknown): TicketpayStorePostingKind =>
  parse(ticketpayStorePostingKindSchema, input, "TicketPAY posting kind");
export const isTicketpayStorePostingKind = is<TicketpayStorePostingKind>(
  ticketpayStorePostingKindSchema
);

export const ticketpayStoreFinancialStatusSchema = z.enum(ticketpayFinancialStatusValues);
export type TicketpayStoreFinancialStatus = z.infer<typeof ticketpayStoreFinancialStatusSchema>;
export const parseTicketpayStoreFinancialStatus = (input: unknown): TicketpayStoreFinancialStatus =>
  parse(ticketpayStoreFinancialStatusSchema, input, "TicketPAY financial status");
export const isTicketpayStoreFinancialStatus = is<TicketpayStoreFinancialStatus>(
  ticketpayStoreFinancialStatusSchema
);

export const ticketpayStoreFinanceApprovalStatusSchema = z.enum(
  ticketpayFinanceApprovalStatusValues
);
export type TicketpayStoreFinanceApprovalStatus = z.infer<
  typeof ticketpayStoreFinanceApprovalStatusSchema
>;
export const parseTicketpayStoreFinanceApprovalStatus = (
  input: unknown
): TicketpayStoreFinanceApprovalStatus =>
  parse(ticketpayStoreFinanceApprovalStatusSchema, input, "TicketPAY finance approval status");
export const isTicketpayStoreFinanceApprovalStatus = is<TicketpayStoreFinanceApprovalStatus>(
  ticketpayStoreFinanceApprovalStatusSchema
);

export const ticketpayStoreSyncScopeSchema = z
  .object({
    tenantKey: tenantKeySchema,
    discoveryMode: z.literal("all_account_events"),
    scopeHash: z.string().regex(/^[a-f0-9]{64}$/, "Expected a SHA-256 digest"),
    activeResources: z.array(ticketpayStoreResourceSchema).min(1),
    discoveredAt: utcTimestampSchema,
    mappingVersion: z.number().int().positive()
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.activeResources).size !== value.activeResources.length)
      context.addIssue({
        code: "custom",
        path: ["activeResources"],
        message: "Active resources must not contain duplicates"
      });
  });
export type TicketpayStoreSyncScope = z.infer<typeof ticketpayStoreSyncScopeSchema>;
export const parseTicketpayStoreSyncScope = (input: unknown): TicketpayStoreSyncScope =>
  parse(ticketpayStoreSyncScopeSchema, input, "TicketPAY store sync scope");
export const isTicketpayStoreSyncScope = is<TicketpayStoreSyncScope>(ticketpayStoreSyncScopeSchema);

/**
 * Input contract for a movement before it is written as an immutable posting
 * line. An initial import has to use `opening_balance`, never an invented
 * historical ticket event.
 */
export const ticketpayStorePostingDraftSchema = z
  .object({
    tenantKey: tenantKeySchema,
    sourceRecordRowId: uuidSchema,
    sourceRevisionRowId: uuidSchema,
    postingKind: ticketpayStorePostingKindSchema,
    postingLeg: z.number().int().positive().default(1),
    isOpeningBalance: z.boolean().default(false),
    ticketDelta: z.number().int().default(0),
    holderDelta: z.number().int().default(0),
    checkInDelta: z.number().int().default(0),
    grossAmountCents: z.bigint().nullable().optional(),
    feeAmountCents: z.bigint().nullable().optional(),
    donationAmountCents: z.bigint().nullable().optional(),
    currencyCode: z
      .string()
      .regex(/^[A-Z]{3}$/, "Expected ISO 4217 currency code")
      .nullable()
      .optional(),
    financialStatus: ticketpayStoreFinancialStatusSchema.default("source_observed"),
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
export type TicketpayStorePostingDraft = z.infer<typeof ticketpayStorePostingDraftSchema>;
export const parseTicketpayStorePostingDraft = (input: unknown): TicketpayStorePostingDraft =>
  parse(ticketpayStorePostingDraftSchema, input, "TicketPAY posting draft");
export const isTicketpayStorePostingDraft = is<TicketpayStorePostingDraft>(
  ticketpayStorePostingDraftSchema
);

export const ticketpayStoreFinanceReconciliationSchema = z
  .object({
    tenantKey: tenantKeySchema,
    eventRowId: uuidSchema,
    currencyCode: z.string().regex(/^[A-Z]{3}$/, "Expected ISO 4217 currency code"),
    periodStart: z.string().date(),
    periodEnd: z.string().date(),
    sourceAmountCents: z.bigint().nullable(),
    reconciledAmountCents: z.bigint().nullable(),
    financialStatus: ticketpayStoreFinancialStatusSchema,
    approvalStatus: ticketpayStoreFinanceApprovalStatusSchema,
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
      (value.sourceAmountCents === null ||
        value.reconciledAmountCents === null ||
        value.sourceAmountCents !== value.reconciledAmountCents)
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
export type TicketpayStoreFinanceReconciliation = z.infer<
  typeof ticketpayStoreFinanceReconciliationSchema
>;
export const parseTicketpayStoreFinanceReconciliation = (
  input: unknown
): TicketpayStoreFinanceReconciliation =>
  parse(ticketpayStoreFinanceReconciliationSchema, input, "TicketPAY finance reconciliation");
export const isTicketpayStoreFinanceReconciliation = is<TicketpayStoreFinanceReconciliation>(
  ticketpayStoreFinanceReconciliationSchema
);

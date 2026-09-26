import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const isoDateTimeSchema = z.string().datetime({ offset: true });
const opaqueKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !/[\r\n]/.test(value), "Value must not contain line breaks");
export const analyticsEventKeySchema = z.string().uuid();
export type AnalyticsEventKey = z.output<typeof analyticsEventKeySchema>;
export const parseAnalyticsEventKey = (input: unknown): AnalyticsEventKey =>
  parseWithSchema(analyticsEventKeySchema, input, "Analytics event key");
export const isAnalyticsEventKey = isWithSchema<AnalyticsEventKey>(analyticsEventKeySchema);
const hmacTargetSchema = z.string().regex(/^[a-f0-9]{64}$/, "Expected an opaque HMAC target key");
const emailSchema = z
  .string()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(12).max(256);
const opaqueTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{32,256}$/, "Expected an opaque base64url token");

/**
 * A persisted monotonic version used to invalidate an in-flight password
 * verification when an account's credentials change. It is intentionally not
 * part of the public account response.
 */
export const analyticsAuthEpochSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export type AnalyticsAuthEpoch = z.output<typeof analyticsAuthEpochSchema>;
export const parseAnalyticsAuthEpoch = (input: unknown): AnalyticsAuthEpoch =>
  parseWithSchema(analyticsAuthEpochSchema, input, "Analytics authentication epoch");
export const isAnalyticsAuthEpoch = isWithSchema<AnalyticsAuthEpoch>(analyticsAuthEpochSchema);

/**
 * Internal persistence boundary for an Argon2id verification snapshot. The
 * adapter returns it only to the HTTP host; it is never serialized in an API
 * response, audit record, or log.
 */
export const analyticsPasswordCredentialSnapshotSchema = z
  .object({
    passwordHash: z.string().trim().min(20).max(500),
    authEpoch: analyticsAuthEpochSchema
  })
  .strict();
export type AnalyticsPasswordCredentialSnapshot = z.output<
  typeof analyticsPasswordCredentialSnapshotSchema
>;
export const parseAnalyticsPasswordCredentialSnapshot = (
  input: unknown
): AnalyticsPasswordCredentialSnapshot =>
  parseWithSchema(
    analyticsPasswordCredentialSnapshotSchema,
    input,
    "Analytics password credential snapshot"
  );
export const isAnalyticsPasswordCredentialSnapshot =
  isWithSchema<AnalyticsPasswordCredentialSnapshot>(analyticsPasswordCredentialSnapshotSchema);

export const registrationRequestSchema = z
  .object({ email: emailSchema, password: passwordSchema })
  .strict();
export type RegistrationRequest = z.output<typeof registrationRequestSchema>;
export const parseRegistrationRequest = (input: unknown): RegistrationRequest =>
  parseWithSchema(registrationRequestSchema, input, "Analytics registration request");
export const isRegistrationRequest = isWithSchema<RegistrationRequest>(registrationRequestSchema);

export const loginRequestSchema = z
  .object({ email: emailSchema, password: passwordSchema })
  .strict();
export type LoginRequest = z.output<typeof loginRequestSchema>;
export const parseLoginRequest = (input: unknown): LoginRequest =>
  parseWithSchema(loginRequestSchema, input, "Analytics login request");
export const isLoginRequest = isWithSchema<LoginRequest>(loginRequestSchema);

export const passwordResetRequestSchema = z.object({ email: emailSchema }).strict();
export type PasswordResetRequest = z.output<typeof passwordResetRequestSchema>;
export const parsePasswordResetRequest = (input: unknown): PasswordResetRequest =>
  parseWithSchema(passwordResetRequestSchema, input, "Analytics password reset request");
export const isPasswordResetRequest = isWithSchema<PasswordResetRequest>(
  passwordResetRequestSchema
);

export const passwordResetConfirmRequestSchema = z
  .object({ resetToken: opaqueTokenSchema, password: passwordSchema })
  .strict();
export type PasswordResetConfirmRequest = z.output<typeof passwordResetConfirmRequestSchema>;
export const parsePasswordResetConfirmRequest = (input: unknown): PasswordResetConfirmRequest =>
  parseWithSchema(
    passwordResetConfirmRequestSchema,
    input,
    "Analytics password reset confirmation"
  );
export const isPasswordResetConfirmRequest = isWithSchema<PasswordResetConfirmRequest>(
  passwordResetConfirmRequestSchema
);

export const emailVerificationRequestSchema = z
  .object({ verificationToken: opaqueTokenSchema })
  .strict();
export type EmailVerificationRequest = z.output<typeof emailVerificationRequestSchema>;
export const parseEmailVerificationRequest = (input: unknown): EmailVerificationRequest =>
  parseWithSchema(emailVerificationRequestSchema, input, "Analytics email verification request");
export const isEmailVerificationRequest = isWithSchema<EmailVerificationRequest>(
  emailVerificationRequestSchema
);

/**
 * Deliberately has the same narrow input shape as password-reset request, but
 * is a separate public contract and endpoint. The response never says whether
 * the address owns a pending account.
 */
export const emailVerificationResendRequestSchema = z.object({ email: emailSchema }).strict();
export type EmailVerificationResendRequest = z.output<typeof emailVerificationResendRequestSchema>;
export const parseEmailVerificationResendRequest = (
  input: unknown
): EmailVerificationResendRequest =>
  parseWithSchema(
    emailVerificationResendRequestSchema,
    input,
    "Analytics verification resend request"
  );
export const isEmailVerificationResendRequest = isWithSchema<EmailVerificationResendRequest>(
  emailVerificationResendRequestSchema
);

export const analyticsAccountSchema = z
  .object({
    accountId: opaqueKeySchema,
    email: emailSchema,
    emailVerified: z.boolean(),
    emailVerifiedAt: isoDateTimeSchema.optional(),
    createdAt: isoDateTimeSchema,
    disabledAt: isoDateTimeSchema.optional(),
    /**
     * Open registration always creates a reader. Higher roles are only
     * provisioned through the documented operations process.
     */
    role: z.enum(["reader", "operator", "finance", "system"]).default("reader")
  })
  .strict();
export type AnalyticsAccount = z.output<typeof analyticsAccountSchema>;
export const parseAnalyticsAccount = (input: unknown): AnalyticsAccount =>
  parseWithSchema(analyticsAccountSchema, input, "Analytics account");
export const isAnalyticsAccount = isWithSchema<AnalyticsAccount>(analyticsAccountSchema);

export const authSessionSchema = z
  .object({
    accountId: opaqueKeySchema,
    email: emailSchema,
    emailVerified: z.literal(true),
    expiresAt: isoDateTimeSchema,
    csrfToken: opaqueTokenSchema
  })
  .strict();
export type AuthSession = z.output<typeof authSessionSchema>;
export const parseAuthSession = (input: unknown): AuthSession =>
  parseWithSchema(authSessionSchema, input, "Analytics authentication session");
export const isAuthSession = isWithSchema<AuthSession>(authSessionSchema);

export const liveDetailResourceSchema = z.enum([
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "vouchers",
  "donations",
  "fees"
]);
export type LiveDetailResource = z.output<typeof liveDetailResourceSchema>;

export const liveDetailRequestSchema = z
  .object({
    /** Analytics event UUID, never a TicketPAY event ID. */
    eventKey: analyticsEventKeySchema,
    resource: liveDetailResourceSchema,
    /** Domain-separated HMAC target from a published analytics fact/snapshot. */
    subjectKey: hmacTargetSchema
  })
  .strict();
export type LiveDetailRequest = z.output<typeof liveDetailRequestSchema>;
export const parseLiveDetailRequest = (input: unknown): LiveDetailRequest =>
  parseWithSchema(liveDetailRequestSchema, input, "Analytics live detail request");
export const isLiveDetailRequest = isWithSchema<LiveDetailRequest>(liveDetailRequestSchema);

export const eventOverviewSchema = z
  .object({
    eventKey: opaqueKeySchema,
    name: z.string().trim().min(1).max(1_000),
    shopName: z.string().trim().min(1).max(1_000).optional(),
    metrics: z.record(z.string().trim().min(1).max(100), z.number().finite()),
    freshAt: isoDateTimeSchema,
    cycleStatus: z.enum(["complete", "partial", "cap_suspected", "failed"])
  })
  .strict();
export type EventOverview = z.output<typeof eventOverviewSchema>;
export const parseEventOverview = (input: unknown): EventOverview =>
  parseWithSchema(eventOverviewSchema, input, "Analytics event overview");
export const isEventOverview = isWithSchema<EventOverview>(eventOverviewSchema);

export const financeReportSchema = z
  .object({
    eventKey: opaqueKeySchema,
    currency: z.string().regex(/^[A-Z]{3}$/),
    sourceObservedCents: z.number().int().nullable(),
    reconciledCents: z.number().int().nullable(),
    varianceCents: z.number().int().nullable(),
    status: z.enum(["source_observed", "awaiting_reconciliation", "reconciled", "variance"]),
    periodFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    periodTo: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
  })
  .strict();
export type FinanceReport = z.output<typeof financeReportSchema>;
export const parseFinanceReport = (input: unknown): FinanceReport =>
  parseWithSchema(financeReportSchema, input, "Analytics finance report");
export const isFinanceReport = isWithSchema<FinanceReport>(financeReportSchema);

/**
 * Immutable finance-reconciliation input. Provider-observed amounts are
 * derived from published TicketPAY facts, so a finance caller can only attest
 * its own counter-value, evidence, and approval state. Every accepted write
 * creates the next revision; the product deliberately exposes no mutation or
 * delete route for an earlier revision.
 */
export const financeReconciliationWriteSchema = z
  .object({
    eventKey: z.string().uuid(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    periodFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reconciledCents: z.number().int().nullable(),
    status: z.enum(["awaiting_reconciliation", "reconciled", "variance"]),
    approvalStatus: z.enum(["draft", "submitted", "approved", "rejected"]),
    evidenceReference: z.string().trim().min(1).max(500).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.periodFrom > value.periodTo)
      context.addIssue({
        code: "custom",
        path: ["periodTo"],
        message: "The reconciliation period must not end before it begins"
      });
    if (value.status === "reconciled" && value.reconciledCents === null)
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "Reconciled values require a confirmed counter-value"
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
export type FinanceReconciliationWrite = z.output<typeof financeReconciliationWriteSchema>;
export const parseFinanceReconciliationWrite = (input: unknown): FinanceReconciliationWrite =>
  parseWithSchema(financeReconciliationWriteSchema, input, "Finance reconciliation write");
export const isFinanceReconciliationWrite = isWithSchema<FinanceReconciliationWrite>(
  financeReconciliationWriteSchema
);

export const syncHealthSchema = z
  .object({
    status: z.enum(["healthy", "degraded", "failed", "not_ready"]),
    freshAt: isoDateTimeSchema.optional(),
    cycleStatus: z.enum(["complete", "partial", "cap_suspected", "failed"]).optional(),
    staleAfterSeconds: z.number().int().positive().optional()
  })
  .strict();
export type SyncHealth = z.output<typeof syncHealthSchema>;
export const parseSyncHealth = (input: unknown): SyncHealth =>
  parseWithSchema(syncHealthSchema, input, "Analytics sync health");
export const isSyncHealth = isWithSchema<SyncHealth>(syncHealthSchema);

export const registrationResultSchema = z
  .object({
    account: analyticsAccountSchema,
    verificationRequired: z.literal(true),
    /** Only emitted by explicitly test-only host configuration. */
    verificationToken: opaqueTokenSchema.optional()
  })
  .strict();
export type RegistrationResult = z.output<typeof registrationResultSchema>;
export const parseRegistrationResult = (input: unknown): RegistrationResult =>
  parseWithSchema(registrationResultSchema, input, "Analytics registration result");
export const isRegistrationResult = isWithSchema<RegistrationResult>(registrationResultSchema);

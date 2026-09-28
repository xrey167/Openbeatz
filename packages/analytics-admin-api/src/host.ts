import {
  argon2,
  createHash,
  randomBytes,
  timingSafeEqual,
  type Argon2Parameters
} from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";
import {
  analyticsAuthEpochSchema,
  analyticsAccountSchema,
  analyticsEventKeySchema,
  authSessionSchema,
  emailVerificationRequestSchema,
  emailVerificationResendRequestSchema,
  eventOverviewSchema,
  financeReportSchema,
  financeReconciliationWriteSchema,
  liveDetailRequestSchema,
  loginRequestSchema,
  passwordResetConfirmRequestSchema,
  passwordResetRequestSchema,
  parseAnalyticsPasswordCredentialSnapshot,
  registrationRequestSchema,
  registrationResultSchema,
  syncHealthSchema,
  type AnalyticsAccount,
  type AnalyticsPasswordCredentialSnapshot,
  type AuthSession,
  type EventOverview,
  type FinanceReport,
  type FinanceReconciliationWrite,
  type LiveDetailRequest,
  type SyncHealth
} from "./contracts.js";

const SESSION_COOKIE_NAME = "openbeatz_analytics_session";
const HASH_ALGORITHM = "argon2id" as const;
const HASH_PARAMETERS = {
  parallelism: 4,
  tagLength: 32,
  memory: 65_536,
  passes: 3
} as const;
const HASH_ENCODING = "argon2id$v=1$m=65536,t=3,p=4";
const hashEncoding = /^argon2id\$v=1\$m=65536,t=3,p=4\$([A-Za-z0-9_-]{16,})\$([A-Za-z0-9_-]{16,})$/;

const configSchema = z
  .object({
    port: z.number().int().min(1).max(65_535).default(3_001),
    bindHost: z.string().trim().min(1).max(255).optional(),
    liveRawDetailsEnabled: z.boolean().default(false),
    sessionTtlSeconds: z.number().int().min(300).max(604_800).default(28_800),
    emailVerificationTtlSeconds: z.number().int().min(300).max(86_400).default(3_600),
    /** A database-enforced cooldown for one address across all API instances. */
    emailVerificationResendCooldownSeconds: z.number().int().min(30).max(86_400).default(60),
    passwordResetTtlSeconds: z.number().int().min(300).max(86_400).default(3_600),
    csrfHeaderName: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^x-[a-z0-9-]{1,62}$/)
      .default("x-csrf-token"),
    maxRequestBytes: z.number().int().min(256).max(1_048_576).default(16_384),
    maxConcurrentRequests: z.number().int().min(1).max(128).default(16),
    maxRequestsPerMinute: z.number().int().min(1).max(10_000).default(120),
    maxTrackedClients: z.number().int().min(1).max(100_000).default(10_000),
    maximumFailedLogins: z.number().int().min(1).max(100).default(5),
    loginLockSeconds: z.number().int().min(60).max(86_400).default(900),
    /** Never enable in production: it is limited to deterministic integration tests. */
    exposeVerificationTokenForTesting: z.boolean().default(false)
  })
  .strict();

export type AnalyticsAdminApiConfig = z.output<typeof configSchema>;
export const parseAnalyticsAdminApiConfig = (input: unknown): AnalyticsAdminApiConfig =>
  parseWithSchema(configSchema, input, "Analytics admin API configuration");
export const isAnalyticsAdminApiConfig = (input: unknown): input is AnalyticsAdminApiConfig =>
  configSchema.safeParse(input).success;

export const analyticsStoredSessionSchema = z
  .object({
    accountId: z.string().trim().min(1).max(500),
    tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
    csrfTokenHash: z.string().regex(/^[a-f0-9]{64}$/),
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    revokedAt: z.string().datetime({ offset: true }).optional()
  })
  .strict();
export type AnalyticsStoredSession = z.output<typeof analyticsStoredSessionSchema>;
export const parseAnalyticsStoredSession = (input: unknown): AnalyticsStoredSession =>
  parseWithSchema(analyticsStoredSessionSchema, input, "Stored analytics session");
export const isAnalyticsStoredSession = (input: unknown): input is AnalyticsStoredSession =>
  analyticsStoredSessionSchema.safeParse(input).success;

/**
 * The final, database-atomic step of a successful password login. The epoch
 * was read alongside the Argon2id hash before the intentionally asynchronous
 * verification work; it prevents a reset from being raced by that old
 * snapshot.
 */
export const analyticsLoginCompletionSchema = z
  .object({
    accountId: z.string().trim().min(1).max(500),
    expectedAuthEpoch: analyticsAuthEpochSchema,
    session: analyticsStoredSessionSchema,
    now: z.string().datetime({ offset: true })
  })
  .strict()
  .superRefine((value, context) => {
    if (value.session.accountId !== value.accountId)
      context.addIssue({
        code: "custom",
        path: ["session", "accountId"],
        message: "Login completion session must belong to the authenticated account"
      });
  });
export type AnalyticsLoginCompletion = z.output<typeof analyticsLoginCompletionSchema>;
export const parseAnalyticsLoginCompletion = (input: unknown): AnalyticsLoginCompletion =>
  parseWithSchema(analyticsLoginCompletionSchema, input, "Analytics login completion");
export const isAnalyticsLoginCompletion = (input: unknown): input is AnalyticsLoginCompletion =>
  analyticsLoginCompletionSchema.safeParse(input).success;

export interface AccountPort {
  findByEmail(email: string): Promise<AnalyticsAccount | undefined>;
  findById(accountId: string): Promise<AnalyticsAccount | undefined>;
  create(input: {
    readonly email: string;
    readonly passwordHash: string;
    readonly verificationTokenHash: string;
    readonly verificationExpiresAt: string;
    readonly now: string;
  }): Promise<AnalyticsAccount>;
  /**
   * Returns the password hash and the exact account epoch observed with it.
   * Callers must pass that epoch to completeLogin after Argon2id verification.
   */
  getPasswordCredentialSnapshot(
    accountId: string
  ): Promise<AnalyticsPasswordCredentialSnapshot | undefined>;
  getLoginState(accountId: string): Promise<{ readonly lockedUntil?: string | undefined }>;
  recordFailedLogin(input: {
    readonly accountId: string;
    readonly expectedAuthEpoch: number;
    readonly now: string;
    readonly maximumFailures: number;
    readonly lockSeconds: number;
  }): Promise<{ readonly lockedUntil?: string | undefined }>;
  /**
   * Atomically rechecks the credential epoch plus active/verified/unlocked
   * account state, clears failed-login state, and inserts the supplied session.
   * Undefined means the old password verification snapshot is no longer valid.
   */
  completeLogin(input: AnalyticsLoginCompletion): Promise<AnalyticsAccount | undefined>;
  /** Must atomically check expiry, mark the token consumed, and mark the account verified. */
  verifyEmail(input: {
    readonly verificationTokenHash: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined>;
  /**
   * Atomically replaces a pending account's verification token only after the
   * persisted cooldown. Undefined deliberately covers unknown, active,
   * disabled, and throttled addresses so callers cannot enumerate accounts.
   */
  reissueEmailVerification(input: {
    readonly email: string;
    readonly verificationTokenHash: string;
    readonly verificationExpiresAt: string;
    readonly notBefore: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined>;
  /** Must replace an earlier reset token for the account and persist only the supplied hash. */
  beginPasswordReset(input: {
    readonly accountId: string;
    readonly resetTokenHash: string;
    readonly resetExpiresAt: string;
    readonly now: string;
  }): Promise<void>;
  /**
   * Must atomically check expiry, consume the token, update the hash, clear
   * any login lockout, and revoke every account session before committing.
   */
  resetPassword(input: {
    readonly resetTokenHash: string;
    readonly passwordHash: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined>;
}

export interface AnalyticsSessionPort {
  findByTokenHash(tokenHash: string): Promise<AnalyticsStoredSession | undefined>;
  revokeByTokenHash(tokenHash: string): Promise<void>;
}

export const analyticsAuditEventSchema = z
  .object({
    occurredAt: z.string().datetime({ offset: true }),
    action: z.enum([
      "auth.register",
      "auth.verify_email",
      "auth.verification_delivery",
      "auth.verification_reissued",
      "auth.login",
      "auth.logout",
      "auth.password_reset_requested",
      "auth.password_reset_completed",
      "live_detail.read",
      "finance.reconciliation_recorded"
    ]),
    outcome: z.enum(["succeeded", "rejected", "failed"]),
    accountKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    subjectKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    metadata: z.record(
      z.string().trim().min(1).max(100),
      z.union([z.boolean(), z.number().int(), z.string().max(100)])
    )
  })
  .strict();
export type AnalyticsAuditEvent = z.output<typeof analyticsAuditEventSchema>;
export const parseAnalyticsAuditEvent = (input: unknown): AnalyticsAuditEvent =>
  parseWithSchema(analyticsAuditEventSchema, input, "Analytics audit event");
export const isAnalyticsAuditEvent = (input: unknown): input is AnalyticsAuditEvent =>
  analyticsAuditEventSchema.safeParse(input).success;

export interface AnalyticsAuditPort {
  record(event: AnalyticsAuditEvent): Promise<void>;
}

export interface AnalyticsReaderPort {
  listEventOverviews(): Promise<readonly EventOverview[]>;
  getSyncHealth(): Promise<SyncHealth>;
  getFinanceReport(input: { readonly eventKey: string }): Promise<FinanceReport | undefined>;
}

/**
 * Finance writes are deliberately separate from the general reader port. A
 * production implementation must append a revision rather than overwrite an
 * existing reconciliation.
 */
export interface FinanceReconciliationPort {
  record(input: FinanceReconciliationWrite): Promise<FinanceReport | undefined>;
}

export interface LiveTicketpayDetailLoader {
  /**
   * The implementation must constrain the provider request to this stored event key and resource.
   * It must not persist or log the returned provider payload.
   */
  load(input: LiveDetailRequest, caller: { readonly accountId: string }): Promise<unknown>;
}

export interface EmailVerificationDeliveryPort {
  /** Delivers the raw one-time token outside this host. It must never log or persist the token. */
  deliver(input: {
    readonly account: AnalyticsAccount;
    readonly verificationToken: string;
    readonly expiresAt: string;
  }): Promise<void>;
}

export interface PasswordResetDeliveryPort {
  /** Delivers the raw one-time reset token outside this host. It must never log or persist it. */
  deliver(input: {
    readonly account: AnalyticsAccount;
    readonly resetToken: string;
    readonly expiresAt: string;
  }): Promise<void>;
}

/** Derives and checks password hashes; the default implementation is memory-hard argon2id. */
export interface PasswordHasherPort {
  hash(password: string): Promise<string>;
  verify(password: string, encodedHash: string): Promise<boolean>;
}

export interface AnalyticsAdminApiOptions {
  readonly accounts: AccountPort;
  readonly sessions: AnalyticsSessionPort;
  readonly audit: AnalyticsAuditPort;
  readonly analytics: AnalyticsReaderPort;
  readonly finance?: FinanceReconciliationPort | undefined;
  readonly liveDetails: LiveTicketpayDetailLoader;
  readonly verificationDelivery?: EmailVerificationDeliveryPort | undefined;
  readonly passwordResetDelivery?: PasswordResetDeliveryPort | undefined;
  readonly config?: Partial<AnalyticsAdminApiConfig> | undefined;
  /**
   * Injected only for tests that do not exercise password hashing itself, because the production
   * argon2id cost (64 MiB, three passes) makes every register, login and reset slow under load.
   * Production callers must omit it.
   */
  readonly passwordHasher?: PasswordHasherPort | undefined;
  /** Injected only for deterministic tests. Production callers should omit it. */
  readonly now?: () => Date;
}

export interface AnalyticsAdminApi {
  readonly server: Server;
  readonly config: AnalyticsAdminApiConfig;
  readonly handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>;
  listen(): Promise<Server>;
}

class HttpError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super(code);
    this.name = "HttpError";
  }
}

class RequestBudget {
  private active = 0;
  private readonly requests = new Map<string, number[]>();

  public constructor(
    private readonly config: AnalyticsAdminApiConfig,
    private readonly now: () => Date
  ) {}

  public acquire(request: IncomingMessage): boolean {
    const now = this.now().getTime();
    const address = request.socket.remoteAddress ?? "unknown";
    const key = digest(address).slice(0, 24);
    if (!this.requests.has(key) && this.requests.size >= this.config.maxTrackedClients) {
      for (const [candidate, values] of this.requests) {
        if (values.length === 0 || values[values.length - 1]! <= now - 60_000)
          this.requests.delete(candidate);
      }
      if (this.requests.size >= this.config.maxTrackedClients) return false;
    }
    const recent = (this.requests.get(key) ?? []).filter((value) => value > now - 60_000);
    if (
      recent.length >= this.config.maxRequestsPerMinute ||
      this.active >= this.config.maxConcurrentRequests
    )
      return false;
    recent.push(now);
    this.requests.set(key, recent);
    this.active += 1;
    return true;
  }

  public release(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

const digest = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");
const nowIso = (clock: () => Date): string => clock().toISOString();
const offsetIso = (now: string, seconds: number): string =>
  new Date(new Date(now).getTime() + seconds * 1_000).toISOString();
const plusSeconds = (clock: () => Date, seconds: number): string =>
  new Date(clock().getTime() + seconds * 1_000).toISOString();
const token = (): string => randomBytes(32).toString("base64url");

const deriveArgon2id = (message: Buffer, nonce: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const parameters: Argon2Parameters = { message, nonce, ...HASH_PARAMETERS };
    argon2(HASH_ALGORITHM, parameters, (error, derived) => {
      if (error !== null) reject(error);
      else resolve(Buffer.from(derived));
    });
  });

const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  const derived = await deriveArgon2id(Buffer.from(password, "utf8"), salt);
  return `${HASH_ENCODING}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
};

const verifyPassword = async (password: string, encoded: string): Promise<boolean> => {
  const match = hashEncoding.exec(encoded);
  if (match === null) return false;
  const salt = Buffer.from(match[1]!, "base64url");
  const expected = Buffer.from(match[2]!, "base64url");
  if (salt.byteLength !== 16 || expected.byteLength !== HASH_PARAMETERS.tagLength) return false;
  const actual = await deriveArgon2id(Buffer.from(password, "utf8"), salt);
  return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected);
};

const argon2idPasswordHasher: PasswordHasherPort = {
  hash: hashPassword,
  verify: verifyPassword
};

const parseCookie = (value: string | undefined, name: string): string | undefined => {
  if (value === undefined || value.length > 8_192) return undefined;
  for (const item of value.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 1) continue;
    if (item.slice(0, separator).trim() !== name) continue;
    const candidate = item.slice(separator + 1).trim();
    if (/^[A-Za-z0-9_-]{32,256}$/.test(candidate)) return candidate;
    return undefined;
  }
  return undefined;
};

const readJson = async (request: IncomingMessage, maximum: number): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk as Uint8Array);
    size += bytes.byteLength;
    if (size > maximum) throw new HttpError(413, "payload_too_large");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationError("Admin API request body must be JSON");
  }
};

const writeJson = (
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {}
): void => {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers
  });
  response.end(JSON.stringify(body));
};

const writeEmpty = (
  response: ServerResponse,
  status: number,
  headers: Readonly<Record<string, string>> = {}
): void => {
  response.writeHead(status, { "cache-control": "no-store", ...headers });
  response.end();
};

const sessionCookie = (value: string, ttlSeconds: number): string =>
  `${SESSION_COOKIE_NAME}=${value}; Path=/; Max-Age=${ttlSeconds}; HttpOnly; Secure; SameSite=Strict`;
const clearSessionCookie = (): string =>
  `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

const segment = (request: IncomingMessage): readonly string[] => {
  const pathname = new URL(request.url ?? "/", "http://analytics-admin.invalid").pathname;
  try {
    return pathname
      .split("/")
      .filter(Boolean)
      .map((value) => decodeURIComponent(value));
  } catch {
    throw new ValidationError("Invalid route encoding");
  }
};

const requestHeader = (request: IncomingMessage, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

const isExpired = (date: string, now: string): boolean =>
  new Date(date).getTime() <= new Date(now).getTime();

/**
 * A dependency-injected, local-password admin API. It deliberately owns neither PostgreSQL nor
 * email transport: storage and delivery adapters are supplied by the deployment composition.
 */
export const createAnalyticsAdminApi = (options: AnalyticsAdminApiOptions): AnalyticsAdminApi => {
  const config = parseAnalyticsAdminApiConfig(options.config ?? {});
  const passwordResetDelivery = options.passwordResetDelivery;
  if (options.verificationDelivery === undefined && !config.exposeVerificationTokenForTesting)
    throw new TypeError(
      "A verification delivery port is required outside test-only token exposure"
    );
  if (passwordResetDelivery === undefined)
    throw new TypeError("A password reset delivery port is required");
  const passwordHasher = options.passwordHasher ?? argon2idPasswordHasher;
  const clock = options.now ?? (() => new Date());
  const budget = new RequestBudget(config, clock);

  const audit = async (
    action: AnalyticsAuditEvent["action"],
    outcome: AnalyticsAuditEvent["outcome"],
    input: {
      readonly accountId?: string | undefined;
      readonly subject?: string | undefined;
      /** Already-pseudonymised target key, used only by the live proxy audit. */
      readonly subjectKey?: string | undefined;
      readonly metadata?: Readonly<Record<string, boolean | number | string>> | undefined;
    } = {}
  ): Promise<void> =>
    options.audit.record(
      parseAnalyticsAuditEvent({
        occurredAt: nowIso(clock),
        action,
        outcome,
        ...(input.accountId === undefined ? {} : { accountKey: digest(input.accountId) }),
        ...(input.subjectKey !== undefined
          ? { subjectKey: input.subjectKey }
          : input.subject === undefined
            ? {}
            : { subjectKey: digest(input.subject) }),
        metadata: input.metadata ?? {}
      })
    );

  const authenticated = async (
    request: IncomingMessage
  ): Promise<{
    readonly account: AnalyticsAccount;
    readonly stored: AnalyticsStoredSession;
    readonly tokenHash: string;
  }> => {
    const rawToken = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (rawToken === undefined) throw new HttpError(401, "unauthorized");
    const tokenHash = digest(rawToken);
    const found = await options.sessions.findByTokenHash(tokenHash);
    if (found === undefined) throw new HttpError(401, "unauthorized");
    const stored = parseAnalyticsStoredSession(found);
    const current = nowIso(clock);
    if (stored.revokedAt !== undefined || isExpired(stored.expiresAt, current))
      throw new HttpError(401, "unauthorized");
    const account = await options.accounts.findById(stored.accountId);
    if (account === undefined) throw new HttpError(401, "unauthorized");
    const parsedAccount = parseWithSchema(
      analyticsAccountSchema,
      account,
      "Stored analytics account"
    );
    if (!parsedAccount.emailVerified || parsedAccount.disabledAt !== undefined)
      throw new HttpError(403, "forbidden");
    return { account: parsedAccount, stored, tokenHash };
  };

  const requireCsrf = (request: IncomingMessage, stored: AnalyticsStoredSession): void => {
    const supplied = requestHeader(request, config.csrfHeaderName);
    if (supplied === undefined || !/^[A-Za-z0-9_-]{32,256}$/.test(supplied))
      throw new HttpError(403, "csrf_rejected");
    const suppliedHash = digest(supplied);
    const expected = Buffer.from(stored.csrfTokenHash, "hex");
    const actual = Buffer.from(suppliedHash, "hex");
    if (expected.byteLength !== actual.byteLength || !timingSafeEqual(expected, actual))
      throw new HttpError(403, "csrf_rejected");
  };

  const requireFinanceRole = (account: AnalyticsAccount): void => {
    if (account.role !== "finance" && account.role !== "system")
      throw new HttpError(403, "finance_role_required");
  };

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!budget.acquire(request)) {
      writeJson(response, 429, { error: "request_limited" });
      return;
    }
    try {
      const parts = segment(request);
      if (request.method === "GET" && parts.length === 1 && parts[0] === "healthz") {
        writeJson(response, 200, { status: "ok" });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/register") {
        const input = parseWithSchema(
          registrationRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics registration request"
        );
        const existing = await options.accounts.findByEmail(input.email);
        if (existing !== undefined) {
          await audit("auth.register", "rejected", {
            subject: input.email,
            metadata: { reason: "duplicate" }
          });
          throw new HttpError(409, "registration_unavailable");
        }
        const verificationToken = token();
        const verificationExpiresAt = plusSeconds(clock, config.emailVerificationTtlSeconds);
        const created = await options.accounts.create({
          email: input.email,
          passwordHash: await passwordHasher.hash(input.password),
          verificationTokenHash: digest(verificationToken),
          verificationExpiresAt,
          now: nowIso(clock)
        });
        const account = parseWithSchema(
          analyticsAccountSchema,
          created,
          "Created analytics account"
        );
        if (account.emailVerified) throw new Error("New analytics account must start unverified");
        await audit("auth.register", "succeeded", { accountId: account.accountId });
        if (options.verificationDelivery !== undefined) {
          try {
            await options.verificationDelivery.deliver({
              account,
              verificationToken,
              expiresAt: verificationExpiresAt
            });
          } catch {
            // The persisted pending account is recoverable through the
            // non-enumerating resend route. Do not strand it on SMTP failure.
            await audit("auth.verification_delivery", "failed", {
              accountId: account.accountId
            });
          }
        }
        const body = parseWithSchema(
          registrationResultSchema,
          {
            account,
            verificationRequired: true,
            ...(config.exposeVerificationTokenForTesting ? { verificationToken } : {})
          },
          "Analytics registration result"
        );
        writeJson(response, 201, body);
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/verify-email") {
        const input = parseWithSchema(
          emailVerificationRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics email verification request"
        );
        const account = await options.accounts.verifyEmail({
          verificationTokenHash: digest(input.verificationToken),
          now: nowIso(clock)
        });
        if (account === undefined) {
          await audit("auth.verify_email", "rejected");
          throw new HttpError(400, "verification_failed");
        }
        const parsed = parseWithSchema(
          analyticsAccountSchema,
          account,
          "Verified analytics account"
        );
        if (!parsed.emailVerified)
          throw new Error("Verified analytics account must be marked verified");
        await audit("auth.verify_email", "succeeded", { accountId: parsed.accountId });
        writeJson(response, 200, { account: parsed });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/verification/resend") {
        const input = parseWithSchema(
          emailVerificationResendRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics verification resend request"
        );
        const current = nowIso(clock);
        const verificationToken = token();
        const account = await options.accounts.reissueEmailVerification({
          email: input.email,
          verificationTokenHash: digest(verificationToken),
          verificationExpiresAt: offsetIso(current, config.emailVerificationTtlSeconds),
          notBefore: offsetIso(current, -config.emailVerificationResendCooldownSeconds),
          now: current
        });
        if (account === undefined) {
          // The response and its timing class intentionally stay the same for
          // unknown, active, disabled, and cooldown-limited addresses.
          await audit("auth.verification_reissued", "rejected", { subject: input.email });
        } else {
          const parsed = parseWithSchema(
            analyticsAccountSchema,
            account,
            "Pending analytics account"
          );
          try {
            if (options.verificationDelivery !== undefined)
              await options.verificationDelivery.deliver({
                account: parsed,
                verificationToken,
                expiresAt: offsetIso(current, config.emailVerificationTtlSeconds)
              });
            await audit("auth.verification_reissued", "succeeded", {
              accountId: parsed.accountId
            });
          } catch {
            // A stored replacement token makes a later, rate-limited retry
            // possible even though this SMTP attempt failed.
            await audit("auth.verification_reissued", "succeeded", {
              accountId: parsed.accountId
            });
            await audit("auth.verification_delivery", "failed", {
              accountId: parsed.accountId
            });
          }
        }
        writeJson(response, 202, { status: "accepted" });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/login") {
        const input = parseWithSchema(
          loginRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics login request"
        );
        const account = await options.accounts.findByEmail(input.email);
        if (account === undefined) {
          await audit("auth.login", "rejected", {
            subject: input.email,
            metadata: { reason: "invalid" }
          });
          throw new HttpError(401, "invalid_credentials");
        }
        const parsed = parseWithSchema(analyticsAccountSchema, account, "Stored analytics account");
        const state = await options.accounts.getLoginState(parsed.accountId);
        const current = nowIso(clock);
        if (state.lockedUntil !== undefined && !isExpired(state.lockedUntil, current)) {
          await audit("auth.login", "rejected", {
            accountId: parsed.accountId,
            metadata: { reason: "locked" }
          });
          throw new HttpError(429, "login_temporarily_locked");
        }
        const persistedCredentialSnapshot = await options.accounts.getPasswordCredentialSnapshot(
          parsed.accountId
        );
        const credentialSnapshot =
          persistedCredentialSnapshot === undefined
            ? undefined
            : parseAnalyticsPasswordCredentialSnapshot(persistedCredentialSnapshot);
        const passwordMatches =
          credentialSnapshot !== undefined &&
          (await passwordHasher.verify(input.password, credentialSnapshot.passwordHash));
        if (credentialSnapshot === undefined || !passwordMatches) {
          if (credentialSnapshot !== undefined)
            await options.accounts.recordFailedLogin({
              accountId: parsed.accountId,
              expectedAuthEpoch: credentialSnapshot.authEpoch,
              now: current,
              maximumFailures: config.maximumFailedLogins,
              lockSeconds: config.loginLockSeconds
            });
          await audit("auth.login", "rejected", {
            accountId: parsed.accountId,
            metadata: { reason: "invalid" }
          });
          throw new HttpError(401, "invalid_credentials");
        }
        if (!parsed.emailVerified || parsed.disabledAt !== undefined) {
          await audit("auth.login", "rejected", {
            accountId: parsed.accountId,
            metadata: { reason: parsed.emailVerified ? "disabled" : "unverified" }
          });
          throw new HttpError(parsed.emailVerified ? 403 : 403, "account_unavailable");
        }
        const rawToken = token();
        const csrfToken = token();
        const expiresAt = plusSeconds(clock, config.sessionTtlSeconds);
        const stored: AnalyticsStoredSession = {
          accountId: parsed.accountId,
          tokenHash: digest(rawToken),
          csrfTokenHash: digest(csrfToken),
          issuedAt: current,
          expiresAt
        };
        const completed = await options.accounts.completeLogin(
          parseAnalyticsLoginCompletion({
            accountId: parsed.accountId,
            expectedAuthEpoch: credentialSnapshot.authEpoch,
            session: parseAnalyticsStoredSession(stored),
            now: current
          })
        );
        if (completed === undefined) {
          // A reset, disablement, verification change, or lockout may have
          // committed while Argon2id was running. Do not mint a session from
          // the stale snapshot or disclose which state changed.
          await audit("auth.login", "rejected", {
            accountId: parsed.accountId,
            metadata: { reason: "invalid" }
          });
          throw new HttpError(401, "invalid_credentials");
        }
        const completedAccount = parseWithSchema(
          analyticsAccountSchema,
          completed,
          "Completed analytics login account"
        );
        await audit("auth.login", "succeeded", { accountId: completedAccount.accountId });
        const session = parseWithSchema(
          authSessionSchema,
          {
            accountId: completedAccount.accountId,
            email: completedAccount.email,
            emailVerified: true,
            expiresAt,
            csrfToken
          } satisfies AuthSession,
          "Analytics authentication session"
        );
        writeJson(
          response,
          200,
          { session },
          { "set-cookie": sessionCookie(rawToken, config.sessionTtlSeconds) }
        );
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/password-reset/request") {
        const input = parseWithSchema(
          passwordResetRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics password reset request"
        );
        const account = await options.accounts.findByEmail(input.email);
        const parsed =
          account === undefined
            ? undefined
            : parseWithSchema(analyticsAccountSchema, account, "Stored analytics account");
        if (parsed !== undefined && parsed.emailVerified && parsed.disabledAt === undefined) {
          const resetToken = token();
          const resetExpiresAt = plusSeconds(clock, config.passwordResetTtlSeconds);
          try {
            await options.accounts.beginPasswordReset({
              accountId: parsed.accountId,
              resetTokenHash: digest(resetToken),
              resetExpiresAt,
              now: nowIso(clock)
            });
            await passwordResetDelivery.deliver({
              account: parsed,
              resetToken,
              expiresAt: resetExpiresAt
            });
            await audit("auth.password_reset_requested", "succeeded", {
              accountId: parsed.accountId
            });
          } catch {
            // Keep the response independent of account state and delivery availability.
            await audit("auth.password_reset_requested", "failed", { accountId: parsed.accountId });
          }
        } else {
          await audit("auth.password_reset_requested", "succeeded");
        }
        writeJson(response, 202, { status: "accepted" });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/password-reset/confirm") {
        const input = parseWithSchema(
          passwordResetConfirmRequestSchema,
          await readJson(request, config.maxRequestBytes),
          "Analytics password reset confirmation"
        );
        const account = await options.accounts.resetPassword({
          resetTokenHash: digest(input.resetToken),
          passwordHash: await passwordHasher.hash(input.password),
          now: nowIso(clock)
        });
        if (account === undefined) {
          await audit("auth.password_reset_completed", "rejected");
          throw new HttpError(400, "password_reset_failed");
        }
        const parsed = parseWithSchema(analyticsAccountSchema, account, "Reset analytics account");
        // `resetPassword` commits the credential, lockout, token-consumption,
        // and all-session revocation state as one PostgreSQL transaction.
        await audit("auth.password_reset_completed", "succeeded", {
          accountId: parsed.accountId
        });
        writeJson(response, 200, { account: parsed });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/auth/logout") {
        const caller = await authenticated(request);
        requireCsrf(request, caller.stored);
        await options.sessions.revokeByTokenHash(caller.tokenHash);
        await audit("auth.logout", "succeeded", { accountId: caller.account.accountId });
        writeEmpty(response, 204, { "set-cookie": clearSessionCookie() });
        return;
      }
      if (request.method === "GET" && parts.join("/") === "v1/events") {
        await authenticated(request);
        const values = await options.analytics.listEventOverviews();
        const events = values.map((value) =>
          parseWithSchema(eventOverviewSchema, value, "Event overview")
        );
        writeJson(response, 200, { events });
        return;
      }
      if (request.method === "GET" && parts.join("/") === "v1/sync/health") {
        await authenticated(request);
        const health = parseWithSchema(
          syncHealthSchema,
          await options.analytics.getSyncHealth(),
          "Sync health"
        );
        writeJson(response, 200, { health });
        return;
      }
      if (
        request.method === "GET" &&
        parts.length === 4 &&
        parts[0] === "v1" &&
        parts[1] === "finance" &&
        parts[2] === "events"
      ) {
        await authenticated(request);
        const eventKey = parseWithSchema(analyticsEventKeySchema, parts[3], "Finance event key");
        const report = await options.analytics.getFinanceReport({ eventKey });
        if (report === undefined) throw new HttpError(404, "not_found");
        writeJson(response, 200, {
          report: parseWithSchema(financeReportSchema, report, "Finance report")
        });
        return;
      }
      if (request.method === "POST" && parts.join("/") === "v1/finance/reconciliations") {
        const caller = await authenticated(request);
        requireCsrf(request, caller.stored);
        requireFinanceRole(caller.account);
        if (options.finance === undefined) throw new HttpError(503, "finance_write_unavailable");
        const input = parseWithSchema(
          financeReconciliationWriteSchema,
          await readJson(request, config.maxRequestBytes),
          "Finance reconciliation write"
        );
        const report = await options.finance.record(input);
        if (report === undefined) throw new HttpError(404, "not_found");
        await audit("finance.reconciliation_recorded", "succeeded", {
          accountId: caller.account.accountId,
          subject: input.eventKey
        });
        writeJson(response, 201, {
          report: parseWithSchema(financeReportSchema, report, "Finance report")
        });
        return;
      }
      if (
        request.method === "GET" &&
        parts.length === 6 &&
        parts[0] === "v1" &&
        parts[1] === "events" &&
        parts[3] === "live"
      ) {
        const caller = await authenticated(request);
        if (!config.liveRawDetailsEnabled) throw new HttpError(404, "not_found");
        const input = parseWithSchema(
          liveDetailRequestSchema,
          { eventKey: parts[2], resource: parts[4], subjectKey: parts[5] },
          "Live TicketPAY detail request"
        );
        let detail: unknown;
        try {
          detail = await options.liveDetails.load(input, { accountId: caller.account.accountId });
          if (detail === undefined) {
            await audit("live_detail.read", "failed", {
              accountId: caller.account.accountId,
              subjectKey: input.subjectKey,
              metadata: { resource: input.resource }
            });
            throw new HttpError(404, "not_found");
          }
        } catch (error) {
          if (error instanceof HttpError) throw error;
          await audit("live_detail.read", "failed", {
            accountId: caller.account.accountId,
            subjectKey: input.subjectKey,
            metadata: { resource: input.resource }
          });
          throw error;
        }
        await audit("live_detail.read", "succeeded", {
          accountId: caller.account.accountId,
          subjectKey: input.subjectKey,
          metadata: { resource: input.resource }
        });
        writeJson(response, 200, { detail });
        return;
      }
      if (parts.length >= 2 && parts[0] === "v1") {
        writeJson(response, 405, { error: "method_not_allowed" });
        return;
      }
      writeJson(response, 404, { error: "not_found" });
    } catch (error) {
      if (error instanceof HttpError) {
        writeJson(response, error.status, { error: error.code });
        return;
      }
      if (error instanceof ValidationError) {
        writeJson(response, 400, { error: "invalid_request" });
        return;
      }
      writeJson(response, 500, { error: "request_failed" });
    } finally {
      budget.release();
    }
  };

  const server = createServer((request, response) => void handler(request, response));
  return {
    server,
    config,
    handler,
    listen: (): Promise<Server> =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(
          {
            port: config.port,
            ...(config.bindHost === undefined ? {} : { host: config.bindHost })
          },
          () => {
            server.off("error", reject);
            resolve(server);
          }
        );
      })
  };
};

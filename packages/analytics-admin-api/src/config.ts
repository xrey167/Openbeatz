import { isAnalyticsSourceLocatorKey } from "@openbeatz/analytics-store";
import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

import { parseAnalyticsAdminApiConfig, type AnalyticsAdminApiConfig } from "./host.js";
import { parseSmtpDeliveryConfig, type SmtpDeliveryConfig } from "./smtp.js";

const postgresConnectionStringSchema = z
  .string()
  .trim()
  .min(1)
  .max(4_096)
  .refine((value) => !/[\r\n]/.test(value), "Connection strings must not contain line breaks")
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "postgres:" || url.protocol === "postgresql:";
    } catch {
      return false;
    }
  }, "Expected a PostgreSQL connection string");

const safeHttpsOriginSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "Expected a credential-free HTTPS origin");

const tenantKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine((value) => !/[\r\n]/.test(value), "Tenant keys must not contain line breaks");

const bindHostSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !/[\r\n]/.test(value), "Bind hosts must not contain line breaks");

const liveApprovalReferenceSchema = z
  .string()
  .trim()
  .min(8)
  .max(500)
  .refine(
    (value) => !/[\r\n]/.test(value),
    "Live raw-detail approval references must not contain line breaks"
  );

const hostInputSchema = z
  .object({
    port: z.number().int().min(1).max(65_535).optional(),
    bindHost: bindHostSchema.optional(),
    liveRawDetailsEnabled: z.boolean().optional(),
    csrfHeaderName: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^x-[a-z0-9-]{1,62}$/)
      .optional(),
    sessionTtlSeconds: z.number().int().min(300).max(604_800).optional(),
    emailVerificationTtlSeconds: z.number().int().min(300).max(86_400).optional(),
    emailVerificationResendCooldownSeconds: z.number().int().min(30).max(86_400).optional(),
    passwordResetTtlSeconds: z.number().int().min(300).max(86_400).optional(),
    maxRequestBytes: z.number().int().min(256).max(1_048_576).optional(),
    maxConcurrentRequests: z.number().int().min(1).max(128).optional(),
    maxRequestsPerMinute: z.number().int().min(1).max(10_000).optional(),
    maxTrackedClients: z.number().int().min(1).max(100_000).optional(),
    maximumFailedLogins: z.number().int().min(1).max(100).optional(),
    loginLockSeconds: z.number().int().min(60).max(86_400).optional()
  })
  .strict();

const locatorKeySchema = z
  .string()
  .trim()
  .min(43)
  .max(256)
  .refine(
    (value) => isAnalyticsSourceLocatorKey({ key: value, keyVersion: 1 }),
    "Expected a base64 or base64url encoded 32-byte AES-256 locator key"
  );

const runtimeConfigInputSchema = z
  .object({
    databaseUrl: postgresConnectionStringSchema,
    tenantKey: tenantKeySchema,
    host: hostInputSchema.default({}),
    smtp: z.unknown(),
    live: z
      .object({
        proxyDatabaseUrl: postgresConnectionStringSchema,
        /** Non-secret pointer to the required data/privacy/fraud/operations approval record. */
        approvalReference: liveApprovalReferenceSchema,
        ticketpayApiKey: z.string().trim().min(1).max(4_096),
        ticketpayApiBaseUrl: safeHttpsOriginSchema.optional(),
        hmacSecret: z.string().min(16).max(4_096),
        locatorKey: locatorKeySchema,
        locatorKeyVersion: z.number().int().positive().max(32_767),
        previousLocatorKey: locatorKeySchema.optional(),
        previousLocatorKeyVersion: z.number().int().positive().max(32_767).optional()
      })
      .strict()
      .superRefine((value, context) => {
        if (
          (value.previousLocatorKey === undefined) !==
          (value.previousLocatorKeyVersion === undefined)
        )
          context.addIssue({
            code: "custom",
            path: ["previousLocatorKey"],
            message: "Previous locator key and version must be configured together"
          });
        if (value.previousLocatorKeyVersion === value.locatorKeyVersion)
          context.addIssue({
            code: "custom",
            path: ["previousLocatorKeyVersion"],
            message: "Previous locator key version must differ from the active version"
          });
      })
      .optional()
  })
  .superRefine((value, context) => {
    if (value.host.liveRawDetailsEnabled !== true && value.live !== undefined)
      context.addIssue({
        code: "custom",
        path: ["live"],
        message: "Live dependencies must only be supplied when live details are enabled"
      });
    if (value.host.liveRawDetailsEnabled === true && value.live === undefined)
      context.addIssue({
        code: "custom",
        path: ["live"],
        message:
          "Enabled live details require a dedicated proxy, TicketPAY, and locator configuration"
      });
    if (value.live !== undefined) {
      const adminUrl = new URL(value.databaseUrl);
      const proxyUrl = new URL(value.live.proxyDatabaseUrl);
      if (
        value.databaseUrl === value.live.proxyDatabaseUrl ||
        adminUrl.username === proxyUrl.username
      )
        context.addIssue({
          code: "custom",
          path: ["live", "proxyDatabaseUrl"],
          message: "Live proxy database credentials must be distinct from admin API credentials"
        });
    }
  })
  .strict();

const runtimeConfigOutputSchema = z
  .object({
    databaseUrl: postgresConnectionStringSchema,
    tenantKey: tenantKeySchema,
    host: z.unknown(),
    smtp: z.unknown(),
    live: z.unknown().optional()
  })
  .strict();

export interface AnalyticsAdminLiveRuntimeConfig {
  /** Separate database login whose session can SET LOCAL ROLE analytics_live_proxy. */
  readonly proxyDatabaseUrl: string;
  /** Non-secret deployment record proving the high-risk live-data approval. */
  readonly approvalReference: string;
  readonly ticketpayApiKey: string;
  readonly ticketpayApiBaseUrl?: string | undefined;
  readonly hmacSecret: string;
  readonly locatorKey: string;
  readonly locatorKeyVersion: number;
  readonly previousLocatorKey?: string | undefined;
  readonly previousLocatorKeyVersion?: number | undefined;
}

export interface AnalyticsAdminRuntimeConfig {
  /** Separate PostgreSQL credential for the admin API; never expose this in logs. */
  readonly databaseUrl: string;
  readonly tenantKey: string;
  /** Provider raw detail remains false by default and needs every live dependency to be present. */
  readonly host: AnalyticsAdminApiConfig;
  /** SMTP credentials are deployment secrets and must never be logged. */
  readonly smtp: SmtpDeliveryConfig;
  /** Present only when the high-risk feature flag is explicitly enabled. */
  readonly live?: AnalyticsAdminLiveRuntimeConfig | undefined;
}

/**
 * Parses deployment-ready values. Enabling live details requires independent
 * database credentials plus TicketPAY/HMAC/AES dependencies in the same config.
 */
export const parseAnalyticsAdminRuntimeConfigValue = (
  input: unknown
): AnalyticsAdminRuntimeConfig => {
  const parsed = parseWithSchema(
    runtimeConfigInputSchema,
    input,
    "Analytics admin runtime configuration"
  );
  const host = parseAnalyticsAdminApiConfig({
    ...parsed.host,
    bindHost: parsed.host.bindHost ?? "127.0.0.1",
    liveRawDetailsEnabled: parsed.host.liveRawDetailsEnabled ?? false,
    exposeVerificationTokenForTesting: false
  });
  const smtp = parseSmtpDeliveryConfig(parsed.smtp);
  const live =
    parsed.live === undefined
      ? undefined
      : (() => {
          const config = {
            approvalReference: parsed.live.approvalReference,
            locatorKeyVersion: parsed.live.locatorKeyVersion,
            ...(parsed.live.ticketpayApiBaseUrl === undefined
              ? {}
              : { ticketpayApiBaseUrl: parsed.live.ticketpayApiBaseUrl }),
            ...(parsed.live.previousLocatorKeyVersion === undefined
              ? {}
              : { previousLocatorKeyVersion: parsed.live.previousLocatorKeyVersion })
          } as Omit<
            AnalyticsAdminLiveRuntimeConfig,
            | "proxyDatabaseUrl"
            | "ticketpayApiKey"
            | "hmacSecret"
            | "locatorKey"
            | "previousLocatorKey"
          >;
          Object.defineProperties(config, {
            proxyDatabaseUrl: {
              value: parsed.live.proxyDatabaseUrl,
              enumerable: false,
              writable: false
            },
            ticketpayApiKey: {
              value: parsed.live.ticketpayApiKey,
              enumerable: false,
              writable: false
            },
            hmacSecret: { value: parsed.live.hmacSecret, enumerable: false, writable: false },
            locatorKey: { value: parsed.live.locatorKey, enumerable: false, writable: false },
            previousLocatorKey: {
              value: parsed.live.previousLocatorKey,
              enumerable: false,
              writable: false
            }
          });
          return Object.freeze(config) as AnalyticsAdminLiveRuntimeConfig;
        })();
  // Keep credentials out of accidental configuration dumps. Consumers can
  // still read the fields normally, but JSON.stringify/configured loggers do
  // not receive either the database URL or SMTP secrets.
  const config = { tenantKey: parsed.tenantKey, host } as Omit<
    AnalyticsAdminRuntimeConfig,
    "databaseUrl" | "smtp" | "live"
  >;
  Object.defineProperties(config, {
    databaseUrl: { value: parsed.databaseUrl, enumerable: false, writable: false },
    smtp: { value: smtp, enumerable: false, writable: false },
    live: { value: live, enumerable: false, writable: false }
  });
  return Object.freeze(config) as AnalyticsAdminRuntimeConfig;
};

const numberFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>>,
  name: string
): unknown => {
  const value = environment[name];
  return value === undefined ? undefined : Number(value);
};

const booleanFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>>,
  name: string
): unknown => {
  const value = environment[name];
  if (value === undefined) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return value;
};

/**
 * Maps explicit deployment variables without interpolating values into errors or logs.
 * `LIVE_RAW_DETAILS_ENABLED=true` is valid only with all dedicated live-proxy
 * credentials, locator keys, and TicketPAY inputs present.
 */
export const parseAnalyticsAdminRuntimeConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): AnalyticsAdminRuntimeConfig =>
  parseAnalyticsAdminRuntimeConfigValue({
    databaseUrl: environment.ANALYTICS_ADMIN_DATABASE_URL,
    tenantKey: environment.ANALYTICS_TENANT_KEY,
    host: {
      port: numberFromEnvironment(environment, "ANALYTICS_ADMIN_PORT"),
      bindHost: environment.ANALYTICS_ADMIN_BIND_HOST,
      liveRawDetailsEnabled: booleanFromEnvironment(environment, "LIVE_RAW_DETAILS_ENABLED"),
      sessionTtlSeconds: numberFromEnvironment(environment, "ANALYTICS_ADMIN_SESSION_TTL_SECONDS"),
      emailVerificationTtlSeconds: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_EMAIL_VERIFICATION_TTL_SECONDS"
      ),
      emailVerificationResendCooldownSeconds: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS"
      ),
      passwordResetTtlSeconds: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_PASSWORD_RESET_TTL_SECONDS"
      ),
      maxRequestBytes: numberFromEnvironment(environment, "ANALYTICS_ADMIN_MAX_REQUEST_BYTES"),
      maxConcurrentRequests: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_MAX_CONCURRENT_REQUESTS"
      ),
      maxRequestsPerMinute: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_MAX_REQUESTS_PER_MINUTE"
      ),
      maxTrackedClients: numberFromEnvironment(environment, "ANALYTICS_ADMIN_MAX_TRACKED_CLIENTS"),
      maximumFailedLogins: numberFromEnvironment(
        environment,
        "ANALYTICS_ADMIN_MAXIMUM_FAILED_LOGINS"
      ),
      loginLockSeconds: numberFromEnvironment(environment, "ANALYTICS_ADMIN_LOGIN_LOCK_SECONDS")
    },
    smtp: {
      host: environment.ANALYTICS_ADMIN_SMTP_HOST,
      port: numberFromEnvironment(environment, "ANALYTICS_ADMIN_SMTP_PORT") ?? 587,
      secure: booleanFromEnvironment(environment, "ANALYTICS_ADMIN_SMTP_SECURE") ?? false,
      user: environment.ANALYTICS_ADMIN_SMTP_USER,
      password: environment.ANALYTICS_ADMIN_SMTP_PASSWORD,
      from: environment.ANALYTICS_ADMIN_SMTP_FROM,
      publicBaseUrl: environment.ANALYTICS_ADMIN_PUBLIC_BASE_URL
    },
    ...(booleanFromEnvironment(environment, "LIVE_RAW_DETAILS_ENABLED") === true
      ? {
          live: {
            proxyDatabaseUrl: environment.ANALYTICS_LIVE_PROXY_DATABASE_URL,
            approvalReference: environment.LIVE_RAW_DETAILS_APPROVAL_REFERENCE,
            ticketpayApiKey: environment.TICKETPAY_API_KEY,
            ticketpayApiBaseUrl: environment.TICKETPAY_API_BASE_URL,
            hmacSecret: environment.TICKETPAY_ANALYTICS_HMAC_SECRET,
            locatorKey: environment.ANALYTICS_LIVE_LOCATOR_KEY,
            locatorKeyVersion: numberFromEnvironment(
              environment,
              "ANALYTICS_LIVE_LOCATOR_KEY_VERSION"
            ),
            previousLocatorKey: environment.ANALYTICS_LIVE_PREVIOUS_LOCATOR_KEY,
            previousLocatorKeyVersion: numberFromEnvironment(
              environment,
              "ANALYTICS_LIVE_PREVIOUS_LOCATOR_KEY_VERSION"
            )
          }
        }
      : {})
  });

export const isAnalyticsAdminRuntimeConfig = (
  input: unknown
): input is AnalyticsAdminRuntimeConfig => {
  const parsed = runtimeConfigOutputSchema.safeParse(input);
  if (!parsed.success) return false;
  try {
    // Runtime secrets are intentionally non-enumerable. Zod's object clone
    // would otherwise strip the live secret fields before this second
    // validation pass, making a valid enabled deployment look invalid.
    const candidate = input as Record<string, unknown>;
    const host = parseAnalyticsAdminApiConfig(candidate.host);
    const { exposeVerificationTokenForTesting, ...hostInput } = host;
    if (exposeVerificationTokenForTesting) return false;
    const live = candidate.live;
    if (host.liveRawDetailsEnabled && live === undefined) return false;
    if (!host.liveRawDetailsEnabled && live !== undefined) return false;
    parseSmtpDeliveryConfig(candidate.smtp);
    parseAnalyticsAdminRuntimeConfigValue({
      databaseUrl: candidate.databaseUrl,
      tenantKey: candidate.tenantKey,
      host: hostInput,
      smtp: candidate.smtp,
      ...(live === undefined ? {} : { live })
    });
    return true;
  } catch {
    return false;
  }
};

/** Exposed for callers that need the same non-throwing runtime-check convention. */
export const isAnalyticsAdminRuntimeConfigInput = isWithSchema(runtimeConfigInputSchema);

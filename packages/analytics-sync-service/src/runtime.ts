import {
  createAnalyticsSourceLocatorCipher,
  createPostgresAnalyticsStore,
  type ConnectedPostgresAnalyticsStore
} from "@openbeatz/analytics-store";
import { parseWithSchema } from "@openbeatz/integration-core";
import { createTicketpayClient } from "@openbeatz/ticketpay-client";
import { createTicketpayAnalyticsMapper } from "@openbeatz/ticketpay-to-analytics";
import { z } from "zod";

import { syncTicketpayAnalyticsAccount, type AnalyticsAccountSyncResult } from "./account-sync.js";
import { createTicketpayAnalyticsAccountSource } from "./ticketpay-source.js";

const safeHttpsOriginSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "Expected a credential-free HTTPS origin");

const postgresConnectionStringSchema = z
  .string()
  .trim()
  .min(1)
  .max(4_096)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "postgres:" || url.protocol === "postgresql:";
    } catch {
      return false;
    }
  }, "Expected a PostgreSQL connection string");

export const analyticsSyncRuntimeConfigSchema = z
  .object({
    databaseUrl: postgresConnectionStringSchema,
    tenantKey: z.string().trim().min(1).max(128),
    holderId: z.string().trim().min(1).max(256),
    ticketpayApiKey: z.string().trim().min(1).max(4_096),
    ticketpayApiBaseUrl: safeHttpsOriginSchema.optional(),
    hmacSecret: z.string().min(16).max(4_096),
    /** Optional while live access is disabled; enable it before a live-enabled sync. */
    sourceLocatorKey: z.string().trim().min(43).max(256).optional(),
    sourceLocatorKeyVersion: z.number().int().positive().max(32_767).optional(),
    pageSize: z.number().int().min(1).max(500).default(100),
    maxPagesPerResource: z.number().int().min(1).max(10_000).default(1_000),
    capThreshold: z.number().int().min(1).max(1_000_000).default(10_000),
    mappingVersion: z.number().int().positive().default(1),
    leaseDurationMs: z.number().int().min(30_000).max(900_000).default(120_000),
    pollIntervalMs: z.number().int().min(1_000).max(3_600_000).default(300_000),
    ticketpayTimeoutMs: z.number().int().min(1_000).max(120_000).default(15_000),
    ticketpayRetryMaxAttempts: z.number().int().min(1).max(10).default(4),
    ticketpayRetryBaseDelayMs: z.number().int().min(0).max(60_000).default(250),
    ticketpayRetryMaxDelayMs: z.number().int().min(0).max(120_000).default(4_000)
  })
  .strict()
  .superRefine((value, context) => {
    if (value.ticketpayRetryMaxDelayMs < value.ticketpayRetryBaseDelayMs)
      context.addIssue({
        code: "custom",
        path: ["ticketpayRetryMaxDelayMs"],
        message: "TicketPAY retry maximum delay must not be lower than the base delay"
      });
    if ((value.sourceLocatorKey === undefined) !== (value.sourceLocatorKeyVersion === undefined))
      context.addIssue({
        code: "custom",
        path: ["sourceLocatorKey"],
        message: "Source locator key and key version must be configured together"
      });
  });

type AnalyticsSyncRuntimeConfigValue = z.output<typeof analyticsSyncRuntimeConfigSchema>;

/**
 * Runtime settings for the standalone TicketPAY-to-PostgreSQL importer.
 * Credential-bearing properties are intentionally non-enumerable so a
 * careless JSON log of this object still cannot expose deployment secrets.
 */
export interface AnalyticsSyncRuntimeConfig {
  readonly databaseUrl: string;
  readonly tenantKey: string;
  readonly holderId: string;
  readonly ticketpayApiKey: string;
  readonly ticketpayApiBaseUrl?: string | undefined;
  readonly hmacSecret: string;
  readonly sourceLocatorKey?: string | undefined;
  readonly sourceLocatorKeyVersion?: number | undefined;
  readonly pageSize: number;
  readonly maxPagesPerResource: number;
  readonly capThreshold: number;
  readonly mappingVersion: number;
  readonly leaseDurationMs: number;
  readonly pollIntervalMs: number;
  readonly ticketpayTimeoutMs: number;
  readonly ticketpayRetryMaxAttempts: number;
  readonly ticketpayRetryBaseDelayMs: number;
  readonly ticketpayRetryMaxDelayMs: number;
}

const toRuntimeConfig = (value: AnalyticsSyncRuntimeConfigValue): AnalyticsSyncRuntimeConfig => {
  const config = {
    tenantKey: value.tenantKey,
    holderId: value.holderId,
    ...(value.ticketpayApiBaseUrl === undefined
      ? {}
      : { ticketpayApiBaseUrl: value.ticketpayApiBaseUrl }),
    pageSize: value.pageSize,
    maxPagesPerResource: value.maxPagesPerResource,
    capThreshold: value.capThreshold,
    mappingVersion: value.mappingVersion,
    leaseDurationMs: value.leaseDurationMs,
    pollIntervalMs: value.pollIntervalMs,
    ticketpayTimeoutMs: value.ticketpayTimeoutMs,
    ticketpayRetryMaxAttempts: value.ticketpayRetryMaxAttempts,
    ticketpayRetryBaseDelayMs: value.ticketpayRetryBaseDelayMs,
    ticketpayRetryMaxDelayMs: value.ticketpayRetryMaxDelayMs,
    ...(value.sourceLocatorKeyVersion === undefined
      ? {}
      : { sourceLocatorKeyVersion: value.sourceLocatorKeyVersion })
  } as Omit<
    AnalyticsSyncRuntimeConfig,
    "databaseUrl" | "ticketpayApiKey" | "hmacSecret" | "sourceLocatorKey"
  >;
  Object.defineProperties(config, {
    databaseUrl: { value: value.databaseUrl, enumerable: false, writable: false },
    ticketpayApiKey: { value: value.ticketpayApiKey, enumerable: false, writable: false },
    hmacSecret: { value: value.hmacSecret, enumerable: false, writable: false },
    sourceLocatorKey: {
      value: value.sourceLocatorKey,
      enumerable: false,
      writable: false
    }
  });
  return Object.freeze(config) as AnalyticsSyncRuntimeConfig;
};

const optionalEnvironmentValue = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

/** Parses an object crossing into the runtime composition boundary. */
export const parseAnalyticsSyncRuntimeConfigValue = (input: unknown): AnalyticsSyncRuntimeConfig =>
  toRuntimeConfig(
    parseWithSchema(analyticsSyncRuntimeConfigSchema, input, "Analytics sync runtime configuration")
  );

/** Parses deployment-injected environment variables without ever logging them. */
export const parseAnalyticsSyncRuntimeConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): AnalyticsSyncRuntimeConfig =>
  parseAnalyticsSyncRuntimeConfigValue({
    databaseUrl: environment.ANALYTICS_DATABASE_URL,
    tenantKey: environment.ANALYTICS_TENANT_KEY,
    holderId: environment.ANALYTICS_SYNC_HOLDER_ID,
    ticketpayApiKey: environment.TICKETPAY_API_KEY,
    ticketpayApiBaseUrl: optionalEnvironmentValue(environment.TICKETPAY_API_BASE_URL),
    hmacSecret: environment.TICKETPAY_ANALYTICS_HMAC_SECRET,
    sourceLocatorKey: optionalEnvironmentValue(environment.ANALYTICS_SOURCE_LOCATOR_KEY),
    sourceLocatorKeyVersion:
      environment.ANALYTICS_SOURCE_LOCATOR_KEY_VERSION === undefined
        ? undefined
        : Number(environment.ANALYTICS_SOURCE_LOCATOR_KEY_VERSION),
    pageSize: Number(environment.ANALYTICS_SYNC_PAGE_SIZE ?? "100"),
    maxPagesPerResource: Number(environment.ANALYTICS_SYNC_MAX_PAGES_PER_RESOURCE ?? "1000"),
    capThreshold: Number(environment.ANALYTICS_SYNC_CAP_THRESHOLD ?? "10000"),
    mappingVersion: Number(environment.ANALYTICS_SYNC_MAPPING_VERSION ?? "1"),
    leaseDurationMs: Number(environment.ANALYTICS_SYNC_LEASE_DURATION_MS ?? "120000"),
    pollIntervalMs: Number(environment.ANALYTICS_SYNC_POLL_INTERVAL_MS ?? "300000"),
    ticketpayTimeoutMs: Number(environment.TICKETPAY_TIMEOUT_MS ?? "15000"),
    ticketpayRetryMaxAttempts: Number(environment.TICKETPAY_RETRY_MAX_ATTEMPTS ?? "4"),
    ticketpayRetryBaseDelayMs: Number(environment.TICKETPAY_RETRY_BASE_DELAY_MS ?? "250"),
    ticketpayRetryMaxDelayMs: Number(environment.TICKETPAY_RETRY_MAX_DELAY_MS ?? "4000")
  });

export const isAnalyticsSyncRuntimeConfig = (input: unknown): input is AnalyticsSyncRuntimeConfig =>
  analyticsSyncRuntimeConfigSchema.safeParse(input).success;

export const analyticsSyncCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("doctor") }).strict(),
  z.object({ kind: z.literal("sync") }).strict(),
  z.object({ kind: z.literal("daemon") }).strict()
]);
export type AnalyticsSyncCommand = z.output<typeof analyticsSyncCommandSchema>;

export const parseAnalyticsSyncCommand = (args: readonly string[]): AnalyticsSyncCommand => {
  if (args.length === 0 || (args.length === 1 && args[0] === "doctor"))
    return analyticsSyncCommandSchema.parse({ kind: "doctor" });
  if (args.length === 2 && args[0] === "sync" && args[1] === "--once")
    return analyticsSyncCommandSchema.parse({ kind: "sync" });
  if (args.length === 1 && args[0] === "daemon")
    return analyticsSyncCommandSchema.parse({ kind: "daemon" });
  throw new TypeError("Use doctor, sync --once, or daemon");
};

export const isAnalyticsSyncCommand = (input: unknown): input is AnalyticsSyncCommand =>
  analyticsSyncCommandSchema.safeParse(input).success;

export interface AnalyticsSyncDoctorResult {
  readonly database: "migrated";
  readonly provider: "configured";
}

export interface AnalyticsSyncRuntime {
  readonly config: AnalyticsSyncRuntimeConfig;
  doctor(): Promise<AnalyticsSyncDoctorResult>;
  syncOnce(): Promise<AnalyticsAccountSyncResult>;
  close(): Promise<void>;
}

export class AnalyticsSyncDoctorError extends Error {
  public constructor() {
    super("TicketPAY analytics migrations are unavailable");
    this.name = "AnalyticsSyncDoctorError";
  }
}

const hasRequiredSchema = (row: unknown): boolean => {
  if (typeof row !== "object" || row === null) return false;
  const value = row as Record<string, unknown>;
  return (
    value.sync_cycle === "analytics.tp_sync_cycle" &&
    value.ingest_projection === "analytics.tp_ingest_projection"
  );
};

const doctor = async (
  store: ConnectedPostgresAnalyticsStore
): Promise<AnalyticsSyncDoctorResult> => {
  const result = await store.pgPool.query(
    "SELECT to_regclass('analytics.tp_sync_cycle')::text AS sync_cycle, to_regclass('analytics.tp_ingest_projection')::text AS ingest_projection"
  );
  if (!hasRequiredSchema(result.rows[0])) throw new AnalyticsSyncDoctorError();
  return { database: "migrated", provider: "configured" };
};

/**
 * Composes the concrete PostgreSQL store with the TicketPAY source client.
 * This is the only runtime composition point; the source client remains
 * read-only and no Odoo or GET dependencies are reached from here.
 */
export const createAnalyticsSyncRuntime = (
  config: AnalyticsSyncRuntimeConfig
): AnalyticsSyncRuntime => {
  const parsed = parseAnalyticsSyncRuntimeConfigValue(config);
  const store = createPostgresAnalyticsStore({
    connectionString: parsed.databaseUrl,
    leaseDurationMs: parsed.leaseDurationMs
  });
  const client = createTicketpayClient({
    apiKey: parsed.ticketpayApiKey,
    ...(parsed.ticketpayApiBaseUrl === undefined ? {} : { baseUrl: parsed.ticketpayApiBaseUrl }),
    timeoutMs: parsed.ticketpayTimeoutMs,
    retry: {
      maxAttempts: parsed.ticketpayRetryMaxAttempts,
      baseDelayMs: parsed.ticketpayRetryBaseDelayMs,
      maxDelayMs: parsed.ticketpayRetryMaxDelayMs
    }
  });
  const source = createTicketpayAnalyticsAccountSource(client);
  const sourceLocatorCipher =
    parsed.sourceLocatorKey === undefined || parsed.sourceLocatorKeyVersion === undefined
      ? undefined
      : createAnalyticsSourceLocatorCipher({
          activeKey: {
            key: parsed.sourceLocatorKey,
            keyVersion: parsed.sourceLocatorKeyVersion
          }
        });
  return {
    config: parsed,
    doctor: () => doctor(store),
    syncOnce: () => {
      // Construct the mapper at the execution boundary rather than process
      // startup, so `observedAt` means this sync cycle actually saw the row.
      const mapper = createTicketpayAnalyticsMapper({
        tenantKey: parsed.tenantKey,
        hmacSecret: parsed.hmacSecret,
        mappingVersion: `ticketpay-analytics-v${parsed.mappingVersion}`,
        observedAt: new Date().toISOString()
      });
      return syncTicketpayAnalyticsAccount({
        tenantKey: parsed.tenantKey,
        holderId: parsed.holderId,
        pageSize: parsed.pageSize,
        maxPagesPerResource: parsed.maxPagesPerResource,
        capThreshold: parsed.capThreshold,
        mappingVersion: parsed.mappingVersion,
        mapper,
        writer: store,
        cursorReader: store,
        ...(sourceLocatorCipher === undefined ? {} : { sourceLocatorCipher }),
        source
      });
    },
    close: () => store.close()
  };
};

export type AnalyticsSyncLogRecord = Readonly<Record<string, string | number | boolean>>;

export interface AnalyticsSyncCliOptions {
  readonly args?: readonly string[] | undefined;
  readonly environment?: Readonly<Record<string, string | undefined>> | undefined;
  readonly createRuntime?:
    ((config: AnalyticsSyncRuntimeConfig) => AnalyticsSyncRuntime) | undefined;
  readonly write?: ((record: AnalyticsSyncLogRecord) => void) | undefined;
  readonly writeError?: ((record: AnalyticsSyncLogRecord) => void) | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly delay?: ((milliseconds: number, signal: AbortSignal) => Promise<void>) | undefined;
}

const defaultDelay = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

const safeErrorKind = (error: unknown): string => {
  if (!(error instanceof Error)) return "unknown";
  const kind = error.constructor.name;
  return /^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(kind) ? kind : "runtime_error";
};

const successRecord = (result: AnalyticsAccountSyncResult): AnalyticsSyncLogRecord => ({
  event: "analytics_sync.run_succeeded",
  status: result.status,
  cycleId: result.cycleId,
  eventCount: result.eventCount,
  pageCount: result.pageCount,
  projectionCount: result.projectionCount
});

/** Runs exactly one requested command and never emits credentials or provider payloads. */
export const runAnalyticsSyncCli = async (options: AnalyticsSyncCliOptions = {}): Promise<void> => {
  const command = parseAnalyticsSyncCommand(options.args ?? process.argv.slice(2));
  const config = parseAnalyticsSyncRuntimeConfig(options.environment ?? process.env);
  const runtime = (options.createRuntime ?? createAnalyticsSyncRuntime)(config);
  const write = options.write ?? ((record) => process.stdout.write(`${JSON.stringify(record)}\n`));
  const writeError =
    options.writeError ?? ((record) => process.stderr.write(`${JSON.stringify(record)}\n`));
  const controller = new AbortController();
  const signal = options.signal ?? controller.signal;
  const delay = options.delay ?? defaultDelay;

  try {
    if (command.kind === "doctor") {
      const result = await runtime.doctor();
      write({ event: "analytics_sync.doctor_succeeded", ...result });
      return;
    }
    if (command.kind === "sync") {
      write(successRecord(await runtime.syncOnce()));
      return;
    }

    write({ event: "analytics_sync.daemon_started" });
    await runtime.doctor();
    write({
      event: "analytics_sync.doctor_succeeded",
      database: "migrated",
      provider: "configured"
    });
    while (!signal.aborted) {
      try {
        write(successRecord(await runtime.syncOnce()));
      } catch (error) {
        if (!signal.aborted)
          writeError({ event: "analytics_sync.run_failed", errorKind: safeErrorKind(error) });
      }
      if (!signal.aborted) await delay(config.pollIntervalMs, signal);
    }
    write({ event: "analytics_sync.daemon_stopped" });
  } finally {
    await runtime.close();
  }
};

/** Logs a sanitized top-level CLI failure without forwarding a provider error message. */
export const writeAnalyticsSyncCliError = (error: unknown): void => {
  process.stderr.write(
    `${JSON.stringify({ event: "analytics_sync.command_failed", errorKind: safeErrorKind(error) })}\n`
  );
};

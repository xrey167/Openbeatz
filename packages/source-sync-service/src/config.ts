import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const httpsOrigin = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  });
const eventIdSchema = z.union([z.string().trim().min(1).max(500), z.number().int().positive()]);
const configSchema = z
  .object({
    odooUrl: httpsOrigin,
    odooDatabase: z.string().trim().min(1).optional(),
    odooLogin: z.string().trim().min(1).optional(),
    odooApiKey: z.string().trim().min(1),
    getBearerToken: z.string().trim().min(1).optional(),
    getProjectCatalogMode: z.literal("all").optional(),
    ticketpayApiKey: z.string().trim().min(1).optional(),
    ticketpayEventIds: z.array(eventIdSchema).max(1_000).default([]),
    pageSize: z.number().int().min(1).max(500).default(100),
    maxPagesPerRun: z.number().int().min(1).max(1_000).default(10),
    leaseSeconds: z.number().int().min(30).max(900).default(120),
    pollIntervalMs: z.number().int().min(1_000).max(3_600_000).default(300_000)
  })
  .strict();

export interface SourceSyncConfig {
  readonly odooUrl: string;
  readonly odooDatabase?: string;
  readonly odooLogin?: string;
  readonly odooApiKey: string;
  readonly getBearerToken?: string;
  readonly getProjectCatalogMode?: "all";
  readonly ticketpayApiKey?: string;
  readonly ticketpayEventIds: readonly (string | number)[];
  readonly pageSize: number;
  readonly maxPagesPerRun: number;
  readonly leaseSeconds: number;
  readonly pollIntervalMs: number;
}

const validateConfig = (input: unknown): SourceSyncConfig => {
  const parsed = parseWithSchema(configSchema, input, "Source sync configuration");
  if (parsed.getBearerToken !== undefined && parsed.getProjectCatalogMode !== "all")
    throw new ValidationError(
      "GET sync reads the full project catalog; set OPENBEATZ_GET_PROJECT_CATALOG_MODE=all to enable it"
    );
  if (parsed.ticketpayApiKey === undefined && parsed.ticketpayEventIds.length > 0)
    throw new ValidationError("TicketPAY event IDs require TICKETPAY_API_KEY");
  if (parsed.ticketpayApiKey !== undefined && parsed.ticketpayEventIds.length === 0)
    throw new ValidationError("TicketPAY sync requires an explicit non-empty event allowlist");
  if (parsed.getBearerToken === undefined && parsed.ticketpayApiKey === undefined)
    throw new ValidationError("Configure at least one source for source sync");
  if (new Set(parsed.ticketpayEventIds.map(String)).size !== parsed.ticketpayEventIds.length)
    throw new ValidationError("TicketPAY event IDs must be unique");
  return {
    odooUrl: parsed.odooUrl,
    ...(parsed.odooDatabase === undefined ? {} : { odooDatabase: parsed.odooDatabase }),
    ...(parsed.odooLogin === undefined ? {} : { odooLogin: parsed.odooLogin }),
    odooApiKey: parsed.odooApiKey,
    ...(parsed.getBearerToken === undefined ? {} : { getBearerToken: parsed.getBearerToken }),
    ...(parsed.getProjectCatalogMode === undefined
      ? {}
      : { getProjectCatalogMode: parsed.getProjectCatalogMode }),
    ...(parsed.ticketpayApiKey === undefined ? {} : { ticketpayApiKey: parsed.ticketpayApiKey }),
    ticketpayEventIds: parsed.ticketpayEventIds,
    pageSize: parsed.pageSize,
    maxPagesPerRun: parsed.maxPagesPerRun,
    leaseSeconds: parsed.leaseSeconds,
    pollIntervalMs: parsed.pollIntervalMs
  };
};

const parseJson = (value: string | undefined, label: string): unknown => {
  if (value === undefined || value.trim() === "") return [];
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new ValidationError(`${label} must be valid JSON`, error);
  }
};

export const parseSourceSyncConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): SourceSyncConfig => {
  return validateConfig({
    odooUrl: environment.OPENBEATZ_ODOO_URL,
    odooDatabase: environment.OPENBEATZ_ODOO_DATABASE,
    odooLogin: environment.OPENBEATZ_ODOO_LOGIN,
    odooApiKey: environment.OPENBEATZ_ODOO_BOT_API_KEY,
    getBearerToken: environment.OPENBEATZ_GET_BEARER_TOKEN,
    getProjectCatalogMode: environment.OPENBEATZ_GET_PROJECT_CATALOG_MODE,
    ticketpayApiKey: environment.TICKETPAY_API_KEY,
    ticketpayEventIds: parseJson(environment.TICKETPAY_EVENT_IDS_JSON, "TicketPAY event allowlist"),
    pageSize: Number(environment.OPENBEATZ_SOURCE_SYNC_PAGE_SIZE ?? "100"),
    maxPagesPerRun: Number(environment.OPENBEATZ_SOURCE_SYNC_MAX_PAGES ?? "10"),
    leaseSeconds: Number(environment.OPENBEATZ_SOURCE_SYNC_LEASE_SECONDS ?? "120"),
    pollIntervalMs: Number(environment.OPENBEATZ_SOURCE_SYNC_POLL_INTERVAL_MS ?? "300000")
  });
};

export const parseSourceSyncConfigValue = (input: unknown): SourceSyncConfig =>
  validateConfig(input);

export const isSourceSyncConfig = (input: unknown): input is SourceSyncConfig => {
  try {
    parseSourceSyncConfigValue(input);
    return true;
  } catch {
    return false;
  }
};

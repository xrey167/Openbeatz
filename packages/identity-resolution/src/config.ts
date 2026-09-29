import { ValidationError } from "@openbeatz/integration-core";
import { z } from "zod";

export interface IdentityConfig {
  readonly tenantKey: string;
  /** Source-record HMAC secret, identical to the source-store loader's. */
  readonly storeHmacSecret: string;
  /** Separate secret of the identity keys (§1.4). */
  readonly identityHmacSecret: string;
  readonly databaseUrl: string;
  readonly ticketpay: {
    readonly apiKey: string;
    readonly eventIds: readonly (string | number)[];
    readonly from?: string;
  };
  readonly get?: {
    readonly bearerToken: string;
    readonly projectIds: readonly string[];
  };
  readonly personalizedStatuses: ReadonlySet<string>;
  readonly festivalDomains: readonly string[];
  readonly disposableDomains: readonly string[];
  readonly hotlines: readonly string[];
  readonly r6Auto: boolean;
  /** G5: product ids of admission tickets (if set, only these count). */
  readonly admissionProductIds: ReadonlySet<string>;
  /** G5: product ids that are never admission tickets (camping, parking, …). */
  readonly nonAdmissionProductIds: ReadonlySet<string>;
}

/** `personalize_status` values to confirm in the dry run (§7.2 Q1). */
/**
 * TicketPAY `personalize_status` values of OB26: closed (49 296), not_necessary (2 344),
 * auto_closed (1 546), open (702). Only closed and auto_closed carry holder data; open and
 * not_necessary tickets still hold the buyer's data.
 */
export const DEFAULT_PERSONALIZED_STATUSES = ["closed", "auto_closed"] as const;

const idList = z.array(z.union([z.string().trim().min(1), z.number().int().positive()])).min(1);
const stringList = z.array(z.string().trim().min(1));

const jsonValue = (name: string, raw: string | undefined): unknown => {
  if (raw === undefined || raw.trim() === "") return undefined;
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(`${name} must be JSON`, error);
  }
};

/**
 * Environment:
 * OPENBEATZ_STORE_DATABASE_URL, OPENBEATZ_STORE_TENANT_KEY, OPENBEATZ_STORE_HMAC_SECRET (≥ 32),
 * OPENBEATZ_IDENTITY_HMAC_SECRET (≥ 32, different from the store secret),
 * TICKETPAY_API_KEY, TICKETPAY_EVENT_IDS_JSON, TICKETPAY_EXPORT_FROM (optional),
 * OPENBEATZ_GET_BEARER_TOKEN and OPENBEATZ_GET_PROJECT_IDS_JSON (both or neither),
 * optional OPENBEATZ_IDENTITY_PERSONALIZED_STATUSES_JSON, OPENBEATZ_IDENTITY_FESTIVAL_DOMAINS_JSON,
 * OPENBEATZ_IDENTITY_DISPOSABLE_DOMAINS_JSON, OPENBEATZ_IDENTITY_HOTLINES_JSON,
 * OPENBEATZ_IDENTITY_R6_AUTO (`true` only after the precision audit),
 * OPENBEATZ_IDENTITY_ADMISSION_PRODUCT_IDS_JSON and
 * OPENBEATZ_IDENTITY_NON_ADMISSION_PRODUCT_IDS_JSON (G5 product classification).
 */
export const parseIdentityConfig = (
  environment: Readonly<Record<string, string | undefined>>
): IdentityConfig => {
  const value = (name: string): string | undefined => {
    const raw = environment[name]?.trim();
    return raw === undefined || raw === "" ? undefined : raw;
  };
  const missing: string[] = [];
  const tenantKey = value("OPENBEATZ_STORE_TENANT_KEY") ?? "openbeatz";
  const storeHmacSecret = value("OPENBEATZ_STORE_HMAC_SECRET");
  const identityHmacSecret = value("OPENBEATZ_IDENTITY_HMAC_SECRET");
  const databaseUrl = value("OPENBEATZ_STORE_DATABASE_URL");
  if (storeHmacSecret === undefined || storeHmacSecret.length < 32)
    missing.push("OPENBEATZ_STORE_HMAC_SECRET (≥ 32 Zeichen)");
  if (identityHmacSecret === undefined || identityHmacSecret.length < 32)
    missing.push("OPENBEATZ_IDENTITY_HMAC_SECRET (≥ 32 Zeichen)");
  if (databaseUrl === undefined) missing.push("OPENBEATZ_STORE_DATABASE_URL");
  const apiKey = value("TICKETPAY_API_KEY");
  const events = idList.safeParse(
    jsonValue("TICKETPAY_EVENT_IDS_JSON", value("TICKETPAY_EVENT_IDS_JSON"))
  );
  if (apiKey === undefined) missing.push("TICKETPAY_API_KEY");
  if (!events.success) missing.push("TICKETPAY_EVENT_IDS_JSON");
  const bearerToken = value("OPENBEATZ_GET_BEARER_TOKEN");
  const rawProjects = jsonValue(
    "OPENBEATZ_GET_PROJECT_IDS_JSON",
    value("OPENBEATZ_GET_PROJECT_IDS_JSON")
  );
  const projects = z.array(z.string().uuid()).min(1).safeParse(rawProjects);
  if ((bearerToken === undefined) !== (rawProjects === undefined))
    missing.push("OPENBEATZ_GET_BEARER_TOKEN und OPENBEATZ_GET_PROJECT_IDS_JSON (beide)");
  else if (rawProjects !== undefined && !projects.success)
    missing.push("OPENBEATZ_GET_PROJECT_IDS_JSON");
  const list = (name: string, fallback: readonly string[] = []): readonly string[] => {
    const raw = jsonValue(name, value(name));
    if (raw === undefined) return fallback;
    const parsed = stringList.safeParse(raw);
    if (!parsed.success) {
      missing.push(name);
      return fallback;
    }
    return parsed.data.map((entry) => entry.toLowerCase());
  };
  const personalizedStatuses = new Set(
    list("OPENBEATZ_IDENTITY_PERSONALIZED_STATUSES_JSON", DEFAULT_PERSONALIZED_STATUSES)
  );
  const festivalDomains = list("OPENBEATZ_IDENTITY_FESTIVAL_DOMAINS_JSON");
  const disposableDomains = list("OPENBEATZ_IDENTITY_DISPOSABLE_DOMAINS_JSON");
  const hotlines = list("OPENBEATZ_IDENTITY_HOTLINES_JSON");
  const productIds = (name: string): ReadonlySet<string> => {
    const raw = jsonValue(name, value(name));
    if (raw === undefined) return new Set();
    const parsed = idList.safeParse(raw);
    if (!parsed.success) {
      missing.push(name);
      return new Set();
    }
    return new Set(parsed.data.map(String));
  };
  const admissionProductIds = productIds("OPENBEATZ_IDENTITY_ADMISSION_PRODUCT_IDS_JSON");
  const nonAdmissionProductIds = productIds("OPENBEATZ_IDENTITY_NON_ADMISSION_PRODUCT_IDS_JSON");
  if (missing.length > 0) throw new ValidationError(`Missing configuration: ${missing.join(", ")}`);
  if (storeHmacSecret === identityHmacSecret)
    throw new ValidationError(
      "OPENBEATZ_IDENTITY_HMAC_SECRET must differ from OPENBEATZ_STORE_HMAC_SECRET"
    );
  const from = value("TICKETPAY_EXPORT_FROM");
  return {
    tenantKey,
    storeHmacSecret: storeHmacSecret as string,
    identityHmacSecret: identityHmacSecret as string,
    databaseUrl: databaseUrl as string,
    ticketpay: {
      apiKey: apiKey as string,
      eventIds: events.success ? events.data : [],
      ...(from === undefined ? {} : { from })
    },
    ...(bearerToken !== undefined && projects.success
      ? { get: { bearerToken, projectIds: projects.data } }
      : {}),
    personalizedStatuses,
    festivalDomains,
    disposableDomains,
    hotlines: hotlines.map((entry) => entry.toUpperCase()),
    r6Auto: value("OPENBEATZ_IDENTITY_R6_AUTO") === "true",
    admissionProductIds,
    nonAdmissionProductIds
  };
};

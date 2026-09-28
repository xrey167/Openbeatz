import { ValidationError } from "@openbeatz/integration-core";
import { z } from "zod";

export interface LoaderConfig {
  readonly tenantKey: string;
  readonly hmacSecret: string;
  readonly ticketpay?: {
    readonly apiKey: string;
    readonly databaseUrl: string;
    readonly eventIds: readonly (string | number)[];
    readonly from?: string;
  };
  readonly get?: {
    readonly bearerToken: string;
    readonly databaseUrl: string;
    readonly projectIds: readonly string[];
  };
}

const idList = z.array(z.union([z.string().trim().min(1), z.number().int().positive()])).min(1);

const jsonList = (name: string, raw: string | undefined): unknown => {
  if (raw === undefined || raw.trim() === "") return undefined;
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(`${name} must be a JSON array`, error);
  }
};

/**
 * Environment:
 * OPENBEATZ_STORE_TENANT_KEY, OPENBEATZ_STORE_HMAC_SECRET (≥ 32 chars),
 * TICKETPAY_API_KEY, TICKETPAY_STORE_DATABASE_URL, TICKETPAY_EVENT_IDS_JSON, optional TICKETPAY_EXPORT_FROM,
 * OPENBEATZ_GET_BEARER_TOKEN, GET_STORE_DATABASE_URL, OPENBEATZ_GET_PROJECT_IDS_JSON.
 * A store is loaded when all of its variables are set.
 */
export const parseLoaderConfig = (
  environment: Readonly<Record<string, string | undefined>>,
  only?: "ticketpay" | "get"
): LoaderConfig => {
  const value = (name: string): string | undefined => {
    const raw = environment[name]?.trim();
    return raw === undefined || raw === "" ? undefined : raw;
  };
  const missing: string[] = [];
  const tenantKey = value("OPENBEATZ_STORE_TENANT_KEY") ?? "openbeatz";
  const hmacSecret = value("OPENBEATZ_STORE_HMAC_SECRET");
  if (hmacSecret === undefined || hmacSecret.length < 32)
    missing.push("OPENBEATZ_STORE_HMAC_SECRET (≥ 32 Zeichen)");

  let ticketpay: LoaderConfig["ticketpay"];
  if (only !== "get") {
    const apiKey = value("TICKETPAY_API_KEY");
    const databaseUrl = value("TICKETPAY_STORE_DATABASE_URL");
    const events = idList.safeParse(
      jsonList("TICKETPAY_EVENT_IDS_JSON", value("TICKETPAY_EVENT_IDS_JSON"))
    );
    if (apiKey === undefined) missing.push("TICKETPAY_API_KEY");
    if (databaseUrl === undefined) missing.push("TICKETPAY_STORE_DATABASE_URL");
    if (!events.success) missing.push("TICKETPAY_EVENT_IDS_JSON");
    if (apiKey !== undefined && databaseUrl !== undefined && events.success) {
      const from = value("TICKETPAY_EXPORT_FROM");
      ticketpay = {
        apiKey,
        databaseUrl,
        eventIds: events.data,
        ...(from === undefined ? {} : { from })
      };
    }
  }
  let get: LoaderConfig["get"];
  if (only !== "ticketpay") {
    const bearerToken = value("OPENBEATZ_GET_BEARER_TOKEN");
    const databaseUrl = value("GET_STORE_DATABASE_URL");
    const projects = z
      .array(z.string().uuid())
      .min(1)
      .safeParse(
        jsonList("OPENBEATZ_GET_PROJECT_IDS_JSON", value("OPENBEATZ_GET_PROJECT_IDS_JSON"))
      );
    if (bearerToken === undefined) missing.push("OPENBEATZ_GET_BEARER_TOKEN");
    if (databaseUrl === undefined) missing.push("GET_STORE_DATABASE_URL");
    if (!projects.success) missing.push("OPENBEATZ_GET_PROJECT_IDS_JSON");
    if (bearerToken !== undefined && databaseUrl !== undefined && projects.success) {
      get = { bearerToken, databaseUrl, projectIds: projects.data };
    }
  }
  if (missing.length > 0) throw new ValidationError(`Missing configuration: ${missing.join(", ")}`);
  return {
    tenantKey,
    hmacSecret: hmacSecret as string,
    ...(ticketpay === undefined ? {} : { ticketpay }),
    ...(get === undefined ? {} : { get })
  };
};

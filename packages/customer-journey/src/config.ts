import { ValidationError } from "@openbeatz/integration-core";
import { z } from "zod";

export interface CustomerJourneyConfig {
  readonly ticketpayApiKey: string;
  readonly ticketpayEventIds: readonly (string | number)[];
  readonly getBearerToken: string;
  readonly getProjectId: string;
  readonly pageSize: number;
  readonly getTransactionSource: "chip-session" | "project";
}

export type CustomerJourneyEnvironment = Readonly<Record<string, string | undefined>>;

const eventIdSchema = z.union([z.string().trim().min(1).max(500), z.number().int().positive()]);

/** The environment variables the journey reads; shared with the source sync service. */
export const CUSTOMER_JOURNEY_ENVIRONMENT = {
  ticketpayApiKey: "TICKETPAY_API_KEY",
  ticketpayEventIds: "TICKETPAY_EVENT_IDS_JSON",
  getBearerToken: "OPENBEATZ_GET_BEARER_TOKEN",
  getProjectId: "OPENBEATZ_GET_PROJECT_ID",
  pageSize: "OPENBEATZ_JOURNEY_PAGE_SIZE",
  getTransactionSource: "OPENBEATZ_JOURNEY_GET_TRANSACTIONS"
} as const;

const value = (environment: CustomerJourneyEnvironment, name: string): string | undefined => {
  const raw = environment[name]?.trim();
  return raw === undefined || raw.length === 0 ? undefined : raw;
};

const parseEventIds = (raw: string | undefined): (string | number)[] => {
  if (raw === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(
      `${CUSTOMER_JOURNEY_ENVIRONMENT.ticketpayEventIds} must be a JSON array`,
      error
    );
  }
  const result = z.array(eventIdSchema).min(1).max(1_000).safeParse(parsed);
  if (!result.success) {
    throw new ValidationError(
      `${CUSTOMER_JOURNEY_ENVIRONMENT.ticketpayEventIds} must be a non-empty JSON array of event ids`,
      result.error
    );
  }
  return result.data;
};

/** Reads only the credentials and scope the API keys need; every problem is reported at once. */
export const parseCustomerJourneyConfig = (
  environment: CustomerJourneyEnvironment = process.env,
  requirement: "report" | "credentials" = "report"
): CustomerJourneyConfig => {
  const names = CUSTOMER_JOURNEY_ENVIRONMENT;
  const ticketpayApiKey = value(environment, names.ticketpayApiKey);
  const getBearerToken = value(environment, names.getBearerToken);
  const getProjectId = value(environment, names.getProjectId);
  const eventIds = parseEventIds(value(environment, names.ticketpayEventIds));
  const pageSize = Number(value(environment, names.pageSize) ?? "100");
  const getTransactionSource = value(environment, names.getTransactionSource) ?? "chip-session";

  const missing: string[] = [];
  if (ticketpayApiKey === undefined) missing.push(names.ticketpayApiKey);
  if (getBearerToken === undefined) missing.push(names.getBearerToken);
  if (requirement === "report") {
    if (eventIds.length === 0) missing.push(`${names.ticketpayEventIds} (z. B. ["118605"])`);
    if (getProjectId === undefined) missing.push(names.getProjectId);
  }
  if (missing.length > 0) {
    throw new ValidationError(`Missing configuration: ${missing.join(", ")}`);
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) {
    throw new ValidationError(`${names.pageSize} must be an integer between 1 and 500`);
  }
  if (getTransactionSource !== "chip-session" && getTransactionSource !== "project") {
    throw new ValidationError(`${names.getTransactionSource} must be chip-session or project`);
  }
  return {
    ticketpayApiKey: ticketpayApiKey as string,
    ticketpayEventIds: eventIds,
    getBearerToken: getBearerToken as string,
    getProjectId: getProjectId ?? "",
    pageSize,
    getTransactionSource
  };
};

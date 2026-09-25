import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { OdooMcpError } from "@openbeatz/odoo-mcp";
import { z } from "zod";
import { type OdooSaasPolicy, parseOdooSaasPolicy } from "./contracts.js";

const httpsUrl = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:", {
    message: "Odoo URL must use HTTPS"
  });

const nativeMcpLivePreflightConfigSchema = z
  .object({
    odooUrl: httpsUrl,
    odooDatabase: z.string().trim().min(1).optional(),
    odooMcpToken: z.string().trim().min(1),
    policy: z.unknown()
  })
  .strict();

export interface OdooSaasNativeMcpLivePreflightConfig {
  readonly odooUrl: string;
  readonly odooDatabase?: string | undefined;
  /** MCP-only transport credential; it is intentionally never included in a report. */
  readonly odooMcpToken: string;
  readonly policy: OdooSaasPolicy;
}

const parseJson = (value: string | undefined, label: string): unknown => {
  try {
    return JSON.parse(value ?? "");
  } catch (error) {
    throw new ValidationError(`${label} must be valid JSON`, error);
  }
};

/**
 * Parses only the minimum configuration needed for the policy-bound native MCP readiness check.
 * It needs neither provider OAuth, corporate OIDC, a webhook secret, nor a persistent store.
 */
export const parseOdooSaasNativeMcpLivePreflightConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): OdooSaasNativeMcpLivePreflightConfig => {
  const raw = parseWithSchema(
    nativeMcpLivePreflightConfigSchema,
    {
      odooUrl: environment.OPENBEATZ_ODOO_URL,
      odooDatabase: environment.OPENBEATZ_ODOO_DATABASE,
      odooMcpToken:
        environment.OPENBEATZ_ODOO_MCP_TOKEN ?? environment.OpenBeatz_AI_Bot_API_KEY_MCP,
      policy: parseJson(environment.OPENBEATZ_AI_ODOO_POLICY_JSON, "Odoo SaaS policy")
    },
    "Odoo SaaS native MCP live preflight configuration"
  );
  return { ...raw, policy: parseOdooSaasPolicy(raw.policy) };
};

export interface OdooSaasNativeMcpLivePreflightTransport {
  preflightRead(): Promise<void>;
}

export const odooSaasNativeMcpLivePreflightReportSchema = z
  .object({
    status: z.literal("ready"),
    transport: z.literal("native-mcp"),
    odoo: z.object({ origin: z.string().url(), databaseConfigured: z.boolean() }).strict(),
    checks: z
      .object({
        requiredToolsAvailable: z.literal(true),
        emptyRequestRead: z.literal(true),
        emptyCampaignRead: z.literal(true)
      })
      .strict()
  })
  .strict();

export type OdooSaasNativeMcpLivePreflightReport = z.infer<
  typeof odooSaasNativeMcpLivePreflightReportSchema
>;

export type OdooSaasNativeMcpLivePreflightFailureCode =
  | "odoo_mcp_endpoint_not_found"
  | "odoo_mcp_unauthorized"
  | "odoo_mcp_timeout"
  | "odoo_mcp_network_unavailable"
  | "odoo_mcp_protocol_error"
  | "odoo_mcp_request_failed"
  | "configuration_or_policy_invalid"
  | "unknown";

/** A redacted failure classification suitable for a deployment log or presentation check. */
export const classifyOdooSaasNativeMcpLivePreflightFailure = (
  error: unknown
): OdooSaasNativeMcpLivePreflightFailureCode => {
  if (error instanceof OdooMcpError) {
    if (error.status === 404) return "odoo_mcp_endpoint_not_found";
    if (error.status === 401 || error.status === 403) return "odoo_mcp_unauthorized";
    if (error.kind === "timeout") return "odoo_mcp_timeout";
    if (error.kind === "network") return "odoo_mcp_network_unavailable";
    if (error.kind === "protocol") return "odoo_mcp_protocol_error";
    return "odoo_mcp_request_failed";
  }
  if (error instanceof ValidationError) return "configuration_or_policy_invalid";
  return "unknown";
};

/**
 * Probes only the fixed-purpose native MCP contract. It initializes the client, requires search
 * and proposal-write tools, then reads the impossible `id = 0` request and campaign; it never
 * writes to Odoo.
 */
export const runOdooSaasNativeMcpLivePreflight = async (input: {
  readonly transport: OdooSaasNativeMcpLivePreflightTransport;
  readonly odooUrl: string;
  readonly databaseConfigured: boolean;
}): Promise<OdooSaasNativeMcpLivePreflightReport> => {
  await input.transport.preflightRead();
  return odooSaasNativeMcpLivePreflightReportSchema.parse({
    status: "ready",
    transport: "native-mcp",
    odoo: { origin: new URL(input.odooUrl).origin, databaseConfigured: input.databaseConfigured },
    checks: { requiredToolsAvailable: true, emptyRequestRead: true, emptyCampaignRead: true }
  });
};

import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";
import { OdooMcpError, createOdooMcpClient } from "./client/odoo-mcp-client.js";
import {
  type McpClientInfo,
  type McpInitializeResult,
  type McpToolDefinition
} from "./models/index.js";

const httpsUrl = z
  .string()
  .url()
  .refine(
    (value) => {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password;
    },
    {
      message: "Odoo MCP URL must use HTTPS and must not contain credentials"
    }
  );

const liveProbeConfigSchema = z
  .object({
    odooUrl: httpsUrl,
    odooDatabase: z.string().trim().min(1).optional(),
    odooMcpToken: z.string().trim().min(1)
  })
  .strict();

export interface OdooMcpLiveProbeConfig {
  readonly odooUrl: string;
  readonly odooDatabase?: string | undefined;
  /** The MCP-only bearer credential is intentionally never placed in the report. */
  readonly odooMcpToken: string;
}

/**
 * Parses the minimum configuration required for a native Odoo MCP handshake. The bot's existing
 * key name is accepted only as a deployment-compatibility fallback; new deployments should use
 * OPENBEATZ_ODOO_MCP_TOKEN.
 */
export const parseOdooMcpLiveProbeConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): OdooMcpLiveProbeConfig =>
  parseWithSchema(
    liveProbeConfigSchema,
    {
      odooUrl: environment.OPENBEATZ_ODOO_MCP_URL,
      odooDatabase: environment.OPENBEATZ_ODOO_DATABASE,
      odooMcpToken: environment.OPENBEATZ_ODOO_MCP_TOKEN ?? environment.OpenBeatz_AI_Bot_API_KEY_MCP
    },
    "Odoo MCP live probe configuration"
  );

export interface OdooMcpLiveProbeClient {
  initialize(clientInfo: McpClientInfo): Promise<McpInitializeResult>;
  listTools(): Promise<readonly McpToolDefinition[]>;
}

export const odooMcpLiveProbeReportSchema = z
  .object({
    status: z.literal("ready"),
    odoo: z.object({ origin: z.string().url() }).strict(),
    protocolVersion: z.string().trim().min(1),
    server: z
      .object({ name: z.string().trim().min(1), version: z.string().trim().min(1) })
      .nullable(),
    toolCount: z.number().int().nonnegative(),
    toolNames: z.array(z.string().trim().min(1))
  })
  .strict();

export type OdooMcpLiveProbeReport = z.infer<typeof odooMcpLiveProbeReportSchema>;

export const parseOdooMcpLiveProbeReport = (input: unknown): OdooMcpLiveProbeReport =>
  odooMcpLiveProbeReportSchema.parse(input);

export const isOdooMcpLiveProbeReport = (input: unknown): input is OdooMcpLiveProbeReport =>
  odooMcpLiveProbeReportSchema.safeParse(input).success;

/** Safe, low-cardinality failures for a presentation check; remote bodies and credentials stay private. */
export type OdooMcpLiveProbeFailureCode =
  | "odoo_mcp_endpoint_not_found"
  | "odoo_mcp_unauthorized"
  | "odoo_mcp_timeout"
  | "odoo_mcp_network_unavailable"
  | "odoo_mcp_protocol_error"
  | "odoo_mcp_remote_error"
  | "configuration_invalid"
  | "unknown";

export const classifyOdooMcpLiveProbeFailure = (error: unknown): OdooMcpLiveProbeFailureCode => {
  if (error instanceof OdooMcpError) {
    if (error.status === 404) return "odoo_mcp_endpoint_not_found";
    if (error.status === 401 || error.status === 403) return "odoo_mcp_unauthorized";
    if (error.kind === "timeout") return "odoo_mcp_timeout";
    if (error.kind === "network") return "odoo_mcp_network_unavailable";
    if (error.kind === "protocol") return "odoo_mcp_protocol_error";
    return "odoo_mcp_remote_error";
  }
  if (error instanceof ValidationError) return "configuration_invalid";
  return "unknown";
};

/**
 * Demonstrates the native MCP boundary only. It performs initialize and tools/list, and never
 * calls a tool, searches a record, reads campaign data, or performs a mutation.
 */
export const runOdooMcpLiveProbe = async (input: {
  readonly client: OdooMcpLiveProbeClient;
  readonly odooUrl: string;
}): Promise<OdooMcpLiveProbeReport> => {
  const initialized = await input.client.initialize({
    name: "openbeatz-odoo-mcp-live-probe",
    version: "0.1.0"
  });
  const tools = await input.client.listTools();
  return parseOdooMcpLiveProbeReport({
    status: "ready",
    odoo: { origin: new URL(input.odooUrl).origin },
    protocolVersion: initialized.protocolVersion,
    server: initialized.serverInfo ?? null,
    toolCount: tools.length,
    toolNames: tools.map((tool) => tool.name).sort()
  });
};

export const createOdooMcpLiveProbeClient = (
  config: OdooMcpLiveProbeConfig
): OdooMcpLiveProbeClient =>
  createOdooMcpClient({
    url: config.odooUrl,
    bearerToken: config.odooMcpToken,
    ...(config.odooDatabase === undefined ? {} : { database: config.odooDatabase }),
    requestTimeoutMs: 15_000
  });

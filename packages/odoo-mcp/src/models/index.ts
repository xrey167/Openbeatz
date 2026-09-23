/** Public MCP transport and tool contracts. */
import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

export interface McpFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
  json?(): Promise<unknown>;
  text?(): Promise<string>;
}

export interface McpFetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal?: AbortSignal;
}

export type McpFetch = (url: string, init: McpFetchInit) => Promise<McpFetchResponse>;
export const isMcpFetchResponse = (input: unknown): input is McpFetchResponse => {
  const value = input as Partial<McpFetchResponse> | null;
  return typeof value === "object" && value !== null && typeof value.ok === "boolean" && typeof value.status === "number";
};
export const isMcpFetch = (input: unknown): input is McpFetch => typeof input === "function";

export interface OdooMcpClientOptions {
  /** Odoo base URL or its full /mcp endpoint URL. */
  readonly url: string;
  readonly bearerToken?: string;
  readonly database?: string;
  readonly fetch?: McpFetch;
  readonly requestTimeoutMs?: number;
}
export const odooMcpClientOptionsSchema = z.object({
  url: z.string().url(),
  bearerToken: z.string().min(1).optional(),
  database: z.string().trim().min(1).optional(),
  fetch: z.custom<McpFetch>(isMcpFetch).optional(),
  requestTimeoutMs: z.number().finite().positive().optional()
});
export const parseOdooMcpClientOptions = (input: unknown): OdooMcpClientOptions =>
  parseWithSchema(odooMcpClientOptionsSchema, input, "Odoo MCP client options") as OdooMcpClientOptions;
export const isOdooMcpClientOptions = isWithSchema<OdooMcpClientOptions>(
  odooMcpClientOptionsSchema as z.ZodType<OdooMcpClientOptions>
);

export interface McpClientInfo {
  readonly name: string;
  readonly version: string;
}
export const mcpClientInfoSchema = z.object({
  name: z.string().trim().min(1),
  version: z.string().trim().min(1)
});
export const parseMcpClientInfo = (input: unknown): McpClientInfo =>
  parseWithSchema(mcpClientInfoSchema, input, "MCP client info");
export const isMcpClientInfo = isWithSchema<McpClientInfo>(mcpClientInfoSchema);

export interface McpInitializeResult {
  readonly protocolVersion: string;
  readonly serverInfo?: McpClientInfo;
  readonly capabilities: Readonly<Record<string, unknown>>;
}
export const mcpInitializeResultSchema = z.object({
  protocolVersion: z.string().trim().min(1),
  serverInfo: mcpClientInfoSchema.optional(),
  capabilities: z.record(z.string(), z.unknown())
});
export const parseMcpInitializeResult = (input: unknown): McpInitializeResult =>
  parseWithSchema(mcpInitializeResultSchema, input, "MCP initialize result") as McpInitializeResult;
export const isMcpInitializeResult = isWithSchema<McpInitializeResult>(
  mcpInitializeResultSchema as z.ZodType<McpInitializeResult>
);

export interface McpToolDefinition {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}
export const mcpToolDefinitionSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown())
});
export const parseMcpToolDefinition = (input: unknown): McpToolDefinition =>
  parseWithSchema(mcpToolDefinitionSchema, input, "MCP tool definition") as McpToolDefinition;
export const isMcpToolDefinition = isWithSchema<McpToolDefinition>(
  mcpToolDefinitionSchema as z.ZodType<McpToolDefinition>
);

export interface McpToolCallResult {
  readonly content: readonly {
    readonly type: string;
    readonly text?: string;
    readonly [key: string]: unknown;
  }[];
  readonly isError?: boolean;
  readonly structuredContent?: unknown;
}
export const mcpToolCallResultSchema = z.object({
  content: z.array(z.object({ type: z.string().min(1), text: z.string().optional() }).passthrough()),
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional()
});
export const parseMcpToolCallResult = (input: unknown): McpToolCallResult =>
  parseWithSchema(mcpToolCallResultSchema, input, "MCP tool call result") as McpToolCallResult;
export const isMcpToolCallResult = isWithSchema<McpToolCallResult>(
  mcpToolCallResultSchema as z.ZodType<McpToolCallResult>
);

export interface OdooToolPolicy {
  /** Exact Odoo model names exposed to tools. Use "*" only for a deliberately broad integration credential. */
  readonly models: readonly string[];
  readonly allowCreate?: boolean;
  readonly allowWrite?: boolean;
  readonly allowDelete?: boolean;
  /** Enables `odoo_call_model_method`; prefer an allow-list for production credentials. */
  readonly allowModelMethods?: boolean;
  readonly allowedModelMethods?: readonly string[];
}
export const odooToolPolicySchema = z
  .object({
    models: z.array(z.string().trim().min(1)).min(1),
    allowCreate: z.boolean().optional(),
    allowWrite: z.boolean().optional(),
    allowDelete: z.boolean().optional(),
    allowModelMethods: z.boolean().optional(),
    allowedModelMethods: z.array(z.string().trim().min(1)).min(1).optional()
  })
  .superRefine((value, context) => {
    if (value.allowedModelMethods !== undefined && value.allowModelMethods !== true)
      context.addIssue({
        code: "custom",
        path: ["allowedModelMethods"],
        message: "allowedModelMethods requires allowModelMethods to be true"
      });
  });
export const parseOdooToolPolicy = (input: unknown): OdooToolPolicy =>
  parseWithSchema(odooToolPolicySchema, input, "Odoo tool policy") as OdooToolPolicy;
export const isOdooToolPolicy = isWithSchema<OdooToolPolicy>(
  odooToolPolicySchema as z.ZodType<OdooToolPolicy>
);

export interface OdooMcpServerOptions {
  readonly name?: string;
  readonly version?: string;
  readonly policy: OdooToolPolicy;
}
export const odooMcpServerOptionsSchema = z.object({
  name: z.string().trim().min(1).optional(),
  version: z.string().trim().min(1).optional(),
  policy: odooToolPolicySchema
});
export const parseOdooMcpServerOptions = (input: unknown): OdooMcpServerOptions =>
  parseWithSchema(odooMcpServerOptionsSchema, input, "Odoo MCP server options") as OdooMcpServerOptions;
export const isOdooMcpServerOptions = isWithSchema<OdooMcpServerOptions>(
  odooMcpServerOptionsSchema as z.ZodType<OdooMcpServerOptions>
);

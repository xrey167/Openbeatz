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
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.ok === "boolean" &&
    typeof value.status === "number"
  );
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
  parseWithSchema(
    odooMcpClientOptionsSchema,
    input,
    "Odoo MCP client options"
  ) as OdooMcpClientOptions;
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
  content: z.array(
    z.object({ type: z.string().min(1), text: z.string().optional() }).passthrough()
  ),
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional()
});
export const parseMcpToolCallResult = (input: unknown): McpToolCallResult =>
  parseWithSchema(mcpToolCallResultSchema, input, "MCP tool call result") as McpToolCallResult;
export const isMcpToolCallResult = isWithSchema<McpToolCallResult>(
  mcpToolCallResultSchema as z.ZodType<McpToolCallResult>
);

export const odooPolicyOperationSchema = z.enum([
  "read",
  "search",
  "metadata",
  "aggregate",
  "create",
  "write",
  "delete",
  "post_message",
  "method",
  "binary"
]);
export type OdooPolicyOperation = z.infer<typeof odooPolicyOperationSchema>;

export interface OdooAttachmentPolicy {
  readonly enabled: boolean;
  readonly maxBytes?: number | undefined;
  readonly allowedMimeTypes?: readonly string[] | undefined;
}
export const odooAttachmentPolicySchema = z.object({
  enabled: z.boolean(),
  maxBytes: z.number().int().positive().max(25_000_000).optional(),
  allowedMimeTypes: z.array(z.string().trim().min(1)).min(1).optional()
});
export const parseOdooAttachmentPolicy = (input: unknown): OdooAttachmentPolicy =>
  parseWithSchema(odooAttachmentPolicySchema, input, "Odoo attachment policy");
export const isOdooAttachmentPolicy = isWithSchema<OdooAttachmentPolicy>(
  odooAttachmentPolicySchema
);

/** Additive, model-specific restrictions. Omitted properties use the legacy policy's safe defaults. */
export interface OdooModelPolicy {
  readonly model: string;
  readonly operations?: readonly OdooPolicyOperation[] | undefined;
  readonly readFields?: readonly string[] | undefined;
  readonly readDenyFields?: readonly string[] | undefined;
  readonly writeFields?: readonly string[] | undefined;
  readonly writeDenyFields?: readonly string[] | undefined;
  readonly allowedMethods?: readonly string[] | undefined;
  readonly maxRecords?: number | undefined;
  readonly maxGroups?: number | undefined;
  readonly maxResponseBytes?: number | undefined;
  readonly attachment?: OdooAttachmentPolicy | undefined;
}
export const odooModelPolicySchema = z
  .object({
    model: z.string().trim().min(1),
    operations: z.array(odooPolicyOperationSchema).min(1).optional(),
    readFields: z.array(z.string().trim().min(1)).min(1).optional(),
    readDenyFields: z.array(z.string().trim().min(1)).min(1).optional(),
    writeFields: z.array(z.string().trim().min(1)).min(1).optional(),
    writeDenyFields: z.array(z.string().trim().min(1)).min(1).optional(),
    allowedMethods: z.array(z.string().trim().min(1)).min(1).optional(),
    maxRecords: z.number().int().positive().max(1_000).optional(),
    maxGroups: z.number().int().positive().max(1_000).optional(),
    maxResponseBytes: z.number().int().positive().max(10_000_000).optional(),
    attachment: odooAttachmentPolicySchema.optional()
  })
  .superRefine((value, context) => {
    if (value.allowedMethods !== undefined && value.operations?.includes("method") !== true)
      context.addIssue({
        code: "custom",
        path: ["allowedMethods"],
        message: "allowedMethods requires the method operation"
      });
  });
export const parseOdooModelPolicy = (input: unknown): OdooModelPolicy =>
  parseWithSchema(odooModelPolicySchema, input, "Odoo model policy");
export const isOdooModelPolicy = isWithSchema<OdooModelPolicy>(odooModelPolicySchema);

export interface OdooRequestBudget {
  readonly maxRequestsPerMinute?: number | undefined;
  readonly maxConcurrency?: number | undefined;
  readonly maxQueryDepth?: number | undefined;
}
export const odooRequestBudgetSchema = z.object({
  maxRequestsPerMinute: z.number().int().positive().max(100_000).optional(),
  maxConcurrency: z.number().int().positive().max(1_000).optional(),
  maxQueryDepth: z.number().int().positive().max(64).optional()
});
export const parseOdooRequestBudget = (input: unknown): OdooRequestBudget =>
  parseWithSchema(odooRequestBudgetSchema, input, "Odoo request budget");
export const isOdooRequestBudget = isWithSchema<OdooRequestBudget>(odooRequestBudgetSchema);

export interface OdooToolPolicy {
  /** Exact Odoo model names exposed to tools. Use "*" only for a deliberately broad integration credential. */
  readonly models: readonly string[];
  readonly allowCreate?: boolean;
  readonly allowWrite?: boolean;
  readonly allowDelete?: boolean;
  /** Enables `odoo_call_model_method`; prefer an allow-list for production credentials. */
  readonly allowModelMethods?: boolean;
  readonly allowedModelMethods?: readonly string[];
  /** Per-model restrictions for AI-facing calls. These narrow, but never widen, legacy flags. */
  readonly modelPolicies?: readonly OdooModelPolicy[];
  readonly requestBudget?: OdooRequestBudget;
}
export const odooToolPolicySchema = z
  .object({
    models: z.array(z.string().trim().min(1)).min(1),
    allowCreate: z.boolean().optional(),
    allowWrite: z.boolean().optional(),
    allowDelete: z.boolean().optional(),
    allowModelMethods: z.boolean().optional(),
    allowedModelMethods: z.array(z.string().trim().min(1)).min(1).optional(),
    modelPolicies: z.array(odooModelPolicySchema).optional(),
    requestBudget: odooRequestBudgetSchema.optional()
  })
  .superRefine((value, context) => {
    if (value.allowedModelMethods !== undefined && value.allowModelMethods !== true)
      context.addIssue({
        code: "custom",
        path: ["allowedModelMethods"],
        message: "allowedModelMethods requires allowModelMethods to be true"
      });
    const knownModels = new Set(value.models);
    for (const [index, rule] of (value.modelPolicies ?? []).entries()) {
      if (!knownModels.has("*") && !knownModels.has(rule.model))
        context.addIssue({
          code: "custom",
          path: ["modelPolicies", index, "model"],
          message: "model policy must target a model included in models"
        });
      if (rule.allowedMethods !== undefined && rule.operations?.includes("method") !== true)
        context.addIssue({
          code: "custom",
          path: ["modelPolicies", index, "allowedMethods"],
          message: "allowedMethods requires the method operation"
        });
    }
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
  parseWithSchema(
    odooMcpServerOptionsSchema,
    input,
    "Odoo MCP server options"
  ) as OdooMcpServerOptions;
export const isOdooMcpServerOptions = isWithSchema<OdooMcpServerOptions>(
  odooMcpServerOptionsSchema as z.ZodType<OdooMcpServerOptions>
);

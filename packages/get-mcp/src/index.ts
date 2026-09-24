import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { summarizeGetTransactions } from "@openbeatz/analytics-core";
import { type Page, type PageRequest, parseWithSchema } from "@openbeatz/integration-core";
import { requireScopes, type VerifiedAccessToken } from "@openbeatz/sso-client";
import { z } from "zod";

export interface GetMcpPolicy {
  readonly tenantId: string;
  readonly allowedProjectIds: readonly string[];
  readonly maxRecords?: number;
}

const getMcpPolicySchema = z
  .object({
    tenantId: z.string().trim().min(1),
    allowedProjectIds: z.array(z.string().trim().min(1)).min(1),
    maxRecords: z.number().int().min(1).max(500).optional()
  })
  .strict();

const getTransactionMetricsInputSchema = z
  .object({
    projectId: z.string().trim().min(1),
    limit: z.number().int().min(1).max(500).optional()
  })
  .strict();
const getListTicketsInputSchema = z
  .object({
    projectId: z.string().trim().min(1),
    limit: z.number().int().min(1).max(500).optional()
  })
  .strict();
const getTicketDetailInputSchema = z
  .object({ projectId: z.string().trim().min(1), ticketId: z.string().trim().min(1) })
  .strict();

export type GetAnalyticsToolName =
  "get_transaction_metrics" | "get_list_tickets" | "get_ticket_detail";

export interface GetAnalyticsTools {
  callTool(name: GetAnalyticsToolName, arguments_: unknown): Promise<unknown>;
  listTools(): readonly GetAnalyticsToolName[];
}

const asPolicy = (input: GetMcpPolicy): Required<GetMcpPolicy> => {
  const parsed = parseWithSchema(getMcpPolicySchema, input, "GET MCP policy");
  return { ...parsed, maxRecords: parsed.maxRecords ?? 100 };
};

interface GetTicketForAnalytics {
  readonly id: string;
  readonly cancelled: boolean;
  readonly updateDate: string;
  readonly ticketTypeName?: string | null | undefined;
}

interface GetAnalyticsClient {
  readonly projects: {
    readonly transactions: {
      list(
        projectId: string,
        request?: PageRequest
      ): Promise<
        Page<{
          readonly totalCreditsGross: string | number;
          readonly currencyValueGross: string | number;
        }>
      >;
    };
    readonly tickets: {
      list(projectId: string, request?: PageRequest): Promise<Page<GetTicketForAnalytics>>;
      getById(projectId: string, ticketId: string): Promise<Readonly<Record<string, unknown>>>;
    };
  };
}

const ticketSummary = (ticket: GetTicketForAnalytics) => ({
  id: ticket.id,
  cancelled: ticket.cancelled,
  updateDate: ticket.updateDate,
  ...(ticket.ticketTypeName === undefined || ticket.ticketTypeName === null
    ? {}
    : { ticketTypeName: ticket.ticketTypeName })
});

/** Direct tool surface. It receives only a server-held GET client, never a browser credential. */
export const createGetAnalyticsTools = (
  client: GetAnalyticsClient,
  inputPolicy: GetMcpPolicy
): GetAnalyticsTools => {
  const policy = asPolicy(inputPolicy);
  const assertProject = (projectId: string) => {
    if (!policy.allowedProjectIds.includes(projectId))
      throw new Error(`GET project ${projectId} is not allowed by the MCP policy`);
  };
  const limitFor = (requested: number | undefined): number =>
    Math.min(requested ?? policy.maxRecords, policy.maxRecords);

  return {
    listTools: () => ["get_transaction_metrics", "get_list_tickets", "get_ticket_detail"],
    async callTool(name, arguments_) {
      if (name === "get_transaction_metrics") {
        const values = getTransactionMetricsInputSchema.parse(arguments_);
        assertProject(values.projectId);
        const page = await client.projects.transactions.list(values.projectId, {
          limit: limitFor(values.limit)
        });
        return {
          metrics: summarizeGetTransactions(page.items),
          ...(page.nextCursor === undefined ? {} : { warning: "record_limit_reached" })
        };
      }
      if (name === "get_list_tickets") {
        const values = getListTicketsInputSchema.parse(arguments_);
        assertProject(values.projectId);
        const page = await client.projects.tickets.list(values.projectId, {
          limit: limitFor(values.limit)
        });
        return {
          records: page.items.map(ticketSummary),
          ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor })
        };
      }
      const values = getTicketDetailInputSchema.parse(arguments_);
      assertProject(values.projectId);
      return { record: await client.projects.tickets.getById(values.projectId, values.ticketId) };
    }
  };
};

export interface GetMcpServerOptions {
  readonly policy: GetMcpPolicy;
  /** The HTTP host supplies a verified per-user OIDC identity for the active connection. */
  readonly getCaller: () => Promise<VerifiedAccessToken>;
  readonly requiredScope?: string;
  readonly name?: string;
  readonly version?: string;
}

const callerFor = async (
  options: GetMcpServerOptions,
  requiresPii = false
): Promise<VerifiedAccessToken> => {
  const caller = requireScopes(await options.getCaller(), [
    options.requiredScope ?? "analytics.read",
    ...(requiresPii ? ["analytics.pii", "analytics.admin"] : [])
  ]);
  if (caller.claims["tenant_id"] !== options.policy.tenantId)
    throw new Error("OIDC caller is not authorized for this analytics tenant");
  return caller;
};

const content = (result: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(result) }],
  structuredContent: { result }
});

/** Registers the GET-only tools with an MCP SDK server; every call resolves OIDC identity first. */
export const createGetMcpServer = (
  client: GetAnalyticsClient,
  options: GetMcpServerOptions
): McpServer => {
  const tools = createGetAnalyticsTools(client, options.policy);
  const server = new McpServer({
    name: options.name ?? "openbeatz-get",
    version: options.version ?? "0.1.0"
  });
  const register = (
    name: GetAnalyticsToolName,
    description: string,
    inputSchema: z.ZodRawShape,
    requiresPii = false
  ) =>
    server.registerTool(
      name,
      { description, inputSchema, annotations: { readOnlyHint: true, destructiveHint: false } },
      async (arguments_) => {
        await callerFor(options, requiresPii);
        return content(await tools.callTool(name, arguments_));
      }
    );
  register(
    "get_transaction_metrics",
    "Return bounded GET transaction aggregates for one policy-approved project.",
    getTransactionMetricsInputSchema.shape
  );
  register(
    "get_list_tickets",
    "List non-PII GET ticket summaries for one policy-approved project.",
    getListTicketsInputSchema.shape
  );
  register(
    "get_ticket_detail",
    "Read one GET ticket record for an authorized admin drill-down.",
    getTicketDetailInputSchema.shape,
    true
  );
  return server;
};

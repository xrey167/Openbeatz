import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { parseWithSchema } from "@openbeatz/integration-core";
import { requireScopes, type VerifiedAccessToken } from "@openbeatz/sso-client";
import { z } from "zod";

export interface TicketpayMcpPolicy {
  readonly tenantId: string;
  readonly allowedEventIds: readonly (string | number)[];
  readonly maxRecords?: number;
}

const ticketpayMcpPolicySchema = z
  .object({
    tenantId: z.string().trim().min(1),
    allowedEventIds: z
      .array(z.union([z.string().trim().min(1), z.number().int().positive()]))
      .min(1),
    maxRecords: z.number().int().min(1).max(500).optional()
  })
  .strict();
const eventInputSchema = z
  .object({ eventId: z.union([z.string().trim().min(1), z.number().int().positive()]) })
  .strict();
const orderMetricsInputSchema = eventInputSchema.extend({
  limit: z.number().int().min(1).max(500).optional()
});
const recordResourceSchema = z.enum(["orders", "tickets"]);
const listRecordsInputSchema = eventInputSchema.extend({
  resource: recordResourceSchema,
  limit: z.number().int().min(1).max(500).optional()
});
const recordDetailInputSchema = eventInputSchema.extend({
  resource: recordResourceSchema,
  id: z.union([z.string().trim().min(1), z.number().int().positive()])
});

export type TicketpayAnalyticsToolName =
  | "ticketpay_event_overview"
  | "ticketpay_order_metrics"
  | "ticketpay_list_records"
  | "ticketpay_record_detail";

export interface TicketpayAnalyticsTools {
  callTool(name: TicketpayAnalyticsToolName, arguments_: unknown): Promise<unknown>;
  listTools(): readonly TicketpayAnalyticsToolName[];
}

const asPolicy = (input: TicketpayMcpPolicy): Required<TicketpayMcpPolicy> => {
  const parsed = parseWithSchema(ticketpayMcpPolicySchema, input, "TicketPAY MCP policy");
  return { ...parsed, maxRecords: parsed.maxRecords ?? 100 };
};

const eventMatches = (allowed: readonly (string | number)[], eventId: string | number) =>
  allowed.some((id) => String(id) === String(eventId));

interface TicketpayRecordForAnalytics {
  readonly id?: string | number | undefined;
  readonly status?: string | undefined;
  readonly [field: string]: unknown;
}

interface TicketpayAnalyticsClient {
  readonly events: {
    list(filter?: { readonly id?: string | number; readonly perPage?: number }): Promise<{
      readonly items: readonly TicketpayRecordForAnalytics[];
    }>;
  };
  readonly orders: {
    list(filter?: { readonly eventId?: string | number; readonly perPage?: number }): Promise<{
      readonly items: readonly TicketpayRecordForAnalytics[];
      readonly nextPage?: number | undefined;
    }>;
  };
  readonly tickets: {
    list(filter?: {
      readonly eventId?: string | number;
      readonly id?: string | number;
      readonly perPage?: number;
    }): Promise<{
      readonly items: readonly TicketpayRecordForAnalytics[];
      readonly nextPage?: number | undefined;
    }>;
  };
}

const identifier = (record: TicketpayRecordForAnalytics): string | number | undefined => record.id;
const summary = (record: TicketpayRecordForAnalytics) => ({
  ...(record.id === undefined ? {} : { id: record.id }),
  ...(record.event_id === undefined ? {} : { eventId: record.event_id }),
  ...(record.status === undefined ? {} : { status: record.status }),
  ...(record.created_iso === undefined ? {} : { createdAt: record.created_iso }),
  ...(record.updated_iso === undefined ? {} : { updatedAt: record.updated_iso })
});

const eventOverview = (record: TicketpayRecordForAnalytics) => ({
  ...(record.id === undefined ? {} : { id: record.id }),
  ...(typeof record.name_de === "string" ? { name: record.name_de } : {}),
  ...(typeof record.name_en === "string" ? { name: record.name_en } : {}),
  ...(typeof record.start_time === "string" ? { startsAt: record.start_time } : {}),
  ...(typeof record.end_time === "string" ? { endsAt: record.end_time } : {}),
  ...(typeof record.location_name === "string" ? { location: record.location_name } : {})
});

/** Direct TicketPAY tool surface backed by a server-held API key. */
export const createTicketpayAnalyticsTools = (
  client: TicketpayAnalyticsClient,
  inputPolicy: TicketpayMcpPolicy
): TicketpayAnalyticsTools => {
  const policy = asPolicy(inputPolicy);
  const assertEvent = (eventId: string | number) => {
    if (!eventMatches(policy.allowedEventIds, eventId))
      throw new Error(`TicketPAY event ${eventId} is not allowed by the MCP policy`);
  };
  const limitFor = (requested: number | undefined): number =>
    Math.min(requested ?? policy.maxRecords, policy.maxRecords);

  return {
    listTools: () => [
      "ticketpay_event_overview",
      "ticketpay_order_metrics",
      "ticketpay_list_records",
      "ticketpay_record_detail"
    ],
    async callTool(name, arguments_) {
      if (name === "ticketpay_event_overview") {
        const values = eventInputSchema.parse(arguments_);
        assertEvent(values.eventId);
        const page = await client.events.list({ id: values.eventId, perPage: 1 });
        const event = page.items.find(
          (item) => String(identifier(item)) === String(values.eventId)
        );
        return { event: event === undefined ? null : eventOverview(event) };
      }
      if (name === "ticketpay_order_metrics") {
        const values = orderMetricsInputSchema.parse(arguments_);
        assertEvent(values.eventId);
        const page = await client.orders.list({
          eventId: values.eventId,
          perPage: limitFor(values.limit)
        });
        return {
          metrics: {
            ordersCount: page.items.length,
            cancellationsCount: page.items.filter((order) =>
              ["cancel", "canceled", "cancelled", "refund", "refunded"].includes(
                order.status?.trim().toLowerCase() ?? ""
              )
            ).length
          },
          ...(page.nextPage === undefined ? {} : { warning: "record_limit_reached" })
        };
      }
      if (name === "ticketpay_list_records") {
        const values = listRecordsInputSchema.parse(arguments_);
        assertEvent(values.eventId);
        const page = await client[values.resource].list({
          eventId: values.eventId,
          perPage: limitFor(values.limit)
        });
        return {
          records: page.items.map(summary),
          ...(page.nextPage === undefined ? {} : { warning: "record_limit_reached" })
        };
      }
      const values = recordDetailInputSchema.parse(arguments_);
      assertEvent(values.eventId);
      const page = await client[values.resource].list({
        eventId: values.eventId,
        id: values.id,
        perPage: 1
      });
      const record =
        page.items.find((item) => String(identifier(item)) === String(values.id)) ?? null;
      const recordEventId = record?.event_id;
      const belongsToEvent =
        record !== null &&
        (typeof recordEventId === "string" || typeof recordEventId === "number") &&
        String(recordEventId) === String(values.eventId);
      return {
        record: belongsToEvent ? record : null
      };
    }
  };
};

export interface TicketpayMcpServerOptions {
  readonly policy: TicketpayMcpPolicy;
  readonly getCaller: () => Promise<VerifiedAccessToken>;
  readonly requiredScope?: string;
  readonly name?: string;
  readonly version?: string;
}

const callerFor = async (
  options: TicketpayMcpServerOptions,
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

/** Registers only policy-approved TicketPAY read tools and authenticates every tool call. */
export const createTicketpayMcpServer = (
  client: TicketpayAnalyticsClient,
  options: TicketpayMcpServerOptions
): McpServer => {
  const tools = createTicketpayAnalyticsTools(client, options.policy);
  const server = new McpServer({
    name: options.name ?? "openbeatz-ticketpay",
    version: options.version ?? "0.1.0"
  });
  const register = (
    name: TicketpayAnalyticsToolName,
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
    "ticketpay_event_overview",
    "Read one policy-approved TicketPAY event overview.",
    eventInputSchema.shape
  );
  register(
    "ticketpay_order_metrics",
    "Return bounded order and cancellation counts for one policy-approved TicketPAY event.",
    orderMetricsInputSchema.shape
  );
  register(
    "ticketpay_list_records",
    "List non-PII TicketPAY order or ticket summaries for one policy-approved event.",
    listRecordsInputSchema.shape
  );
  register(
    "ticketpay_record_detail",
    "Read one TicketPAY order or ticket record for an authorized admin drill-down.",
    recordDetailInputSchema.shape,
    true
  );
  return server;
};

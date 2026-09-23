import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OdooClient } from "@openbeatz/odoo-client";
import type { z } from "zod";
import type { OdooMcpServerOptions } from "../models/index.js";
import { parseOdooMcpServerOptions } from "../models/index.js";
import {
  callModelMethodInputSchema,
  aggregateRecordsInputSchema,
  createOdooToolService,
  createRecordInputSchema,
  deleteRecordsInputSchema,
  getModelFieldsInputSchema,
  postMessageInputSchema,
  readRecordsInputSchema,
  searchRecordsInputSchema,
  type OdooToolName,
  updateRecordsInputSchema
} from "./odoo-tool-service.js";

const content = (result: unknown) => {
  const recordResult = result as Record<string, unknown>;
  return {
  content: [{ type: "text" as const, text: JSON.stringify(result) }],
  structuredContent: {
    result,
    ...(Array.isArray(result)
      ? { metadata: { itemCount: result.length } }
      : typeof result === "object" && result !== null && "records" in result
        ? {
            metadata: {
              itemCount: Array.isArray(recordResult.records) ? recordResult.records.length : 0,
              ...(recordResult.truncated === true
                ? {
                    truncated: true,
                    ...(typeof recordResult.nextOffset === "number"
                      ? { nextOffset: recordResult.nextOffset }
                      : {}),
                    ...(typeof recordResult.truncationReason === "string"
                      ? { truncationReason: recordResult.truncationReason }
                      : {})
                  }
                : {})
            }
          }
      : typeof result === "object" && result !== null && "groups" in result
        ? { metadata: { itemCount: Array.isArray(result.groups) ? result.groups.length : 0 } }
      : {})
  }
  };
};

/** Creates an MCP SDK server. Connect it with StdioServerTransport or your HTTP host. */
export const createOdooMcpServer = (
  client: OdooClient,
  options: OdooMcpServerOptions
): McpServer => {
  const validOptions = parseOdooMcpServerOptions(options);
  const tools = createOdooToolService(client, validOptions.policy);
  const server = new McpServer({
    name: validOptions.name ?? "openbeatz-odoo",
    version: validOptions.version ?? "0.1.0"
  });
  const register = (
    name: OdooToolName,
    description: string,
    inputSchema: z.ZodRawShape,
    readOnlyHint: boolean
  ) => {
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint,
          destructiveHint: !readOnlyHint,
          idempotentHint:
            name === "odoo_read_records" ||
            name === "odoo_get_model_fields" ||
            name === "odoo_get_current_context"
        }
      },
      async (arguments_) => content(await tools.callTool(name, arguments_))
    );
  };
  const enabled = new Set(tools.listTools().map((tool) => tool.name));
  const registerIfEnabled = (
    name: OdooToolName,
    description: string,
    inputSchema: z.ZodRawShape,
    readOnlyHint: boolean
  ) => {
    if (enabled.has(name)) register(name, description, inputSchema, readOnlyHint);
  };
  registerIfEnabled(
    "odoo_search_records",
    "Search Odoo records using a domain and selected fields.",
    searchRecordsInputSchema.shape,
    true
  );
  registerIfEnabled(
    "odoo_read_records",
    "Read known Odoo records by numeric IDs.",
    readRecordsInputSchema.shape,
    true
  );
  registerIfEnabled(
      "odoo_create_record",
      "Create one Odoo record and return its ID.",
      createRecordInputSchema.shape,
      false
    );
  registerIfEnabled(
      "odoo_update_records",
      "Update one or more Odoo records by numeric IDs.",
      updateRecordsInputSchema.shape,
      false
    );
  registerIfEnabled(
      "odoo_delete_records",
      "Permanently delete one or more Odoo records by numeric IDs.",
      deleteRecordsInputSchema.shape,
      false
    );
  registerIfEnabled(
    "odoo_get_model_fields",
    "Get Odoo field metadata for a permitted model.",
    getModelFieldsInputSchema.shape,
    true
  );
  registerIfEnabled(
      "odoo_call_model_method",
      "Call an explicitly allowed Odoo model method.",
      callModelMethodInputSchema.shape,
      false
    );
  registerIfEnabled(
    "odoo_get_current_context",
    "Get the authenticated Odoo user and company context.",
    {},
    true
  );
  registerIfEnabled("odoo_list_models", "List policy-enabled Odoo models and operations.", {}, true);
  registerIfEnabled(
    "odoo_list_resource_templates",
    "List policy-enabled Odoo resource URI templates.",
    {},
    true
  );
  registerIfEnabled(
      "odoo_post_message",
      "Post a bounded note or comment to permitted Odoo chatter.",
      postMessageInputSchema.shape,
      false
    );
  registerIfEnabled(
      "odoo_aggregate_records",
      "Aggregate permitted Odoo records server-side.",
      aggregateRecordsInputSchema.shape,
      true
    );

  const resource = (name: string, template: string, mimeType = "application/json") =>
    server.registerResource(
      name,
      new ResourceTemplate(template, { list: undefined }),
      { mimeType },
      async (uri) => {
        const value = await tools.readResource(uri);
        if (value.text !== undefined)
          return { contents: [{ uri: uri.href, mimeType: value.mimeType, text: value.text }] };
        if (value.blob !== undefined)
          return { contents: [{ uri: uri.href, mimeType: value.mimeType, blob: value.blob }] };
        return {
          contents: [{ uri: uri.href, mimeType: "text/plain", text: "Resource contained no data" }]
        };
      }
    );
  const resources = new Set(tools.listResourceTemplates().map((template) => template.name));
  if (resources.has("Odoo record")) resource("odoo-record", "odoo://models/{model}/records/{id}");
  if (resources.has("Odoo search"))
    resource("odoo-search", "odoo://models/{model}/search{?domain,limit,offset}");
  if (resources.has("Odoo count")) resource("odoo-count", "odoo://models/{model}/count{?domain}");
  if (resources.has("Odoo fields")) resource("odoo-fields", "odoo://models/{model}/fields");
  if (resources.has("Odoo binary field"))
    resource(
      "odoo-binary-field",
      "odoo://models/{model}/records/{id}/binary/{field}",
      "application/octet-stream"
    );
  if (resources.has("Odoo attachment"))
    resource("odoo-attachment", "odoo://attachments/{id}", "application/octet-stream");
  return server;
};

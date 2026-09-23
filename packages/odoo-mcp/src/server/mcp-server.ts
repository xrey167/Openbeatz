import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OdooClient } from "@openbeatz/odoo-client";
import type { z } from "zod";
import type { OdooMcpServerOptions } from "../models/index.js";
import { parseOdooMcpServerOptions } from "../models/index.js";
import {
  callModelMethodInputSchema,
  createOdooToolService,
  createRecordInputSchema,
  deleteRecordsInputSchema,
  getModelFieldsInputSchema,
  readRecordsInputSchema,
  searchRecordsInputSchema,
  type OdooToolName,
  updateRecordsInputSchema
} from "./odoo-tool-service.js";

const content = (result: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(result) }]
});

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
  const register = (name: OdooToolName, description: string, inputSchema: z.ZodRawShape) => {
    server.registerTool(name, { description, inputSchema }, async (arguments_) =>
      content(await tools.callTool(name, arguments_))
    );
  };
  register(
    "odoo_search_records",
    "Search Odoo records using a domain and selected fields.",
    searchRecordsInputSchema.shape
  );
  register(
    "odoo_read_records",
    "Read known Odoo records by numeric IDs.",
    readRecordsInputSchema.shape
  );
  if (validOptions.policy.allowCreate === true)
    register(
      "odoo_create_record",
      "Create one Odoo record and return its ID.",
      createRecordInputSchema.shape
    );
  if (validOptions.policy.allowWrite === true)
    register(
      "odoo_update_records",
      "Update one or more Odoo records by numeric IDs.",
      updateRecordsInputSchema.shape
    );
  if (validOptions.policy.allowDelete === true)
    register(
      "odoo_delete_records",
      "Permanently delete one or more Odoo records by numeric IDs.",
      deleteRecordsInputSchema.shape
    );
  register(
    "odoo_get_model_fields",
    "Get Odoo field metadata for a permitted model.",
    getModelFieldsInputSchema.shape
  );
  if (validOptions.policy.allowModelMethods === true)
    register(
      "odoo_call_model_method",
      "Call an explicitly allowed Odoo model method.",
      callModelMethodInputSchema.shape
    );
  return server;
};

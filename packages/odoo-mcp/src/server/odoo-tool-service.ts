import type {
  OdooClient,
  OdooDomain,
  OdooFields,
  OdooId,
  OdooPagination
} from "@openbeatz/odoo-client";
import { z } from "zod";
import { parseOdooToolPolicy, type McpToolDefinition, type OdooToolPolicy } from "../models/index.js";

const recordSchema = z.record(z.string(), z.unknown());
const modelSchema = z.string().trim().min(1);
const idSchema = z.number().int().positive();
const idsSchema = z.array(idSchema).min(1);

export const searchRecordsInputSchema = z.object({
  model: modelSchema,
  domain: z.array(z.unknown()).default([]),
  fields: z.array(z.string().min(1)).optional(),
  limit: z.number().int().positive().max(1_000).optional(),
  offset: z.number().int().nonnegative().optional(),
  order: z.string().min(1).optional()
});
export const readRecordsInputSchema = z.object({
  model: modelSchema,
  ids: idsSchema,
  fields: z.array(z.string().min(1)).optional()
});
export const createRecordInputSchema = z.object({ model: modelSchema, values: recordSchema });
export const updateRecordsInputSchema = z.object({
  model: modelSchema,
  ids: idsSchema,
  values: recordSchema
});
export const deleteRecordsInputSchema = z.object({ model: modelSchema, ids: idsSchema });
export const getModelFieldsInputSchema = z.object({
  model: modelSchema,
  fields: z.array(z.string().min(1)).optional()
});
export const callModelMethodInputSchema = z.object({
  model: modelSchema,
  method: z.string().trim().min(1),
  args: z.array(z.unknown()).default([]),
  kwargs: recordSchema.default({})
});

export type OdooToolName =
  | "odoo_search_records"
  | "odoo_read_records"
  | "odoo_create_record"
  | "odoo_update_records"
  | "odoo_delete_records"
  | "odoo_get_model_fields"
  | "odoo_call_model_method";

const schemaFor = (
  properties: Record<string, unknown>,
  required: readonly string[]
): McpToolDefinition["inputSchema"] => ({
  type: "object",
  properties,
  required: [...required]
});

const toolDefinitions: Record<OdooToolName, McpToolDefinition> = {
  odoo_search_records: {
    name: "odoo_search_records",
    description: "Search Odoo records using an Odoo domain and return selected fields.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        domain: { type: "array" },
        fields: { type: "array", items: { type: "string" } },
        limit: { type: "integer", minimum: 1, maximum: 1000 },
        offset: { type: "integer", minimum: 0 },
        order: { type: "string" }
      },
      ["model"]
    )
  },
  odoo_read_records: {
    name: "odoo_read_records",
    description: "Read known Odoo records by numeric IDs.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        ids: { type: "array", minItems: 1, items: { type: "integer", minimum: 1 } },
        fields: { type: "array", items: { type: "string" } }
      },
      ["model", "ids"]
    )
  },
  odoo_create_record: {
    name: "odoo_create_record",
    description: "Create one Odoo record and return its ID.",
    inputSchema: schemaFor({ model: { type: "string" }, values: { type: "object" } }, [
      "model",
      "values"
    ])
  },
  odoo_update_records: {
    name: "odoo_update_records",
    description: "Update one or more Odoo records by numeric IDs.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        ids: { type: "array", minItems: 1, items: { type: "integer", minimum: 1 } },
        values: { type: "object" }
      },
      ["model", "ids", "values"]
    )
  },
  odoo_delete_records: {
    name: "odoo_delete_records",
    description: "Permanently delete one or more Odoo records by numeric IDs.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        ids: { type: "array", minItems: 1, items: { type: "integer", minimum: 1 } }
      },
      ["model", "ids"]
    )
  },
  odoo_get_model_fields: {
    name: "odoo_get_model_fields",
    description: "Get Odoo field metadata for a permitted model.",
    inputSchema: schemaFor(
      { model: { type: "string" }, fields: { type: "array", items: { type: "string" } } },
      ["model"]
    )
  },
  odoo_call_model_method: {
    name: "odoo_call_model_method",
    description:
      "Call an explicitly allowed Odoo model method. This is disabled unless enabled in the tool policy.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        method: { type: "string" },
        args: { type: "array" },
        kwargs: { type: "object" }
      },
      ["model", "method"]
    )
  }
};

const asFields = (value: Record<string, unknown>): OdooFields => value as OdooFields;
const asDomain = (value: readonly unknown[]): OdooDomain => value as OdooDomain;
const asIds = (value: readonly number[]): readonly OdooId[] => value;

/**
 * Framework-independent Odoo operations: invoke them directly in application code or
 * register them through `createOdooMcpServer` for MCP tool use.
 */
export class OdooToolService {
  public constructor(
    private readonly client: OdooClient,
    policy: OdooToolPolicy
  ) {
    this.policy = parseOdooToolPolicy(policy);
    if (policy.models.length === 0) throw new Error("At least one Odoo model must be allowed");
  }

  private readonly policy: OdooToolPolicy;

  public listTools(): readonly McpToolDefinition[] {
    return (Object.keys(toolDefinitions) as OdooToolName[])
      .filter((name) => this.isEnabled(name))
      .map((name) => toolDefinitions[name]);
  }

  public async callTool(name: OdooToolName, input: unknown): Promise<unknown> {
    if (!this.isEnabled(name))
      throw new Error(`Tool ${name} is not enabled by the Odoo tool policy`);
    switch (name) {
      case "odoo_search_records": {
        const values = searchRecordsInputSchema.parse(input);
        this.assertModel(values.model);
        const page: OdooPagination = {
          ...(values.limit === undefined ? {} : { limit: values.limit }),
          ...(values.offset === undefined ? {} : { offset: values.offset }),
          ...(values.order === undefined ? {} : { order: values.order })
        };
        return this.client.models.searchRead(
          values.model,
          asDomain(values.domain),
          values.fields,
          page
        );
      }
      case "odoo_read_records": {
        const values = readRecordsInputSchema.parse(input);
        this.assertModel(values.model);
        return this.client.models.read(values.model, asIds(values.ids), values.fields);
      }
      case "odoo_create_record": {
        const values = createRecordInputSchema.parse(input);
        this.assertModel(values.model);
        return { id: await this.client.models.create(values.model, asFields(values.values)) };
      }
      case "odoo_update_records": {
        const values = updateRecordsInputSchema.parse(input);
        this.assertModel(values.model);
        await this.client.models.write(values.model, asIds(values.ids), asFields(values.values));
        return { updated: true, ids: values.ids };
      }
      case "odoo_delete_records": {
        const values = deleteRecordsInputSchema.parse(input);
        this.assertModel(values.model);
        await this.client.models.unlink(values.model, asIds(values.ids));
        return { deleted: true, ids: values.ids };
      }
      case "odoo_get_model_fields": {
        const values = getModelFieldsInputSchema.parse(input);
        this.assertModel(values.model);
        return this.client.models.fieldsGet(values.model, values.fields);
      }
      case "odoo_call_model_method": {
        const values = callModelMethodInputSchema.parse(input);
        this.assertModel(values.model);
        if (
          this.policy.allowedModelMethods !== undefined &&
          !this.policy.allowedModelMethods.includes(values.method)
        )
          throw new Error(
            `Odoo model method ${values.method} is not allowed by the Odoo tool policy`
          );
        return this.client.executeKw(values.model, values.method, values.args, values.kwargs);
      }
    }
  }

  private isEnabled(name: OdooToolName): boolean {
    if (name === "odoo_create_record") return this.policy.allowCreate === true;
    if (name === "odoo_update_records") return this.policy.allowWrite === true;
    if (name === "odoo_delete_records") return this.policy.allowDelete === true;
    if (name === "odoo_call_model_method") return this.policy.allowModelMethods === true;
    return true;
  }

  private assertModel(model: string): void {
    if (!this.policy.models.includes("*") && !this.policy.models.includes(model))
      throw new Error(`Odoo model ${model} is not allowed by the Odoo tool policy`);
  }
}

export const createOdooToolService = (
  client: OdooClient,
  policy: OdooToolPolicy
): OdooToolService => new OdooToolService(client, policy);

import type { OdooClient, OdooFields, OdooId, OdooPagination } from "@openbeatz/odoo-client";
import { parseOdooDomain, parseOdooFields } from "@openbeatz/odoo-client";
import { z } from "zod";
import {
  parseOdooToolPolicy,
  type McpToolDefinition,
  type OdooModelPolicy,
  type OdooPolicyOperation,
  type OdooToolPolicy
} from "../models/index.js";

const recordSchema = z.record(z.string(), z.unknown());
const modelSchema = z.string().trim().min(1);
const idSchema = z.number().int().positive();
const idsSchema = z.array(idSchema).min(1);
const safeFieldName = z.string().trim().min(1).max(128);
const secretFieldPattern =
  /(?:pass(?:word)?|secret|token|api[_-]?key|private[_-]?key|credential|access[_-]?key)/i;
const blockedMethodPattern =
  /^(?:_|web_|create|write|unlink|read|search|search_read|search_count|read_group|formatted_read_group|fields_get|default_get|copy|sudo|with_|run|method_direct_trigger)/;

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
  fields: z.array(safeFieldName).optional()
});
export const callModelMethodInputSchema = z.object({
  model: modelSchema,
  method: z.string().trim().min(1),
  args: z.array(z.unknown()).default([]),
  kwargs: recordSchema.default({})
});
export const postMessageInputSchema = z.object({
  model: modelSchema,
  id: idSchema,
  body: z.string().trim().min(1).max(20_000),
  subtype: z.enum(["note", "comment"]).default("note"),
  partnerIds: idsSchema.optional(),
  attachmentIds: idsSchema.optional()
});
export const aggregateRecordsInputSchema = z.object({
  model: modelSchema,
  domain: z.array(z.unknown()).default([]),
  groupBy: z.array(safeFieldName).max(16).optional(),
  aggregates: z.array(z.string().trim().min(1).max(128)).max(16).optional(),
  order: z.string().trim().min(1).max(256).optional(),
  limit: z.number().int().positive().max(1_000).optional(),
  offset: z.number().int().nonnegative().max(1_000_000).optional()
});

export type OdooToolName =
  | "odoo_search_records"
  | "odoo_read_records"
  | "odoo_create_record"
  | "odoo_update_records"
  | "odoo_delete_records"
  | "odoo_get_model_fields"
  | "odoo_call_model_method"
  | "odoo_get_current_context"
  | "odoo_list_models"
  | "odoo_list_resource_templates"
  | "odoo_post_message"
  | "odoo_aggregate_records";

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
  },
  odoo_get_current_context: {
    name: "odoo_get_current_context",
    description:
      "Get the effective authenticated Odoo user, company, language, and time-zone context.",
    inputSchema: schemaFor({}, [])
  },
  odoo_list_models: {
    name: "odoo_list_models",
    description: "List only Odoo models and operations enabled by the gateway policy.",
    inputSchema: schemaFor({}, [])
  },
  odoo_list_resource_templates: {
    name: "odoo_list_resource_templates",
    description: "List policy-enabled Odoo MCP resource URI templates.",
    inputSchema: schemaFor({}, [])
  },
  odoo_post_message: {
    name: "odoo_post_message",
    description: "Post a bounded note or comment to a permitted Odoo chatter record.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        id: { type: "integer", minimum: 1 },
        body: { type: "string", minLength: 1, maxLength: 20_000 },
        subtype: { type: "string", enum: ["note", "comment"] },
        partnerIds: { type: "array", items: { type: "integer", minimum: 1 } },
        attachmentIds: { type: "array", items: { type: "integer", minimum: 1 } }
      },
      ["model", "id", "body"]
    )
  },
  odoo_aggregate_records: {
    name: "odoo_aggregate_records",
    description: "Aggregate permitted Odoo records server-side with version-normalized pagination.",
    inputSchema: schemaFor(
      {
        model: { type: "string" },
        domain: { type: "array" },
        groupBy: { type: "array", items: { type: "string" } },
        aggregates: { type: "array", items: { type: "string" } },
        order: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 1000 },
        offset: { type: "integer", minimum: 0, maximum: 1_000_000 }
      },
      ["model"]
    )
  }
};

const asIds = (value: readonly number[]): readonly OdooId[] => value;

type TruncationReason = "record_limit" | "response_bytes";
type OdooRecordResult = {
  readonly records: readonly OdooFields[];
  readonly truncated: boolean;
  readonly nextOffset?: number;
  readonly truncationReason?: TruncationReason;
};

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
      .filter((name) => this.isToolEnabled(name))
      .map((name) => toolDefinitions[name]);
  }

  /** Static resource templates are intentionally limited to the gateway's declared model surface. */
  public listResourceTemplates(): readonly {
    readonly uriTemplate: string;
    readonly name: string;
  }[] {
    const templates: { uriTemplate: string; name: string }[] = [];
    if (this.someModelAllows("read"))
      templates.push({ uriTemplate: "odoo://models/{model}/records/{id}", name: "Odoo record" });
    if (this.someModelAllows("search")) {
      templates.push({
        uriTemplate: "odoo://models/{model}/search?domain={domain}&limit={limit}&offset={offset}",
        name: "Odoo search"
      });
      templates.push({ uriTemplate: "odoo://models/{model}/count?domain={domain}", name: "Odoo count" });
    }
    if (this.someModelAllows("metadata"))
      templates.push({ uriTemplate: "odoo://models/{model}/fields", name: "Odoo fields" });
    if (this.someModelAllows("binary")) {
      templates.push({
        uriTemplate: "odoo://models/{model}/records/{id}/binary/{field}",
        name: "Odoo binary field"
      });
    }
    if (this.allows("ir.attachment", "binary"))
      templates.push({ uriTemplate: "odoo://attachments/{id}", name: "Odoo attachment" });
    return templates;
  }

  /** Reads a validated Odoo URI. This is the single policy-enforced implementation used by MCP resources. */
  public async readResource(uri: URL): Promise<{
    readonly mimeType: string;
    readonly text?: string;
    readonly blob?: string;
  }> {
    const parts = uri.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const json = (value: unknown) => ({
      mimeType: "application/json",
      text: JSON.stringify(value)
    });
    if (uri.protocol !== "odoo:") throw new Error("Only odoo: resource URIs are supported");
    if (uri.host === "attachments" && parts.length === 1) {
      const idPart = parts[0];
      if (idPart === undefined) throw new Error("Odoo attachment resource ID is required");
      const id = this.resourceId(idPart);
      this.assertOperation("ir.attachment", "binary");
      const policy = this.attachmentPolicy("ir.attachment");
      const value = await this.client.readAttachment(id, policy.maxBytes ?? 1_000_000);
      this.assertMimeType(policy, value.mimeType);
      return { mimeType: value.mimeType ?? "application/octet-stream", blob: value.data };
    }
    if (uri.host !== "models" || parts.length < 2) throw new Error("Unsupported Odoo resource URI");
    const [model, operation, id, binaryMarker, field] = parts;
    if (model === undefined || operation === undefined)
      throw new Error("Unsupported Odoo resource URI");
    if (operation === "records" && id !== undefined && binaryMarker === undefined) {
      const records = await this.callTool("odoo_read_records", {
        model,
        ids: [this.resourceId(id)],
        ...(uri.searchParams.has("fields")
          ? { fields: this.resourceFields(uri.searchParams.get("fields")) }
          : {})
      });
      return json(records);
    }
    if (
      operation === "records" &&
      id !== undefined &&
      binaryMarker === "binary" &&
      field !== undefined
    ) {
      this.assertOperation(model, "binary");
      this.assertReadableField(model, field);
      const policy = this.attachmentPolicy(model);
      const value = await this.client.readBinaryField(
        model,
        this.resourceId(id),
        field,
        policy.maxBytes ?? 1_000_000
      );
      this.assertMimeType(policy, value.mimeType);
      return { mimeType: value.mimeType ?? "application/octet-stream", blob: value.data };
    }
    if (operation === "search") {
      const domain = this.resourceDomain(uri.searchParams.get("domain"));
      const value = await this.callTool("odoo_search_records", {
        model,
        domain,
        ...(uri.searchParams.has("limit")
          ? { limit: this.resourceNumber(uri.searchParams.get("limit"), "limit") }
          : {}),
        ...(uri.searchParams.has("offset")
          ? { offset: this.resourceNumber(uri.searchParams.get("offset"), "offset") }
          : {})
      });
      return json(value);
    }
    if (operation === "count") {
      this.assertOperation(model, "search");
      const domain = parseOdooDomain(this.resourceDomain(uri.searchParams.get("domain")));
      this.assertQueryDepth(domain);
      this.assertDomainFields(model, domain);
      return json({ count: await this.client.models.searchCount(model, domain) });
    }
    if (operation === "fields")
      return json(await this.callTool("odoo_get_model_fields", { model }));
    throw new Error("Unsupported Odoo resource URI");
  }

  public async callTool(name: OdooToolName, input: unknown): Promise<unknown> {
    if (!this.isToolEnabled(name))
      throw new Error(`Tool ${name} is not enabled by the Odoo tool policy`);
    switch (name) {
      case "odoo_search_records": {
        const values = searchRecordsInputSchema.parse(input);
        this.assertOperation(values.model, "search");
        const domain = parseOdooDomain(values.domain);
        this.assertQueryDepth(domain);
        this.assertDomainFields(values.model, domain);
        this.assertOrderFields(values.model, values.order, "order");
        const page: OdooPagination = {
          // Read one extra row to produce a deterministic continuation signal while never exposing it.
          limit: this.limitFor(values.model, values.limit ?? 100) + 1,
          ...(values.offset === undefined ? {} : { offset: values.offset }),
          ...(values.order === undefined ? {} : { order: values.order })
        };
        const result = await this.client.models.searchRead(
          values.model,
          domain,
          await this.readFields(values.model, values.fields),
          page
        );
        return this.recordResult(values.model, result, values.offset ?? 0);
      }
      case "odoo_read_records": {
        const values = readRecordsInputSchema.parse(input);
        this.assertOperation(values.model, "read");
        const limit = this.limitFor(values.model, values.ids.length);
        const result = await this.client.models.read(
          values.model,
          asIds(values.ids.slice(0, limit)),
          await this.readFields(values.model, values.fields)
        );
        return this.recordResult(values.model, result, 0, values.ids.length > limit);
      }
      case "odoo_create_record": {
        const values = createRecordInputSchema.parse(input);
        this.assertOperation(values.model, "create");
        return {
          id: await this.client.models.create(
            values.model,
            this.writeFields(values.model, values.values)
          )
        };
      }
      case "odoo_update_records": {
        const values = updateRecordsInputSchema.parse(input);
        this.assertOperation(values.model, "write");
        this.assertMutationBatch(values.model, values.ids);
        const ids = values.ids;
        await this.client.models.write(
          values.model,
          asIds(ids),
          this.writeFields(values.model, values.values)
        );
        return { updated: true, ids };
      }
      case "odoo_delete_records": {
        const values = deleteRecordsInputSchema.parse(input);
        this.assertOperation(values.model, "delete");
        this.assertMutationBatch(values.model, values.ids);
        const ids = values.ids;
        await this.client.models.unlink(values.model, asIds(ids));
        return { deleted: true, ids };
      }
      case "odoo_get_model_fields": {
        const values = getModelFieldsInputSchema.parse(input);
        this.assertOperation(values.model, "metadata");
        const result = await this.client.models.fieldsGet(
          values.model,
          this.allowedReadFieldNames(values.model, values.fields)
        );
        return this.sanitizeMetadata(values.model, result);
      }
      case "odoo_call_model_method": {
        const values = callModelMethodInputSchema.parse(input);
        this.assertOperation(values.model, "method");
        if (blockedMethodPattern.test(values.method))
          throw new Error(`Odoo model method ${values.method} is blocked by the MCP safety policy`);
        const allowedMethods =
          this.modelPolicy(values.model)?.allowedMethods ?? this.policy.allowedModelMethods;
        if (allowedMethods === undefined || !allowedMethods.includes(values.method))
          throw new Error(
            `Odoo model method ${values.method} is not allowed by the Odoo tool policy`
          );
        return this.client.executeKw(values.model, values.method, values.args, values.kwargs);
      }
      case "odoo_get_current_context":
        return this.client.currentContext();
      case "odoo_list_models":
        return this.policy.models.map((model) => ({
          model,
          operations: this.operationsFor(model),
          ...(this.modelPolicy(model)?.readFields === undefined
            ? {}
            : { readableFields: this.modelPolicy(model)?.readFields })
        }));
      case "odoo_list_resource_templates":
        return this.listResourceTemplates();
      case "odoo_post_message": {
        const values = postMessageInputSchema.parse(input);
        this.assertOperation(values.model, "post_message");
        const result = await this.client.executeKw<unknown>(
          values.model,
          "message_post",
          [[values.id]],
          {
            body: values.body,
            subtype_xmlid: values.subtype === "note" ? "mail.mt_note" : "mail.mt_comment",
            ...(values.partnerIds === undefined ? {} : { partner_ids: values.partnerIds }),
            ...(values.attachmentIds === undefined ? {} : { attachment_ids: values.attachmentIds })
          }
        );
        return { posted: true, messageId: result };
      }
      case "odoo_aggregate_records": {
        const values = aggregateRecordsInputSchema.parse(input);
        this.assertOperation(values.model, "aggregate");
        const domain = parseOdooDomain(values.domain);
        this.assertQueryDepth(domain);
        this.assertDomainFields(values.model, domain);
        this.assertOrderFields(values.model, values.order, "order");
        for (const field of values.groupBy ?? []) this.assertReadableField(values.model, field);
        for (const expression of values.aggregates ?? [])
          this.assertAggregateField(values.model, expression);
        const result = await this.client.aggregate({
          ...values,
          domain,
          limit: this.groupLimitFor(values.model, values.limit)
        });
        return {
          ...result,
          groups: result.groups.map((group) => ({
            ...group,
            values: this.sanitizeRecord(values.model, group.values)
          }))
        };
      }
    }
  }

  public isToolEnabled(name: OdooToolName): boolean {
    if (
      name === "odoo_get_current_context" ||
      name === "odoo_list_models" ||
      name === "odoo_list_resource_templates"
    )
      return true;
    const operation: OdooPolicyOperation =
      name === "odoo_search_records"
        ? "search"
        : name === "odoo_read_records"
          ? "read"
          : name === "odoo_get_model_fields"
            ? "metadata"
            : name === "odoo_create_record"
              ? "create"
              : name === "odoo_update_records"
                ? "write"
                : name === "odoo_delete_records"
                  ? "delete"
                  : name === "odoo_post_message"
                    ? "post_message"
                    : name === "odoo_aggregate_records"
                      ? "aggregate"
                      : "method";
    return this.someModelAllows(operation);
  }

  private modelPolicy(model: string): OdooModelPolicy | undefined {
    return this.policy.modelPolicies?.find((value) => value.model === model);
  }

  private someModelAllows(operation: OdooPolicyOperation): boolean {
    return this.policy.models.some((model) => this.allows(model, operation));
  }

  private operationsFor(model: string): readonly OdooPolicyOperation[] {
    return (
      [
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
      ] as const
    ).filter((operation) => this.allows(model, operation));
  }

  private allows(model: string, operation: OdooPolicyOperation): boolean {
    const rule = this.modelPolicy(model);
    const selected = rule?.operations;
    const explicitlyAllows = selected === undefined || selected.includes(operation);
    if (!explicitlyAllows) return false;
    if (operation === "create") return this.policy.allowCreate === true;
    if (operation === "write") return this.policy.allowWrite === true;
    if (operation === "delete") return this.policy.allowDelete === true;
    if (operation === "method")
      return (
        this.policy.allowModelMethods === true &&
        (rule?.allowedMethods !== undefined || this.policy.allowedModelMethods !== undefined)
      );
    if (operation === "post_message") return selected?.includes(operation) === true;
    if (operation === "binary")
      return selected?.includes("binary") === true && rule?.attachment?.enabled === true;
    return true;
  }

  private assertOperation(model: string, operation: OdooPolicyOperation): void {
    if (!this.policy.models.includes("*") && !this.policy.models.includes(model))
      throw new Error(`Odoo model ${model} is not allowed by the Odoo tool policy`);
    if (!this.allows(model, operation))
      throw new Error(
        `Odoo ${operation} is not allowed for model ${model} by the Odoo tool policy`
      );
  }

  private limitFor(model: string, requested: number): number {
    return Math.min(requested, this.modelPolicy(model)?.maxRecords ?? 100);
  }

  private assertMutationBatch(model: string, ids: readonly number[]): void {
    const maximum = this.limitFor(model, ids.length);
    if (ids.length > maximum)
      throw new Error(
        `Odoo mutation batch contains ${ids.length} records, exceeding the ${maximum}-record policy limit`
      );
  }

  private groupLimitFor(model: string, requested: number | undefined): number {
    return Math.min(requested ?? 100, this.modelPolicy(model)?.maxGroups ?? 100);
  }

  private assertQueryDepth(value: unknown): void {
    const maximum = this.policy.requestBudget?.maxQueryDepth ?? 16;
    const depthOf = (input: unknown, depth: number): number => {
      if (depth > maximum) return depth;
      if (!Array.isArray(input) && (typeof input !== "object" || input === null)) return depth;
      return Math.max(
        depth,
        ...Object.values(input as Record<string, unknown>).map((item) => depthOf(item, depth + 1))
      );
    };
    if (depthOf(value, 0) > maximum)
      throw new Error(`Odoo domain exceeds the configured maximum nesting depth of ${maximum}`);
  }

  private assertDomainFields(model: string, domain: readonly unknown[]): void {
    const visit = (value: unknown): void => {
      if (!Array.isArray(value)) return;
      if (
        typeof value[0] === "string" &&
        typeof value[1] === "string" &&
        !["&", "|", "!"].includes(value[0])
      ) {
        this.assertReadableField(model, value[0]);
        return;
      }
      for (const item of value) visit(item);
    };
    visit(domain);
  }

  private assertOrderFields(model: string, order: string | undefined, label: string): void {
    if (order === undefined) return;
    for (const clause of order.split(",")) {
      const match = clause
        .trim()
        .match(/^([A-Za-z_][A-Za-z0-9_]*)(?::[A-Za-z_][A-Za-z0-9_]*)?(?:\s+(?:asc|desc))?$/i);
      if (match === null) throw new Error(`Odoo ${label} contains an invalid field expression`);
      const field = match[1];
      if (field === undefined) throw new Error(`Odoo ${label} contains an invalid field expression`);
      this.assertReadableField(model, field);
    }
  }

  private assertAggregateField(model: string, expression: string): void {
    const match = expression.match(/^([A-Za-z_][A-Za-z0-9_]*)(?::[A-Za-z_][A-Za-z0-9_]*)?$/);
    if (match === null) throw new Error("Odoo aggregate contains an invalid field expression");
    const field = match[1];
    if (field === undefined) throw new Error("Odoo aggregate contains an invalid field expression");
    if (field !== "__count") this.assertReadableField(model, field);
  }

  private allowedReadFieldNames(
    model: string,
    requested?: readonly string[]
  ): readonly string[] | undefined {
    const rule = this.modelPolicy(model);
    const fields = requested ?? rule?.readFields;
    if (fields === undefined) return undefined;
    for (const field of fields) this.assertReadableField(model, field);
    return fields;
  }

  private async readFields(
    model: string,
    requested?: readonly string[]
  ): Promise<readonly string[] | undefined> {
    const explicit = this.allowedReadFieldNames(model, requested);
    if (explicit !== undefined) return explicit;
    const metadata = await this.client.models.fieldsGet(model);
    const preferred = [
      "id",
      "name",
      "display_name",
      "active",
      "state",
      "email",
      "phone",
      "amount_total",
      "date_order"
    ];
    const available = preferred.filter(
      (field) => field in metadata && this.isReadableField(model, field)
    );
    return available.length > 0
      ? available
      : Object.keys(metadata)
          .filter((field) => this.isReadableField(model, field))
          .slice(0, 15);
  }

  private isReadableField(model: string, field: string): boolean {
    const rule = this.modelPolicy(model);
    return (
      (field.startsWith("__") || !secretFieldPattern.test(field)) &&
      (rule?.readDenyFields === undefined || !rule.readDenyFields.includes(field)) &&
      (field.startsWith("__") || rule?.readFields === undefined || rule.readFields.includes(field))
    );
  }

  private assertReadableField(model: string, field: string): void {
    if (!this.isReadableField(model, field))
      throw new Error(`Odoo field ${model}.${field} is not allowed by the read-field policy`);
  }

  private writeFields(model: string, values: Record<string, unknown>): OdooFields {
    const rule = this.modelPolicy(model);
    for (const field of Object.keys(values)) {
      if (
        secretFieldPattern.test(field) ||
        rule?.writeDenyFields?.includes(field) === true ||
        (rule?.writeFields !== undefined && !rule.writeFields.includes(field))
      )
        throw new Error(`Odoo field ${model}.${field} is not allowed by the write-field policy`);
    }
    return parseOdooFields(values);
  }

  private sanitizeRecord(model: string, value: OdooFields): OdooFields {
    return Object.fromEntries(
      Object.entries(value).filter(([field]) => this.isReadableField(model, field))
    );
  }

  private recordResult(
    model: string,
    values: readonly OdooFields[],
    offset: number,
    recordLimitReached = false
  ): OdooRecordResult {
    const max = this.modelPolicy(model)?.maxResponseBytes ?? 1_000_000;
    const limit = this.limitFor(model, values.length);
    const records: OdooFields[] = [];
    let bytes = 0;
    let truncationReason: TruncationReason | undefined = recordLimitReached ? "record_limit" : undefined;
    for (const value of values.slice(0, limit)) {
      const clean = this.sanitizeRecord(model, value);
      const next = Buffer.byteLength(JSON.stringify(clean), "utf8");
      if (bytes + next > max) {
        truncationReason = "response_bytes";
        break;
      }
      bytes += next;
      records.push(clean);
    }
    if (values.length > limit) truncationReason ??= "record_limit";
    const truncated = truncationReason !== undefined;
    if (!truncated) return { records, truncated };
    if (records.length > 0)
      return {
        records,
        truncated,
        nextOffset: offset + records.length,
        truncationReason: truncationReason as TruncationReason
      };
    return { records, truncated, truncationReason: truncationReason as TruncationReason };
  }

  private sanitizeMetadata(
    model: string,
    values: Record<string, unknown>
  ): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(values).filter(([field]) => this.isReadableField(model, field))
    );
  }

  private attachmentPolicy(model: string) {
    const policy = this.modelPolicy(model)?.attachment;
    if (policy?.enabled !== true)
      throw new Error(`Binary and attachment access is not enabled for model ${model}`);
    return policy;
  }

  private assertMimeType(
    policy: { readonly allowedMimeTypes?: readonly string[] | undefined },
    mimeType: string | undefined
  ): void {
    if (
      policy.allowedMimeTypes !== undefined &&
      (mimeType === undefined || !policy.allowedMimeTypes.includes(mimeType))
    )
      throw new Error(`MIME type ${mimeType ?? "unknown"} is not allowed by the attachment policy`);
  }

  private resourceId(value: string): number {
    if (!/^\d+$/.test(value)) throw new Error("Odoo resource record ID must be a positive integer");
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error("Odoo resource record ID must be a positive integer");
    return id;
  }

  private resourceNumber(value: string | null, label: string): number {
    if (value === null || !/^\d+$/.test(value))
      throw new Error(`Odoo resource ${label} must be a non-negative integer`);
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new Error(`Odoo resource ${label} is too large`);
    return number;
  }

  private resourceDomain(value: string | null): unknown[] {
    if (value === null || value === "") return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error("Odoo resource domain must be a JSON array");
    }
    if (!Array.isArray(parsed)) throw new Error("Odoo resource domain must be a JSON array");
    return parsed;
  }

  private resourceFields(value: string | null): readonly string[] {
    if (value === null) return [];
    const fields = value.split(",").filter(Boolean);
    if (fields.length === 0 || fields.some((field) => field.length > 128))
      throw new Error("Odoo resource fields must be a non-empty comma-separated field list");
    return fields;
  }
}

export const createOdooToolService = (
  client: OdooClient,
  policy: OdooToolPolicy
): OdooToolService => new OdooToolService(client, policy);

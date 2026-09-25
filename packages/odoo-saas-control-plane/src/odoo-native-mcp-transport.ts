import { ValidationError } from "@openbeatz/integration-core";
import type {
  McpClientInfo,
  McpInitializeResult,
  McpToolCallResult,
  McpToolDefinition
} from "@openbeatz/odoo-mcp";
import type {
  OdooJsonValue,
  OdooOperationRequest,
  OdooTransportCapabilities
} from "@openbeatz/odoo-client";
import { parseOdooOperationRequest } from "@openbeatz/odoo-client";
import { type OdooSaasPolicy, parseOdooSaasPolicy } from "./contracts.js";

const requestFields = (policy: OdooSaasPolicy): readonly string[] => [
  policy.requestCapabilityField,
  policy.requestCampaignField,
  policy.requestStatusField,
  "create_uid"
];
const proposalFields = (policy: OdooSaasPolicy): readonly string[] => [
  policy.requestStatusField,
  policy.requestApprovalField,
  policy.requestProposalField,
  policy.requestEvidenceField,
  policy.requestSuggestedActionsField,
  policy.requestProviderField,
  policy.requestCorrelationField
];
const sameValues = (actual: readonly string[], expected: readonly string[]): boolean =>
  actual.length === expected.length && actual.every((value, index) => value === expected[index]);
const exactKeys = (
  value: Readonly<Record<string, unknown>>,
  expected: readonly string[]
): boolean => sameValues(Object.keys(value).sort(), [...expected].sort());
const domainForId = (id: number): string => JSON.stringify([["id", "=", id]]);
const isUnknownArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  isUnknownArray(value) && value.every((item) => typeof item === "string");

export interface OdooSaasNativeMcpClient {
  initialize(clientInfo: McpClientInfo): Promise<McpInitializeResult>;
  listTools(): Promise<readonly McpToolDefinition[]>;
  callTool(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<McpToolCallResult>;
}

export interface OdooSaasNativeMcpTransportOptions {
  readonly client: OdooSaasNativeMcpClient;
  readonly policy: OdooSaasPolicy;
}

/**
 * Adapts the native Odoo MCP tools to the fixed Odoo Online Campaign Studio contract. It is not a
 * generic MCP adapter: all models, fields, methods and update values are checked before any MCP
 * call, and only an aggregate campaign context plus a reviewable proposal can cross this boundary.
 */
export class OdooSaasNativeMcpTransport {
  public readonly kind = "native-mcp" as const;
  private readonly policy: OdooSaasPolicy;
  private initialization: Promise<void> | undefined;

  public constructor(private readonly options: OdooSaasNativeMcpTransportOptions) {
    this.policy = parseOdooSaasPolicy(options.policy);
  }

  public async discoverCapabilities(): Promise<OdooTransportCapabilities> {
    await this.ensureInitialized();
    return {
      transport: this.kind,
      supportsNamedArguments: true,
      supportsSessionAuthentication: false,
      supportsApiKeyAuthentication: true
    };
  }

  /**
   * Verifies both native MCP search contracts used by the worker without reading a record. Odoo
   * record identifiers are strictly positive, so `id = 0` cannot select a Studio request or
   * campaign.
   */
  public async preflightRead(): Promise<void> {
    await this.ensureInitialized();
    await this.preflightSearch(this.policy.requestModel, requestFields(this.policy));
    await this.preflightSearch(this.policy.campaignModel, this.policy.campaignFields);
  }

  private async preflightSearch(
    model: "x_openbeatz_ai_request" | "mailing.mailing",
    fields: readonly string[]
  ): Promise<void> {
    const result = await this.options.client.callTool("ai_tool_search", {
      model_name: model,
      domain: domainForId(0),
      fields: [...fields],
      limit: 1
    });
    if (this.records(result, fields).length !== 0)
      throw new ValidationError("Odoo native MCP readiness read unexpectedly returned a record");
  }

  public async execute<T = unknown>(input: OdooOperationRequest): Promise<T> {
    const request = parseOdooOperationRequest(input);
    await this.ensureInitialized();
    if (request.model === this.policy.requestModel && request.method === "read")
      return (await this.read(request, requestFields(this.policy), this.policy.requestModel)) as T;
    if (request.model === this.policy.campaignModel && request.method === "read")
      return (await this.read(request, this.policy.campaignFields, this.policy.campaignModel)) as T;
    if (request.model === this.policy.requestModel && request.method === "write")
      return (await this.writeProposal(request)) as T;
    throw new ValidationError("Odoo operation is not allowed by the native MCP campaign policy");
  }

  private async ensureInitialized(): Promise<void> {
    this.initialization ??= (async () => {
      await this.options.client.initialize({
        name: "openbeatz-odoo-saas-control-plane",
        version: "0.1.0"
      });
      const tools = await this.options.client.listTools();
      const available = new Set(tools.map((tool) => tool.name));
      for (const required of ["ai_tool_search", "ai_tool_update_records"]) {
        if (!available.has(required))
          throw new ValidationError(`Odoo native MCP does not provide required tool: ${required}`);
      }
    })();
    return this.initialization;
  }

  private async read(
    request: OdooOperationRequest,
    expectedFields: readonly string[],
    expectedModel: "x_openbeatz_ai_request" | "mailing.mailing"
  ): Promise<unknown[]> {
    const id = this.oneId(request, ["ids", "fields"]);
    const fields = this.fields(request);
    if (!sameValues(fields, expectedFields))
      throw new ValidationError("Odoo native MCP read fields are not allowed by campaign policy");
    const result = await this.options.client.callTool("ai_tool_search", {
      model_name: expectedModel,
      domain: domainForId(id),
      fields: [...expectedFields],
      limit: 1
    });
    return this.records(result, expectedFields);
  }

  private async writeProposal(request: OdooOperationRequest): Promise<true> {
    const id = this.oneId(request, ["ids", "values"]);
    const values = request.kwargs?.values;
    if (
      typeof values !== "object" ||
      values === null ||
      Array.isArray(values) ||
      !exactKeys(values as Readonly<Record<string, unknown>>, proposalFields(this.policy))
    )
      throw new ValidationError(
        "Odoo native MCP proposal write fields are not allowed by campaign policy"
      );
    const proposal = values as Readonly<Record<string, OdooJsonValue>>;
    const changes = proposalFields(this.policy).map((field) => {
      const value = proposal[field];
      if (typeof value !== "string")
        throw new ValidationError("Odoo native MCP proposal values must be strings");
      return { field, value };
    });
    const result = await this.options.client.callTool("ai_tool_update_records", {
      explanation: "OpenBeatz Control Plane writes a reviewable proposal only.",
      preview_menus: [],
      updates: [
        {
          model_name: this.policy.requestModel,
          domain: domainForId(id),
          changes
        }
      ]
    });
    if (result.isError === true)
      throw new ValidationError("Odoo native MCP rejected proposal write");
    return true;
  }

  private oneId(request: OdooOperationRequest, expectedKeys: readonly string[]): number {
    if (
      request.args !== undefined ||
      request.kwargs === undefined ||
      !exactKeys(request.kwargs, expectedKeys)
    )
      throw new ValidationError("Odoo native MCP operation has unsupported arguments");
    const ids = request.kwargs.ids;
    if (
      !Array.isArray(ids) ||
      ids.length !== 1 ||
      typeof ids[0] !== "number" ||
      !Number.isInteger(ids[0]) ||
      ids[0] <= 0
    )
      throw new ValidationError(
        "Odoo native MCP operation requires exactly one positive record ID"
      );
    return ids[0];
  }

  private fields(request: OdooOperationRequest): readonly string[] {
    const fields = request.kwargs?.fields;
    if (!isStringArray(fields))
      throw new ValidationError("Odoo native MCP read requires an explicit field list");
    return fields;
  }

  private records(result: McpToolCallResult, allowedFields: readonly string[]): unknown[] {
    if (result.isError === true)
      throw new ValidationError("Odoo native MCP rejected aggregate read");
    const structured = isUnknownArray(result.structuredContent)
      ? result.structuredContent
      : this.recordsFromText(result);
    const allowed = new Set([...allowedFields, "id"]);
    return structured.map((value) => {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        throw new ValidationError("Odoo native MCP returned an invalid record response");
      const record = value as Readonly<Record<string, unknown>>;
      if (Object.keys(record).some((field) => !allowed.has(field)))
        throw new ValidationError("Odoo native MCP returned an unexpected field");
      return record;
    });
  }

  private recordsFromText(result: McpToolCallResult): unknown[] {
    const text = result.content
      .filter((item) => item.type === "text" && typeof item.text === "string")
      .map((item) => item.text)
      .join("\n");
    try {
      const value: unknown = JSON.parse(text);
      // Odoo's native tool serializes this exact, data-free string for an empty search instead of
      // `[]`. Do not broaden this exception: every other non-array JSON response fails closed.
      if (typeof value === "string" && /^No records found\.?$/i.test(value.trim())) return [];
      if (!isUnknownArray(value)) throw new Error("not an array");
      return value;
    } catch {
      throw new ValidationError("Odoo native MCP returned an invalid record response");
    }
  }
}

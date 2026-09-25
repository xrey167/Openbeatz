import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { OdooJson2TransportError } from "@openbeatz/odoo-client";
import { z } from "zod";
import { type OdooSaasPolicy, parseOdooSaasPolicy } from "./contracts.js";

const httpsUrl = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:", {
    message: "Odoo URL must use HTTPS"
  });

const livePreflightConfigSchema = z
  .object({
    odooUrl: httpsUrl,
    odooDatabase: z.string().trim().min(1).optional(),
    odooBotApiKey: z.string().trim().min(1),
    policy: z.unknown()
  })
  .strict();

export interface OdooSaasJson2LivePreflightConfig {
  readonly odooUrl: string;
  readonly odooDatabase?: string | undefined;
  /** Odoo transport credential; it is intentionally never included in a report. */
  readonly odooBotApiKey: string;
  readonly policy: OdooSaasPolicy;
}

const parseJson = (value: string | undefined, label: string): unknown => {
  try {
    return JSON.parse(value ?? "");
  } catch (error) {
    throw new ValidationError(`${label} must be valid JSON`, error);
  }
};

/**
 * Parses only the minimum configuration needed for a real, non-mutating Odoo JSON-2 probe.
 * Provider, OIDC, webhook, and persistent-store secrets are deliberately not required here.
 */
export const parseOdooSaasJson2LivePreflightConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): OdooSaasJson2LivePreflightConfig => {
  const raw = parseWithSchema(
    livePreflightConfigSchema,
    {
      odooUrl: environment.OPENBEATZ_ODOO_URL,
      odooDatabase: environment.OPENBEATZ_ODOO_DATABASE,
      odooBotApiKey: environment.OPENBEATZ_ODOO_BOT_API_KEY,
      policy: parseJson(environment.OPENBEATZ_AI_ODOO_POLICY_JSON, "Odoo SaaS policy")
    },
    "Odoo SaaS JSON-2 live preflight configuration"
  );
  return { ...raw, policy: parseOdooSaasPolicy(raw.policy) };
};

type RequiredPermission = "requestRead" | "requestWrite" | "campaignRead";
type ForbiddenPermission =
  "requestCreate" | "requestUnlink" | "campaignCreate" | "campaignWrite" | "campaignUnlink";

export interface OdooSaasJson2LivePreflightTransport {
  execute(
    input:
      | {
          readonly model: "x_openbeatz_ai_request" | "mailing.mailing";
          readonly method: "has_access";
          readonly kwargs: {
            readonly ids: readonly [];
            readonly operation: "create" | "read" | "write" | "unlink";
          };
        }
      | {
          readonly model: "x_openbeatz_ai_request" | "mailing.mailing";
          readonly method: "fields_get";
          readonly kwargs: {
            readonly allfields: readonly string[];
            readonly attributes: readonly ["type", "relation", "readonly"];
          };
        }
  ): Promise<unknown>;
}

const fieldMetadataSchema = z.record(
  z.string(),
  z
    .object({
      type: z.string().min(1),
      relation: z.string().optional(),
      readonly: z.boolean().optional()
    })
    .passthrough()
);

export const odooSaasJson2LivePreflightReportSchema = z
  .object({
    status: z.literal("ready"),
    odoo: z.object({ origin: z.string().url(), databaseConfigured: z.boolean() }).strict(),
    permissions: z
      .object({
        requestRead: z.literal(true),
        requestWrite: z.literal(true),
        campaignRead: z.literal(true),
        requestCreate: z.literal(false),
        requestUnlink: z.literal(false),
        campaignCreate: z.literal(false),
        campaignWrite: z.literal(false),
        campaignUnlink: z.literal(false)
      })
      .strict()
  })
  .strict();

export type OdooSaasJson2LivePreflightReport = z.infer<
  typeof odooSaasJson2LivePreflightReportSchema
>;

/**
 * Deliberately low-cardinality, non-sensitive failure codes suitable for CLI output, health
 * alerts, and deployment runbooks. No API key, request body, server response, or model data is
 * represented here.
 */
export type OdooSaasJson2LivePreflightFailureCode =
  | "odoo_json2_endpoint_not_found"
  | "odoo_json2_unauthorized"
  | "odoo_json2_timeout"
  | "odoo_json2_network_unavailable"
  | "odoo_json2_protocol_error"
  | "odoo_json2_request_failed"
  | "odoo_json2_permission_missing"
  | "odoo_json2_excessive_permission"
  | "configuration_or_policy_invalid"
  | "unknown";

export class OdooSaasJson2PermissionError extends ValidationError {
  public constructor(public readonly kind: "missing" | "excessive") {
    super(
      kind === "missing"
        ? "Odoo bot lacks a required model permission"
        : "Odoo bot has a model permission outside the campaign-assistance policy"
    );
    this.name = "OdooSaasJson2PermissionError";
  }
}

export const classifyOdooSaasJson2LivePreflightFailure = (
  error: unknown
): OdooSaasJson2LivePreflightFailureCode => {
  if (error instanceof OdooSaasJson2PermissionError)
    return error.kind === "missing"
      ? "odoo_json2_permission_missing"
      : "odoo_json2_excessive_permission";
  if (error instanceof OdooJson2TransportError) {
    if (error.status === 404) return "odoo_json2_endpoint_not_found";
    if (error.kind === "authorization") return "odoo_json2_unauthorized";
    if (error.kind === "timeout") return "odoo_json2_timeout";
    if (error.kind === "network") return "odoo_json2_network_unavailable";
    if (error.kind === "protocol") return "odoo_json2_protocol_error";
    return "odoo_json2_request_failed";
  }
  if (error instanceof ValidationError) return "configuration_or_policy_invalid";
  return "unknown";
};

export const parseOdooSaasJson2LivePreflightReport = (
  input: unknown
): OdooSaasJson2LivePreflightReport => odooSaasJson2LivePreflightReportSchema.parse(input);

export const isOdooSaasJson2LivePreflightReport = (
  input: unknown
): input is OdooSaasJson2LivePreflightReport =>
  odooSaasJson2LivePreflightReportSchema.safeParse(input).success;

const permissionChecks: readonly {
  readonly permission: RequiredPermission | ForbiddenPermission;
  readonly model: "x_openbeatz_ai_request" | "mailing.mailing";
  readonly operation: "create" | "read" | "write" | "unlink";
  readonly expected: boolean;
}[] = [
  { permission: "requestRead", model: "x_openbeatz_ai_request", operation: "read", expected: true },
  {
    permission: "requestWrite",
    model: "x_openbeatz_ai_request",
    operation: "write",
    expected: true
  },
  { permission: "campaignRead", model: "mailing.mailing", operation: "read", expected: true },
  {
    permission: "requestCreate",
    model: "x_openbeatz_ai_request",
    operation: "create",
    expected: false
  },
  {
    permission: "requestUnlink",
    model: "x_openbeatz_ai_request",
    operation: "unlink",
    expected: false
  },
  { permission: "campaignCreate", model: "mailing.mailing", operation: "create", expected: false },
  { permission: "campaignWrite", model: "mailing.mailing", operation: "write", expected: false },
  { permission: "campaignUnlink", model: "mailing.mailing", operation: "unlink", expected: false }
];

/**
 * Probes the exact Odoo Online ACL and field surface needed by the fixed Campaign Studio workflow.
 * It sends configured technical field names, but no record IDs, search domains, content, or mutations.
 */
export const runOdooSaasJson2LivePreflight = async (input: {
  readonly transport: OdooSaasJson2LivePreflightTransport;
  readonly policy: OdooSaasPolicy;
  readonly odooUrl: string;
  readonly databaseConfigured: boolean;
}): Promise<OdooSaasJson2LivePreflightReport> => {
  const policy = parseOdooSaasPolicy(input.policy);
  const permissions: Record<string, boolean> = {};
  for (const check of permissionChecks) {
    const allowed = await input.transport.execute({
      model: check.model,
      method: "has_access",
      kwargs: { ids: [], operation: check.operation }
    });
    if (typeof allowed !== "boolean")
      throw new ValidationError("Odoo model permission check returned a non-boolean result");
    if (allowed !== check.expected)
      throw new OdooSaasJson2PermissionError(check.expected ? "missing" : "excessive");
    permissions[check.permission] = allowed;
  }

  const requestFields = [
    "create_uid",
    policy.requestCapabilityField,
    policy.requestCampaignField,
    policy.requestStatusField,
    policy.requestApprovalField,
    policy.requestProposalField,
    policy.requestEvidenceField,
    policy.requestSuggestedActionsField,
    policy.requestProviderField,
    policy.requestCorrelationField
  ];
  for (const [model, fields] of [
    [policy.requestModel, requestFields],
    [policy.campaignModel, policy.campaignFields]
  ] as const) {
    const result = fieldMetadataSchema.safeParse(
      await input.transport.execute({
        model,
        method: "fields_get",
        kwargs: { allfields: fields, attributes: ["type", "relation", "readonly"] }
      })
    );
    if (!result.success || fields.some((field) => result.data[field] === undefined))
      throw new ValidationError(`Odoo ${model} is missing required field metadata`);
    if (model === policy.requestModel) {
      const expectedTypes = [
        ["create_uid", "many2one"],
        [policy.requestCapabilityField, "char"],
        [policy.requestCampaignField, "many2one"],
        [policy.requestStatusField, "selection"],
        [policy.requestApprovalField, "selection"],
        [policy.requestProposalField, "text"],
        [policy.requestEvidenceField, "text"],
        [policy.requestSuggestedActionsField, "text"],
        [policy.requestProviderField, "char"],
        [policy.requestCorrelationField, "char"]
      ] as const;
      if (expectedTypes.some(([field, type]) => result.data[field]?.type !== type))
        throw new ValidationError("Odoo AI request field has the wrong type");
      if (
        result.data.create_uid?.relation !== "res.users" ||
        result.data[policy.requestCampaignField]?.relation !== policy.campaignModel
      )
        throw new ValidationError("Odoo AI request relation field points to the wrong model");
      const writableFields = [
        policy.requestStatusField,
        policy.requestApprovalField,
        policy.requestProposalField,
        policy.requestEvidenceField,
        policy.requestSuggestedActionsField,
        policy.requestProviderField,
        policy.requestCorrelationField
      ];
      if (writableFields.some((field) => result.data[field]?.readonly !== false))
        throw new ValidationError("Odoo AI request proposal target is read-only");
    } else if (
      policy.campaignFields.some(
        (field) =>
          result.data[field]?.type !==
          (field === "state" || field === "mailing_type" ? "selection" : "integer")
      )
    ) {
      throw new ValidationError("Odoo campaign aggregate field has the wrong type");
    }
  }
  return parseOdooSaasJson2LivePreflightReport({
    status: "ready",
    odoo: { origin: new URL(input.odooUrl).origin, databaseConfigured: input.databaseConfigured },
    permissions
  });
};

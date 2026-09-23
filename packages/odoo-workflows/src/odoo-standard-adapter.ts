import {
  externalIdentitySchema,
  IdentityResolutionError,
  isExternalIdentityRegistry,
  isWithSchema,
  parseWithSchema,
  type ExternalIdentity,
  type ExternalIdentityRegistry
} from "@openbeatz/integration-core";
import { z } from "zod";
import {
  OdooApiError,
  OdooModelService,
  type OdooClient,
  type OdooDomain,
  type OdooFields,
  type OdooId,
  type OdooPagination
} from "@openbeatz/odoo-client";

export interface OdooStandardModelNames {
  readonly contacts: string;
  readonly productTemplates: string;
  readonly productVariants: string;
  readonly projects: string;
  readonly tasks: string;
  readonly analyticAccounts: string;
  readonly budgets: string;
  readonly budgetLines: string;
  readonly vendorBills: string;
}

export const odooStandardModelNames: OdooStandardModelNames = {
  contacts: "res.partner",
  productTemplates: "product.template",
  productVariants: "product.product",
  projects: "project.project",
  tasks: "project.task",
  analyticAccounts: "account.analytic.account",
  budgets: "crossovered.budget",
  budgetLines: "crossovered.budget.lines",
  vendorBills: "account.move"
};
export const odooStandardModelNamesSchema = z.object({
  contacts: z.string().min(1), productTemplates: z.string().min(1), productVariants: z.string().min(1),
  projects: z.string().min(1), tasks: z.string().min(1), analyticAccounts: z.string().min(1),
  budgets: z.string().min(1), budgetLines: z.string().min(1), vendorBills: z.string().min(1)
});
export const parseOdooStandardModelNames = (input: unknown): OdooStandardModelNames =>
  parseWithSchema(odooStandardModelNamesSchema, input, "Odoo standard model names");
export const isOdooStandardModelNames = isWithSchema<OdooStandardModelNames>(odooStandardModelNamesSchema);

export interface OdooStandardAdapterOptions {
  /** Durable source of truth for external IDs. A database/custom Odoo model is required in production. */
  readonly identities: ExternalIdentityRegistry;
  readonly models?: Partial<OdooStandardModelNames>;
}
export const isOdooStandardAdapterOptions = (input: unknown): input is OdooStandardAdapterOptions => {
  const value = input as Partial<OdooStandardAdapterOptions> | null;
  return typeof value === "object" && value !== null && isExternalIdentityRegistry(value.identities) &&
    (value.models === undefined || odooStandardModelNamesSchema.partial().safeParse(value.models).success);
};

export interface ExternalUpsertInput {
  /** Stored only in the identity registry, never in a native Odoo field. */
  readonly externalReference: string;
  readonly source?: string;
  readonly entityType?: string;
}
export const externalUpsertInputSchema = z.object({ externalReference: z.string().trim().min(1), source: z.string().trim().min(1).optional(), entityType: z.string().trim().min(1).optional() });
export const parseExternalUpsertInput = (input: unknown): ExternalUpsertInput => parseWithSchema(externalUpsertInputSchema, input, "External upsert input") as ExternalUpsertInput;
export const isExternalUpsertInput = isWithSchema<ExternalUpsertInput>(externalUpsertInputSchema as z.ZodType<ExternalUpsertInput>);
export interface UpsertContactInput extends ExternalUpsertInput {
  readonly name: string;
  readonly email?: string;
  readonly phone?: string;
  readonly companyType?: "company" | "person";
  readonly values?: OdooFields;
}
export const upsertContactInputSchema = externalUpsertInputSchema.extend({ name: z.string().trim().min(1), email: z.string().email().optional(), phone: z.string().min(1).optional(), companyType: z.enum(["company", "person"]).optional(), values: z.record(z.string(), z.unknown()).optional() });
export const parseUpsertContactInput = (input: unknown): UpsertContactInput => parseWithSchema(upsertContactInputSchema, input, "Odoo contact upsert") as UpsertContactInput;
export const isUpsertContactInput = isWithSchema<UpsertContactInput>(upsertContactInputSchema as z.ZodType<UpsertContactInput>);
export interface UpsertProductInput extends ExternalUpsertInput {
  readonly name: string;
  readonly saleOk?: boolean;
  readonly purchaseOk?: boolean;
  readonly values?: OdooFields;
}
export const upsertProductInputSchema = externalUpsertInputSchema.extend({ name: z.string().trim().min(1), saleOk: z.boolean().optional(), purchaseOk: z.boolean().optional(), values: z.record(z.string(), z.unknown()).optional() });
export const parseUpsertProductInput = (input: unknown): UpsertProductInput => parseWithSchema(upsertProductInputSchema, input, "Odoo product upsert") as UpsertProductInput;
export const isUpsertProductInput = isWithSchema<UpsertProductInput>(upsertProductInputSchema as z.ZodType<UpsertProductInput>);
export interface UpsertProjectInput extends ExternalUpsertInput {
  readonly name: string;
  readonly partnerId?: OdooId;
  readonly values?: OdooFields;
}
export const upsertProjectInputSchema = externalUpsertInputSchema.extend({ name: z.string().trim().min(1), partnerId: z.number().int().positive().optional(), values: z.record(z.string(), z.unknown()).optional() });
export const parseUpsertProjectInput = (input: unknown): UpsertProjectInput => parseWithSchema(upsertProjectInputSchema, input, "Odoo project upsert") as UpsertProjectInput;
export const isUpsertProjectInput = isWithSchema<UpsertProjectInput>(upsertProjectInputSchema as z.ZodType<UpsertProjectInput>);
export interface BudgetInput {
  readonly name: string;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly values?: OdooFields;
}
export interface BudgetLineInput {
  readonly budgetId: OdooId;
  readonly analyticAccountId: OdooId;
  readonly plannedAmount: number;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly generalBudgetId?: OdooId;
  readonly values?: OdooFields;
}

export const odooCapabilityReasonSchema = z.enum([
  "model_missing",
  "field_missing",
  "access_denied",
  "remote_error"
]);
export type OdooCapabilityReason = z.infer<typeof odooCapabilityReasonSchema>;
export const parseOdooCapabilityReason = (input: unknown): OdooCapabilityReason => parseWithSchema(odooCapabilityReasonSchema, input, "Odoo capability reason");
export const isOdooCapabilityReason = isWithSchema<OdooCapabilityReason>(odooCapabilityReasonSchema);
export const odooCapabilitySchema = z.object({
  available: z.boolean(),
  model: z.string(),
  requiredFields: z.array(z.string()),
  requiredAccess: z.array(z.enum(["read", "create", "write"])),
  reason: odooCapabilityReasonSchema.optional(),
  missingFields: z.array(z.string()).optional(),
  deniedAccess: z.array(z.enum(["read", "create", "write"])).optional(),
  detail: z.string().optional()
});
export type OdooCapability = z.infer<typeof odooCapabilitySchema>;
export const parseOdooCapability = (input: unknown): OdooCapability => parseWithSchema(odooCapabilitySchema, input, "Odoo capability");
export const isOdooCapability = isWithSchema<OdooCapability>(odooCapabilitySchema);
export const odooCapabilityReportSchema = z.object({
  ready: z.boolean(),
  capabilities: z.record(z.string(), odooCapabilitySchema)
});
export type OdooCapabilityReport = z.infer<typeof odooCapabilityReportSchema>;
export const parseOdooCapabilityReport = (input: unknown): OdooCapabilityReport => parseWithSchema(odooCapabilityReportSchema, input, "Odoo capability report");
export const isOdooCapabilityReport = isWithSchema<OdooCapabilityReport>(odooCapabilityReportSchema);

type AccessOperation = "read" | "create" | "write";
type CapabilityTarget = {
  readonly key: string;
  readonly model: string;
  readonly fields: readonly string[];
  readonly access: readonly AccessOperation[];
  readonly required: boolean;
};
const isMissingModel = (error: unknown): boolean =>
  error instanceof OdooApiError &&
  error.kind === "remote" &&
  /(?:model|object).*(?:not found|does not exist|unknown)|KeyError/i.test(error.message);
const isAccessError = (error: unknown): boolean =>
  error instanceof OdooApiError &&
  (error.kind === "authorization" ||
    /access(?:error)?|not allowed|permission/i.test(error.message));

/** High-level mappings for standard Odoo modules. External identity stays outside mutable Odoo business fields. */
export class OdooStandardAdapter {
  private readonly names: OdooStandardModelNames;

  public constructor(
    private readonly client: OdooClient,
    private readonly options: OdooStandardAdapterOptions
  ) {
    this.names = { ...odooStandardModelNames, ...options.models };
  }

  public readonly crm = {
    upsertContact: async (input: UpsertContactInput): Promise<OdooId> =>
      this.upsert(this.names.contacts, this.identity(input, "contact"), {
        name: input.name,
        ...(input.email === undefined ? {} : { email: input.email }),
        ...(input.phone === undefined ? {} : { phone: input.phone }),
        ...(input.companyType === undefined ? {} : { company_type: input.companyType }),
        ...input.values
      }),
    searchContacts: (domain: OdooDomain = [], fields?: readonly string[], page?: OdooPagination) =>
      this.service(this.names.contacts).searchRead(domain, fields, page)
  };
  public readonly products = {
    upsertTemplate: async (input: UpsertProductInput): Promise<OdooId> =>
      this.upsert(this.names.productTemplates, this.identity(input, "product"), {
        name: input.name,
        ...(input.saleOk === undefined ? {} : { sale_ok: input.saleOk }),
        ...(input.purchaseOk === undefined ? {} : { purchase_ok: input.purchaseOk }),
        ...input.values
      }),
    searchTemplates: (domain: OdooDomain = [], fields?: readonly string[], page?: OdooPagination) =>
      this.service(this.names.productTemplates).searchRead(domain, fields, page),
    variants: () => this.service(this.names.productVariants)
  };
  public readonly planning = {
    upsertProject: async (input: UpsertProjectInput): Promise<OdooId> =>
      this.upsert(this.names.projects, this.identity(input, "project"), {
        name: input.name,
        ...(input.partnerId === undefined ? {} : { partner_id: input.partnerId }),
        ...input.values
      }),
    projects: () => this.service(this.names.projects),
    tasks: () => this.service(this.names.tasks),
    createAnalyticAccount: (values: OdooFields): Promise<OdooId> =>
      this.service(this.names.analyticAccounts).create(values),
    analyticAccounts: () => this.service(this.names.analyticAccounts)
  };
  public readonly budgeting = {
    createBudget: (input: BudgetInput): Promise<OdooId> =>
      this.service(this.names.budgets).create({
        name: input.name,
        date_from: input.dateFrom,
        date_to: input.dateTo,
        ...input.values
      }),
    createBudgetLine: (input: BudgetLineInput): Promise<OdooId> =>
      this.service(this.names.budgetLines).create({
        crossovered_budget_id: input.budgetId,
        analytic_account_id: input.analyticAccountId,
        planned_amount: input.plannedAmount,
        date_from: input.dateFrom,
        date_to: input.dateTo,
        ...(input.generalBudgetId === undefined
          ? {}
          : { general_budget_id: input.generalBudgetId }),
        ...input.values
      }),
    budgets: () => this.service(this.names.budgets),
    budgetLines: () => this.service(this.names.budgetLines),
    vendorBills: () => this.service(this.names.vendorBills)
  };

  /** Non-throwing pre-flight report for model, field, and permission requirements. */
  public async verifyCapabilities(): Promise<OdooCapabilityReport> {
    const targets: readonly CapabilityTarget[] = [
      {
        key: "contacts",
        model: this.names.contacts,
        fields: ["name"],
        access: ["read", "create", "write"],
        required: true
      },
      {
        key: "products",
        model: this.names.productTemplates,
        fields: ["name", "sale_ok", "purchase_ok"],
        access: ["read", "create", "write"],
        required: true
      },
      {
        key: "projects",
        model: this.names.projects,
        fields: ["name"],
        access: ["read", "create", "write"],
        required: true
      },
      {
        key: "analyticAccounts",
        model: this.names.analyticAccounts,
        fields: ["name"],
        access: ["read", "create"],
        required: false
      },
      {
        key: "budgets",
        model: this.names.budgets,
        fields: ["name", "date_from", "date_to"],
        access: ["read", "create"],
        required: false
      },
      {
        key: "budgetLines",
        model: this.names.budgetLines,
        fields: ["crossovered_budget_id", "analytic_account_id", "planned_amount"],
        access: ["read", "create"],
        required: false
      }
    ];
    const entries = await Promise.all(
      targets.map(async (target) => [target.key, await this.checkCapability(target)] as const)
    );
    const capabilities = Object.fromEntries(entries);
    return odooCapabilityReportSchema.parse({
      ready: targets
        .filter((target) => target.required)
        .every((target) => capabilities[target.key]?.available === true),
      capabilities
    });
  }

  private async checkCapability(target: CapabilityTarget): Promise<OdooCapability> {
    try {
      const metadata = await this.client.models.fieldsGet(target.model, target.fields);
      const missingFields = target.fields.filter((field) => !(field in metadata));
      if (missingFields.length > 0)
        return {
          available: false,
          model: target.model,
          requiredFields: [...target.fields],
          requiredAccess: [...target.access],
          reason: "field_missing",
          missingFields
        };
      const results = await Promise.all(
        target.access.map(
          async (operation) =>
            [
              operation,
              await this.client.models.checkAccessRights(target.model, operation)
            ] as const
        )
      );
      const deniedAccess = results
        .filter(([, allowed]) => !allowed)
        .map(([operation]) => operation);
      if (deniedAccess.length > 0)
        return {
          available: false,
          model: target.model,
          requiredFields: [...target.fields],
          requiredAccess: [...target.access],
          reason: "access_denied",
          deniedAccess
        };
      return {
        available: true,
        model: target.model,
        requiredFields: [...target.fields],
        requiredAccess: [...target.access]
      };
    } catch (error) {
      return {
        available: false,
        model: target.model,
        requiredFields: [...target.fields],
        requiredAccess: [...target.access],
        reason: isMissingModel(error)
          ? "model_missing"
          : isAccessError(error)
            ? "access_denied"
            : "remote_error",
        detail: error instanceof Error ? error.message : "Unknown capability check failure"
      };
    }
  }
  private service(model: string): OdooModelService {
    return new OdooModelService(this.client, model);
  }
  private identity(input: ExternalUpsertInput, defaultEntityType: string): ExternalIdentity {
    return externalIdentitySchema.parse({
      source: input.source ?? "external",
      entityType: input.entityType ?? defaultEntityType,
      externalId: input.externalReference
    });
  }
  private async upsert(
    model: string,
    identity: ExternalIdentity,
    values: OdooFields
  ): Promise<OdooId> {
    const mapping = await this.options.identities.resolve(identity);
    if (mapping !== undefined) {
      if (mapping.targetModel !== model)
        throw new IdentityResolutionError(
          `External identity ${identity.source}/${identity.entityType}/${identity.externalId} resolves to ${mapping.targetModel}, not ${model}`
        );
      await this.client.models.write(model, [mapping.targetId], values);
      return mapping.targetId;
    }
    const targetId = await this.client.models.create(model, values);
    const now = new Date().toISOString();
    await this.options.identities.bind({
      ...identity,
      targetModel: model,
      targetId,
      createdAt: now,
      updatedAt: now
    });
    return targetId;
  }
}

export const createOdooStandardAdapter = (
  client: OdooClient,
  options: OdooStandardAdapterOptions
): OdooStandardAdapter => new OdooStandardAdapter(client, options);

/** Stable public API for Odoo-specific integration workflows. */
export {
  createOdooStandardAdapter,
  OdooStandardAdapter,
  odooStandardModelNames,
  odooCapabilityReasonSchema,
  odooCapabilitySchema,
  odooCapabilityReportSchema,
  type BudgetInput,
  type BudgetLineInput,
  type ExternalUpsertInput,
  type OdooCapability,
  type OdooCapabilityReason,
  type OdooCapabilityReport,
  type OdooStandardAdapterOptions,
  type OdooStandardModelNames,
  type UpsertContactInput,
  type UpsertProductInput,
  type UpsertProjectInput
} from "./odoo-standard-adapter.js";

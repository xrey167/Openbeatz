import { isAuditSink, type AuditSink, type SyncResult } from "@openbeatz/integration-core";
import type { GetCompany, GetProduct, GetProject } from "@openbeatz/get-client";
import type {
  MarketingIngestionPort,
  MarketingIngestionResponse
} from "@openbeatz/marketing-ingestion";

export interface GetToOdooDependencies {
  readonly audit: AuditSink;
  readonly marketingIngestion: MarketingIngestionPort;
}
export const isGetToOdooDependencies = (input: unknown): input is GetToOdooDependencies => {
  const value = input as Partial<GetToOdooDependencies> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    isAuditSink(value.audit) &&
    typeof value.marketingIngestion?.ingest === "function"
  );
};

const resultFor = (response: MarketingIngestionResponse): SyncResult => {
  if (response.outcome === "accepted") return { created: 1, updated: 0, skipped: 0 };
  if (response.outcome === "updated") return { created: 0, updated: 1, skipped: 0 };
  if (response.outcome === "idempotentReplay" || response.outcome === "reviewRequired") {
    return { created: 0, updated: 0, skipped: 1 };
  }
  throw new Error(
    `Odoo marketing ingestion rejected the event: ${response.error ?? "unknown error"}`
  );
};

export class GetToOdooSync {
  public constructor(private readonly dependencies: GetToOdooDependencies) {
    if (!isGetToOdooDependencies(dependencies))
      throw new TypeError("Invalid GET-to-Odoo dependencies");
  }

  public async syncProject(project: GetProject, correlationId: string): Promise<SyncResult> {
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "get.project.sync",
      outcome: "started",
      subjectType: "project",
      subjectId: project.id
    });
    try {
      if (!project.beginDate || !project.endDate) {
        throw new TypeError(
          "GET project requires beginDate and endDate for an Odoo event projection"
        );
      }
      const response = await this.dependencies.marketingIngestion.ingest({
        source: "get",
        entityType: "event",
        externalId: project.id,
        occurredAt: project.updateDate,
        correlationId,
        versionOrHash: `get:project:${project.id}:${project.updateDate}`,
        data: {
          name: project.name ?? `GET project ${project.id}`,
          startsAt: project.beginDate,
          endsAt: project.endDate
        }
      });
      const result = resultFor(response);
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.project.sync",
        outcome: "succeeded",
        subjectType: "project",
        subjectId: project.id
      });
      return result;
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.project.sync",
        outcome: "failed",
        subjectType: "project",
        subjectId: project.id
      });
      throw error;
    }
  }

  public async syncCompany(company: GetCompany, correlationId: string): Promise<SyncResult> {
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "get.company.sync",
      outcome: "started",
      subjectType: "company",
      subjectId: company.id
    });
    try {
      const response = await this.dependencies.marketingIngestion.ingest({
        source: "get",
        entityType: "organization",
        externalId: company.id,
        occurredAt: company.updateDate,
        correlationId,
        versionOrHash: `get:company:${company.id}:${company.updateDate}`,
        data: {
          name: company.name ?? `GET company ${company.id}`,
          emailVerified: false,
          ...(company.contactEmail ? { email: company.contactEmail } : {}),
          ...(company.addressStreet ? { street: company.addressStreet } : {}),
          ...(company.addressPostalCode ? { zip: company.addressPostalCode } : {}),
          ...(company.addressCity ? { city: company.addressCity } : {}),
          ...(company.vatId ? { vat: company.vatId } : {}),
          ...(company.addressCountryIso ? { countryCode: company.addressCountryIso } : {})
        }
      });
      const result = resultFor(response);
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.company.sync",
        outcome: "succeeded",
        subjectType: "company",
        subjectId: company.id
      });
      return result;
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.company.sync",
        outcome: "failed",
        subjectType: "company",
        subjectId: company.id
      });
      throw error;
    }
  }

  public async syncProduct(product: GetProduct, correlationId: string): Promise<SyncResult> {
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "get.product.sync",
      outcome: "started",
      subjectType: "product",
      subjectId: product.id
    });
    try {
      const response = await this.dependencies.marketingIngestion.ingest({
        source: "get",
        entityType: "product",
        externalId: product.id,
        occurredAt: product.updateDate,
        correlationId,
        versionOrHash: `get:product:${product.id}:${product.updateDate}`,
        data: {
          name: product.name ?? `GET product ${product.id}`,
          productType: product.type,
          ...(product.ean ? { barcode: product.ean } : {}),
          eventIdentity: {
            source: "get",
            entityType: "event",
            externalId: product.projectId
          }
        }
      });
      const result = resultFor(response);
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.product.sync",
        outcome: "succeeded",
        subjectType: "product",
        subjectId: product.id
      });
      return result;
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.product.sync",
        outcome: "failed",
        subjectType: "product",
        subjectId: product.id
      });
      throw error;
    }
  }
}

import type { AuditSink, ExternalIdMappingStore, SyncResult } from "@openbeatz/integration-core";
import type { GetProject } from "@openbeatz/get-client";
import type { OdooPartner } from "@openbeatz/odoo-client";

export interface GetToOdooDependencies {
  readonly mappings: ExternalIdMappingStore;
  readonly audit: AuditSink;
  readonly upsertPartner: (
    partner: Omit<OdooPartner, "id">,
    existingId?: string
  ) => Promise<OdooPartner>;
}

export class GetToOdooSync {
  public constructor(private readonly dependencies: GetToOdooDependencies) {}

  public async syncProject(project: GetProject, correlationId: string): Promise<SyncResult> {
    const mapping = await this.dependencies.mappings.find("get", project.id);
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "get.project.sync",
      outcome: "started",
      subjectType: "project",
      subjectId: project.id
    });
    try {
      const partner = await this.dependencies.upsertPartner(
        { externalReference: project.id, name: project.name ?? `GET project ${project.id}` },
        mapping?.internalId
      );
      await this.dependencies.mappings.upsert({
        system: "get",
        externalId: project.id,
        internalId: partner.id,
        updatedAt: new Date().toISOString()
      });
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "get.project.sync",
        outcome: "succeeded",
        subjectType: "project",
        subjectId: project.id
      });
      return mapping
        ? { created: 0, updated: 1, skipped: 0 }
        : { created: 1, updated: 0, skipped: 0 };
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
}

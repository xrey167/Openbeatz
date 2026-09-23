import type { AuditSink, ExternalIdMappingStore, SyncResult } from "@openbeatz/integration-core";
import type { OdooPartner } from "@openbeatz/odoo-client";
import type { TicketpayOrder } from "@openbeatz/ticketpay-client";

export interface TicketPayToOdooDependencies {
  readonly mappings: ExternalIdMappingStore;
  readonly audit: AuditSink;
  readonly upsertPartner: (
    partner: Omit<OdooPartner, "id">,
    existingId?: string
  ) => Promise<OdooPartner>;
}

export class TicketPayToOdooSync {
  public constructor(private readonly dependencies: TicketPayToOdooDependencies) {}

  public async syncOrder(order: TicketpayOrder, correlationId: string): Promise<SyncResult> {
    const orderId = String(order.id);
    const mapping = await this.dependencies.mappings.find("ticketpay", orderId);
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "ticketpay.order.sync",
      outcome: "started",
      subjectType: "order",
      subjectId: orderId
    });
    try {
      const partner = await this.dependencies.upsertPartner(
        { externalReference: orderId, name: `TicketPAY order ${orderId}` },
        mapping?.internalId
      );
      await this.dependencies.mappings.upsert({
        system: "ticketpay",
        externalId: orderId,
        internalId: partner.id,
        updatedAt: new Date().toISOString()
      });
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.order.sync",
        outcome: "succeeded",
        subjectType: "order",
        subjectId: orderId
      });
      return mapping
        ? { created: 0, updated: 1, skipped: 0 }
        : { created: 1, updated: 0, skipped: 0 };
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.order.sync",
        outcome: "failed",
        subjectType: "order",
        subjectId: orderId
      });
      throw error;
    }
  }
}

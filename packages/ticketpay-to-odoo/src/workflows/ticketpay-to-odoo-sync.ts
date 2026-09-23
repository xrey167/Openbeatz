import { isAuditSink, type AuditSink, type SyncResult } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  MarketingIngestionResponse
} from "@openbeatz/marketing-ingestion";
import type { TicketpayOrder } from "@openbeatz/ticketpay-client";

export interface TicketPayToOdooDependencies {
  readonly audit: AuditSink;
  readonly marketingIngestion: MarketingIngestionPort;
}
export const isTicketPayToOdooDependencies = (
  input: unknown
): input is TicketPayToOdooDependencies => {
  const value = input as Partial<TicketPayToOdooDependencies> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    isAuditSink(value.audit) &&
    typeof value.marketingIngestion?.ingest === "function"
  );
};

const resultFor = (response: MarketingIngestionResponse): SyncResult => {
  if (response.outcome === "accepted") return { created: 1, updated: 0, skipped: 0 };
  if (response.outcome === "idempotentReplay") return { created: 0, updated: 0, skipped: 1 };
  if (response.outcome === "reviewRequired") return { created: 0, updated: 0, skipped: 1 };
  throw new Error(
    `Odoo marketing ingestion rejected the event: ${response.error ?? "unknown error"}`
  );
};

const addResults = (left: SyncResult, right: SyncResult): SyncResult => ({
  created: left.created + right.created,
  updated: left.updated + right.updated,
  skipped: left.skipped + right.skipped
});

const occurredAtFor = (order: TicketpayOrder): string => {
  const occurredAt = order.updated_iso ?? order.created_iso;
  if (!occurredAt)
    throw new TypeError(
      "TicketPAY order requires updated_iso or created_iso for marketing ingestion"
    );
  return occurredAt;
};

const engagementTypeFor = (order: TicketpayOrder): "purchase" | "cancellation" => {
  const status = order.status?.trim().toLowerCase();
  return ["cancel", "canceled", "cancelled", "refund", "refunded"].includes(status ?? "")
    ? "cancellation"
    : "purchase";
};

export class TicketPayToOdooSync {
  public constructor(private readonly dependencies: TicketPayToOdooDependencies) {
    if (!isTicketPayToOdooDependencies(dependencies))
      throw new TypeError("Invalid TicketPAY-to-Odoo dependencies");
  }

  public async syncOrder(order: TicketpayOrder, correlationId: string): Promise<SyncResult> {
    const orderId = String(order.id);
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "ticketpay.order.sync",
      outcome: "started",
      subjectType: "order",
      subjectId: orderId
    });
    try {
      const occurredAt = occurredAtFor(order);
      const versionOrHash = `ticketpay:order:${orderId}:${occurredAt}:${order.status ?? ""}`;
      let result: SyncResult = { created: 0, updated: 0, skipped: 0 };
      const customerId = order.sso_user_id?.trim();
      if (customerId) {
        const contactData: Record<string, unknown> = {
          name: order.email ?? `TicketPAY customer ${customerId}`,
          emailVerified: false
        };
        if (order.email) contactData.email = order.email;
        result = addResults(
          result,
          resultFor(
            await this.dependencies.marketingIngestion.ingest({
              source: "ticketpay",
              entityType: "contact",
              externalId: customerId,
              occurredAt,
              correlationId: `${correlationId}:contact`,
              versionOrHash,
              data: contactData
            })
          )
        );
      }
      const engagementData: Record<string, unknown> = {
        engagementType: engagementTypeFor(order),
        orderExternalId: orderId
      };
      if (customerId) {
        engagementData.partnerIdentity = {
          source: "ticketpay",
          entityType: "contact",
          externalId: customerId
        };
      }
      if (order.event_id !== undefined) {
        engagementData.eventIdentity = {
          source: "ticketpay",
          entityType: "event",
          externalId: String(order.event_id)
        };
      }
      result = addResults(
        result,
        resultFor(
          await this.dependencies.marketingIngestion.ingest({
            source: "ticketpay",
            entityType: "order",
            externalId: orderId,
            occurredAt,
            correlationId: `${correlationId}:order`,
            versionOrHash,
            data: engagementData
          })
        )
      );
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.order.sync",
        outcome: "succeeded",
        subjectType: "order",
        subjectId: orderId
      });
      return result;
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

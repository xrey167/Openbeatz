import { isAuditSink, type AuditSink, type SyncResult } from "@openbeatz/integration-core";
import type {
  MarketingIngestionPort,
  MarketingIngestionResponse
} from "@openbeatz/marketing-ingestion";
import type {
  TicketpayEvent,
  TicketpayOrder,
  TicketpayProduct,
  TicketpayRecord
} from "@openbeatz/ticketpay-client";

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
  if (response.outcome === "updated") return { created: 0, updated: 1, skipped: 0 };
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

const occurredAtFor = (record: TicketpayRecord, entityName: string): string => {
  const occurredAt = record.updated_iso ?? record.created_iso;
  if (!occurredAt)
    throw new TypeError(
      `TicketPAY ${entityName} requires updated_iso or created_iso for marketing ingestion`
    );
  return occurredAt;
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
      if (order.paid === undefined) {
        throw new TypeError("TicketPAY order requires the documented paid flag");
      }
      if (!order.paid) {
        await this.dependencies.audit.record({
          occurredAt: new Date().toISOString(),
          correlationId,
          action: "ticketpay.order.sync",
          outcome: "succeeded",
          subjectType: "order",
          subjectId: orderId
        });
        return { created: 0, updated: 0, skipped: 1 };
      }
      const occurredAt = occurredAtFor(order, "order");
      const versionOrHash = `ticketpay:order:${orderId}:${occurredAt}:${order.status ?? ""}:paid=${order.paid}`;
      let result: SyncResult = { created: 0, updated: 0, skipped: 0 };
      const customerId = order.sso_user_id?.trim();
      if (customerId) {
        // TicketPAY documents the buyer address as `mail`; `email` is a legacy alias.
        const email = order.mail ?? order.email ?? undefined;
        const contactData: Record<string, unknown> = {
          name: email ?? `TicketPAY customer ${customerId}`,
          emailVerified: false
        };
        if (email) contactData.email = email;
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
        // Orders with paid=true represent a paid order snapshot. Refunds and
        // cancellations come from their own TicketPAY export resources and
        // must not be inferred from the order status text.
        engagementType: "purchase",
        orderExternalId: orderId,
        name: `TicketPAY order ${orderId}`,
        paid: true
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

  public async syncEvent(event: TicketpayEvent, correlationId: string): Promise<SyncResult> {
    const eventId = String(event.id);
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "ticketpay.event.sync",
      outcome: "started",
      subjectType: "event",
      subjectId: eventId
    });
    try {
      if (!event.start_time || !event.end_time) {
        throw new TypeError(
          "TicketPAY event requires start_time and end_time for an Odoo event projection"
        );
      }
      const occurredAt = occurredAtFor(event, "event");
      const response = await this.dependencies.marketingIngestion.ingest({
        source: "ticketpay",
        entityType: "event",
        externalId: eventId,
        occurredAt,
        correlationId,
        versionOrHash: `ticketpay:event:${eventId}:${occurredAt}`,
        data: {
          name: event.name_de ?? event.name_en ?? `TicketPAY event ${eventId}`,
          startsAt: event.start_time,
          endsAt: event.end_time
        }
      });
      const result = resultFor(response);
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.event.sync",
        outcome: "succeeded",
        subjectType: "event",
        subjectId: eventId
      });
      return result;
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.event.sync",
        outcome: "failed",
        subjectType: "event",
        subjectId: eventId
      });
      throw error;
    }
  }

  public async syncProduct(product: TicketpayProduct, correlationId: string): Promise<SyncResult> {
    const productId = String(product.id);
    await this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "ticketpay.product.sync",
      outcome: "started",
      subjectType: "product",
      subjectId: productId
    });
    try {
      const occurredAt = occurredAtFor(product, "product");
      const response = await this.dependencies.marketingIngestion.ingest({
        source: "ticketpay",
        entityType: "product",
        externalId: productId,
        occurredAt,
        correlationId,
        versionOrHash: `ticketpay:product:${productId}:${occurredAt}`,
        data: {
          name: product.name_de ?? product.name_en ?? `TicketPAY product ${productId}`,
          ...(product.type ? { productType: product.type } : {}),
          ...(product.amount_cents === undefined
            ? {}
            : { listedAmountCents: product.amount_cents }),
          ...(product.event_id === undefined
            ? {}
            : {
                eventIdentity: {
                  source: "ticketpay",
                  entityType: "event",
                  externalId: String(product.event_id)
                }
              })
        }
      });
      const result = resultFor(response);
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.product.sync",
        outcome: "succeeded",
        subjectType: "product",
        subjectId: productId
      });
      return result;
    } catch (error) {
      await this.dependencies.audit.record({
        occurredAt: new Date().toISOString(),
        correlationId,
        action: "ticketpay.product.sync",
        outcome: "failed",
        subjectType: "product",
        subjectId: productId
      });
      throw error;
    }
  }
}

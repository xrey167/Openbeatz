import { parseWithSchema } from "@openbeatz/integration-core";
import { type TicketpayRecord } from "@openbeatz/ticketpay-client";
import { z } from "zod";

export const analyticsSyncResourceSchema = z.enum([
  "shops",
  "events",
  "products",
  "campaigns",
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "shop_visitors",
  "vouchers",
  "donations",
  "fees"
]);
export type AnalyticsSyncResource = z.infer<typeof analyticsSyncResourceSchema>;
export const parseAnalyticsSyncResource = (input: unknown): AnalyticsSyncResource =>
  parseWithSchema(analyticsSyncResourceSchema, input, "Analytics sync resource");
export const isAnalyticsSyncResource = (input: unknown): input is AnalyticsSyncResource =>
  analyticsSyncResourceSchema.safeParse(input).success;

export const analyticsSyncStatusSchema = z.enum([
  "complete",
  "partial",
  "cap_suspected",
  "already-running"
]);
export type AnalyticsSyncStatus = z.infer<typeof analyticsSyncStatusSchema>;

export interface TicketpayAnalyticsPage {
  readonly total: number;
  readonly page: number;
  readonly size: number;
  readonly nextPage?: number | undefined;
  readonly items: readonly TicketpayRecord[];
}

export interface TicketpayAnalyticsPageReader {
  list(input: {
    readonly eventId: string;
    readonly page: number;
    readonly perPage: number;
    readonly resource: AnalyticsSyncResource;
  }): Promise<TicketpayAnalyticsPage>;
}

export interface TicketpayEventDiscoveryReader {
  listEvents(input: {
    readonly page: number;
    readonly perPage: number;
  }): Promise<TicketpayAnalyticsPage>;
}

export interface AnalyticsSyncProjection {
  readonly resource: AnalyticsSyncResource;
  readonly sourceId: string;
  readonly [field: string]: unknown;
}

export interface TicketpayAnalyticsProjector {
  project(
    item: TicketpayRecord,
    context: {
      readonly tenantKey: string;
      readonly resource: AnalyticsSyncResource;
      readonly eventId: string;
      readonly observedAt: string;
    }
  ): AnalyticsSyncProjection;
}

export interface AnalyticsCycleLease {
  readonly cycleId: string;
  readonly fenceToken: number;
}

export interface TicketpayAnalyticsWriter {
  beginCycle(input: {
    readonly tenantKey: string;
    readonly resource: AnalyticsSyncResource;
    readonly eventId: string;
  }): Promise<AnalyticsCycleLease | undefined>;
  writePage(input: {
    readonly cycleId: string;
    readonly fenceToken: number;
    readonly page: number;
    readonly nextPage?: number | undefined;
    readonly projections: readonly AnalyticsSyncProjection[];
  }): Promise<void>;
  publishCycle(input: {
    readonly cycleId: string;
    readonly fenceToken: number;
    readonly total: number;
    readonly processed: number;
    readonly skipped: number;
  }): Promise<void>;
  failCycle(input: {
    readonly cycleId: string;
    readonly fenceToken: number;
    readonly status: Exclude<AnalyticsSyncStatus, "complete" | "already-running">;
    readonly errorClass?: string | undefined;
  }): Promise<void>;
}

export interface TicketpayAnalyticsSyncResult {
  readonly tenantKey: string;
  readonly resource: AnalyticsSyncResource;
  readonly eventId: string;
  readonly status: AnalyticsSyncStatus;
  readonly processed: number;
  readonly skipped: number;
  readonly pages: number;
}

const DEFAULT_CAP_THRESHOLD = 10_000;

const hasMatchingEvent = (item: TicketpayRecord, eventId: string): boolean =>
  item.event_id !== undefined && String(item.event_id) === eventId;

/** Enumerates every visible TicketPAY event without applying a business allowlist. */
export const discoverTicketpayEventScopes = async (
  reader: TicketpayEventDiscoveryReader,
  options: { readonly pageSize?: number; readonly maxPages?: number } = {}
): Promise<readonly string[]> => {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 1_000;
  const eventIds = new Set<string>();
  let page = 1;
  for (let count = 0; count < maxPages; count += 1) {
    const result = await reader.listEvents({ page, perPage: pageSize });
    for (const item of result.items) {
      if (item.id !== undefined && String(item.id).trim() !== "") eventIds.add(String(item.id));
    }
    if (result.nextPage === undefined) return [...eventIds];
    page = result.nextPage;
  }
  throw new RangeError("TicketPAY event discovery exceeded the configured page budget");
};

/**
 * Persists exactly one provider page at a time and publishes only a complete scope.
 * The writer owns the durable PostgreSQL transaction, fence check, cursor and cycle state.
 */
export const syncTicketpayAnalyticsScope = async (input: {
  readonly tenantKey: string;
  readonly resource: AnalyticsSyncResource;
  readonly eventId: string;
  readonly pageSize: number;
  readonly maxPagesPerRun: number;
  readonly pages: TicketpayAnalyticsPageReader;
  readonly projector: TicketpayAnalyticsProjector;
  readonly writer: TicketpayAnalyticsWriter;
  readonly capThreshold?: number;
  readonly now?: () => Date;
}): Promise<TicketpayAnalyticsSyncResult> => {
  const lease = await input.writer.beginCycle({
    tenantKey: input.tenantKey,
    resource: input.resource,
    eventId: input.eventId
  });
  if (lease === undefined)
    return {
      tenantKey: input.tenantKey,
      resource: input.resource,
      eventId: input.eventId,
      status: "already-running",
      processed: 0,
      skipped: 0,
      pages: 0
    };

  const now = input.now ?? (() => new Date());
  const capThreshold = input.capThreshold ?? DEFAULT_CAP_THRESHOLD;
  let page = 1;
  let processed = 0;
  let skipped = 0;
  let pages = 0;
  try {
    for (; pages < input.maxPagesPerRun; pages += 1) {
      const result = await input.pages.list({
        resource: input.resource,
        eventId: input.eventId,
        page,
        perPage: input.pageSize
      });
      if (result.total >= capThreshold) {
        await input.writer.failCycle({
          cycleId: lease.cycleId,
          fenceToken: lease.fenceToken,
          status: "cap_suspected"
        });
        return {
          tenantKey: input.tenantKey,
          resource: input.resource,
          eventId: input.eventId,
          status: "cap_suspected",
          processed,
          skipped,
          pages
        };
      }

      const observedAt = now().toISOString();
      const projections: AnalyticsSyncProjection[] = [];
      for (const item of result.items) {
        if (input.resource !== "events" && !hasMatchingEvent(item, input.eventId)) {
          skipped += 1;
          continue;
        }
        projections.push(
          input.projector.project(item, {
            tenantKey: input.tenantKey,
            resource: input.resource,
            eventId: input.eventId,
            observedAt
          })
        );
      }
      await input.writer.writePage({
        cycleId: lease.cycleId,
        fenceToken: lease.fenceToken,
        page: result.page,
        ...(result.nextPage === undefined ? {} : { nextPage: result.nextPage }),
        projections
      });
      processed += projections.length;
      if (result.nextPage === undefined) {
        await input.writer.publishCycle({
          cycleId: lease.cycleId,
          fenceToken: lease.fenceToken,
          total: result.total,
          processed,
          skipped
        });
        return {
          tenantKey: input.tenantKey,
          resource: input.resource,
          eventId: input.eventId,
          status: "complete",
          processed,
          skipped,
          pages: pages + 1
        };
      }
      page = result.nextPage;
    }
    await input.writer.failCycle({
      cycleId: lease.cycleId,
      fenceToken: lease.fenceToken,
      status: "partial"
    });
    return {
      tenantKey: input.tenantKey,
      resource: input.resource,
      eventId: input.eventId,
      status: "partial",
      processed,
      skipped,
      pages
    };
  } catch (error) {
    await input.writer.failCycle({
      cycleId: lease.cycleId,
      fenceToken: lease.fenceToken,
      status: "partial",
      errorClass: error instanceof Error ? error.name : "unknown"
    });
    throw error;
  }
};

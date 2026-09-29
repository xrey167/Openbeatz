import { createHash } from "node:crypto";
import { parseSyncResult, type SyncResult } from "@openbeatz/integration-core";
import type {
  TicketpayEvent,
  TicketpayOrder,
  TicketpayPage,
  TicketpayProduct
} from "@openbeatz/ticketpay-client";
import type {
  MarketingSyncCheckpointPort,
  MarketingSyncLeasePort,
  MarketingSyncScope
} from "@openbeatz/marketing-ingestion";

export type TicketpaySyncResource = "events" | "products" | "orders";
export type TicketpaySyncItem = TicketpayEvent | TicketpayProduct | TicketpayOrder;

export interface TicketpayExportPageReader<T extends TicketpaySyncItem> {
  list(
    request: { readonly eventId: string | number; readonly page: number; readonly perPage: number },
    options?: { readonly signal?: AbortSignal | undefined }
  ): Promise<TicketpayPage<T>>;
}

export interface TicketpayExportMapper<T extends TicketpaySyncItem> {
  sync(item: T, correlationId: string): Promise<SyncResult>;
}

export interface TicketpayExportSyncOptions<T extends TicketpaySyncItem> {
  readonly resource: TicketpaySyncResource;
  readonly eventId: string | number;
  readonly pages: TicketpayExportPageReader<T>;
  readonly mapper: TicketpayExportMapper<T>;
  readonly checkpoint: MarketingSyncCheckpointPort;
  readonly lease: MarketingSyncLeasePort;
  readonly pageSize: number;
  readonly maxPagesPerRun: number;
  readonly leaseSeconds?: number;
  readonly signal?: AbortSignal;
}

export interface TicketpayExportSyncResult extends MarketingSyncScope {
  readonly status: "complete" | "partial" | "already-running";
  readonly processed: number;
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
}

const boundedInteger = (value: number, name: string, minimum: number, maximum: number): number => {
  if (!Number.isInteger(value) || value < minimum || value > maximum)
    throw new TypeError(`${name} must be an integer between ${minimum} and ${maximum}`);
  return value;
};

const ticketpayScope = (resource: TicketpaySyncResource, eventId: string | number) => {
  if (resource !== "events" && resource !== "products" && resource !== "orders")
    throw new TypeError("resource must be events, products, or orders");
  if (
    (typeof eventId !== "string" && typeof eventId !== "number") ||
    (typeof eventId === "number" && (!Number.isSafeInteger(eventId) || eventId < 1)) ||
    !String(eventId).trim()
  )
    throw new TypeError("eventId must be a non-empty string or positive safe integer");
  const normalizedId = String(eventId).trim();
  if (normalizedId.length > 500) throw new TypeError("eventId is too long");
  const digest = createHash("sha256").update(normalizedId).digest("hex");
  return {
    source: "ticketpay" as const,
    resource,
    scopeKey: `event-${digest}`,
    eventId: normalizedId
  };
};

const emptyCounts = () => ({ processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 });

const itemBelongsToEvent = (
  resource: TicketpaySyncResource,
  item: TicketpaySyncItem,
  eventId: string
) => {
  const linkedId = resource === "events" ? item.id : item.event_id;
  return linkedId !== undefined && String(linkedId) === eventId;
};

const pageFromCursor = (cursor: string | undefined): number => {
  if (cursor === undefined) return 1;
  if (!/^[1-9]\d{0,11}$/.test(cursor))
    throw new TypeError("Stored TicketPAY page cursor is invalid");
  const page = Number(cursor);
  if (!Number.isSafeInteger(page)) throw new TypeError("Stored TicketPAY page cursor is invalid");
  return page;
};

/** Executes one bounded, resumable TicketPAY export for a single explicitly selected festival event. */
export const syncTicketpayExportOnce = async <T extends TicketpaySyncItem>(
  options: TicketpayExportSyncOptions<T>
): Promise<TicketpayExportSyncResult> => {
  const pageSize = boundedInteger(options.pageSize, "pageSize", 1, 500);
  const maxPages = boundedInteger(options.maxPagesPerRun, "maxPagesPerRun", 1, 1_000);
  const leaseSeconds = boundedInteger(options.leaseSeconds ?? 120, "leaseSeconds", 30, 900);
  const scopeInput = ticketpayScope(options.resource, options.eventId);
  const scope: MarketingSyncScope = {
    source: scopeInput.source,
    resource: scopeInput.resource,
    scopeKey: scopeInput.scopeKey
  };
  const token = await options.lease.acquire(scope, leaseSeconds);
  if (token === undefined)
    return {
      ...scope,
      status: "already-running",
      processed: 0,
      created: 0,
      updated: 0,
      skipped: 0
    };

  let lostLease = false;
  try {
    const saved = await options.checkpoint.load(scope);
    const counts = saved.cursor === undefined ? emptyCounts() : { ...saved.counts };
    let pageNumber = pageFromCursor(saved.cursor);
    await options.checkpoint.begin(scope);
    let pageCount = 0;
    let complete = false;

    while (pageCount < maxPages) {
      if (options.signal?.aborted) throw new Error("TicketPAY export sync was aborted");
      if (!(await options.lease.renew(scope, token, leaseSeconds))) {
        lostLease = true;
        throw new Error("TicketPAY export sync lease was lost");
      }

      const page = await options.pages.list(
        { eventId: scopeInput.eventId, page: pageNumber, perPage: pageSize },
        options.signal === undefined ? {} : { signal: options.signal }
      );
      if (page.capped === true) {
        // TicketPAY stops at 10 000 records; completing here would silently drop the rest.
        throw new Error(
          `TicketPAY ${options.resource} export for event ${String(scopeInput.eventId)} is capped at ${page.total} records; read it in time windows instead`
        );
      }
      for (const item of page.items) {
        if (!itemBelongsToEvent(options.resource, item, scopeInput.eventId)) {
          counts.skipped += 1;
          continue;
        }
        if (!(await options.lease.renew(scope, token, leaseSeconds))) {
          lostLease = true;
          throw new Error("TicketPAY export sync lease was lost");
        }
        const result = parseSyncResult(
          await options.mapper.sync(
            item,
            `source-sync:${scope.scopeKey.slice(-16)}:${options.resource}:record-${createHash(
              "sha256"
            )
              .update(String(item.id))
              .digest("hex")
              .slice(0, 16)}`
          )
        );
        counts.processed += 1;
        counts.created += result.created;
        counts.updated += result.updated;
        counts.skipped += result.skipped;
        if (!(await options.lease.renew(scope, token, leaseSeconds))) {
          lostLease = true;
          throw new Error("TicketPAY export sync lease was lost");
        }
      }

      if (!(await options.lease.renew(scope, token, leaseSeconds))) {
        lostLease = true;
        throw new Error("TicketPAY export sync lease was lost");
      }
      complete = page.nextPage === undefined;
      await options.checkpoint.commitPage(scope, {
        ...(page.nextPage === undefined ? {} : { cursor: String(page.nextPage) }),
        counts,
        complete,
        leaseToken: token
      });
      pageCount += 1;
      if (complete) break;
      pageNumber = page.nextPage!;
    }

    return {
      ...scope,
      status: complete ? "complete" : "partial",
      processed: counts.processed,
      created: counts.created,
      updated: counts.updated,
      skipped: counts.skipped
    };
  } catch (error) {
    if (!lostLease) {
      try {
        const stillOwner = await options.lease.renew(scope, token, leaseSeconds);
        if (stillOwner) await options.checkpoint.fail(scope, "sync_failed");
      } catch {
        // Preserve the actionable error while keeping provider details out of checkpoint metadata.
      }
    }
    throw error;
  } finally {
    try {
      await options.lease.release(scope, token);
    } catch {
      // The next run can safely reclaim the scope after the bounded server-side TTL.
    }
  }
};

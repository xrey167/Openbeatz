import { ValidationError, type QueryValue } from "@openbeatz/integration-core";
import type { z } from "zod";

import {
  TICKETPAY_DEFAULT_PAGE_SIZE,
  TICKETPAY_TOTAL_CAP,
  type TicketpayExportFilter,
  type TicketpayOrderFilter,
  type TicketpayPage,
  type TicketpayTransactionFilter,
  createTicketpayPageSchema,
  ticketpayAnyExportFilterSchema,
  toTicketpayPage
} from "../models/index.js";
import {
  type TicketpayRequestOptions,
  type TicketpayTransport
} from "../transport/ticketpay-transport.js";

export const ticketpayExportPaths = {
  shops: "/exports/shops",
  events: "/exports/events",
  products: "/exports/products",
  orders: "/exports/shop_orders",
  transactions: "/exports/transactions",
  tickets: "/exports/tickets",
  soldArticles: "/exports/sold_articles",
  cancellations: "/exports/cancellations",
  shopVisitors: "/exports/shop_visitors",
  employees: "/exports/employees",
  vouchers: "/exports/vouchers",
  donations: "/exports/paid_donations",
  fees: "/exports/fees",
  campaigns: "/exports/campaigns"
} as const;

export type TicketpayExportName = keyof typeof ticketpayExportPaths;

/** Options for a complete export that is split into `created_iso` time windows. */
export interface TicketpayWindowedExportOptions extends TicketpayRequestOptions {
  /** Start of the export (default 2000-01-01T00:00:00Z). */
  readonly from?: Date | string;
  /** End of the export (default: now). */
  readonly to?: Date | string;
  /** Page size inside a window (1–500, default 500). */
  readonly perPage?: number;
  /** A window whose `total` reaches this value is split (default `TICKETPAY_TOTAL_CAP`). */
  readonly capThreshold?: number;
  /** Smallest window; a capped window at this size is reported instead of split (default and floor 1 s; smaller values are raised to 1 s). */
  readonly minWindowMs?: number;
  /** Observes every window that is read completely, e.g. for progress or audit output. */
  readonly onWindow?: (window: {
    readonly from: string;
    readonly to: string;
    readonly total: number;
  }) => void;
}

const toMilliseconds = (value: Date | string | undefined, fallback: number): number => {
  if (value === undefined) return fallback;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(time))
    throw new ValidationError(`Invalid TicketPAY export boundary ${String(value)}`);
  return time;
};

/** Whole seconds in UTC, the resolution of TicketPAY timestamps. */
const isoSecond = (milliseconds: number): string =>
  new Date(Math.floor(milliseconds / 1_000) * 1_000).toISOString().replace(".000Z", "Z");

/**
 * Rejects a malformed filter locally (for example a page size above 500 or a
 * `from` value without a UTC offset) instead of sending it to TicketPAY and
 * receiving a silently truncated or differently interpreted export.
 */
const assertValidFilter = (filter: TicketpayExportFilter): void => {
  const result = ticketpayAnyExportFilterSchema.safeParse(filter);
  if (!result.success) {
    throw new ValidationError("TicketPAY export filter failed validation", result.error);
  }
};

export class TicketpayExportApi<T extends z.ZodType, F extends TicketpayExportFilter> {
  public constructor(
    private readonly transport: TicketpayTransport,
    private readonly path: string,
    private readonly schema: T
  ) {}

  public async list(
    filter: F = {} as F,
    options: TicketpayRequestOptions = {}
  ): Promise<TicketpayPage<z.output<T>>> {
    assertValidFilter(filter);
    const requestedPageSize = filter.perPage ?? TICKETPAY_DEFAULT_PAGE_SIZE;
    const payload = await this.transport.request(
      this.path,
      this.toQuery({ ...filter, perPage: requestedPageSize }),
      createTicketpayPageSchema(this.schema),
      options
    );
    return toTicketpayPage(payload, requestedPageSize);
  }

  /**
   * Streams a complete filtered export page by page. The provider must advance
   * its page number; a repeated or regressing page is reported instead of
   * looping forever over the same records.
   */
  public async *iterate(
    filter: F = {} as F,
    options: TicketpayRequestOptions = {}
  ): AsyncGenerator<z.output<T>, void, undefined> {
    let page = filter.page ?? 1;
    do {
      const result = await this.list({ ...filter, page }, options);
      if (result.capped === true) {
        throw new ValidationError(
          `TicketPAY export ${this.path} is capped at ${TICKETPAY_TOTAL_CAP} records; use iterateAll() to read it in time windows`
        );
      }
      for (const item of result.items) yield item;
      if (result.nextPage === undefined) return;
      if (result.nextPage <= page) {
        throw new ValidationError(
          `TicketPAY export ${this.path} did not advance beyond page ${page}`
        );
      }
      page = result.nextPage;
    } while (true);
  }

  /**
   * Reads a complete export regardless of TicketPAY's 10 000-record cap. The
   * period is split into whole-second `created_iso` windows (inclusive bounds)
   * until every window is read completely by a single page: a window that
   * returns a full page, reports the cap, or reports more records than it
   * delivered is split again. Windows are read oldest first and every record
   * is yielded once by its id, even when windows overlap.
   *
   * Nothing is ever dropped silently. After a window is read, the number of
   * distinct records received must equal the `total` the API reported for it;
   * otherwise a descriptive error is thrown before any record of that window
   * is yielded. A single second that holds more records than fit on one page
   * cannot be split further; it is then read page by page under the same
   * count check, and reported as an error when it hits the cap or the count
   * does not match.
   */
  public async *iterateAll(
    filter: Omit<F, "from" | "to" | "filterBy" | "page" | "perPage"> = {} as Omit<
      F,
      "from" | "to" | "filterBy" | "page" | "perPage"
    >,
    options: TicketpayWindowedExportOptions = {}
  ): AsyncGenerator<z.output<T>, void, undefined> {
    const capThreshold = options.capThreshold ?? TICKETPAY_TOTAL_CAP;
    // Windows are whole seconds, so the smallest splittable unit is one second;
    // a smaller (or non-finite) minimum would split a single second forever.
    const requestedMinWindowMs = options.minWindowMs ?? 1_000;
    const minWindowMs = Number.isFinite(requestedMinWindowMs)
      ? Math.max(1_000, requestedMinWindowMs)
      : 1_000;
    const minWindowSeconds = Math.ceil(minWindowMs / 1_000) - 1;
    const perPage = options.perPage ?? 500;
    const request = options.signal === undefined ? {} : { signal: options.signal };
    const start = Math.floor(
      toMilliseconds(options.from, Date.parse("2000-01-01T00:00:00Z")) / 1_000
    );
    const end = Math.floor(toMilliseconds(options.to, Date.now()) / 1_000);
    if (end < start) throw new ValidationError("TicketPAY export end lies before its start");

    const seen = new Set<string>();
    // Windows in whole seconds since the epoch, both bounds inclusive.
    const pending: Array<readonly [number, number]> = [[start, end]];
    while (pending.length > 0) {
      const [from, to] = pending.pop() as readonly [number, number];
      const fromIso = isoSecond(from * 1_000);
      const toIso = isoSecond(to * 1_000);
      const label = `${fromIso}..${toIso}`;
      const windowFilter = {
        ...filter,
        filterBy: "created_iso",
        from: fromIso,
        // TicketPAY treats `to` as exclusive (a one-second window `T..T` is empty), while `from`
        // is inclusive. Ask up to the end of the last second so no boundary second is skipped.
        to: isoSecond((to + 1) * 1_000),
        perPage
      } as unknown as F;
      const first = await this.list({ ...windowFilter, page: 1 }, request);
      const complete =
        first.total < capThreshold &&
        first.items.length >= first.total &&
        first.items.length < perPage;
      const isSingleSecond = to - from <= minWindowSeconds;
      if (!complete && !isSingleSecond) {
        const middle = from + Math.floor((to - from) / 2);
        // Later half first on the stack, so the earlier half is read first.
        pending.push([middle + 1, to], [from, middle]);
        continue;
      }
      if (first.total >= capThreshold) {
        throw new ValidationError(
          `TicketPAY export ${this.path} has ${first.total} (at least ${capThreshold}) records within ${label}; it cannot be split further`
        );
      }

      const received: Array<z.output<T>> = [];
      const windowIds = new Set<string>();
      let distinct = 0;
      let page: TicketpayPage<z.output<T>> = first;
      for (;;) {
        for (const item of page.items) {
          const id = (item as { readonly id?: unknown }).id;
          if (typeof id === "string" || typeof id === "number") {
            const key = String(id);
            if (windowIds.has(key)) continue;
            windowIds.add(key);
          }
          distinct += 1;
          received.push(item);
        }
        if (distinct >= first.total || page.items.length === 0) break;
        page = await this.list({ ...windowFilter, page: page.page + 1 }, request);
      }
      if (distinct !== first.total) {
        throw new ValidationError(
          `TicketPAY export ${this.path} window ${label} reported ${first.total} records but ${distinct} were received; refusing to continue with an incomplete export`
        );
      }
      options.onWindow?.({ from: fromIso, to: toIso, total: first.total });
      for (const item of received) {
        const id = (item as { readonly id?: unknown }).id;
        if (typeof id === "string" || typeof id === "number") {
          const key = String(id);
          if (seen.has(key)) continue;
          seen.add(key);
        }
        yield item;
      }
    }
  }

  /** Downloads the same filtered export as its provider-supplied CSV representation. */
  public async downloadCsv(
    filter: F = {} as F,
    options: TicketpayRequestOptions = {}
  ): Promise<string> {
    assertValidFilter(filter);
    const requestedPageSize = filter.perPage ?? TICKETPAY_DEFAULT_PAGE_SIZE;
    return this.transport.requestText(
      `${this.path}.csv`,
      this.toQuery({ ...filter, perPage: requestedPageSize }),
      options
    );
  }

  private toQuery(filter: TicketpayExportFilter): Readonly<Record<string, QueryValue>> {
    const specializedFilter = filter as TicketpayOrderFilter & TicketpayTransactionFilter;
    return {
      from: filter.from,
      to: filter.to,
      filter_by: filter.filterBy,
      time_period: filter.timePeriod,
      time_range: filter.timeRange,
      id: filter.id,
      shop_id: filter.shopId,
      event_id: filter.eventId,
      status: filter.status,
      email: specializedFilter.email,
      sso_user_id: specializedFilter.ssoUserId,
      shop_order_id: specializedFilter.shopOrderId,
      per_page: filter.perPage,
      page: filter.page
    };
  }
}

import { type QueryValue } from "@openbeatz/integration-core";
import type { z } from "zod";

import {
  TICKETPAY_DEFAULT_PAGE_SIZE,
  type TicketpayExportFilter,
  type TicketpayOrderFilter,
  type TicketpayPage,
  type TicketpayTransactionFilter,
  createTicketpayPageSchema,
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
    const requestedPageSize = filter.perPage ?? TICKETPAY_DEFAULT_PAGE_SIZE;
    const payload = await this.transport.request(
      this.path,
      this.toQuery({ ...filter, perPage: requestedPageSize }),
      createTicketpayPageSchema(this.schema),
      options
    );
    return toTicketpayPage(payload, requestedPageSize);
  }

  public async *iterate(
    filter: F = {} as F,
    options: TicketpayRequestOptions = {}
  ): AsyncGenerator<z.output<T>, void, undefined> {
    let page = filter.page ?? 1;
    do {
      const result = await this.list({ ...filter, page }, options);
      for (const item of result.items) yield item;
      if (result.nextPage === undefined) return;
      page = result.nextPage;
    } while (true);
  }

  /** Downloads the same filtered export as its provider-supplied CSV representation. */
  public async downloadCsv(
    filter: F = {} as F,
    options: TicketpayRequestOptions = {}
  ): Promise<string> {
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

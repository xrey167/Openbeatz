import { parseTicketpayAnalyticsEnabledResource } from "@openbeatz/ticketpay-to-analytics";
import {
  type TicketpayClient,
  type TicketpayPage,
  type TicketpayRecord
} from "@openbeatz/ticketpay-client";

import {
  TicketpayAnalyticsSourceCursorError,
  type TicketpayAnalyticsAccountSource,
  type TicketpayAnalyticsSourcePage
} from "./account-sync.js";

const sourceUpdatedAt = <T extends TicketpayRecord>(page: TicketpayPage<T>): string | undefined => {
  const candidates = page.items
    .map((item) => item.updated_iso ?? item.created_iso)
    .filter((value): value is string => value !== undefined);
  if (candidates.length === 0) return undefined;
  return candidates.reduce((latest, candidate) =>
    Date.parse(candidate) > Date.parse(latest) ? candidate : latest
  );
};

const toSourcePage = <T extends TicketpayRecord>(
  page: TicketpayPage<T>
): TicketpayAnalyticsSourcePage => {
  const updatedAt = sourceUpdatedAt(page);
  return {
    total: page.total,
    page: page.page,
    size: page.size,
    ...(page.nextPage === undefined ? {} : { nextPage: page.nextPage }),
    ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    ...(updatedAt === undefined ? {} : { sourceUpdatedAt: updatedAt }),
    items: page.items
  };
};

const requestedPage = (input: {
  readonly page: number;
  readonly cursor?: string | undefined;
}): number => {
  if (input.cursor === undefined) return input.page;
  if (!/^[1-9]\d*$/.test(input.cursor)) throw new TicketpayAnalyticsSourceCursorError();
  const page = Number(input.cursor);
  if (!Number.isSafeInteger(page) || page !== input.page)
    throw new TicketpayAnalyticsSourceCursorError();
  return page;
};

const sourceFilter = (input: {
  readonly page: number;
  readonly perPage: number;
  readonly eventId?: string | undefined;
  readonly updatedAfter?: string | undefined;
  readonly cursor?: string | undefined;
}) => ({
  page: requestedPage(input),
  perPage: input.perPage,
  ...(input.eventId === undefined ? {} : { eventId: input.eventId }),
  ...(input.updatedAfter === undefined
    ? {}
    : { from: input.updatedAfter, filterBy: "updated_iso" as const })
});

const eventFilter = (input: {
  readonly page: number;
  readonly perPage: number;
  readonly eventId?: string | undefined;
  readonly updatedAfter?: string | undefined;
  readonly cursor?: string | undefined;
}) => {
  if (input.eventId === undefined || input.eventId.trim() === "")
    throw new TypeError("An event-scoped TicketPAY export requires an event ID");
  return {
    ...sourceFilter(input),
    eventId: input.eventId
  };
};

/**
 * Turns the read-only TicketPAY client into the intentionally small source
 * port consumed by the analytics sync. Disabled exports never have a branch.
 */
export const createTicketpayAnalyticsAccountSource = (
  client: TicketpayClient
): TicketpayAnalyticsAccountSource => ({
  supportsUpdatedAtFilter: true,
  supportsCursorPagination: true,
  list: async (input): Promise<TicketpayAnalyticsSourcePage> => {
    const resource = parseTicketpayAnalyticsEnabledResource(input.resource);
    switch (resource) {
      case "shops":
        return toSourcePage(await client.shops.list(sourceFilter(input)));
      case "events":
        return toSourcePage(await client.events.list(sourceFilter(input)));
      case "products":
        return toSourcePage(await client.products.list(eventFilter(input)));
      case "campaigns":
        return toSourcePage(await client.campaigns.list(eventFilter(input)));
      case "orders":
        return toSourcePage(await client.orders.list(eventFilter(input)));
      case "transactions":
        return toSourcePage(await client.transactions.list(eventFilter(input)));
      case "tickets":
        return toSourcePage(await client.tickets.list(eventFilter(input)));
      case "cancellations":
        return toSourcePage(await client.cancellations.list(eventFilter(input)));
      case "shop_visitors":
        return toSourcePage(await client.shopVisitors.list(eventFilter(input)));
      case "vouchers":
        return toSourcePage(await client.vouchers.list(eventFilter(input)));
      case "donations":
        return toSourcePage(await client.donations.list(eventFilter(input)));
      case "fees":
        return toSourcePage(await client.fees.list(eventFilter(input)));
    }
  }
});

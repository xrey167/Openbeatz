import type { TicketpayClient } from "@openbeatz/ticketpay-client";
import type { TicketPayToOdooSync } from "@openbeatz/ticketpay-to-odoo";
import type { TicketpayEvent, TicketpayOrder, TicketpayProduct } from "@openbeatz/ticketpay-client";
import type { TicketpayExportMapper, TicketpayExportPageReader } from "./ticketpay-export-sync.js";

const requestOptions = (options?: { readonly signal?: AbortSignal | undefined }) =>
  options?.signal === undefined ? {} : { signal: options.signal };

export interface TicketpayExportAdapters {
  readonly events: {
    readonly pages: TicketpayExportPageReader<TicketpayEvent>;
    readonly mapper: TicketpayExportMapper<TicketpayEvent>;
  };
  readonly products: {
    readonly pages: TicketpayExportPageReader<TicketpayProduct>;
    readonly mapper: TicketpayExportMapper<TicketpayProduct>;
  };
  readonly orders: {
    readonly pages: TicketpayExportPageReader<TicketpayOrder>;
    readonly mapper: TicketpayExportMapper<TicketpayOrder>;
  };
}

/** Connects validated TicketPAY export APIs to the existing Odoo mapping workflows. */
export const createTicketpayExportAdapters = (
  client: TicketpayClient,
  workflow: TicketPayToOdooSync
): TicketpayExportAdapters => ({
  events: {
    pages: {
      list: ({ eventId, page, perPage }, options) =>
        client.events.list({ id: eventId, page, perPage }, requestOptions(options))
    },
    mapper: { sync: (event, correlationId) => workflow.syncEvent(event, correlationId) }
  },
  products: {
    pages: {
      list: ({ eventId, page, perPage }, options) =>
        client.products.list({ eventId, page, perPage }, requestOptions(options))
    },
    mapper: { sync: (product, correlationId) => workflow.syncProduct(product, correlationId) }
  },
  orders: {
    pages: {
      list: ({ eventId, page, perPage }, options) =>
        client.orders.list({ eventId, page, perPage }, requestOptions(options))
    },
    mapper: { sync: (order, correlationId) => workflow.syncOrder(order, correlationId) }
  }
});

import {
  ticketpayEventSchema,
  ticketpayOrderSchema,
  ticketpayProductSchema,
  ticketpayRecordSchema,
  ticketpayTransactionSchema,
  type TicketpayExportFilter,
  type TicketpayOrderFilter,
  type TicketpayTransactionFilter
} from "../models/index.js";
import {
  type TicketpayTransportOptions,
  TicketpayTransport
} from "../transport/ticketpay-transport.js";
import { TicketpayExportApi, ticketpayExportPaths } from "./exports-api.js";

/** Read-only API namespaces for every documented TicketPAY export. */
export class TicketpayApi {
  public readonly shops: TicketpayExportApi<typeof ticketpayRecordSchema, TicketpayExportFilter>;
  public readonly events: TicketpayExportApi<typeof ticketpayEventSchema, TicketpayExportFilter>;
  public readonly products: TicketpayExportApi<
    typeof ticketpayProductSchema,
    TicketpayExportFilter
  >;
  public readonly tickets: TicketpayExportApi<typeof ticketpayRecordSchema, TicketpayExportFilter>;
  public readonly soldArticles: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly cancellations: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly shopVisitors: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly employees: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly vouchers: TicketpayExportApi<typeof ticketpayRecordSchema, TicketpayExportFilter>;
  public readonly donations: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly fees: TicketpayExportApi<typeof ticketpayRecordSchema, TicketpayExportFilter>;
  public readonly campaigns: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly orders: TicketpayExportApi<typeof ticketpayOrderSchema, TicketpayOrderFilter>;
  public readonly transactions: TicketpayExportApi<
    typeof ticketpayTransactionSchema,
    TicketpayTransactionFilter
  >;

  public constructor(transport: TicketpayTransport) {
    this.shops = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.shops,
      ticketpayRecordSchema
    );
    this.events = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.events,
      ticketpayEventSchema
    );
    this.products = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.products,
      ticketpayProductSchema
    );
    this.tickets = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.tickets,
      ticketpayRecordSchema
    );
    this.soldArticles = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.soldArticles,
      ticketpayRecordSchema
    );
    this.cancellations = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.cancellations,
      ticketpayRecordSchema
    );
    this.shopVisitors = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.shopVisitors,
      ticketpayRecordSchema
    );
    this.employees = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.employees,
      ticketpayRecordSchema
    );
    this.vouchers = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.vouchers,
      ticketpayRecordSchema
    );
    this.donations = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.donations,
      ticketpayRecordSchema
    );
    this.fees = new TicketpayExportApi(transport, ticketpayExportPaths.fees, ticketpayRecordSchema);
    this.campaigns = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.campaigns,
      ticketpayRecordSchema
    );
    this.orders = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.orders,
      ticketpayOrderSchema
    );
    this.transactions = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.transactions,
      ticketpayTransactionSchema
    );
  }
}

export type TicketpayClientOptions = TicketpayTransportOptions;

/** Backwards-compatible name for the top-level TicketPAY API facade. */
export class TicketpayClient extends TicketpayApi {
  public constructor(options: TicketpayClientOptions) {
    super(new TicketpayTransport(options));
  }
}

export const createTicketpayClient = (options: TicketpayClientOptions): TicketpayClient =>
  new TicketpayClient(options);

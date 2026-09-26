import {
  ticketpayCampaignSchema,
  ticketpayCancellationSchema,
  ticketpayDonationSchema,
  ticketpayEventSchema,
  ticketpayFeeSchema,
  ticketpayOrderSchema,
  ticketpayProductSchema,
  ticketpayRecordSchema,
  ticketpayShopSchema,
  ticketpayTicketSchema,
  ticketpayTransactionSchema,
  ticketpayVisitorSnapshotSchema,
  ticketpayVoucherSchema,
  parseTicketpayLiveDetailRequest,
  type TicketpayExportFilter,
  type TicketpayLiveDetailRequest,
  type TicketpayRecord,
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
  public readonly shops: TicketpayExportApi<typeof ticketpayShopSchema, TicketpayExportFilter>;
  public readonly events: TicketpayExportApi<typeof ticketpayEventSchema, TicketpayExportFilter>;
  public readonly products: TicketpayExportApi<
    typeof ticketpayProductSchema,
    TicketpayExportFilter
  >;
  public readonly tickets: TicketpayExportApi<typeof ticketpayTicketSchema, TicketpayExportFilter>;
  public readonly soldArticles: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly cancellations: TicketpayExportApi<
    typeof ticketpayCancellationSchema,
    TicketpayExportFilter
  >;
  public readonly shopVisitors: TicketpayExportApi<
    typeof ticketpayVisitorSnapshotSchema,
    TicketpayExportFilter
  >;
  public readonly employees: TicketpayExportApi<
    typeof ticketpayRecordSchema,
    TicketpayExportFilter
  >;
  public readonly vouchers: TicketpayExportApi<
    typeof ticketpayVoucherSchema,
    TicketpayExportFilter
  >;
  public readonly donations: TicketpayExportApi<
    typeof ticketpayDonationSchema,
    TicketpayExportFilter
  >;
  public readonly fees: TicketpayExportApi<typeof ticketpayFeeSchema, TicketpayExportFilter>;
  public readonly campaigns: TicketpayExportApi<
    typeof ticketpayCampaignSchema,
    TicketpayExportFilter
  >;
  public readonly orders: TicketpayExportApi<typeof ticketpayOrderSchema, TicketpayOrderFilter>;
  public readonly transactions: TicketpayExportApi<
    typeof ticketpayTransactionSchema,
    TicketpayTransactionFilter
  >;

  public constructor(transport: TicketpayTransport) {
    this.shops = new TicketpayExportApi(transport, ticketpayExportPaths.shops, ticketpayShopSchema);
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
      ticketpayTicketSchema
    );
    this.soldArticles = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.soldArticles,
      ticketpayRecordSchema
    );
    this.cancellations = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.cancellations,
      ticketpayCancellationSchema
    );
    this.shopVisitors = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.shopVisitors,
      ticketpayVisitorSnapshotSchema
    );
    this.employees = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.employees,
      ticketpayRecordSchema
    );
    this.vouchers = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.vouchers,
      ticketpayVoucherSchema
    );
    this.donations = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.donations,
      ticketpayDonationSchema
    );
    this.fees = new TicketpayExportApi(transport, ticketpayExportPaths.fees, ticketpayFeeSchema);
    this.campaigns = new TicketpayExportApi(
      transport,
      ticketpayExportPaths.campaigns,
      ticketpayCampaignSchema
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

  /**
   * Fetches exactly one sensitive record through a fixed export allowlist.
   * This is intentionally not a generic request helper: callers cannot choose
   * a TicketPAY path, query key, page size, or provider response schema.
   */
  public async getLiveDetail(
    input: TicketpayLiveDetailRequest
  ): Promise<TicketpayRecord | undefined> {
    const request = parseTicketpayLiveDetailRequest(input);
    const filter = { id: request.sourceId, eventId: request.eventId, page: 1, perPage: 2 };
    const page = await (() => {
      switch (request.resource) {
        case "orders":
          return this.orders.list(filter);
        case "transactions":
          return this.transactions.list(filter);
        case "tickets":
          return this.tickets.list(filter);
        case "cancellations":
          return this.cancellations.list(filter);
        case "vouchers":
          return this.vouchers.list(filter);
        case "donations":
          return this.donations.list(filter);
        case "fees":
          return this.fees.list(filter);
      }
    })();
    const exact = page.items.filter(
      (record) =>
        record.id !== undefined &&
        String(record.id) === request.sourceId &&
        record.event_id !== undefined &&
        String(record.event_id) === request.eventId
    );
    return exact.length === 1 ? exact[0] : undefined;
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

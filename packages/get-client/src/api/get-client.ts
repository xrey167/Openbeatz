import {
  type Cursor,
  type HttpTransport,
  type Page,
  type PageRequest,
  type QueryValue,
  ValidationError,
  createCursor
} from "@openbeatz/integration-core";
import type { z } from "zod";
import {
  accountingCategorySchema,
  areaSchema,
  companySchema,
  fieldSchema,
  type GetTagAssignmentFilter,
  type GetTransactionFilter,
  pageSchema,
  parseGetTagAssignmentFilter,
  parseGetTransactionFilter,
  productListSchema,
  productSchema,
  projectSchema,
  siteSchema,
  tagAssignmentSchema,
  tagBlacklistSchema,
  tagChangeSchema,
  tagOverviewSchema,
  tagStateSchema,
  taxRateSchema,
  ticketSchema,
  ticketChangeSchema,
  ticketValidationSchema,
  transactionSchema,
  unitSchema,
  workTimeSchema,
  workTimeStampSchema,
  type GetClientConfig
} from "../models/get-schemas.js";
import {
  GetFetchTransport,
  type GetFetchTransportOptions
} from "../transport/get-fetch-transport.js";

export interface GetClientOptions extends GetFetchTransportOptions, GetClientConfig {}
export type { GetClientConfig } from "../models/get-schemas.js";
export { type GetTagAssignmentFilter, type GetTransactionFilter } from "../models/get-schemas.js";
export class GetClient {
  private readonly defaultPageSize: number;

  public constructor(
    private readonly transport: HttpTransport,
    config: GetClientConfig = {}
  ) {
    this.defaultPageSize = config.defaultPageSize ?? 100;
  }

  public readonly projects = {
    list: (request?: PageRequest) => this.list("/projects", request, projectSchema),
    iterate: (request?: PageRequest) => this.iterate("/projects", request, projectSchema),
    sites: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/sites`, request, siteSchema),
      iterate: (projectId: string, request?: Partial<PageRequest>) =>
        this.iterate(`/projects/${encodeURIComponent(projectId)}/sites`, request, siteSchema)
    },
    areas: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/areas`, request, areaSchema),
      get: (projectId: string, areaId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/areas/${encodeURIComponent(areaId)}`,
          areaSchema
        )
    },
    companies: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/companies`, request, companySchema),
      get: (projectId: string, companyId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/companies/${encodeURIComponent(companyId)}`,
          companySchema
        )
    },
    units: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/units`, request, unitSchema),
      get: (projectId: string, unitId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/units/${encodeURIComponent(unitId)}`,
          unitSchema
        )
    },
    fields: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/fields`, request, fieldSchema),
      get: (projectId: string, fieldId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/fields/${encodeURIComponent(fieldId)}`,
          fieldSchema
        )
    },
    productLists: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/product-lists`,
          request,
          productListSchema
        ),
      products: {
        list: (projectId: string, listId: string, request?: PageRequest) =>
          this.list(
            `/projects/${encodeURIComponent(projectId)}/product-lists/${encodeURIComponent(listId)}/products`,
            request,
            productSchema
          ),
        iterate: (projectId: string, listId: string, request?: Partial<PageRequest>) =>
          this.iterate(
            `/projects/${encodeURIComponent(projectId)}/product-lists/${encodeURIComponent(listId)}/products`,
            request,
            productSchema
          ),
        getByExternalId: (projectId: string, listId: string, externalId: string) =>
          this.get(
            `/projects/${encodeURIComponent(projectId)}/product-lists/${encodeURIComponent(listId)}/products/${encodeURIComponent(externalId)}`,
            productSchema
          )
      }
    },
    accountingCategories: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/accounting-categories`,
          request,
          accountingCategorySchema
        ),
      get: (projectId: string, categoryId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/accounting-categories/${encodeURIComponent(categoryId)}`,
          accountingCategorySchema
        )
    },
    tickets: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/tickets`, request, ticketSchema),
      iterate: (projectId: string, request?: Partial<PageRequest>) =>
        this.iterate(`/projects/${encodeURIComponent(projectId)}/tickets`, request, ticketSchema),
      getById: (projectId: string, ticketId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tickets/byId/${encodeURIComponent(ticketId)}`,
          ticketSchema
        ),
      getByBarcode: (projectId: string, barcode: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tickets/byBarcode/${encodeURIComponent(barcode)}`,
          ticketSchema
        )
    },
    transactions: {
      list: (projectId: string, request?: GetTransactionFilter) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/transactions`,
          request,
          transactionSchema,
          transactionFilterQuery(request)
        ),
      get: (projectId: string, transactionId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/transactions/${encodeURIComponent(transactionId)}`,
          transactionSchema
        ),
      iterate: (projectId: string, request?: GetTransactionFilter) =>
        this.iterate(
          `/projects/${encodeURIComponent(projectId)}/transactions`,
          request,
          transactionSchema,
          transactionFilterQuery(request)
        )
    },
    taxRates: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/tax-rates`, request, taxRateSchema)
    },
    tagAssignments: {
      list: (projectId: string, request?: GetTagAssignmentFilter) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-assignments`,
          request,
          tagAssignmentSchema,
          tagAssignmentFilterQuery(request)
        ),
      /**
       * Streams tag assignments. With `externalTicketId` this resolves which
       * chip session a ticket sold by TicketPAY was scanned onto (`TicketScan`).
       */
      iterate: (projectId: string, request?: GetTagAssignmentFilter) =>
        this.iterate(
          `/projects/${encodeURIComponent(projectId)}/tag-assignments`,
          request,
          tagAssignmentSchema,
          tagAssignmentFilterQuery(request)
        )
    },
    tagBlacklists: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-blacklists`,
          request,
          tagBlacklistSchema
        ),
      listBySession: (
        projectId: string,
        tagNr: string,
        sessionCounter: string,
        request?: PageRequest
      ) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-blacklists/${encodeURIComponent(tagNr)}/${encodeURIComponent(sessionCounter)}`,
          request,
          tagBlacklistSchema
        )
    },
    tagChanges: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-changes`,
          request,
          tagChangeSchema
        ),
      get: (projectId: string, externalReference: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tag-changes/${encodeURIComponent(externalReference)}`,
          tagChangeSchema
        )
    },
    tagChangesViaTicket: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-changes-via-ticket`,
          request,
          ticketChangeSchema
        ),
      get: (projectId: string, externalReference: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tag-changes-via-ticket/${encodeURIComponent(externalReference)}`,
          ticketChangeSchema
        )
    },
    workTimeStamps: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/work-time-stamps`,
          request,
          workTimeStampSchema
        ),
      get: (projectId: string, id: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/work-time-stamps/${encodeURIComponent(id)}`,
          workTimeStampSchema
        )
    },
    workTimes: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/work-times`, request, workTimeSchema),
      get: (projectId: string, id: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/work-times/${encodeURIComponent(id)}`,
          workTimeSchema
        )
    },
    ticketValidations: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/ticket-validations`,
          request,
          ticketValidationSchema
        ),
      iterate: (projectId: string, request?: Partial<PageRequest>) =>
        this.iterate(
          `/projects/${encodeURIComponent(projectId)}/ticket-validations`,
          request,
          ticketValidationSchema
        ),
      listByTicketId: (projectId: string, ticketId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/ticket-validations/byTicketId/${encodeURIComponent(ticketId)}`,
          request,
          ticketValidationSchema
        ),
      listByBarcode: (projectId: string, barcode: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/ticket-validations/byBarcode/${encodeURIComponent(barcode)}`,
          request,
          ticketValidationSchema
        )
    },
    tagStates: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/tag-states`, request, tagStateSchema),
      listByTagNr: (projectId: string, tagNr: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-states/${encodeURIComponent(tagNr)}`,
          request,
          tagStateSchema
        ),
      getForTagSession: (projectId: string, tagNr: string, sessionCounter: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tag-states/${encodeURIComponent(tagNr)}/${encodeURIComponent(sessionCounter)}`,
          tagStateSchema
        )
    },
    tags: {
      getOverview: (projectId: string, tagNr: string, sessionCounter: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tags/${encodeURIComponent(tagNr)}/sessions/${encodeURIComponent(sessionCounter)}`,
          tagOverviewSchema
        ),
      transactions: (
        projectId: string,
        tagNr: string,
        sessionCounter: string,
        request?: PageRequest
      ) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tags/${encodeURIComponent(tagNr)}/sessions/${encodeURIComponent(sessionCounter)}/transactions`,
          request,
          transactionSchema
        ),
      /** Streams every cashless transaction booked on one chip session (tag number + counter). */
      iterateTransactions: (
        projectId: string,
        tagNr: string,
        sessionCounter: string,
        request?: Partial<PageRequest>
      ) =>
        this.iterate(
          `/projects/${encodeURIComponent(projectId)}/tags/${encodeURIComponent(tagNr)}/sessions/${encodeURIComponent(sessionCounter)}/transactions`,
          request,
          transactionSchema
        )
    }
  };

  /**
   * Streams any existing GET page reader without collecting the full export.
   * This covers resource groups whose provider endpoint is paginated but has
   * no dedicated convenience iterator yet.
   */
  public async *iteratePages<T>(
    readPage: (request: PageRequest) => Promise<Page<T>>,
    request: PageRequest
  ): AsyncGenerator<T, void, undefined> {
    yield* walkCursorPages(
      (limit, cursor) =>
        readPage({ ...request, limit, ...(cursor === undefined ? {} : { cursor }) }),
      request.limit,
      request.cursor
    );
  }

  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    return this.transport.request({ method: "GET", path }, schema);
  }

  /**
   * Reads one cursor page. Resource-specific filters are passed explicitly by
   * each endpoint, so a filter can never be dropped or leak onto an endpoint
   * that does not document it.
   */
  private async list<T>(
    path: string,
    request: PageRequest | undefined,
    itemSchema: z.ZodType<T>,
    filterQuery: FilterQuery = noFilterQuery
  ): Promise<Page<T>> {
    const pageRequest = request ?? { limit: this.defaultPageSize };
    assertValidPageRequest(pageRequest);
    const filter = filterQuery();
    const payload = await this.transport.request(
      {
        method: "GET",
        path,
        signal: pageRequest.signal,
        query: {
          limit: pageRequest.limit,
          next: pageRequest.cursor,
          ...filter
        }
      },
      pageSchema(itemSchema)
    );
    if (payload.nextAvailable && payload.next !== undefined) {
      return { items: payload.data, nextCursor: createCursor(nextToken(payload.next)) };
    }
    return { items: payload.data };
  }

  /** Streams every page of one endpoint, carrying its filters into each request. */
  private async *iterate<T>(
    path: string,
    request: Partial<PageRequest> | undefined,
    itemSchema: z.ZodType<T>,
    filterQuery: FilterQuery = noFilterQuery
  ): AsyncGenerator<T, void, undefined> {
    yield* walkCursorPages(
      (limit, cursor) =>
        this.list(
          path,
          {
            limit,
            ...(request?.signal === undefined ? {} : { signal: request.signal }),
            ...(cursor === undefined ? {} : { cursor })
          },
          itemSchema,
          filterQuery
        ),
      request?.limit ?? this.defaultPageSize,
      request?.cursor
    );
  }
}

/**
 * Builds an endpoint's documented filter query. It is evaluated inside the
 * asynchronous page read, so an invalid filter (e.g. a non-ISO date-time)
 * rejects the returned promise before any request is sent.
 */
type FilterQuery = () => Readonly<Record<string, QueryValue>>;

const noFilterQuery: FilterQuery = () => ({});

const transactionFilterQuery =
  (filter: GetTransactionFilter | undefined): FilterQuery =>
  () => {
    if (filter !== undefined) parseGetTransactionFilter(filter);
    return {
      siteIds: filter?.siteIds,
      unitIds: filter?.unitIds,
      transactionItemTypes: filter?.transactionItemTypes,
      receivedFrom: filter?.receivedFrom,
      receivedUntil: filter?.receivedUntil
    };
  };

const tagAssignmentFilterQuery =
  (filter: GetTagAssignmentFilter | undefined): FilterQuery =>
  () => {
    if (filter !== undefined) parseGetTagAssignmentFilter(filter);
    return { externalTicketId: filter?.externalTicketId };
  };

const assertValidPageRequest = (request: PageRequest): void => {
  if (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > GET_MAX_PAGE_SIZE) {
    throw new ValidationError(
      `GET page limit must be an integer between 1 and ${GET_MAX_PAGE_SIZE}`
    );
  }
};

/**
 * Returns the following cursor, or raises when GET hands out a cursor that was
 * already read; otherwise a provider fault would loop over the same page forever.
 */
/**
 * GET returns `next` as a complete URL (`/projects/…?limit=…&next=<token>`);
 * only the token may be sent back as the `next` query parameter. A bare token
 * is accepted as well.
 */
export const nextToken = (value: string): string => {
  if (!value.includes("?")) return value;
  try {
    return new URL(value, "https://api.get.systems").searchParams.get("next") ?? value;
  } catch {
    return value;
  }
};

/**
 * GET may repeat a record on the following page when records share an update
 * time. Iterators yield every record id once.
 */
const firstSighting = (item: unknown, yielded: Set<string>): boolean => {
  const id = (item as { readonly id?: unknown }).id;
  if (typeof id !== "string") return true;
  if (yielded.has(id)) return false;
  yielded.add(id);
  return true;
};

/** GET never returns more than this many records per page, whatever `limit` asks for. */
export const GET_MAX_PAGE_SIZE = 5_000;

/**
 * Walks GET's cursor pages. GET's `next` token is a position in update-time
 * order: when more records than the page size share one position, GET hands
 * back the same token and the walk cannot advance. The same position is then
 * re-read once at the maximum page size (5 000), which gets past bulk-imported
 * blocks. At the maximum page size a repeated token is GET's end-of-data
 * signal (`nextAvailable` stays true on the last page), unless that page is
 * completely full, which is reported because more records may follow. A token that reappears
 * later (a cycle) is a provider fault and is reported. Every record id is
 * yielded once, because GET repeats records across page boundaries.
 */
async function* walkCursorPages<T>(
  read: (limit: number, cursor: Cursor | undefined) => Promise<Page<T>>,
  initialLimit: number,
  start: Cursor | undefined
): AsyncGenerator<T, void, undefined> {
  const yielded = new Set<string>();
  const used = new Set<Cursor>(start === undefined ? [] : [start]);
  let cursor = start;
  let limit = initialLimit;
  for (;;) {
    const page = await read(limit, cursor);
    for (const item of page.items) if (firstSighting(item, yielded)) yield item;
    const next = page.nextCursor;
    if (next === undefined) return;
    if (next === cursor) {
      if (limit < GET_MAX_PAGE_SIZE) {
        limit = GET_MAX_PAGE_SIZE;
        continue;
      }
      // A repeated token after a page that is not full is GET's end-of-data
      // signal. After a completely full maximum-size page it cannot be told
      // apart from more records sharing this position, so stop loudly.
      if (page.items.length >= GET_MAX_PAGE_SIZE) {
        throw new ValidationError(
          `GET pagination cannot advance past a position holding at least ${GET_MAX_PAGE_SIZE} records; refusing to truncate the export silently`
        );
      }
      return;
    }
    if (used.has(next)) {
      throw new ValidationError("GET pagination returned a cursor that was already read");
    }
    used.add(next);
    cursor = next;
  }
}

export const createGetClient = (options: GetClientOptions): GetClient => {
  const transport = new GetFetchTransport(options);
  return new GetClient(
    transport,
    options.defaultPageSize === undefined ? {} : { defaultPageSize: options.defaultPageSize }
  );
};

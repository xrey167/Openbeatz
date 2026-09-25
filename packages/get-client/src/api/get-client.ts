import {
  type Cursor,
  type HttpTransport,
  type Page,
  type PageRequest,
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
  isGetTagAssignmentFilter,
  isGetTransactionFilter,
  pageSchema,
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
        this.list(`/projects/${encodeURIComponent(projectId)}/sites`, request, siteSchema)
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
          transactionSchema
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
          transactionSchema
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
          tagAssignmentSchema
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
    let cursor = request.cursor;
    do {
      const page = await readPage({
        ...request,
        ...(cursor === undefined ? {} : { cursor })
      });
      for (const item of page.items) yield item;
      cursor = page.nextCursor;
    } while (cursor !== undefined);
  }

  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    return this.transport.request({ method: "GET", path }, schema);
  }

  private async list<T>(
    path: string,
    request: PageRequest | GetTagAssignmentFilter | GetTransactionFilter | undefined,
    itemSchema: z.ZodType<T>
  ): Promise<Page<T>> {
    const pageRequest = request ?? { limit: this.defaultPageSize };
    const payload = await this.transport.request(
      {
        method: "GET",
        path,
        signal: pageRequest.signal,
        query: {
          limit: pageRequest.limit,
          next: pageRequest.cursor,
          ...(isGetTransactionFilter(pageRequest)
            ? {
                siteIds: pageRequest.siteIds,
                unitIds: pageRequest.unitIds,
                transactionItemTypes: pageRequest.transactionItemTypes,
                receivedFrom: pageRequest.receivedFrom,
                receivedUntil: pageRequest.receivedUntil
              }
            : {}),
          ...(isGetTagAssignmentFilter(pageRequest)
            ? { externalTicketId: pageRequest.externalTicketId }
            : {})
        }
      },
      pageSchema(itemSchema)
    );
    if (payload.nextAvailable && payload.next !== undefined) {
      return { items: payload.data, nextCursor: createCursor(payload.next) };
    }
    return { items: payload.data };
  }

  private async *iterate<T>(
    path: string,
    request: PageRequest | GetTransactionFilter | undefined,
    itemSchema: z.ZodType<T>
  ): AsyncGenerator<T, void, undefined> {
    let cursor: Cursor | undefined;
    do {
      const page = await this.list(
        path,
        {
          ...(request ?? {}),
          limit: request?.limit ?? this.defaultPageSize,
          ...(cursor === undefined ? {} : { cursor })
        },
        itemSchema
      );
      for (const item of page.items) yield item;
      cursor = page.nextCursor;
    } while (cursor !== undefined);
  }
}

export const createGetClient = (options: GetClientOptions): GetClient => {
  const transport = new GetFetchTransport(options);
  return new GetClient(
    transport,
    options.defaultPageSize === undefined ? {} : { defaultPageSize: options.defaultPageSize }
  );
};

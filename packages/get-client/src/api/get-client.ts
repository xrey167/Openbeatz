import {
  IntegrationError,
  type Cursor,
  type HttpRequest,
  type HttpTransport,
  type Page,
  type PageRequest,
  createCursor
} from "@openbeatz/integration-core";
import { z } from "zod";

export const GET_API_BASE_URL = "https://api.get.systems";

export interface GetClientOptions {
  readonly bearerToken: string;
  readonly baseUrl?: string;
  readonly fetch?: GetFetch;
  readonly defaultPageSize?: number;
}

export interface GetFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface GetFetchInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

export type GetFetch = (url: string, init: GetFetchInit) => Promise<GetFetchResponse>;

export class GetApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    cause?: unknown
  ) {
    super(message, "GET_API_ERROR", retryable, cause);
    this.name = "GetApiError";
  }
}

export class GetFetchTransport implements HttpTransport {
  private readonly baseUrl: string;
  private readonly fetchImplementation: GetFetch;
  private readonly bearerToken: string;

  public constructor(options: GetClientOptions) {
    this.baseUrl = (options.baseUrl ?? GET_API_BASE_URL).replace(/\/$/, "");
    const nativeFetch = (globalThis as unknown as { readonly fetch?: GetFetch }).fetch;
    if (options.fetch === undefined && nativeFetch === undefined) {
      throw new GetApiError("A Fetch implementation must be provided in this runtime", 0, false);
    }
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.bearerToken = options.bearerToken;
  }

  public async request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value === undefined) continue;
      for (const entry of Array.isArray(value) ? value : [value]) {
        query.append(key, String(entry));
      }
    }

    const queryString = query.toString();
    const url =
      queryString.length === 0
        ? `${this.baseUrl}${request.path}`
        : `${this.baseUrl}${request.path}?${queryString}`;
    let response: GetFetchResponse;
    try {
      response = await this.fetchImplementation(url, {
        method: request.method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${this.bearerToken}`,
          ...request.headers
        },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) })
      });
    } catch (cause) {
      throw new GetApiError("GET API network request failed", 0, true, cause);
    }

    if (!response.ok) {
      const retryable =
        response.status === 408 || response.status === 429 || response.status >= 500;
      throw new GetApiError(
        `GET API request failed with HTTP ${response.status}`,
        response.status,
        retryable
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new GetApiError("GET API returned invalid JSON", response.status, false, cause);
    }

    const result = schema.safeParse(body);
    if (!result.success) {
      throw new GetApiError(
        "GET API response failed contract validation",
        response.status,
        false,
        result.error
      );
    }
    return result.data;
  }

  public static create(options: GetClientOptions): GetFetchTransport {
    return new GetFetchTransport(options);
  }
}

const guidSchema = z.string().uuid();
const dateTimeSchema = z.string().datetime({ offset: true });
const decimalSchema = z.string().or(z.number());
const optionalString = z.string().nullish();

export const projectSchema = z
  .object({
    id: guidSchema,
    name: optionalString,
    updateDate: dateTimeSchema,
    currencySymbol: optionalString,
    beginDate: dateTimeSchema.nullish(),
    endDate: dateTimeSchema.nullish(),
    shortId: optionalString
  })
  .passthrough();
export type GetProject = z.infer<typeof projectSchema>;

export const siteSchema = z.object({ id: guidSchema, updateDate: dateTimeSchema }).passthrough();
export type GetSite = z.infer<typeof siteSchema>;

export const areaSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    unitId: guidSchema.nullish(),
    key: optionalString,
    name: optionalString,
    accessQuery: optionalString,
    maxPaxCount: z.number().int().nullish(),
    countedWorkerTypes: z.array(z.string()).nullish(),
    parentAreaId: guidSchema.nullish(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetArea = z.infer<typeof areaSchema>;

export const companySchema = z
  .object({
    projectId: guidSchema,
    id: guidSchema,
    name: optionalString,
    unitId: guidSchema.nullish(),
    addressStreet: optionalString,
    addressPostalCode: optionalString,
    addressCity: optionalString,
    addressCountryIso: optionalString,
    vatId: optionalString,
    gln: optionalString,
    steuernummer: optionalString,
    contactName: optionalString,
    // The GET contract promises a string, not a syntactically valid email address.
    // Email normalization belongs to the GET-to-Odoo mapping layer.
    contactEmail: z.string().nullish(),
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetCompany = z.infer<typeof companySchema>;

export const productListSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    unitId: guidSchema.nullish(),
    name: optionalString,
    updateDate: dateTimeSchema
  })
  .passthrough();
export type GetProductList = z.infer<typeof productListSchema>;

export const productVariantSchema = z
  .object({
    externalId: optionalString,
    priceInCredits: decimalSchema.nullish(),
    giftPartCredits: decimalSchema.nullish(),
    enableFieldQuery: z.boolean(),
    fieldQuery: optionalString,
    accountingCategoryName: optionalString,
    taxRate: decimalSchema,
    productDefaultVariant: z.boolean()
  })
  .passthrough();
export type GetProductVariant = z.infer<typeof productVariantSchema>;

export const productSchema = z
  .object({
    id: guidSchema,
    projectId: guidSchema,
    updateDate: dateTimeSchema,
    name: optionalString,
    color: optionalString,
    ean: optionalString,
    type: z.string(),
    externalId: optionalString,
    productListId: guidSchema.nullish(),
    variants: z.array(productVariantSchema).nullish()
  })
  .passthrough();
export type GetProduct = z.infer<typeof productSchema>;

export const accountingCategorySchema = z
  .object({ id: guidSchema, key: optionalString, name: optionalString, updateDate: dateTimeSchema })
  .passthrough();
export type GetAccountingCategory = z.infer<typeof accountingCategorySchema>;

export const ticketSchema = z
  .object({
    id: guidSchema,
    externalId: optionalString,
    ticketTypeName: optionalString,
    cancelled: z.boolean(),
    updateDate: dateTimeSchema,
    details: optionalString,
    barcode: optionalString,
    givenName: optionalString,
    familyName: optionalString,
    email: z.string().email().nullish(),
    companyName: optionalString,
    role: optionalString,
    phone: optionalString,
    gender: optionalString,
    street: optionalString,
    zipCode: optionalString,
    city: optionalString,
    country: optionalString,
    sourceName: optionalString,
    masterBarcode: optionalString
  })
  .passthrough();
export type GetTicket = z.infer<typeof ticketSchema>;

export const transactionSchema = z
  .object({
    id: guidSchema,
    siteId: guidSchema.nullish(),
    siteName: optionalString,
    unitId: guidSchema.nullish(),
    unitName: optionalString,
    totalCreditsGross: decimalSchema,
    realCreditsGross: decimalSchema,
    giftCreditsGross: decimalSchema,
    currencyValueGross: decimalSchema,
    status: z.string(),
    updateDate: dateTimeSchema,
    transactionDate: dateTimeSchema.nullish(),
    serverReceiveDate: dateTimeSchema,
    receiptNr: optionalString,
    invoiceUrl: optionalString,
    invoicePdfUrl: optionalString,
    type: z.string()
  })
  .passthrough();
export type GetTransaction = z.infer<typeof transactionSchema>;

const idEntitySchema = z.object({ id: guidSchema }).passthrough();
const tagOverviewSchema = z.object({}).passthrough();
const fieldSchema = z.object({ id: guidSchema, updateDate: dateTimeSchema }).passthrough();
const unitSchema = z
  .object({ projectId: guidSchema, unitId: guidSchema, updateDate: dateTimeSchema })
  .passthrough();
const tagChangeSchema = z.object({ updateDate: dateTimeSchema }).passthrough();
const tagStateSchema = z.object({ updateDate: dateTimeSchema }).passthrough();
const tagBlacklistSchema = z.object({}).passthrough();
const ticketValidationSchema = z.object({}).passthrough();
const pageSchema = <T>(itemSchema: z.ZodType<T>) =>
  z.object({
    data: z.array(itemSchema).default([]),
    next: z.string().optional(),
    nextAvailable: z.boolean()
  });

export interface GetTransactionFilter extends PageRequest {
  readonly siteIds?: readonly string[];
  readonly unitIds?: readonly string[];
  readonly transactionItemTypes?: readonly string[];
  readonly receivedFrom?: string;
  readonly receivedUntil?: string;
}

const isGetTransactionFilter = (
  request: PageRequest | GetTransactionFilter
): request is GetTransactionFilter =>
  "siteIds" in request ||
  "unitIds" in request ||
  "transactionItemTypes" in request ||
  "receivedFrom" in request ||
  "receivedUntil" in request;

export interface GetClientConfig {
  readonly defaultPageSize?: number;
}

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
    iterate: (request?: Omit<PageRequest, "cursor">) =>
      this.iterate("/projects", request, projectSchema),
    sites: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/sites`, request, siteSchema),
      get: (projectId: string, siteId: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/sites/${encodeURIComponent(siteId)}`,
          siteSchema
        )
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
      iterate: (projectId: string, request?: Omit<GetTransactionFilter, "cursor">) =>
        this.iterate(
          `/projects/${encodeURIComponent(projectId)}/transactions`,
          request,
          transactionSchema
        )
    },
    taxRates: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/tax-rates`, request, idEntitySchema)
    },
    tagAssignments: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-assignments`,
          request,
          idEntitySchema
        )
    },
    tagBlacklists: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/tag-blacklists`,
          request,
          idEntitySchema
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
          tagChangeSchema
        ),
      get: (projectId: string, externalReference: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/tag-changes-via-ticket/${encodeURIComponent(externalReference)}`,
          tagChangeSchema
        )
    },
    workTimeStamps: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/work-time-stamps`,
          request,
          idEntitySchema
        ),
      get: (projectId: string, id: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/work-time-stamps/${encodeURIComponent(id)}`,
          idEntitySchema
        )
    },
    workTimes: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(`/projects/${encodeURIComponent(projectId)}/work-times`, request, idEntitySchema),
      get: (projectId: string, id: string) =>
        this.get(
          `/projects/${encodeURIComponent(projectId)}/work-times/${encodeURIComponent(id)}`,
          idEntitySchema
        )
    },
    ticketValidations: {
      list: (projectId: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectId)}/ticket-validations`,
          request,
          idEntitySchema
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

  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    return this.transport.request({ method: "GET", path }, schema);
  }

  private async list<T>(
    path: string,
    request: PageRequest | GetTransactionFilter | undefined,
    itemSchema: z.ZodType<T>
  ): Promise<Page<T>> {
    const pageRequest = request ?? { limit: this.defaultPageSize };
    const payload = await this.transport.request(
      {
        method: "GET",
        path,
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
    request: Omit<PageRequest, "cursor"> | Omit<GetTransactionFilter, "cursor"> | undefined,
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

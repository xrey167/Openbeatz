import { describe, expect, it, vi } from "vitest";

import { ValidationError, type HttpRequest, type HttpTransport } from "@openbeatz/integration-core";
import { GET_MAX_PAGE_SIZE, GetClient } from "./api/index.js";
import { isGetTransactionItem } from "./models/index.js";
import { GetApiError, GetFetchTransport } from "./transport/index.js";

const projectId = "123e4567-e89b-12d3-a456-426614174000";
const ticketId = "123e4567-e89b-12d3-a456-426614174001";
const updateDate = "2026-01-01T00:00:00+00:00";

const recordingTransport = (
  pages: (request: HttpRequest) => unknown
): { readonly transport: HttpTransport; readonly requests: HttpRequest[] } => {
  const requests: HttpRequest[] = [];
  return {
    requests,
    transport: {
      request: (request, schema) => {
        requests.push(request);
        return Promise.resolve(schema.parse(pages(request)));
      }
    }
  };
};

const collect = async <T>(items: AsyncIterable<T>): Promise<T[]> => {
  const values: T[] = [];
  for await (const item of items) values.push(item);
  return values;
};

describe("GET client filters", () => {
  it("rejects an out-of-range page limit instead of silently dropping transaction filters", async () => {
    const request = vi.fn();
    const client = new GetClient({ request });

    await expect(
      client.projects.transactions.list(projectId, { limit: 6_000, siteIds: ["site-1"] })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(client.projects.tickets.list(projectId, { limit: 0 })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      client.projects.transactions.list(projectId, { limit: 10, receivedFrom: "yesterday" })
    ).rejects.toBeInstanceOf(ValidationError);
    expect(request).not.toHaveBeenCalled();
  });

  it("sends each documented filter only to its own endpoint", async () => {
    const { transport, requests } = recordingTransport(() => ({ data: [], nextAvailable: false }));
    const client = new GetClient(transport);

    await client.projects.transactions.list(projectId, {
      limit: 10,
      siteIds: ["site-1"],
      receivedFrom: "2026-07-01T00:00:00+00:00"
    });
    await client.projects.tagAssignments.list(projectId, {
      limit: 10,
      externalTicketId: "order-42"
    });
    await client.projects.tickets.list(projectId, { limit: 10 });

    expect(requests[0]?.query).toMatchObject({
      limit: 10,
      siteIds: ["site-1"],
      receivedFrom: "2026-07-01T00:00:00+00:00"
    });
    expect(requests[0]?.query).not.toHaveProperty("externalTicketId");
    expect(requests[1]?.query).toMatchObject({ limit: 10, externalTicketId: "order-42" });
    expect(requests[1]?.query).not.toHaveProperty("siteIds");
    expect(Object.keys(requests[2]?.query ?? {}).sort()).toEqual(["limit", "next"]);
  });
});

describe("GET client iterators", () => {
  it("streams tickets across cursor pages", async () => {
    const { transport, requests } = recordingTransport((request) =>
      request.query?.next === undefined
        ? {
            data: [{ id: ticketId, cancelled: false, updateDate }],
            next: "cursor-2",
            nextAvailable: true
          }
        : {
            data: [{ id: projectId, cancelled: true, updateDate }],
            nextAvailable: false
          }
    );
    const client = new GetClient(transport);

    const tickets = await collect(client.projects.tickets.iterate(projectId, { limit: 1 }));

    expect(tickets.map((ticket) => ticket.id)).toEqual([ticketId, projectId]);
    expect(requests.map((request) => request.query?.next)).toEqual([undefined, "cursor-2"]);
  });

  it("carries the TicketPAY order filter into every tag-assignment page", async () => {
    const { transport, requests } = recordingTransport((request) =>
      request.query?.next === undefined
        ? {
            data: [
              {
                id: ticketId,
                type: "TicketScan",
                status: "Ok",
                updateDate,
                isIdentityProvider: false,
                isPrimaryIdentity: true,
                externalTicketId: "order-42",
                tagSession: "04A1B2C3D4E5F6-1"
              }
            ],
            next: "cursor-2",
            nextAvailable: true
          }
        : { data: [], nextAvailable: false }
    );
    const client = new GetClient(transport);

    const assignments = await collect(
      client.projects.tagAssignments.iterate(projectId, { limit: 50, externalTicketId: "order-42" })
    );

    expect(assignments).toHaveLength(1);
    expect(requests.map((request) => request.query?.externalTicketId)).toEqual([
      "order-42",
      "order-42"
    ]);
  });

  it("streams every transaction of one chip session", async () => {
    const { transport, requests } = recordingTransport(() => ({ data: [], nextAvailable: false }));
    const client = new GetClient(transport, { defaultPageSize: 250 });

    await collect(client.projects.tags.iterateTransactions(projectId, "04A1", "3"));
    await collect(client.projects.sites.iterate(projectId));
    await collect(client.projects.ticketValidations.iterate(projectId));
    await collect(client.projects.productLists.products.iterate(projectId, "list-1"));

    expect(requests.map((request) => [request.path, request.query?.limit])).toEqual([
      [`/projects/${projectId}/tags/04A1/sessions/3/transactions`, 250],
      [`/projects/${projectId}/sites`, 250],
      [`/projects/${projectId}/ticket-validations`, 250],
      [`/projects/${projectId}/product-lists/list-1/products`, 250]
    ]);
  });

  it("re-reads a stuck cursor at the maximum page size and treats a repeat there as the end", async () => {
    const second = "123e4567-e89b-12d3-a456-426614174002";
    const { transport, requests } = recordingTransport((request) => {
      // GET cannot advance past records sharing one position unless the page is large enough.
      if (request.query?.next === undefined)
        return { data: [{ id: projectId, updateDate }], next: "position-1", nextAvailable: true };
      if (request.query.limit === GET_MAX_PAGE_SIZE)
        return {
          data: [
            { id: projectId, updateDate },
            { id: second, updateDate }
          ],
          next: "position-1",
          nextAvailable: true
        };
      return { data: [{ id: projectId, updateDate }], next: "position-1", nextAvailable: true };
    });
    const client = new GetClient(transport);

    const ids = (await collect(client.projects.iterate({ limit: 1 }))).map((p) => p.id);

    expect(ids).toEqual([projectId, second]);
    expect(requests.map((request) => [request.query?.next, request.query?.limit])).toEqual([
      [undefined, 1],
      ["position-1", 1],
      ["position-1", GET_MAX_PAGE_SIZE]
    ]);
  });

  it("reports a full maximum-size page that cannot advance instead of truncating", async () => {
    const { transport } = recordingTransport((request) => {
      const count = request.query?.limit === GET_MAX_PAGE_SIZE ? GET_MAX_PAGE_SIZE : 1;
      return {
        data: Array.from({ length: count }, (_, index) => ({
          id: `123e4567-e89b-12d3-a456-${String(index).padStart(12, "0")}`,
          updateDate
        })),
        next: "position-1",
        nextAvailable: true
      };
    });
    const client = new GetClient(transport);

    await expect(collect(client.projects.iterate({ limit: 1 }))).rejects.toThrow(
      "cannot advance past a position holding at least 5000 records"
    );
  });

  it("reports a cursor cycle as a provider fault", async () => {
    const { transport } = recordingTransport((request) => ({
      data: [{ id: projectId, updateDate }],
      next: request.query?.next === "a" ? "b" : "a",
      nextAvailable: true
    }));
    const client = new GetClient(transport);

    await expect(collect(client.projects.iterate({ limit: 1 }))).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      collect(client.iteratePages(client.projects.list, { limit: 1 }))
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("GET transport configuration", () => {
  it("rejects fractional attempts and a non-finite timeout", () => {
    const fetch = vi.fn();
    expect(
      () => new GetFetchTransport({ bearerToken: "token", fetch, retry: { maxAttempts: 1.5 } })
    ).toThrow(GetApiError);
    expect(
      () => new GetFetchTransport({ bearerToken: "token", fetch, timeoutMs: Number.NaN })
    ).toThrow(GetApiError);
  });
});

describe("GET transaction contract", () => {
  it("validates the documented positions, chip session, payment and ticket scans", async () => {
    const transactionId = "123e4567-e89b-12d3-a456-426614174010";
    const productId = "123e4567-e89b-12d3-a456-426614174011";
    const { transport } = recordingTransport(() => ({
      data: [
        {
          id: transactionId,
          siteName: "Bar Nord",
          totalCreditsGross: "-11.00",
          realCreditsGross: "-11.00",
          giftCreditsGross: "0",
          currencyValueGross: "-11.00",
          status: "Ok",
          type: "Pos",
          updateDate,
          serverReceiveDate: updateDate,
          tagSession: "04A1B2C3-3",
          payment: { name: "Cashless", provider: null },
          ticketValidations: [{ id: ticketId, ticketId, ticketValid: true }],
          finances: [
            {
              id: projectId,
              productId,
              name: "Bier 0,4 l",
              count: 2,
              itemTotalCreditsGross: "-11.00",
              itemRealCreditsGross: "-11.00",
              taxRateRate: "19",
              type: "SellProduct",
              accountingCategoryName: "Getränke"
            }
          ]
        },
        {
          id: ticketId,
          totalCreditsGross: 0,
          realCreditsGross: 0,
          giftCreditsGross: 0,
          currencyValueGross: 0,
          status: "Ok",
          type: "Info",
          updateDate,
          serverReceiveDate: updateDate
        }
      ],
      nextAvailable: false
    }));
    const client = new GetClient(transport);

    const [sale, legacy] = (await client.projects.transactions.list(projectId, { limit: 10 }))
      .items;

    expect(sale?.tagSession).toBe("04A1B2C3-3");
    expect(sale?.finances[0]).toMatchObject({
      productId,
      name: "Bier 0,4 l",
      count: 2,
      type: "SellProduct"
    });
    expect(sale?.ticketValidations[0]?.ticketId).toBe(ticketId);
    expect(sale?.payment?.name).toBe("Cashless");
    expect(legacy?.finances).toEqual([]);
    expect(isGetTransactionItem({ id: projectId, type: "SellProduct", count: 2 })).toBe(true);
    expect(isGetTransactionItem({ id: projectId, type: "SellProduct", count: "2" })).toBe(false);
  });
});

describe("GET live pagination", () => {
  it("sends back only the token of the documented next URL and skips repeated records", async () => {
    const second = "123e4567-e89b-12d3-a456-426614174002";
    const { transport, requests } = recordingTransport((request) =>
      request.query?.next === undefined
        ? {
            data: [
              { id: ticketId, cancelled: false, updateDate },
              { id: projectId, cancelled: false, updateDate }
            ],
            next: `https://api.get.systems/projects/${projectId}/tickets?limit=2&next=MjAyNi0wNy0xN1QxMToyMDowNlo%3D`,
            nextAvailable: true
          }
        : {
            // GET repeats a record that shares its update time with the previous page.
            data: [
              { id: projectId, cancelled: false, updateDate },
              { id: second, cancelled: false, updateDate }
            ],
            nextAvailable: false
          }
    );
    const client = new GetClient(transport);

    const ids = (await collect(client.projects.tickets.iterate(projectId, { limit: 2 }))).map(
      (t) => t.id
    );

    expect(requests.map((request) => request.query?.next)).toEqual([
      undefined,
      "MjAyNi0wNy0xN1QxMToyMDowNlo="
    ]);
    expect(ids).toEqual([ticketId, projectId, second]);
  });
});

describe("GET filters at the maximum page size", () => {
  it("accepts filters with 5 000 records per page", async () => {
    const { transport, requests } = recordingTransport(() => ({ data: [], nextAvailable: false }));
    const client = new GetClient(transport);

    await client.projects.tagAssignments.list(projectId, { limit: 5_000, externalTicketId: "t-1" });
    await client.projects.transactions.list(projectId, { limit: 5_000, siteIds: ["s-1"] });

    expect(requests.map((request) => request.query?.limit)).toEqual([5_000, 5_000]);
  });
});

import { GetApiError, type GetClient, type GetTransaction } from "@openbeatz/get-client";
import { ValidationError } from "@openbeatz/integration-core";
import type { TicketpayApi } from "@openbeatz/ticketpay-client";

import { tagSessionsToLoad } from "./match.js";
import type { JourneySnapshot } from "./model.js";
import { parseGetTagSession, type GetTagSessionParser } from "./tag-session.js";

export interface JourneySources {
  readonly ticketpay: Pick<TicketpayApi, "orders" | "tickets" | "products" | "transactions">;
  readonly get: Pick<GetClient, "projects">;
}

export interface JourneyScope {
  readonly ticketpayEventIds: readonly (string | number)[];
  readonly getProjectId: string;
}

export interface CollectJourneyOptions {
  /** Page size for both providers (1–500, default 100). */
  readonly pageSize?: number;
  /** Upper bound per resource; a larger export is refused instead of silently cut (default 200 000). */
  readonly maxRecordsPerResource?: number;
  /** Parallel chip-session requests (default 4). */
  readonly concurrency?: number;
  readonly signal?: AbortSignal;
  readonly parseTagSession?: GetTagSessionParser;
  /**
   * How GET cashless transactions are loaded:
   * - `chip-session` (default): one request per matched chip session; fast for a few customers.
   * - `project`: streams every project transaction once and keeps those whose `tagSession`
   *   belongs to a matched ticket. Needs no tag-session parsing and suits full-event reports.
   */
  readonly getTransactionSource?: GetTransactionSource;
  /** Upper bound of streamed project transactions in `project` mode (default 5 000 000). */
  readonly maxProjectTransactions?: number;
  readonly onProgress?: (message: string) => void;
}

export type GetTransactionSource = "chip-session" | "project";

const collect = async <T>(
  items: AsyncIterable<T>,
  label: string,
  maxRecords: number
): Promise<T[]> => {
  const values: T[] = [];
  for await (const item of items) {
    values.push(item);
    if (values.length > maxRecords) {
      throw new ValidationError(
        `${label} exceeds ${maxRecords} records; narrow the scope or raise maxRecordsPerResource`
      );
    }
  }
  return values;
};

const uniqueById = <T extends { readonly id?: string | number | undefined }>(
  items: readonly T[]
): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (item.id === undefined) return true;
    const key = String(item.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const runLimited = async <T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> => {
  let next = 0;
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await worker(item);
    }
  });
  await Promise.all(lanes);
};

/**
 * Reads everything one journey report needs, read-only:
 * TicketPAY orders, tickets, products and payments of the selected events,
 * GET tickets and tag assignments of the selected project, and the cashless
 * transactions of exactly those chip sessions that belong to a matched ticket.
 */
export const collectJourneySnapshot = async (
  sources: JourneySources,
  scope: JourneyScope,
  options: CollectJourneyOptions = {}
): Promise<JourneySnapshot> => {
  const pageSize = options.pageSize ?? 100;
  const maxRecords = options.maxRecordsPerResource ?? 200_000;
  const concurrency = options.concurrency ?? 4;
  const parse = options.parseTagSession ?? parseGetTagSession;
  const progress = options.onProgress ?? (() => undefined);
  const requestOptions = options.signal === undefined ? {} : { signal: options.signal };
  if (scope.ticketpayEventIds.length === 0)
    throw new ValidationError("At least one TicketPAY event id is required");
  if (scope.getProjectId.trim().length === 0)
    throw new ValidationError("A GET project id is required");
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new ValidationError("concurrency must be a positive integer");

  const orders = [];
  const tickets = [];
  const products = [];
  const transactions = [];
  for (const eventId of scope.ticketpayEventIds) {
    // TicketPAY caps an export at 10 000 records; iterateAll reads it in time windows.
    const filter = { eventId };
    const windowOptions = { ...requestOptions, perPage: Math.max(pageSize, 100) };
    progress(`TicketPAY Event ${eventId}: Aufträge`);
    orders.push(
      ...(await collect(
        sources.ticketpay.orders.iterateAll(filter, windowOptions),
        "TicketPAY orders",
        maxRecords
      ))
    );
    progress(`TicketPAY Event ${eventId}: Tickets`);
    tickets.push(
      ...(await collect(
        sources.ticketpay.tickets.iterateAll(filter, windowOptions),
        "TicketPAY tickets",
        maxRecords
      ))
    );
    progress(`TicketPAY Event ${eventId}: Produkte`);
    products.push(
      ...(await collect(
        sources.ticketpay.products.iterateAll(filter, windowOptions),
        "TicketPAY products",
        maxRecords
      ))
    );
    progress(`TicketPAY Event ${eventId}: Zahlungen`);
    transactions.push(
      ...(await collect(
        sources.ticketpay.transactions.iterateAll(filter, windowOptions),
        "TicketPAY transactions",
        maxRecords
      ))
    );
  }

  const getRequest = { limit: pageSize, ...requestOptions };
  progress(`GET Projekt ${scope.getProjectId}: Tickets`);
  const getTickets = await collect(
    sources.get.projects.tickets.iterate(scope.getProjectId, getRequest),
    "GET tickets",
    maxRecords
  );
  progress(`GET Projekt ${scope.getProjectId}: Tag-Zuordnungen`);
  const tagAssignments = await collect(
    sources.get.projects.tagAssignments.iterate(scope.getProjectId, getRequest),
    "GET tag assignments",
    maxRecords
  );

  const partial: JourneySnapshot = {
    ticketpay: {
      orders: uniqueById(orders),
      tickets: uniqueById(tickets),
      products: uniqueById(products),
      transactions: uniqueById(transactions)
    },
    get: {
      tickets: uniqueById(getTickets),
      tagAssignments: uniqueById(tagAssignments),
      transactionsBySession: new Map(),
      unresolvedSessions: new Map()
    }
  };

  const sessions = tagSessionsToLoad(partial);
  const transactionsBySession = new Map<string, GetTransaction[]>();
  const unresolvedSessions = new Map<string, string>();

  if ((options.getTransactionSource ?? "chip-session") === "project") {
    const wanted = new Set(sessions);
    const maxProjectTransactions = options.maxProjectTransactions ?? 5_000_000;
    progress(
      `GET Projekt ${scope.getProjectId}: alle Transaktionen für ${sessions.length} Chip-Sessions`
    );
    let streamed = 0;
    for await (const transaction of sources.get.projects.transactions.iterate(
      scope.getProjectId,
      getRequest
    )) {
      streamed += 1;
      if (streamed > maxProjectTransactions) {
        throw new ValidationError(
          `GET project transactions exceed ${maxProjectTransactions}; raise maxProjectTransactions or use chip-session mode`
        );
      }
      const session = transaction.tagSession?.trim();
      if (session === undefined || !wanted.has(session)) continue;
      const list = transactionsBySession.get(session);
      if (list === undefined) transactionsBySession.set(session, [transaction]);
      else list.push(transaction);
    }
    // A matched chip without any project transaction simply has none.
    for (const session of sessions) {
      if (!transactionsBySession.has(session)) transactionsBySession.set(session, []);
    }
    return {
      ticketpay: partial.ticketpay,
      get: { ...partial.get, transactionsBySession, unresolvedSessions }
    };
  }

  progress(`GET: Transaktionen für ${sessions.length} Chip-Sessions`);
  await runLimited(sessions, concurrency, async (session) => {
    const reference = parse(session);
    if (reference === undefined) {
      unresolvedSessions.set(
        session,
        "Format der GET-Tag-Session nicht erkannt; mit --get-transactions project laden"
      );
      return;
    }
    try {
      transactionsBySession.set(
        session,
        await collect(
          sources.get.projects.tags.iterateTransactions(
            scope.getProjectId,
            reference.tagNr,
            reference.sessionCounter,
            getRequest
          ),
          "GET chip-session transactions",
          maxRecords
        )
      );
    } catch (error) {
      if (error instanceof GetApiError && error.status === 404) {
        unresolvedSessions.set(session, "GET kennt diese Chip-Session nicht (HTTP 404)");
        return;
      }
      throw error;
    }
  });

  return {
    ticketpay: partial.ticketpay,
    get: { ...partial.get, transactionsBySession, unresolvedSessions }
  };
};

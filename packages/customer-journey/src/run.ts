import { createGetClient, type GetFetch } from "@openbeatz/get-client";
import { createTicketpayClient, type TicketpayFetch } from "@openbeatz/ticketpay-client";

import { collectJourneySnapshot, type CollectJourneyOptions } from "./collect.js";
import {
  parseCustomerJourneyConfig,
  type CustomerJourneyConfig,
  type CustomerJourneyEnvironment
} from "./config.js";
import { buildCustomerJourneyReport } from "./match.js";
import type { JourneyReport } from "./model.js";

export interface RunCustomerJourneyOptions extends Omit<CollectJourneyOptions, "pageSize"> {
  /** Defaults to `process.env`; the API keys must be stored there (or in a loaded `.env`). */
  readonly environment?: CustomerJourneyEnvironment;
  /** Overrides the environment, e.g. when keys come from a secret manager. */
  readonly config?: CustomerJourneyConfig;
  readonly mask?: boolean;
  readonly customer?: string;
  readonly now?: Date;
  /** Test seams; production uses the runtime's `fetch`. */
  readonly ticketpayFetch?: TicketpayFetch;
  readonly getFetch?: GetFetch;
}

/**
 * Loads TicketPAY and GET with the stored API keys and returns the complete
 * customer journey including every match decision and the source records:
 * Kunde → TicketPAY-Aufträge, Tickets, Zahlungen → GET-Ticket → Chip-Session →
 * GET-Transaktionen. Everything is read-only.
 */
export const runCustomerJourney = async (
  options: RunCustomerJourneyOptions = {}
): Promise<JourneyReport> => {
  const config = options.config ?? parseCustomerJourneyConfig(options.environment ?? process.env);
  const ticketpay = createTicketpayClient({
    apiKey: config.ticketpayApiKey,
    ...(options.ticketpayFetch === undefined ? {} : { fetch: options.ticketpayFetch })
  });
  const get = createGetClient({
    bearerToken: config.getBearerToken,
    defaultPageSize: config.pageSize,
    ...(options.getFetch === undefined ? {} : { fetch: options.getFetch })
  });
  const snapshot = await collectJourneySnapshot(
    { ticketpay, get },
    { ticketpayEventIds: config.ticketpayEventIds, getProjectId: config.getProjectId },
    {
      pageSize: config.pageSize,
      ...(options.maxRecordsPerResource === undefined
        ? {}
        : { maxRecordsPerResource: options.maxRecordsPerResource }),
      ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.parseTagSession === undefined
        ? {}
        : { parseTagSession: options.parseTagSession }),
      getTransactionSource: options.getTransactionSource ?? config.getTransactionSource,
      ...(options.maxProjectTransactions === undefined
        ? {}
        : { maxProjectTransactions: options.maxProjectTransactions }),
      ...(options.onProgress === undefined ? {} : { onProgress: options.onProgress })
    }
  );
  return buildCustomerJourneyReport(snapshot, {
    ticketpayEventIds: config.ticketpayEventIds,
    getProjectId: config.getProjectId,
    ...(options.mask === undefined ? {} : { mask: options.mask }),
    ...(options.customer === undefined ? {} : { customer: options.customer }),
    ...(options.now === undefined ? {} : { now: options.now })
  });
};

export interface JourneySourceOverview {
  readonly ticketpayEvents: readonly {
    readonly id: string;
    readonly name: string | null;
    readonly startsAt: string | null;
  }[];
  readonly getProjects: readonly {
    readonly id: string;
    readonly name: string | null;
    readonly beginDate: string | null;
  }[];
}

/** Lists the TicketPAY events and GET projects the stored keys can read, to fill in the scope. */
export const listJourneySources = async (
  options: Pick<
    RunCustomerJourneyOptions,
    "environment" | "ticketpayFetch" | "getFetch" | "signal"
  > = {}
): Promise<JourneySourceOverview> => {
  const config = parseCustomerJourneyConfig(options.environment ?? process.env, "credentials");
  const request = options.signal === undefined ? {} : { signal: options.signal };
  const ticketpay = createTicketpayClient({
    apiKey: config.ticketpayApiKey,
    ...(options.ticketpayFetch === undefined ? {} : { fetch: options.ticketpayFetch })
  });
  const get = createGetClient({
    bearerToken: config.getBearerToken,
    ...(options.getFetch === undefined ? {} : { fetch: options.getFetch })
  });
  const ticketpayEvents = [];
  for await (const event of ticketpay.events.iterate({ perPage: 100 }, request)) {
    ticketpayEvents.push({
      id: String(event.id),
      name: event.name_de ?? event.name_en ?? null,
      startsAt: event.start_time ?? null
    });
  }
  const getProjects = [];
  for await (const project of get.projects.iterate({ limit: 100, ...request })) {
    getProjects.push({
      id: project.id,
      name: project.name ?? null,
      beginDate: project.beginDate ?? null
    });
  }
  return { ticketpayEvents, getProjects };
};

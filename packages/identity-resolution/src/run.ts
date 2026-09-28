import { GET_MAX_PAGE_SIZE, type GetClient } from "@openbeatz/get-client";
import { createPseudonymizer } from "@openbeatz/source-store-loader";
import type { TicketpayApi } from "@openbeatz/ticketpay-client";
import type { Pool } from "pg";

import type { IdentityConfig } from "./config.js";
import { runIdentityResolution, type RunResult } from "./engine.js";
import { createIdentityHasher, createRevisionHasher } from "./keys.js";
import { computeMetrics, type RunMetrics } from "./metrics.js";
import type { IdentityInput } from "./observations.js";
import {
  loadResolutionContext,
  loadStoredState,
  persistRun,
  withTenant,
  type PersistSummary
} from "./persist.js";

type SourceRecord = Readonly<Record<string, unknown>>;

export interface IdentityClients {
  readonly ticketpay: Pick<TicketpayApi, "events" | "orders" | "tickets">;
  readonly get?: Pick<GetClient, "projects">;
}

const collect = async <T>(records: AsyncIterable<T>, signal?: AbortSignal): Promise<T[]> => {
  const values: T[] = [];
  for await (const record of records) {
    if (signal?.aborted === true) throw new Error("Identity resolution was aborted");
    values.push(record);
  }
  return values;
};

/**
 * Reads everything the matcher needs from the provider clients: TicketPAY
 * events, orders and tickets per event (windowed `iterateAll` from
 * `TICKETPAY_EXPORT_FROM`), GET projects, tickets and tag assignments per
 * project. The data stays in memory; nothing is written or logged.
 */
export const collectIdentityInput = async (
  clients: IdentityClients,
  config: Pick<IdentityConfig, "ticketpay" | "get">,
  options: { readonly signal?: AbortSignal; readonly onProgress?: (message: string) => void } = {}
): Promise<IdentityInput> => {
  const request = options.signal === undefined ? {} : { signal: options.signal };
  const windows = {
    ...request,
    from: config.ticketpay.from ?? new Date(Date.now() - 2 * 365 * 24 * 3_600_000)
  };
  const wanted = new Set(config.ticketpay.eventIds.map(String));
  const events = (
    await collect<SourceRecord>(
      clients.ticketpay.events.iterate({ perPage: 100 }, request),
      options.signal
    )
  ).filter((event) => wanted.has(String(event.id)));
  const orders: SourceRecord[] = [];
  const tickets: SourceRecord[] = [];
  for (const eventId of config.ticketpay.eventIds) {
    const filter = { eventId };
    orders.push(
      ...(await collect<SourceRecord>(
        clients.ticketpay.orders.iterateAll(filter, windows),
        options.signal
      ))
    );
    tickets.push(
      ...(await collect<SourceRecord>(
        clients.ticketpay.tickets.iterateAll(filter, windows),
        options.signal
      ))
    );
    options.onProgress?.(`TicketPAY-Event ${String(eventId)}: Aufträge und Tickets gelesen`);
  }
  const getTickets: { projectId: string; ticket: SourceRecord }[] = [];
  const tagAssignments: { projectId: string; assignment: SourceRecord }[] = [];
  const getProjects: SourceRecord[] = [];
  if (config.get !== undefined && clients.get !== undefined) {
    const pageRequest = { limit: GET_MAX_PAGE_SIZE, ...request };
    for await (const project of clients.get.projects.iterate(pageRequest))
      if (config.get.projectIds.includes(project.id)) getProjects.push(project);
    for (const projectId of config.get.projectIds) {
      for await (const ticket of clients.get.projects.tickets.iterate(projectId, pageRequest))
        getTickets.push({ projectId, ticket });
      for await (const assignment of clients.get.projects.tagAssignments.iterate(
        projectId,
        pageRequest
      ))
        tagAssignments.push({ projectId, assignment });
      options.onProgress?.(`GET-Projekt ${projectId}: Tickets und Tag-Zuordnungen gelesen`);
    }
  }
  return { ticketpayEvents: events, getProjects, orders, tickets, getTickets, tagAssignments };
};

export interface ResolutionOutcome {
  readonly result: RunResult;
  readonly metrics: RunMetrics;
  readonly persisted: PersistSummary | null;
}

const idOf = (value: unknown): string | null =>
  typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : typeof value === "string" && value.trim() !== ""
      ? value.trim()
      : null;

/** Source events the input refers to (for the canonical-event lookup). */
const eventsOf = (
  input: IdentityInput
): { readonly ticketpay: string[]; readonly get: string[] } => {
  const ticketpay = new Set<string>();
  for (const event of input.ticketpayEvents ?? []) {
    const id = idOf(event.id);
    if (id !== null) ticketpay.add(id);
  }
  for (const record of [...input.orders, ...input.tickets]) {
    const id = idOf(record.event_id);
    if (id !== null) ticketpay.add(id);
  }
  const get = new Set<string>();
  for (const project of input.getProjects ?? []) {
    const id = idOf(project.id);
    if (id !== null) get.add(id);
  }
  for (const { projectId } of [...(input.getTickets ?? []), ...(input.tagAssignments ?? [])])
    get.add(projectId);
  return { ticketpay: [...ticketpay], get: [...get] };
};

/**
 * Full rebuild against the stored state; with `dryRun` nothing is written.
 * `partial: true` keeps stored observations the input no longer yields (for a
 * deliberately narrower export window) instead of superseding them.
 */
export const resolveIdentities = async (
  input: IdentityInput,
  config: IdentityConfig,
  pool: Pool | null,
  options: {
    readonly dryRun?: boolean;
    readonly importDate?: string;
    readonly partial?: boolean;
  } = {}
): Promise<ResolutionOutcome> => {
  const pseudonyms = createPseudonymizer(config.tenantKey, config.storeHmacSecret);
  const hash = createIdentityHasher(config.tenantKey, config.identityHmacSecret);
  const engineOptions = {
    personalizedStatuses: config.personalizedStatuses,
    email: {
      festivalDomains: config.festivalDomains,
      disposableDomains: config.disposableDomains
    },
    phone: { hotlines: config.hotlines },
    importDate: options.importDate ?? new Date().toISOString().slice(0, 10),
    r6Auto: config.r6Auto,
    admission: {
      admissionProductIds: config.admissionProductIds,
      nonAdmissionProductIds: config.nonAdmissionProductIds
    }
  };
  if (pool === null || options.dryRun === true) {
    const result = runIdentityResolution(input, { pseudonyms, hash }, engineOptions);
    return { result, metrics: computeMetrics(result), persisted: null };
  }
  return withTenant(pool, config.tenantKey, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('openbeatz-identity:' || $1))", [
      config.tenantKey
    ]);
    const stored = await loadStoredState(client, config.tenantKey);
    const context = await loadResolutionContext(
      client,
      config.tenantKey,
      pseudonyms,
      eventsOf(input)
    );
    const result = runIdentityResolution(
      input,
      { pseudonyms, hash },
      {
        ...engineOptions,
        canonicalEvents: context.canonicalEvents,
        admission: {
          ...engineOptions.admission,
          itemKindByProductHmac: context.itemKindByProductHmac
        }
      },
      stored.prior
    );
    const persisted = await persistRun(
      client,
      {
        tenantKey: config.tenantKey,
        pseudonyms,
        revisionHash: createRevisionHasher(config.tenantKey, config.identityHmacSecret),
        retireMissing: options.partial !== true
      },
      result,
      stored
    );
    return { result, metrics: computeMetrics(result), persisted };
  });
};

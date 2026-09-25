import { createGetClient, type GetClient } from "@openbeatz/get-client";
import { GetToOdooSync } from "@openbeatz/get-to-odoo";
import {
  OdooMarketingIngestionPort,
  OdooMarketingSyncCheckpointPort,
  OdooMarketingSyncLeasePort
} from "@openbeatz/marketing-ingestion";
import { createTicketpayClient, type TicketpayClient } from "@openbeatz/ticketpay-client";
import { TicketPayToOdooSync } from "@openbeatz/ticketpay-to-odoo";
import {
  parseSourceSyncConfig,
  parseSourceSyncConfigValue,
  type SourceSyncConfig
} from "./config.js";
import { createGetProjectSyncAdapters } from "./get-project-adapter.js";
import {
  OdooMarketingVersionedGateway,
  type OdooMarketingAddonCapabilities
} from "./odoo-marketing-versioned-gateway.js";
import { syncGetProjectsOnce, type GetProjectSyncResult } from "./get-project-sync.js";
import { createTicketpayExportAdapters } from "./ticketpay-export-adapters.js";
import {
  syncTicketpayExportOnce,
  type TicketpayExportSyncResult
} from "./ticketpay-export-sync.js";

export interface SourceSyncDoctorResult {
  readonly odooCheckpointAccess: boolean;
  readonly odooMarketingContractVersion: 1;
  readonly getApiAccess: boolean;
  readonly ticketpayApiAccess: boolean;
}

export interface SourceSyncRunResult {
  readonly get?: GetProjectSyncResult | undefined;
  readonly ticketpay: readonly TicketpayExportSyncResult[];
}

const audit = {
  record: (event: {
    readonly action: string;
    readonly outcome: string;
    readonly subjectType: string;
    readonly correlationId: string;
  }): Promise<void> => {
    process.stdout.write(
      `${JSON.stringify({
        event: "source_sync.mapping",
        action: event.action,
        outcome: event.outcome,
        subjectType: event.subjectType,
        correlationId: event.correlationId
      })}\n`
    );
    return Promise.resolve();
  }
};

/** Odoo-backed source sync: account-wide GET projects and allowlisted TicketPAY events. */
export class SourceSyncService {
  public readonly config: SourceSyncConfig;
  private readonly getClient: GetClient | undefined;
  private readonly ticketpayClient: TicketpayClient | undefined;
  private readonly ingestion;
  private readonly checkpoint;
  private readonly lease;
  private readonly gateway: OdooMarketingVersionedGateway;

  public constructor(config: SourceSyncConfig = parseSourceSyncConfig()) {
    this.config = parseSourceSyncConfigValue(config);
    config = this.config;
    this.gateway = new OdooMarketingVersionedGateway({
      url: config.odooUrl,
      apiKey: config.odooApiKey,
      ...(config.odooLogin === undefined ? {} : { login: config.odooLogin }),
      ...(config.odooDatabase === undefined ? {} : { database: config.odooDatabase }),
      requestTimeoutMs: 15_000
    });
    this.ingestion = new OdooMarketingIngestionPort(this.gateway);
    this.checkpoint = new OdooMarketingSyncCheckpointPort(this.gateway);
    this.lease = new OdooMarketingSyncLeasePort(this.gateway);
    this.getClient =
      config.getBearerToken === undefined
        ? undefined
        : createGetClient({ bearerToken: config.getBearerToken, timeoutMs: 15_000 });
    this.ticketpayClient =
      config.ticketpayApiKey === undefined
        ? undefined
        : createTicketpayClient({ apiKey: config.ticketpayApiKey, timeoutMs: 15_000 });
  }

  /** Bounded read-only provider probes and a non-creating Odoo checkpoint permission probe. */
  public async doctor(signal?: AbortSignal): Promise<SourceSyncDoctorResult> {
    const capabilities = await this.preflightOdoo();
    if (this.getClient !== undefined)
      await this.getClient.projects.list({ limit: 1, ...(signal === undefined ? {} : { signal }) });
    if (this.ticketpayClient !== undefined) {
      const firstEventId = this.config.ticketpayEventIds[0];
      if (firstEventId === undefined) throw new TypeError("TicketPAY event allowlist is empty");
      await this.ticketpayClient.events.list(
        { id: firstEventId, perPage: 1 },
        signal === undefined ? {} : { signal }
      );
    }
    return {
      odooCheckpointAccess: true,
      odooMarketingContractVersion: capabilities.contractVersion,
      getApiAccess: this.getClient !== undefined,
      ticketpayApiAccess: this.ticketpayClient !== undefined
    };
  }

  /** Executes one bounded run, with TicketPAY children always restricted to explicit events. */
  public async runOnce(signal?: AbortSignal): Promise<SourceSyncRunResult> {
    await this.preflightOdoo();
    let get: GetProjectSyncResult | undefined;
    if (this.getClient !== undefined && this.config.getBearerToken !== undefined) {
      const workflow = new GetToOdooSync({ audit, marketingIngestion: this.ingestion });
      const adapters = createGetProjectSyncAdapters(this.getClient, workflow);
      get = await syncGetProjectsOnce({
        projects: adapters.projects,
        mapper: adapters.mapper,
        checkpoint: this.checkpoint,
        lease: this.lease,
        pageSize: this.config.pageSize,
        maxPagesPerRun: this.config.maxPagesPerRun,
        leaseSeconds: this.config.leaseSeconds,
        ...(signal === undefined ? {} : { signal })
      });
    }

    const ticketpayResults: TicketpayExportSyncResult[] = [];
    if (this.ticketpayClient !== undefined && this.config.ticketpayApiKey !== undefined) {
      const workflow = new TicketPayToOdooSync({ audit, marketingIngestion: this.ingestion });
      const adapters = createTicketpayExportAdapters(this.ticketpayClient, workflow);
      for (const eventId of this.config.ticketpayEventIds) {
        for (const resource of ["events", "products", "orders"] as const) {
          const adapter = adapters[resource];
          const result = await syncTicketpayExportOnce({
            resource,
            eventId,
            pages: adapter.pages,
            mapper: adapter.mapper,
            checkpoint: this.checkpoint,
            lease: this.lease,
            pageSize: this.config.pageSize,
            maxPagesPerRun: this.config.maxPagesPerRun,
            leaseSeconds: this.config.leaseSeconds,
            ...(signal === undefined ? {} : { signal })
          });
          ticketpayResults.push(result);
          if (result.status === "partial" || result.status === "already-running") break;
        }
      }
    }

    return { ...(get === undefined ? {} : { get }), ticketpay: ticketpayResults };
  }

  private async preflightOdoo(): Promise<OdooMarketingAddonCapabilities> {
    const capabilities = await this.gateway.getMarketingAddonCapabilities();
    await this.checkpoint.load({ source: "get", resource: "projects", scopeKey: "doctor" });
    return capabilities;
  }
}

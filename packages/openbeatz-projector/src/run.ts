import { createPseudonymizer } from "@openbeatz/source-store-loader";
import pg from "pg";

import type { ProjectorConfig, ProjectorJob } from "./config.js";
import { type JobContext, readSource, writeOpenbeatz } from "./context.js";
import {
  finishImportRun,
  type ImportRun,
  openImportRun,
  projectorScopeHash,
  readSourceFence,
  type SourceFence
} from "./fence.js";
import { type BridgeResult, runBridge } from "./jobs/bridge.js";
import { type EventMasterResult, runEventMaster } from "./jobs/event-master.js";
import { type ItemCatalogResult, runItemCatalog } from "./jobs/item-catalog.js";
import { runSourceProjection, type SourceProjectionResult } from "./jobs/source-projection.js";
import { buildReport, type ProjectorReport } from "./report.js";
import {
  GET_SPECS,
  obResource,
  POSITION_KEY_RESOURCE,
  type SourceSystem,
  TICKETPAY_SPECS
} from "./source-specs.js";

export interface ProjectorResult {
  readonly fences: readonly SourceFence[];
  readonly runs: readonly { system: SourceSystem; fresh: boolean }[];
  readonly sourceProjection?: SourceProjectionResult;
  readonly bridge?: BridgeResult;
  readonly eventMaster?: EventMasterResult;
  readonly itemCatalog?: ItemCatalogResult;
  readonly report: ProjectorReport;
}

export interface ProjectorPools {
  readonly ticketpay: pg.Pool;
  readonly get: pg.Pool;
  readonly openbeatz: pg.Pool;
}

const scopeResources = (system: SourceSystem): string[] =>
  system === "ticketpay"
    ? TICKETPAY_SPECS.map((spec) => obResource("ticketpay", spec.storeResource))
    : [
        ...GET_SPECS.map((spec) => obResource("get", spec.storeResource)),
        obResource("get", POSITION_KEY_RESOURCE)
      ];

/**
 * Runs the selected jobs in their fixed order. The source projection is
 * fenced: it starts only after the loaders finished (no running sync run)
 * and records one `ob_import_run` per source system and source fence; the
 * run is published when the job succeeds and marked failed otherwise.
 */
export const runProjector = async (
  config: ProjectorConfig,
  pools: ProjectorPools,
  progress: (message: string) => void = () => undefined
): Promise<ProjectorResult> => {
  const runs = new Map<SourceSystem, ImportRun>();
  const baseContext: JobContext = {
    config,
    pools,
    pseudonyms: createPseudonymizer(config.tenantKey, config.hmacSecret),
    runs,
    progress
  };
  const fences: SourceFence[] = [];
  for (const system of ["ticketpay", "get"] as const)
    fences.push(
      await readSource(baseContext, system, (client) =>
        readSourceFence(client, system, config.tenantKey, config.ignoreRunningSync)
      )
    );
  const has = (job: ProjectorJob) => config.jobs.includes(job);

  let sourceProjection: SourceProjectionResult | undefined;
  if (has("source_projection")) {
    for (const fence of fences)
      runs.set(
        fence.system,
        await writeOpenbeatz(baseContext, (client) =>
          openImportRun(
            client,
            config.tenantKey,
            fence,
            projectorScopeHash(fence.system, scopeResources(fence.system))
          )
        )
      );
    try {
      sourceProjection = await runSourceProjection(baseContext);
      const unresolved = Object.values(sourceProjection.resources).some(
        (resource) => resource.relationsUnresolved > 0
      );
      for (const run of runs.values())
        await writeOpenbeatz(baseContext, (client) =>
          finishImportRun(client, config.tenantKey, run, unresolved ? "partial" : "published")
        );
    } catch (error) {
      for (const run of runs.values())
        await writeOpenbeatz(baseContext, (client) =>
          finishImportRun(
            client,
            config.tenantKey,
            run,
            "failed",
            error instanceof Error ? error.name.slice(0, 60) : "unknown"
          )
        ).catch(() => undefined);
      throw error;
    }
  }
  const bridge = has("bridge") ? await runBridge(baseContext) : undefined;
  const eventMaster = has("event_master") ? await runEventMaster(baseContext) : undefined;
  const itemCatalog = has("item_catalog") ? await runItemCatalog(baseContext) : undefined;
  const report = await writeOpenbeatz(baseContext, (client) =>
    buildReport(client, config.tenantKey)
  );
  return {
    fences,
    runs: [...runs.values()].map((run) => ({ system: run.system, fresh: run.fresh })),
    ...(sourceProjection === undefined ? {} : { sourceProjection }),
    ...(bridge === undefined ? {} : { bridge }),
    ...(eventMaster === undefined ? {} : { eventMaster }),
    ...(itemCatalog === undefined ? {} : { itemCatalog }),
    report
  };
};

/** Opens one pool per store; the stores are separate databases. */
export const createProjectorPools = (config: ProjectorConfig): ProjectorPools => ({
  ticketpay: new pg.Pool({ connectionString: config.ticketpayDatabaseUrl, max: 2 }),
  get: new pg.Pool({ connectionString: config.getDatabaseUrl, max: 2 }),
  openbeatz: new pg.Pool({ connectionString: config.openbeatzDatabaseUrl, max: 2 })
});

export const closeProjectorPools = async (pools: ProjectorPools): Promise<void> => {
  await Promise.allSettled([pools.ticketpay.end(), pools.get.end(), pools.openbeatz.end()]);
};

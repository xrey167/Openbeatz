import type { Pseudonymizer } from "@openbeatz/source-store-loader";
import type { Pool, PoolClient } from "pg";

import type { ProjectorConfig } from "./config.js";
import { withTenant } from "./db.js";
import type { ImportRun } from "./fence.js";
import type { SourceSystem } from "./source-specs.js";

/** Everything a projector job needs; the stores are separate databases (no dblink). */
export interface JobContext {
  readonly config: ProjectorConfig;
  readonly pools: {
    readonly ticketpay: Pool;
    readonly get: Pool;
    readonly openbeatz: Pool;
  };
  readonly pseudonyms: Pseudonymizer;
  /** Import runs of this projector run, per source system (opened by the orchestrator). */
  readonly runs: ReadonlyMap<SourceSystem, ImportRun>;
  readonly progress: (message: string) => void;
}

/** A read transaction on a source store with the tenant set. */
export const readSource = <T>(
  context: JobContext,
  system: SourceSystem,
  work: (client: PoolClient) => Promise<T>
): Promise<T> =>
  withTenant(
    system === "ticketpay" ? context.pools.ticketpay : context.pools.get,
    context.config.tenantKey,
    work
  );

/** A write transaction on the OpenBeatz Store (optionally as the writer role). */
export const writeOpenbeatz = <T>(
  context: JobContext,
  work: (client: PoolClient) => Promise<T>
): Promise<T> =>
  withTenant(context.pools.openbeatz, context.config.tenantKey, work, context.config.openbeatzRole);

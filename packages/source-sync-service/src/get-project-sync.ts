import { createHash } from "node:crypto";
import {
  parseSyncResult,
  type Cursor,
  type Page,
  type PageRequest,
  type SyncResult
} from "@openbeatz/integration-core";
import type { GetProject } from "@openbeatz/get-client";
import type {
  MarketingSyncCheckpointPort,
  MarketingSyncLeasePort,
  MarketingSyncScope
} from "@openbeatz/marketing-ingestion";

export interface GetProjectPageReader {
  list(request: PageRequest): Promise<Page<GetProject>>;
}

export interface GetProjectMapper {
  syncProject(project: GetProject, correlationId: string): Promise<SyncResult>;
}

export interface GetProjectSyncOptions {
  readonly projects: GetProjectPageReader;
  readonly mapper: GetProjectMapper;
  readonly checkpoint: MarketingSyncCheckpointPort;
  readonly lease: MarketingSyncLeasePort;
  readonly allowedProjectIds: readonly string[];
  readonly pageSize: number;
  readonly maxPagesPerRun: number;
  readonly leaseSeconds?: number;
  readonly signal?: AbortSignal;
}

export interface GetProjectSyncResult extends MarketingSyncScope {
  readonly status: "complete" | "partial" | "already-running";
  readonly processed: number;
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
}

const boundedInteger = (value: number, name: string, minimum: number, maximum: number): number => {
  if (!Number.isInteger(value) || value < minimum || value > maximum)
    throw new TypeError(`${name} must be an integer between ${minimum} and ${maximum}`);
  return value;
};

const projectScope = (ids: readonly string[]): MarketingSyncScope => {
  if (ids.length === 0 || ids.length > 1_000)
    throw new TypeError("allowedProjectIds must contain between 1 and 1000 IDs");
  const normalized = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].sort();
  if (normalized.length !== ids.length)
    throw new TypeError("allowedProjectIds must be unique non-empty IDs");
  const digest = createHash("sha256").update(normalized.join("\n")).digest("hex");
  return { source: "get", resource: "projects", scopeKey: `allowlist-${digest}` };
};

const emptyCounts = () => ({ processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 });

/** Executes one bounded, resumable pass over the GET project catalog. */
export const syncGetProjectsOnce = async (
  options: GetProjectSyncOptions
): Promise<GetProjectSyncResult> => {
  const pageSize = boundedInteger(options.pageSize, "pageSize", 1, 500);
  const maxPages = boundedInteger(options.maxPagesPerRun, "maxPagesPerRun", 1, 1_000);
  const leaseSeconds = boundedInteger(options.leaseSeconds ?? 120, "leaseSeconds", 30, 900);
  const scope = projectScope(options.allowedProjectIds);
  const allowlist = new Set(options.allowedProjectIds.map((id) => id.trim()));
  const token = await options.lease.acquire(scope, leaseSeconds);
  if (token === undefined) return { ...scope, status: "already-running", ...emptyCounts() };

  let lostLease = false;
  try {
    const saved = await options.checkpoint.load(scope);
    const counts = saved.cursor === undefined ? emptyCounts() : { ...saved.counts };
    await options.checkpoint.begin(scope);
    let cursor = saved.cursor;
    let pageCount = 0;
    let complete = false;

    while (pageCount < maxPages) {
      if (options.signal?.aborted) throw new Error("GET project sync was aborted");
      if (!(await options.lease.renew(scope, token, leaseSeconds))) {
        lostLease = true;
        throw new Error("GET project sync lease was lost");
      }

      const page = await options.projects.list({
        limit: pageSize,
        ...(cursor === undefined ? {} : { cursor: cursor as Cursor }),
        ...(options.signal === undefined ? {} : { signal: options.signal })
      });
      for (const project of page.items) {
        if (!allowlist.has(project.id)) continue;
        if (!(await options.lease.renew(scope, token, leaseSeconds))) {
          lostLease = true;
          throw new Error("GET project sync lease was lost");
        }
        const result = parseSyncResult(
          await options.mapper.syncProject(
            project,
            `source-sync:${scope.scopeKey.slice(-16)}:record-${createHash("sha256")
              .update(project.id)
              .digest("hex")
              .slice(0, 16)}`
          )
        );
        counts.processed += 1;
        counts.created += result.created;
        counts.updated += result.updated;
        counts.skipped += result.skipped;
        if (!(await options.lease.renew(scope, token, leaseSeconds))) {
          lostLease = true;
          throw new Error("GET project sync lease was lost");
        }
      }

      if (!(await options.lease.renew(scope, token, leaseSeconds))) {
        lostLease = true;
        throw new Error("GET project sync lease was lost");
      }
      cursor = page.nextCursor;
      complete = cursor === undefined;
      await options.checkpoint.commitPage(scope, {
        ...(cursor === undefined ? {} : { cursor }),
        counts,
        complete,
        leaseToken: token
      });
      pageCount += 1;
      if (complete) break;
    }

    return {
      ...scope,
      status: complete ? "complete" : "partial",
      processed: counts.processed,
      created: counts.created,
      updated: counts.updated,
      skipped: counts.skipped
    };
  } catch (error) {
    if (!lostLease) {
      try {
        const stillOwner = await options.lease.renew(scope, token, leaseSeconds);
        if (stillOwner) await options.checkpoint.fail(scope, "sync_failed");
      } catch {
        // Preserve the actionable error while keeping failure metadata non-sensitive.
      }
    }
    throw error;
  } finally {
    try {
      await options.lease.release(scope, token);
    } catch {
      // An expired lease is safely reclaimed after its bounded server-side TTL.
    }
  }
};

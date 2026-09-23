import { isAuditSink, type AuditSink, type SyncResult } from "@openbeatz/integration-core";
import type { DropboxEntry, DropboxSourceClient } from "@openbeatz/dropbox-client";

export type DropboxMigrationMode =
  "inventory" | "dry_run" | "baseline" | "final_delta" | "reconcile";
export type DropboxMigrationOutcome = "created" | "updated" | "skipped" | "review";
export interface DropboxMigrationResult {
  readonly outcome: DropboxMigrationOutcome;
  readonly targetId?: number;
}
export interface DropboxFolderInput {
  readonly externalId: string;
  readonly sourcePath: string;
  readonly name: string;
}
export interface DropboxDocumentInput {
  readonly externalId: string;
  readonly sourcePath: string;
  readonly name: string;
  readonly modifiedAt?: string;
  readonly contentHash?: string;
  readonly content: Uint8Array;
}
export interface DropboxMigrationIssue {
  readonly source: "dropbox";
  readonly entityType: "folder" | "file";
  readonly externalId: string;
  readonly category: "source_access" | "invalid_data" | "file_too_large" | "permission_conflict";
  readonly message: string;
}
export interface DropboxMigrationTarget {
  upsertFolder(input: DropboxFolderInput): Promise<DropboxMigrationResult>;
  upsertDocument(input: DropboxDocumentInput): Promise<DropboxMigrationResult>;
  recordIssue(issue: DropboxMigrationIssue): Promise<void>;
}
export interface DropboxToOdooDependencies {
  readonly dropbox: DropboxSourceClient;
  readonly target: DropboxMigrationTarget;
  readonly audit: AuditSink;
}

const empty = (): SyncResult => ({ created: 0, updated: 0, skipped: 0 });
const add = (current: SyncResult, outcome: DropboxMigrationOutcome): SyncResult => ({
  created: current.created + (outcome === "created" ? 1 : 0),
  updated: current.updated + (outcome === "updated" ? 1 : 0),
  skipped: current.skipped + (outcome === "skipped" || outcome === "review" ? 1 : 0)
});
const pathFor = (entry: DropboxEntry): string | undefined => {
  const path = entry.path_display ?? entry.path_lower;
  return typeof path === "string" && path.trim() ? path : undefined;
};

/** Copies active Dropbox content one-way. Archive and inventory modes never download or mutate documents. */
export class DropboxToOdooMigration {
  public constructor(private readonly dependencies: DropboxToOdooDependencies) {
    if (!isAuditSink(dependencies.audit))
      throw new TypeError("Dropbox migration requires an audit sink");
  }
  public async migrateFolder(
    rootPath: string,
    mode: DropboxMigrationMode,
    correlationId: string
  ): Promise<SyncResult> {
    await this.audit(correlationId, "started", rootPath, { mode });
    try {
      let result = empty();
      let page = await this.dependencies.dropbox.listFolder(rootPath, { recursive: true });
      do {
        for (const entry of page.entries)
          result = add(result, await this.migrateEntry(entry, mode));
        page = page.has_more
          ? await this.dependencies.dropbox.continueListFolder(page.cursor)
          : { entries: [], cursor: page.cursor, has_more: false };
      } while (page.has_more || page.entries.length > 0);
      await this.audit(correlationId, "succeeded", rootPath, { mode, result });
      return result;
    } catch (error) {
      await this.audit(correlationId, "failed", rootPath, { mode });
      throw error;
    }
  }
  private async migrateEntry(
    entry: DropboxEntry,
    mode: DropboxMigrationMode
  ): Promise<DropboxMigrationOutcome> {
    if (entry[".tag"] === "deleted") return "skipped";
    if (entry.id === undefined || pathFor(entry) === undefined) {
      await this.dependencies.target.recordIssue({
        source: "dropbox",
        entityType: entry[".tag"] === "folder" ? "folder" : "file",
        externalId: entry.id ?? entry.name,
        category: "invalid_data",
        message: "Dropbox entry has no stable ID or source path."
      });
      return "review";
    }
    const sourcePath = pathFor(entry)!;
    if (entry[".tag"] === "folder") {
      if (mode === "inventory" || mode === "dry_run") return "skipped";
      return (
        await this.dependencies.target.upsertFolder({
          externalId: entry.id,
          sourcePath,
          name: entry.name
        })
      ).outcome;
    }
    if (mode === "inventory" || mode === "dry_run") return "skipped";
    try {
      const downloaded = await this.dependencies.dropbox.download(sourcePath);
      const modifiedAt = entry.server_modified ?? entry.client_modified;
      return (
        await this.dependencies.target.upsertDocument({
          externalId: entry.id,
          sourcePath,
          name: entry.name,
          ...(modifiedAt === undefined ? {} : { modifiedAt }),
          ...(entry.content_hash === undefined ? {} : { contentHash: entry.content_hash }),
          content: downloaded.data
        })
      ).outcome;
    } catch (error) {
      await this.dependencies.target.recordIssue({
        source: "dropbox",
        entityType: "file",
        externalId: entry.id,
        category: "source_access",
        message: error instanceof Error ? error.message : "Unable to download Dropbox file."
      });
      return "review";
    }
  }
  private audit(
    correlationId: string,
    outcome: "started" | "succeeded" | "failed",
    subjectId: string,
    metadata: Record<string, unknown>
  ): Promise<void> {
    return this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "dropbox.workspace.migration",
      outcome,
      subjectType: "folder",
      subjectId,
      metadata
    });
  }
}

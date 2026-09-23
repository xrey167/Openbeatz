import type { DropboxSourceClient } from "@openbeatz/dropbox-client";
import type { AuditEvent } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";
import { DropboxToOdooMigration } from "./dropbox-to-odoo-migration.js";

describe("DropboxToOdooMigration", () => {
  it("copies current active files once and puts failed downloads in review", async () => {
    const audit: AuditEvent[] = [];
    const folders: unknown[] = [];
    const documents: unknown[] = [];
    const issues: unknown[] = [];
    const dropbox: DropboxSourceClient = {
      listFolder: () =>
        Promise.resolve({
          entries: [
            { ".tag": "folder", id: "id:folder", name: "Pilot", path_display: "/Pilot" },
            {
              ".tag": "file",
              id: "id:file",
              name: "brief.pdf",
              path_display: "/Pilot/brief.pdf",
              size: 3,
              server_modified: "2026-09-23T12:00:00.000Z"
            },
            {
              ".tag": "file",
              id: "id:missing",
              name: "lost.pdf",
              path_display: "/Pilot/lost.pdf",
              size: 3
            }
          ],
          cursor: "cursor",
          has_more: false
        }),
      continueListFolder: () => Promise.reject(new Error("no continuation expected")),
      download: (path) =>
        path.endsWith("lost.pdf")
          ? Promise.reject(new Error("access denied"))
          : Promise.resolve({
              metadata: { ".tag": "file", id: "id:file", name: "brief.pdf", size: 3 },
              data: new Uint8Array([1, 2, 3])
            })
    };
    const migration = new DropboxToOdooMigration({
      dropbox,
      target: {
        upsertFolder: (input) => {
          folders.push(input);
          return Promise.resolve({ outcome: "created" as const });
        },
        upsertDocument: (input) => {
          documents.push(input);
          return Promise.resolve({ outcome: "updated" as const });
        },
        recordIssue: (issue) => Promise.resolve(void issues.push(issue))
      },
      audit: { record: (event) => Promise.resolve(void audit.push(event)) }
    });
    await expect(migration.migrateFolder("/Pilot", "baseline", "run-1")).resolves.toEqual({
      created: 1,
      updated: 1,
      skipped: 1
    });
    expect(folders).toHaveLength(1);
    expect(documents).toEqual([
      expect.objectContaining({ externalId: "id:file", content: new Uint8Array([1, 2, 3]) })
    ]);
    expect(issues).toEqual([
      expect.objectContaining({ category: "source_access", externalId: "id:missing" })
    ]);
    expect(audit.map((event) => event.outcome)).toEqual(["started", "succeeded"]);
  });

  it("does not download or write files in inventory mode", async () => {
    const dropbox: DropboxSourceClient = {
      listFolder: () =>
        Promise.resolve({
          entries: [
            {
              ".tag": "file",
              id: "id:file",
              name: "brief.pdf",
              path_display: "/brief.pdf",
              size: 3
            }
          ],
          cursor: "cursor",
          has_more: false
        }),
      continueListFolder: () => Promise.reject(new Error("not needed")),
      download: () => Promise.reject(new Error("must not download"))
    };
    const migration = new DropboxToOdooMigration({
      dropbox,
      target: {
        upsertFolder: () => Promise.reject(new Error("must not import")),
        upsertDocument: () => Promise.reject(new Error("must not import")),
        recordIssue: () => Promise.resolve()
      },
      audit: { record: () => Promise.resolve() }
    });
    await expect(migration.migrateFolder("", "inventory", "run-2")).resolves.toEqual({
      created: 0,
      updated: 0,
      skipped: 1
    });
  });
});

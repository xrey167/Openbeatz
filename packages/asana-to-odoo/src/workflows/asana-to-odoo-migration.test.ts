import type { AsanaClient } from "@openbeatz/asana-client";
import type { AuditEvent } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";
import { AsanaToOdooMigration } from "./asana-to-odoo-migration.js";

describe("AsanaToOdooMigration", () => {
  it("imports tasks idempotently and records user-resolution review without source writes", async () => {
    const audit: AuditEvent[] = [];
    const projects: unknown[] = [];
    const tasks: unknown[] = [];
    const issues: unknown[] = [];
    const asana = {
      projects: {
        sections: {
          list: () => Promise.resolve({ items: [{ gid: "section-1", name: "In progress" }] }),
          tasks: () => Promise.resolve({ items: [{ gid: "task-1", name: "Compact task" }] })
        },
        tasks: () => Promise.resolve({ items: [{ gid: "task-1", name: "Compact task" }] })
      },
      tasks: {
        get: (gid: string) =>
          Promise.resolve(
            gid === "task-1"
              ? {
                  gid,
                  name: "Prepare launch",
                  notes: "Brief",
                  completed: false,
                  assignee: { gid: "user-1" },
                  tags: [{ gid: "tag-1", name: "pilot" }]
                }
              : { gid, name: "Invite team", completed: false, parent: { gid: "task-1" } }
          ),
        subtasks: (gid: string) =>
          Promise.resolve(
            gid === "task-1"
              ? { items: [{ gid: "task-2", name: "Compact subtask" }] }
              : { items: [] }
          ),
        stories: () => Promise.resolve({ items: [{ gid: "story-1", text: "Decision recorded" }] }),
        dependencies: () => Promise.resolve({ items: [{ gid: "task-0", name: "Prerequisite" }] })
      }
    } as unknown as AsanaClient;
    const migration = new AsanaToOdooMigration({
      asana,
      target: {
        upsertProject: (input) => {
          projects.push(input);
          return Promise.resolve({ outcome: "created" as const, targetId: 1 });
        },
        upsertTask: (input) => {
          tasks.push(input);
          return Promise.resolve({ outcome: "updated" as const, targetId: 2 });
        },
        recordIssue: (issue) => Promise.resolve(void issues.push(issue))
      },
      audit: { record: (event) => Promise.resolve(void audit.push(event)) }
    });
    await expect(
      migration.migrateProject({ gid: "project-1", name: "Pilot" }, "baseline", "run-1")
    ).resolves.toEqual({ created: 1, updated: 2, skipped: 0 });
    expect(projects).toHaveLength(1);
    expect(tasks).toEqual([
      expect.objectContaining({
        externalId: "task-1",
        projectExternalId: "project-1",
        sectionExternalId: "section-1",
        dependencyExternalIds: ["task-0"],
        comments: [expect.objectContaining({ body: "Decision recorded" })]
      }),
      expect.objectContaining({ externalId: "task-2", parentExternalId: "task-1" })
    ]);
    expect(issues).toEqual([
      expect.objectContaining({ category: "unmatched_user", externalId: "task-1" })
    ]);
    expect(audit.map((event) => event.outcome)).toEqual(["started", "succeeded"]);
  });

  it("does not call the target during a dry run", async () => {
    const asana = {
      projects: {
        sections: {
          list: () => Promise.resolve({ items: [] }),
          tasks: () => Promise.resolve({ items: [] })
        },
        tasks: () => Promise.resolve({ items: [] })
      },
      tasks: {}
    } as unknown as AsanaClient;
    const migration = new AsanaToOdooMigration({
      asana,
      target: {
        upsertProject: () => Promise.reject(new Error("must not import")),
        upsertTask: () => Promise.reject(new Error("must not import")),
        recordIssue: () => Promise.resolve()
      },
      audit: { record: () => Promise.resolve() }
    });
    await expect(
      migration.migrateProject({ gid: "project-1", name: "Pilot" }, "dry_run", "run-2")
    ).resolves.toEqual({ created: 0, updated: 0, skipped: 1 });
  });
});

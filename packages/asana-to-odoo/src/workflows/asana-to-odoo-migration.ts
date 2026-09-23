import {
  createCursor,
  isAuditSink,
  type AuditSink,
  type SyncResult
} from "@openbeatz/integration-core";
import type { AsanaClient, AsanaProject, AsanaStory, AsanaTask } from "@openbeatz/asana-client";

export type WorkspaceMigrationMode =
  "inventory" | "dry_run" | "baseline" | "final_delta" | "reconcile";
export type WorkspaceMigrationOutcome = "created" | "updated" | "skipped" | "review";
export interface WorkspaceMigrationResult {
  readonly outcome: WorkspaceMigrationOutcome;
  readonly targetId?: number;
}
export interface AsanaProjectInput {
  readonly externalId: string;
  readonly sourceUrl: string;
  readonly name: string;
  readonly description?: string;
  readonly archived: boolean;
  readonly dueDate?: string;
  readonly ownerExternalId?: string;
}
export interface AsanaTaskInput {
  readonly externalId: string;
  readonly sourceUrl: string;
  readonly projectExternalId: string;
  readonly parentExternalId?: string;
  readonly sectionExternalId?: string;
  readonly name: string;
  readonly description?: string;
  readonly completed: boolean;
  readonly dueDate?: string;
  readonly assigneeExternalId?: string;
  readonly tagNames: readonly string[];
  readonly dependencyExternalIds: readonly string[];
  readonly comments: readonly WorkspaceCommentInput[];
}
export interface WorkspaceCommentInput {
  readonly externalId: string;
  readonly body: string;
  readonly occurredAt?: string;
  readonly authorExternalId?: string;
}
export interface WorkspaceMigrationIssue {
  readonly source: "asana";
  readonly entityType: "project" | "task" | "comment";
  readonly externalId: string;
  readonly category: "unmatched_user" | "unsupported_data" | "source_access" | "invalid_data";
  readonly message: string;
}
export interface AsanaMigrationTarget {
  upsertProject(input: AsanaProjectInput): Promise<WorkspaceMigrationResult>;
  upsertTask(input: AsanaTaskInput): Promise<WorkspaceMigrationResult>;
  recordIssue(issue: WorkspaceMigrationIssue): Promise<void>;
}
export interface AsanaToOdooDependencies {
  readonly asana: AsanaClient;
  readonly target: AsanaMigrationTarget;
  readonly audit: AuditSink;
}

const emptyResult = (): SyncResult => ({ created: 0, updated: 0, skipped: 0 });
const add = (current: SyncResult, outcome: WorkspaceMigrationOutcome): SyncResult => ({
  created: current.created + (outcome === "created" ? 1 : 0),
  updated: current.updated + (outcome === "updated" ? 1 : 0),
  skipped: current.skipped + (outcome === "skipped" || outcome === "review" ? 1 : 0)
});
const merge = (left: SyncResult, right: SyncResult): SyncResult => ({
  created: left.created + right.created,
  updated: left.updated + right.updated,
  skipped: left.skipped + right.skipped
});
const sourceUrl = (type: "project" | "task", gid: string): string =>
  type === "project" ? `https://app.asana.com/0/${gid}` : `https://app.asana.com/0/0/${gid}`;
const optionalText = (value: string | null | undefined): string | undefined =>
  value === undefined || value === null || !value.trim() ? undefined : value;

const commentsFor = (stories: readonly AsanaStory[]): readonly WorkspaceCommentInput[] =>
  stories.flatMap((story) => {
    if (story.type !== undefined && story.type !== "comment") return [];
    const body = optionalText(story.text) ?? optionalText(story.html_text);
    return body === undefined
      ? []
      : [
          {
            externalId: story.gid,
            body,
            ...(story.created_at === undefined ? {} : { occurredAt: story.created_at }),
            ...(story.created_by?.gid === undefined
              ? {}
              : { authorExternalId: story.created_by.gid })
          }
        ];
  });

/** Imports Asana into a target port only. This workflow has no source write capability. */
export class AsanaToOdooMigration {
  public constructor(private readonly dependencies: AsanaToOdooDependencies) {
    if (!isAuditSink(dependencies.audit))
      throw new TypeError("Asana migration requires an audit sink");
  }
  public async migrateProject(
    project: AsanaProject,
    mode: WorkspaceMigrationMode,
    correlationId: string
  ): Promise<SyncResult> {
    await this.audit(correlationId, "started", "project", project.gid, { mode });
    try {
      let result = emptyResult();
      const projectDescription = optionalText(project.notes);
      const projectDueDate = project.due_on ?? project.due_date;
      const projectInput: AsanaProjectInput = {
        externalId: project.gid,
        sourceUrl: sourceUrl("project", project.gid),
        name: project.name,
        ...(projectDescription === undefined ? {} : { description: projectDescription }),
        archived: project.archived ?? false,
        ...(projectDueDate === undefined ? {} : { dueDate: projectDueDate }),
        ...(project.owner?.gid === undefined ? {} : { ownerExternalId: project.owner.gid })
      };
      if (mode === "inventory" || mode === "dry_run") result = add(result, "skipped");
      else
        result = add(result, (await this.dependencies.target.upsertProject(projectInput)).outcome);
      const migratedTaskIds = new Set<string>();
      for await (const { task, sectionExternalId } of this.iterateSectionTasks(project.gid)) {
        migratedTaskIds.add(task.gid);
        result = merge(
          result,
          await this.migrateTaskTree(task, project.gid, sectionExternalId, mode)
        );
      }
      for await (const listed of this.iterateProjectTasks(project.gid)) {
        if (migratedTaskIds.has(listed.gid)) continue;
        result = merge(result, await this.migrateTaskTree(listed, project.gid, undefined, mode));
      }
      await this.audit(correlationId, "succeeded", "project", project.gid, { mode, result });
      return result;
    } catch (error) {
      await this.audit(correlationId, "failed", "project", project.gid, { mode });
      throw error;
    }
  }
  private async migrateTask(
    task: AsanaTask,
    projectExternalId: string,
    sectionExternalId: string | undefined,
    mode: WorkspaceMigrationMode
  ): Promise<WorkspaceMigrationOutcome> {
    const stories = await this.dependencies.asana.tasks.stories(task.gid, { limit: 100 });
    const dependencies = await this.dependencies.asana.tasks.dependencies(task.gid, { limit: 100 });
    const description = optionalText(task.notes);
    const dueDate = task.due_on ?? task.due_at ?? undefined;
    const input: AsanaTaskInput = {
      externalId: task.gid,
      sourceUrl: task.permalink_url ?? sourceUrl("task", task.gid),
      projectExternalId,
      ...(task.parent?.gid === undefined ? {} : { parentExternalId: task.parent.gid }),
      ...(sectionExternalId === undefined ? {} : { sectionExternalId }),
      name: task.name,
      ...(description === undefined ? {} : { description }),
      completed: task.completed ?? false,
      ...(dueDate === undefined ? {} : { dueDate }),
      ...(task.assignee?.gid === undefined ? {} : { assigneeExternalId: task.assignee.gid }),
      tagNames: task.tags?.map((tag) => tag.name) ?? [],
      dependencyExternalIds: dependencies.items.map((dependency) => dependency.gid),
      comments: commentsFor(stories.items)
    };
    if (task.assignee?.gid !== undefined)
      await this.dependencies.target.recordIssue({
        source: "asana",
        entityType: "task",
        externalId: task.gid,
        category: "unmatched_user",
        message: `Resolve Asana user ${task.assignee.gid} before assigning this task in Odoo.`
      });
    if (mode === "inventory" || mode === "dry_run") return "skipped";
    return (await this.dependencies.target.upsertTask(input)).outcome;
  }
  private async migrateTaskTree(
    task: AsanaTask,
    projectExternalId: string,
    sectionExternalId: string | undefined,
    mode: WorkspaceMigrationMode
  ): Promise<SyncResult> {
    const fullTask = await this.dependencies.asana.tasks.get(task.gid);
    let result = add(
      emptyResult(),
      await this.migrateTask(fullTask, projectExternalId, sectionExternalId, mode)
    );
    for await (const subtask of this.iterateSubtasks(fullTask.gid)) {
      result = merge(
        result,
        await this.migrateTaskTree(subtask, projectExternalId, sectionExternalId, mode)
      );
    }
    return result;
  }
  private async *iterateProjectTasks(
    projectGid: string
  ): AsyncGenerator<AsanaTask, void, undefined> {
    let cursor: string | undefined;
    do {
      const page = await this.dependencies.asana.projects.tasks(projectGid, {
        limit: 100,
        ...(cursor === undefined ? {} : { cursor: createCursor(cursor) })
      });
      for (const item of page.items) yield item;
      cursor = page.nextCursor;
    } while (cursor !== undefined);
  }
  private async *iterateSubtasks(taskGid: string): AsyncGenerator<AsanaTask, void, undefined> {
    let cursor: string | undefined;
    do {
      const page = await this.dependencies.asana.tasks.subtasks(taskGid, {
        limit: 100,
        ...(cursor === undefined ? {} : { cursor: createCursor(cursor) })
      });
      for (const item of page.items) yield item;
      cursor = page.nextCursor;
    } while (cursor !== undefined);
  }
  private async *iterateSectionTasks(
    projectGid: string
  ): AsyncGenerator<
    { readonly task: AsanaTask; readonly sectionExternalId: string },
    void,
    undefined
  > {
    let sectionCursor: string | undefined;
    do {
      const sections = await this.dependencies.asana.projects.sections.list(projectGid, {
        limit: 100,
        ...(sectionCursor === undefined ? {} : { cursor: createCursor(sectionCursor) })
      });
      for (const section of sections.items) {
        let taskCursor: string | undefined;
        do {
          const tasks = await this.dependencies.asana.projects.sections.tasks(section.gid, {
            limit: 100,
            ...(taskCursor === undefined ? {} : { cursor: createCursor(taskCursor) })
          });
          for (const task of tasks.items) yield { task, sectionExternalId: section.gid };
          taskCursor = tasks.nextCursor;
        } while (taskCursor !== undefined);
      }
      sectionCursor = sections.nextCursor;
    } while (sectionCursor !== undefined);
  }
  private audit(
    correlationId: string,
    outcome: "started" | "succeeded" | "failed",
    subjectType: string,
    subjectId: string,
    metadata: Record<string, unknown>
  ): Promise<void> {
    return this.dependencies.audit.record({
      occurredAt: new Date().toISOString(),
      correlationId,
      action: "asana.workspace.migration",
      outcome,
      subjectType,
      subjectId,
      metadata
    });
  }
}

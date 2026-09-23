import type { HttpTransport, Page, PageRequest } from "@openbeatz/integration-core";
import {
  asanaDataPayloadSchema,
  asanaListRequest,
  asanaPagePayloadSchema,
  asanaProjectSchema,
  asanaSectionSchema,
  asanaStorySchema,
  asanaTaskSchema,
  asanaWorkspaceSchema,
  toAsanaPage,
  type AsanaProject,
  type AsanaSection,
  type AsanaStory,
  type AsanaTask,
  type AsanaWorkspace
} from "../models/index.js";
import { AsanaTransport, type AsanaTransportOptions } from "../transport/index.js";
import type { z } from "zod";

export interface AsanaClientOptions extends AsanaTransportOptions {
  readonly defaultPageSize?: number;
}

const workspaceFields = "gid,name";
const projectFields = "gid,name,notes,archived,created_at,modified_at,due_on,due_date,owner.gid";
const sectionFields = "gid,name";
const taskFields =
  "gid,name,notes,completed,completed_at,created_at,modified_at,due_on,due_at,start_on,assignee.gid,projects.gid,parent.gid,permalink_url,tags.gid,tags.name";
const storyFields = "gid,created_at,text,html_text,type,created_by.gid";

/** Typed, read-only source boundary for Asana migration data. */
export class AsanaClient {
  private readonly defaultPageSize: number;
  public constructor(
    private readonly transport: HttpTransport,
    options: Pick<AsanaClientOptions, "defaultPageSize"> = {}
  ) {
    this.defaultPageSize = options.defaultPageSize ?? 100;
  }
  public readonly workspaces = {
    list: (request?: PageRequest) =>
      this.list("/workspaces", request, asanaWorkspaceSchema, workspaceFields)
  };
  public readonly projects = {
    list: (workspaceGid: string, request?: PageRequest) =>
      this.list(
        `/workspaces/${encodeURIComponent(workspaceGid)}/projects`,
        request,
        asanaProjectSchema,
        projectFields
      ),
    sections: {
      list: (projectGid: string, request?: PageRequest) =>
        this.list(
          `/projects/${encodeURIComponent(projectGid)}/sections`,
          request,
          asanaSectionSchema,
          sectionFields
        ),
      tasks: (sectionGid: string, request?: PageRequest) =>
        this.list(
          `/sections/${encodeURIComponent(sectionGid)}/tasks`,
          request,
          asanaTaskSchema,
          taskFields
        )
    },
    tasks: (projectGid: string, request?: PageRequest) =>
      this.list(
        `/projects/${encodeURIComponent(projectGid)}/tasks`,
        request,
        asanaTaskSchema,
        taskFields
      )
  };
  public readonly tasks = {
    get: (taskGid: string) =>
      this.get(`/tasks/${encodeURIComponent(taskGid)}`, asanaTaskSchema, taskFields),
    subtasks: (taskGid: string, request?: PageRequest) =>
      this.list(
        `/tasks/${encodeURIComponent(taskGid)}/subtasks`,
        request,
        asanaTaskSchema,
        taskFields
      ),
    dependencies: (taskGid: string, request?: PageRequest) =>
      this.list(
        `/tasks/${encodeURIComponent(taskGid)}/dependencies`,
        request,
        asanaTaskSchema,
        taskFields
      ),
    stories: (taskGid: string, request?: PageRequest) =>
      this.list(
        `/tasks/${encodeURIComponent(taskGid)}/stories`,
        request,
        asanaStorySchema,
        storyFields
      )
  };
  private async get<T>(path: string, schema: z.ZodType<T>, optFields: string): Promise<T> {
    return (
      await this.transport.request(
        { method: "GET", path, query: { opt_fields: optFields } },
        asanaDataPayloadSchema(schema)
      )
    ).data;
  }
  private async list<T>(
    path: string,
    request: PageRequest | undefined,
    schema: z.ZodType<T>,
    optFields: string
  ): Promise<Page<T>> {
    const page = asanaListRequest(
      request === undefined ? { limit: this.defaultPageSize } : request
    );
    return toAsanaPage(
      await this.transport.request(
        { method: "GET", path, query: { ...page, opt_fields: optFields } },
        asanaPagePayloadSchema(schema)
      )
    );
  }
}

export const createAsanaClient = (options: AsanaClientOptions): AsanaClient =>
  new AsanaClient(new AsanaTransport(options), options);
export type { AsanaProject, AsanaSection, AsanaStory, AsanaTask, AsanaWorkspace };

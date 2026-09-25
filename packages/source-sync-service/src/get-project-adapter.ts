import type { GetClient } from "@openbeatz/get-client";
import type { GetToOdooSync } from "@openbeatz/get-to-odoo";
import type { GetProjectMapper, GetProjectPageReader } from "./get-project-sync.js";

export interface GetProjectSyncAdapters {
  readonly projects: GetProjectPageReader;
  readonly mapper: GetProjectMapper;
}

/** Connects the validated GET project API to its existing Odoo mapping workflow. */
export const createGetProjectSyncAdapters = (
  client: GetClient,
  workflow: GetToOdooSync
): GetProjectSyncAdapters => ({
  projects: { list: (request) => client.projects.list(request) },
  mapper: { syncProject: (project, correlationId) => workflow.syncProject(project, correlationId) }
});

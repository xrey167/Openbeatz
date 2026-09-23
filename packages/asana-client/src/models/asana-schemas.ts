import {
  createCursor,
  parseWithSchema,
  type Page,
  type PageRequest
} from "@openbeatz/integration-core";
import { z } from "zod";

const gidSchema = z.string().trim().min(1);
const compactUserSchema = z.object({
  gid: gidSchema,
  name: z.string().trim().min(1).optional(),
  email: z.string().email().optional()
});
const compactProjectSchema = z.object({
  gid: gidSchema,
  name: z.string().trim().min(1).optional()
});

export const asanaWorkspaceSchema = z.object({ gid: gidSchema, name: z.string().trim().min(1) });
export type AsanaWorkspace = z.infer<typeof asanaWorkspaceSchema>;

export const asanaProjectSchema = z.object({
  gid: gidSchema,
  name: z.string().trim().min(1),
  notes: z.string().optional(),
  archived: z.boolean().optional(),
  created_at: z.string().datetime({ offset: true }).optional(),
  modified_at: z.string().datetime({ offset: true }).optional(),
  due_on: z.string().date().optional(),
  due_date: z.string().date().optional(),
  owner: compactUserSchema.optional()
});
export type AsanaProject = z.infer<typeof asanaProjectSchema>;

export const asanaSectionSchema = z.object({ gid: gidSchema, name: z.string().trim().min(1) });
export type AsanaSection = z.infer<typeof asanaSectionSchema>;

export const asanaTaskSchema = z.object({
  gid: gidSchema,
  name: z.string().trim().min(1),
  notes: z.string().optional(),
  completed: z.boolean().optional(),
  completed_at: z.string().datetime({ offset: true }).nullable().optional(),
  created_at: z.string().datetime({ offset: true }).optional(),
  modified_at: z.string().datetime({ offset: true }).optional(),
  due_on: z.string().date().nullable().optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional(),
  start_on: z.string().date().nullable().optional(),
  assignee: compactUserSchema.nullable().optional(),
  projects: z.array(compactProjectSchema).optional(),
  parent: z.object({ gid: gidSchema }).nullable().optional(),
  permalink_url: z.string().url().optional(),
  resource_subtype: z.string().optional(),
  tags: z.array(z.object({ gid: gidSchema, name: z.string().trim().min(1) })).optional()
});
export type AsanaTask = z.infer<typeof asanaTaskSchema>;

export const asanaStorySchema = z.object({
  gid: gidSchema,
  created_at: z.string().datetime({ offset: true }).optional(),
  text: z.string().optional(),
  html_text: z.string().optional(),
  type: z.string().optional(),
  created_by: compactUserSchema.nullable().optional()
});
export type AsanaStory = z.infer<typeof asanaStorySchema>;

export const asanaPagePayloadSchema = <T extends z.ZodType>(itemSchema: T) =>
  z.object({
    data: z.array(itemSchema),
    next_page: z
      .object({ offset: z.string().trim().min(1) })
      .nullable()
      .optional()
  });

export const asanaDataPayloadSchema = <T extends z.ZodType>(itemSchema: T) =>
  z.object({ data: itemSchema });

export const toAsanaPage = <T>(payload: {
  readonly data: readonly T[];
  readonly next_page?: { readonly offset: string } | null | undefined;
}): Page<T> => ({
  items: payload.data,
  ...(payload.next_page?.offset === undefined
    ? {}
    : { nextCursor: createCursor(payload.next_page.offset) })
});

export const asanaListRequest = (
  request?: PageRequest
): { readonly limit: number; readonly offset?: string } => ({
  limit: request?.limit ?? 100,
  ...(request?.cursor === undefined ? {} : { offset: request.cursor })
});

export const parseAsanaTask = (input: unknown): AsanaTask =>
  parseWithSchema(asanaTaskSchema, input, "Asana task");

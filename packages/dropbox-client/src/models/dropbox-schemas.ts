import { parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const dropboxMetadataBaseSchema = z.object({
  ".tag": z.enum(["file", "folder", "deleted"]),
  name: z.string().trim().min(1),
  path_lower: z.string().nullable().optional(),
  path_display: z.string().nullable().optional(),
  id: z.string().trim().min(1).optional()
});

export const dropboxFileSchema = dropboxMetadataBaseSchema.extend({
  ".tag": z.literal("file"),
  client_modified: z.string().datetime({ offset: true }).optional(),
  server_modified: z.string().datetime({ offset: true }).optional(),
  size: z.number().int().nonnegative(),
  content_hash: z.string().trim().min(1).optional()
});
export type DropboxFile = z.infer<typeof dropboxFileSchema>;

export const dropboxFolderSchema = dropboxMetadataBaseSchema.extend({
  ".tag": z.literal("folder")
});
export type DropboxFolder = z.infer<typeof dropboxFolderSchema>;

export const dropboxDeletedSchema = dropboxMetadataBaseSchema.extend({
  ".tag": z.literal("deleted")
});
export type DropboxDeleted = z.infer<typeof dropboxDeletedSchema>;

export const dropboxEntrySchema = z.discriminatedUnion(".tag", [
  dropboxFileSchema,
  dropboxFolderSchema,
  dropboxDeletedSchema
]);
export type DropboxEntry = z.infer<typeof dropboxEntrySchema>;

export const dropboxListFolderResponseSchema = z.object({
  entries: z.array(dropboxEntrySchema),
  cursor: z.string().trim().min(1),
  has_more: z.boolean()
});
export type DropboxListFolderResponse = z.infer<typeof dropboxListFolderResponseSchema>;

export const dropboxDownloadMetadataSchema = dropboxFileSchema;
export type DropboxDownloadMetadata = z.infer<typeof dropboxDownloadMetadataSchema>;
export interface DropboxDownload {
  readonly metadata: DropboxDownloadMetadata;
  readonly data: Uint8Array;
}

export const parseDropboxEntry = (input: unknown): DropboxEntry =>
  parseWithSchema(dropboxEntrySchema, input, "Dropbox entry");

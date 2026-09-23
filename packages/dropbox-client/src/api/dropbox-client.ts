import type { HttpTransport } from "@openbeatz/integration-core";
import {
  dropboxListFolderResponseSchema,
  type DropboxDownload,
  type DropboxListFolderResponse
} from "../models/index.js";
import { DropboxTransport, type DropboxTransportOptions } from "../transport/index.js";

export type DropboxClientOptions = DropboxTransportOptions;
export interface DropboxListFolderOptions {
  readonly recursive?: boolean;
  readonly includeDeleted?: boolean;
  readonly includeMountedFolders?: boolean;
}
export interface DropboxSourceClient {
  listFolder(path: string, options?: DropboxListFolderOptions): Promise<DropboxListFolderResponse>;
  continueListFolder(cursor: string): Promise<DropboxListFolderResponse>;
  download(path: string): Promise<DropboxDownload>;
}

/** Typed, read-only source boundary for Dropbox migration data. */
export class DropboxClient implements DropboxSourceClient {
  public constructor(
    private readonly transport: HttpTransport & {
      readonly download: (path: string) => Promise<DropboxDownload>;
    }
  ) {}
  public listFolder(
    path: string,
    options: DropboxListFolderOptions = {}
  ): Promise<DropboxListFolderResponse> {
    return this.transport.request(
      {
        method: "POST",
        path: "/2/files/list_folder",
        body: {
          path,
          recursive: options.recursive ?? false,
          include_deleted: options.includeDeleted ?? false,
          include_mounted_folders: options.includeMountedFolders ?? true
        }
      },
      dropboxListFolderResponseSchema
    );
  }
  public continueListFolder(cursor: string): Promise<DropboxListFolderResponse> {
    return this.transport.request(
      { method: "POST", path: "/2/files/list_folder/continue", body: { cursor } },
      dropboxListFolderResponseSchema
    );
  }
  public download(path: string): Promise<DropboxDownload> {
    return this.transport.download(path);
  }
}
export const createDropboxClient = (options: DropboxClientOptions): DropboxClient =>
  new DropboxClient(new DropboxTransport(options));

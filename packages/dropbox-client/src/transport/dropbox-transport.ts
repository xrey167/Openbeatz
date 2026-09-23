import {
  IntegrationError,
  type HttpRequest,
  type HttpTransport
} from "@openbeatz/integration-core";
import { dropboxDownloadMetadataSchema, type DropboxDownload } from "../models/index.js";
import type { z } from "zod";

export const DROPBOX_API_BASE_URL = "https://api.dropboxapi.com";
export const DROPBOX_CONTENT_BASE_URL = "https://content.dropboxapi.com";
export interface DropboxFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { readonly get: (name: string) => string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export interface DropboxFetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}
export type DropboxFetch = (url: string, init: DropboxFetchInit) => Promise<DropboxFetchResponse>;
export interface DropboxTransportOptions {
  readonly accessToken: string;
  readonly apiBaseUrl?: string;
  readonly contentBaseUrl?: string;
  readonly fetch?: DropboxFetch;
  readonly timeoutMs?: number;
  readonly maxAttempts?: number;
}

export class DropboxApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    cause?: unknown
  ) {
    super(message, "DROPBOX_API_ERROR", retryable, cause);
    this.name = "DropboxApiError";
  }
}
const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));
const readablePaths = new Set([
  "/2/files/list_folder",
  "/2/files/list_folder/continue",
  "/2/files/download"
]);

/** Read-only transport. It deliberately permits only Dropbox listing and download endpoints. */
export class DropboxTransport implements HttpTransport {
  private readonly apiBaseUrl: string;
  private readonly contentBaseUrl: string;
  private readonly fetchImplementation: DropboxFetch;
  private readonly accessToken: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  public constructor(options: DropboxTransportOptions) {
    if (!options.accessToken.trim())
      throw new DropboxApiError("A Dropbox access token is required", 0, false);
    this.apiBaseUrl = (options.apiBaseUrl ?? DROPBOX_API_BASE_URL).replace(/\/$/, "");
    this.contentBaseUrl = (options.contentBaseUrl ?? DROPBOX_CONTENT_BASE_URL).replace(/\/$/, "");
    const nativeFetch = globalThis.fetch as unknown as DropboxFetch | undefined;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new DropboxApiError(
        "A Fetch implementation must be provided in this runtime",
        0,
        false
      );
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.accessToken = options.accessToken;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxAttempts = options.maxAttempts ?? 4;
    if (!Number.isInteger(this.maxAttempts) || this.maxAttempts < 1 || this.timeoutMs <= 0)
      throw new DropboxApiError("Invalid Dropbox retry configuration", 0, false);
  }
  public async request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T> {
    if (
      request.method !== "POST" ||
      !readablePaths.has(request.path) ||
      request.path === "/2/files/download"
    )
      throw new DropboxApiError(
        "Dropbox migrations permit listing metadata only through this operation",
        0,
        false
      );
    const response = await this.perform(this.apiBaseUrl, request.path, request.body);
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new DropboxApiError("Dropbox returned invalid JSON", response.status, false, cause);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new DropboxApiError(
        "Dropbox response failed contract validation",
        response.status,
        false,
        parsed.error
      );
    return parsed.data;
  }
  public async download(path: string): Promise<DropboxDownload> {
    const response = await this.perform(this.contentBaseUrl, "/2/files/download", { path });
    const rawMetadata = response.headers.get("dropbox-api-result");
    if (rawMetadata === null)
      throw new DropboxApiError(
        "Dropbox download did not include file metadata",
        response.status,
        false
      );
    let metadataBody: unknown;
    try {
      metadataBody = JSON.parse(rawMetadata);
    } catch (cause) {
      throw new DropboxApiError(
        "Dropbox download returned invalid metadata",
        response.status,
        false,
        cause
      );
    }
    const metadata = dropboxDownloadMetadataSchema.safeParse(metadataBody);
    if (!metadata.success)
      throw new DropboxApiError(
        "Dropbox download metadata failed contract validation",
        response.status,
        false,
        metadata.error
      );
    return { metadata: metadata.data, data: new Uint8Array(await response.arrayBuffer()) };
  }
  private async perform(
    baseUrl: string,
    path: string,
    body: unknown
  ): Promise<DropboxFetchResponse> {
    let latest: DropboxApiError | undefined;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImplementation(`${baseUrl}${path}`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${this.accessToken}`,
            "content-type": "application/json"
          },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        if (!response.ok)
          throw new DropboxApiError(
            `Dropbox request failed with HTTP ${response.status}`,
            response.status,
            response.status === 408 || response.status === 429 || response.status >= 500
          );
        return response;
      } catch (error) {
        latest =
          error instanceof DropboxApiError
            ? error
            : new DropboxApiError(
                controller.signal.aborted
                  ? `Dropbox request timed out after ${this.timeoutMs}ms`
                  : "Dropbox network request failed",
                0,
                true,
                error
              );
        if (!latest.retryable || attempt === this.maxAttempts) throw latest;
      } finally {
        clearTimeout(timeout);
      }
      await delay(Math.min(250 * 2 ** (attempt - 1), 4_000));
    }
    throw latest ?? new DropboxApiError("Dropbox request failed", 0, false);
  }
}

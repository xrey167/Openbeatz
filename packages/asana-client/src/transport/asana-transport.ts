import {
  IntegrationError,
  type HttpRequest,
  type HttpTransport
} from "@openbeatz/integration-core";
import type { z } from "zod";

export const ASANA_API_BASE_URL = "https://app.asana.com/api/1.0";

export interface AsanaFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export interface AsanaFetchInit {
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}
export type AsanaFetch = (url: string, init: AsanaFetchInit) => Promise<AsanaFetchResponse>;
export interface AsanaTransportOptions {
  readonly accessToken: string;
  readonly baseUrl?: string;
  readonly fetch?: AsanaFetch;
  readonly timeoutMs?: number;
  readonly maxAttempts?: number;
}

export class AsanaApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    cause?: unknown
  ) {
    super(message, "ASANA_API_ERROR", retryable, cause);
    this.name = "AsanaApiError";
  }
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Read-only transport. Migration services must never write back into Asana. */
export class AsanaTransport implements HttpTransport {
  private readonly baseUrl: string;
  private readonly fetchImplementation: AsanaFetch;
  private readonly accessToken: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;

  public constructor(options: AsanaTransportOptions) {
    if (!options.accessToken.trim())
      throw new AsanaApiError("An Asana access token is required", 0, false);
    this.baseUrl = (options.baseUrl ?? ASANA_API_BASE_URL).replace(/\/$/, "");
    const nativeFetch = globalThis.fetch as unknown as AsanaFetch | undefined;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new AsanaApiError("A Fetch implementation must be provided in this runtime", 0, false);
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.accessToken = options.accessToken;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxAttempts = options.maxAttempts ?? 4;
    if (!Number.isInteger(this.maxAttempts) || this.maxAttempts < 1 || this.timeoutMs <= 0)
      throw new AsanaApiError("Invalid Asana retry configuration", 0, false);
  }

  public async request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T> {
    if (request.method !== "GET")
      throw new AsanaApiError("Asana migrations are read-only", 0, false);
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(request.query ?? {}))
      for (const item of Array.isArray(value) ? value : [value])
        if (item !== undefined) query.append(key, String(item));
    const url = `${this.baseUrl}${request.path}${query.size === 0 ? "" : `?${query}`}`;
    let latest: AsanaApiError | undefined;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        const response = await this.fetchWithTimeout(url);
        if (!response.ok)
          throw new AsanaApiError(
            `Asana request failed with HTTP ${response.status}`,
            response.status,
            response.status === 408 || response.status === 429 || response.status >= 500
          );
        const body = await response.json();
        const parsed = schema.safeParse(body);
        if (!parsed.success)
          throw new AsanaApiError(
            "Asana response failed contract validation",
            response.status,
            false,
            parsed.error
          );
        return parsed.data;
      } catch (error) {
        latest =
          error instanceof AsanaApiError
            ? error
            : new AsanaApiError("Asana network request failed", 0, true, error);
        if (!latest.retryable || attempt === this.maxAttempts) throw latest;
        await delay(Math.min(250 * 2 ** (attempt - 1), 4_000));
      }
    }
    throw latest ?? new AsanaApiError("Asana request failed", 0, false);
  }

  private async fetchWithTimeout(url: string): Promise<AsanaFetchResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImplementation(url, {
        method: "GET",
        headers: { accept: "application/json", authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal
      });
    } catch (cause) {
      if (controller.signal.aborted)
        throw new AsanaApiError(
          `Asana request timed out after ${this.timeoutMs}ms`,
          0,
          true,
          cause
        );
      throw cause;
    } finally {
      clearTimeout(timeout);
    }
  }
}

import {
  IntegrationError,
  type HttpRequest,
  type HttpTransport
} from "@openbeatz/integration-core";
import type { z } from "zod";

export const GET_API_BASE_URL = "https://api.get.systems";
export interface GetFetchTransportOptions {
  readonly bearerToken: string;
  readonly baseUrl?: string;
  readonly fetch?: GetFetch;
  readonly retry?: GetRetryOptions;
  readonly timeoutMs?: number;
}
export interface GetRetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
}
export interface GetFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { readonly get: (name: string) => string | null };
  json(): Promise<unknown>;
}
export interface GetFetchInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}
export type GetFetch = (url: string, init: GetFetchInit) => Promise<GetFetchResponse>;
export class GetApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    cause?: unknown,
    public readonly retryAfterMs?: number
  ) {
    super(message, "GET_API_ERROR", retryable, cause);
    this.name = "GetApiError";
  }
}

const retryAfterMs = (value: string | null | undefined): number | undefined => {
  if (value === null || value === undefined) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
};

const waitForRetry = (durationMs: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GetApiError("GET API request was aborted", 0, false));
      return;
    }
    const timer = setTimeout(cleanupAndResolve, durationMs);
    const onAbort = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(new GetApiError("GET API request was aborted", 0, false));
    };
    function cleanupAndResolve(): void {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export class GetFetchTransport implements HttpTransport {
  private readonly baseUrl: string;
  private readonly fetchImplementation: GetFetch;
  private readonly bearerToken: string;
  private readonly retry: Required<GetRetryOptions>;
  private readonly timeoutMs: number;
  public constructor(options: GetFetchTransportOptions) {
    if (options.bearerToken.trim().length === 0)
      throw new GetApiError("A GET bearer token is required", 0, false);
    this.baseUrl = (options.baseUrl ?? GET_API_BASE_URL).replace(/\/$/, "");
    const nativeFetch = (globalThis as unknown as { readonly fetch?: GetFetch }).fetch;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new GetApiError("A Fetch implementation must be provided in this runtime", 0, false);
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.bearerToken = options.bearerToken;
    this.retry = {
      maxAttempts: options.retry?.maxAttempts ?? 3,
      baseDelayMs: options.retry?.baseDelayMs ?? 250,
      maxDelayMs: options.retry?.maxDelayMs ?? 4_000
    };
    this.timeoutMs = options.timeoutMs ?? 15_000;
    if (
      !Number.isInteger(this.retry.maxAttempts) ||
      this.retry.maxAttempts < 1 ||
      this.retry.baseDelayMs < 0 ||
      this.retry.maxDelayMs < 0
    )
      throw new GetApiError("Invalid GET retry configuration", 0, false);
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0)
      throw new GetApiError("Invalid GET timeout configuration", 0, false);
  }
  public async request<T>(request: HttpRequest, schema: z.ZodType<T>): Promise<T> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined)
        for (const entry of Array.isArray(value) ? value : [value])
          query.append(key, String(entry));
    }
    const queryString = query.toString();
    const url =
      queryString.length === 0
        ? `${this.baseUrl}${request.path}`
        : `${this.baseUrl}${request.path}?${queryString}`;
    let lastError: GetApiError | undefined;
    const maxAttempts = request.method === "GET" ? this.retry.maxAttempts : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await this.fetchWithTimeout(url, request);
        if (!response.ok)
          throw new GetApiError(
            `GET API request failed with HTTP ${response.status}`,
            response.status,
            response.status === 408 || response.status === 429 || response.status >= 500,
            undefined,
            retryAfterMs(response.headers?.get("retry-after"))
          );
        let body: unknown;
        try {
          body = await response.json();
        } catch (cause) {
          const empty = schema.safeParse(undefined);
          if (empty.success) return empty.data;
          throw new GetApiError("GET API returned invalid JSON", response.status, false, cause);
        }
        const result = schema.safeParse(body);
        if (!result.success)
          throw new GetApiError(
            "GET API response failed contract validation",
            response.status,
            false,
            result.error
          );
        return result.data;
      } catch (error) {
        lastError =
          error instanceof GetApiError
            ? error
            : new GetApiError("GET API network request failed", 0, true, error);
        if (!lastError.retryable || attempt === maxAttempts) throw lastError;
        const exponentialDelay = Math.min(
          this.retry.baseDelayMs * 2 ** (attempt - 1),
          this.retry.maxDelayMs
        );
        await waitForRetry(lastError.retryAfterMs ?? exponentialDelay, request.signal);
      }
    }
    throw lastError ?? new GetApiError("GET API request failed", 0, false);
  }

  private async fetchWithTimeout(url: string, request: HttpRequest): Promise<GetFetchResponse> {
    const controller = new AbortController();
    const onCallerAbort = (): void => controller.abort(request.signal?.reason);
    if (request.signal?.aborted) onCallerAbort();
    else request.signal?.addEventListener("abort", onCallerAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImplementation(url, {
        method: request.method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${this.bearerToken}`,
          ...(request.body === undefined ? {} : { "content-type": "application/json" }),
          ...request.headers
        },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        signal: controller.signal
      });
    } catch (cause) {
      if (request.signal?.aborted)
        throw new GetApiError("GET API request was aborted", 0, false, cause);
      if (controller.signal.aborted)
        throw new GetApiError(
          `GET API request timed out after ${this.timeoutMs}ms`,
          0,
          true,
          cause
        );
      throw cause;
    } finally {
      clearTimeout(timeout);
      request.signal?.removeEventListener("abort", onCallerAbort);
    }
  }
  public static create(options: GetFetchTransportOptions): GetFetchTransport {
    return new GetFetchTransport(options);
  }
}

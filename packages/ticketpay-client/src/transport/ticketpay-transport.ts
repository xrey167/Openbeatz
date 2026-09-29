import { IntegrationError, type QueryValue } from "@openbeatz/integration-core";
import type { z } from "zod";

export const TICKETPAY_API_BASE_URL = "https://tnapi.ticketpay.de";

export interface TicketpayFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { readonly get: (name: string) => string | null };
  json(): Promise<unknown>;
  text?(): Promise<string>;
}

export interface TicketpayFetchInit {
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

export type TicketpayFetch = (
  url: string,
  init: TicketpayFetchInit
) => Promise<TicketpayFetchResponse>;

export interface TicketpayRetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
}

export interface TicketpayTransportOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetch?: TicketpayFetch;
  readonly timeoutMs?: number;
  readonly retry?: TicketpayRetryOptions;
}

/** Runtime-only options for an individual export request. */
export interface TicketpayRequestOptions {
  readonly signal?: AbortSignal;
}

export class TicketpayApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    public readonly retryAfterMs?: number,
    cause?: unknown
  ) {
    super(message, "TICKETPAY_API_ERROR", retryable, cause);
    this.name = "TicketpayApiError";
  }
}

export class TicketpayResponseValidationError extends IntegrationError {
  public constructor(cause: unknown) {
    super(
      "TicketPAY response failed contract validation",
      "TICKETPAY_VALIDATION_ERROR",
      false,
      cause
    );
    this.name = "TicketpayResponseValidationError";
  }
}

interface ResolvedRetryOptions {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

const abortedError = (cause?: unknown): TicketpayApiError =>
  new TicketpayApiError("TicketPAY request was aborted", 0, false, undefined, cause);

/** Waits between attempts, but rejects immediately when the caller aborts the export. */
const waitForRetry = async (durationMs: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortedError(signal.reason));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortedError(signal?.reason));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, durationMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** Supports both documented `Retry-After` forms: delta seconds and an HTTP date. */
export const parseTicketpayRetryAfter = (
  value: string | null | undefined,
  now: number = Date.now()
): number | undefined => {
  if (value === null || value === undefined || value.trim().length === 0) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1_000 : undefined;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
};

const boundedRetryDelay = (
  retryAfterMs: number | undefined,
  exponentialDelayMs: number,
  maximumDelayMs: number
): number => Math.min(retryAfterMs ?? exponentialDelayMs, maximumDelayMs);

const isRetryableStatus = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

export class TicketpayTransport {
  private readonly baseUrl: string;
  private readonly fetchImplementation: TicketpayFetch;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly retry: ResolvedRetryOptions;

  public constructor(options: TicketpayTransportOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new TicketpayApiError("A TicketPAY API key is required", 0, false);
    }
    this.baseUrl = (options.baseUrl ?? TICKETPAY_API_BASE_URL).replace(/\/$/, "");
    const nativeFetch = globalThis.fetch as unknown as TicketpayFetch | undefined;
    const fetchImplementation = options.fetch ?? nativeFetch;
    if (fetchImplementation === undefined) {
      throw new TicketpayApiError(
        "A Fetch implementation must be provided in this runtime",
        0,
        false
      );
    }
    this.fetchImplementation = fetchImplementation;
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retry = {
      maxAttempts: options.retry?.maxAttempts ?? 4,
      baseDelayMs: options.retry?.baseDelayMs ?? 250,
      maxDelayMs: options.retry?.maxDelayMs ?? 4_000
    };
    if (
      !Number.isInteger(this.retry.maxAttempts) ||
      this.retry.maxAttempts < 1 ||
      this.retry.baseDelayMs < 0 ||
      this.retry.maxDelayMs < 0
    ) {
      throw new TicketpayApiError("Invalid TicketPAY retry configuration", 0, false);
    }
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new TicketpayApiError("Invalid TicketPAY timeout configuration", 0, false);
    }
  }

  public async request<T>(
    path: string,
    query: Readonly<Record<string, QueryValue>>,
    schema: z.ZodType<T>,
    options: TicketpayRequestOptions = {}
  ): Promise<T> {
    return this.withRetry(path, query, options, async (response) => {
      let body: unknown;
      try {
        body = await response.json();
      } catch (cause) {
        throw new TicketpayApiError(
          "TicketPAY returned invalid JSON",
          response.status,
          false,
          undefined,
          cause
        );
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new TicketpayResponseValidationError(parsed.error);
      return parsed.data;
    });
  }

  /** Downloads a documented CSV export without attempting to parse it as JSON. */
  public async requestText(
    path: string,
    query: Readonly<Record<string, QueryValue>>,
    options: TicketpayRequestOptions = {}
  ): Promise<string> {
    return this.withRetry(path, query, options, async (response) => {
      if (response.text === undefined) {
        throw new TicketpayApiError(
          "TicketPAY response body cannot be read as text in this runtime",
          response.status,
          false
        );
      }
      try {
        return await response.text();
      } catch (cause) {
        throw new TicketpayApiError(
          "TicketPAY CSV response could not be read",
          response.status,
          false,
          undefined,
          cause
        );
      }
    });
  }

  private buildUrl(path: string, query: Readonly<Record<string, QueryValue>>): string {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (value === undefined) continue;
      for (const part of Array.isArray(value) ? value : [value]) search.append(name, String(part));
    }
    const queryString = search.toString();
    return `${this.baseUrl}${path}${queryString.length === 0 ? "" : `?${queryString}`}`;
  }

  /**
   * Single retry loop for JSON and CSV exports. Only transport failures,
   * timeouts, HTTP 408, 429 and 5xx are retried; body decoding and contract
   * validation errors are final, and a caller abort stops the loop at once,
   * including while it waits for the next attempt.
   */
  private async withRetry<T>(
    path: string,
    query: Readonly<Record<string, QueryValue>>,
    options: TicketpayRequestOptions,
    readBody: (response: TicketpayFetchResponse) => Promise<T>
  ): Promise<T> {
    const url = this.buildUrl(path, query);
    let lastError: TicketpayApiError | undefined;
    for (let attempt = 1; attempt <= this.retry.maxAttempts; attempt += 1) {
      const outcome = await this.attempt(url, options.signal);
      if (!(outcome instanceof TicketpayApiError)) return readBody(outcome);
      lastError = outcome;
      if (!lastError.retryable || attempt === this.retry.maxAttempts) throw lastError;
      const exponentialDelay = Math.min(
        this.retry.baseDelayMs * 2 ** (attempt - 1),
        this.retry.maxDelayMs
      );
      await waitForRetry(
        boundedRetryDelay(lastError.retryAfterMs, exponentialDelay, this.retry.maxDelayMs),
        options.signal
      );
    }
    throw lastError ?? new TicketpayApiError("TicketPAY request failed", 0, false);
  }

  /** Performs one HTTP attempt and returns either a successful response or a classified error. */
  private async attempt(
    url: string,
    signal: AbortSignal | undefined
  ): Promise<TicketpayFetchResponse | TicketpayApiError> {
    let response: TicketpayFetchResponse;
    try {
      response = await this.fetchWithTimeout(url, signal);
    } catch (error) {
      return error instanceof TicketpayApiError
        ? error
        : new TicketpayApiError("TicketPAY network request failed", 0, true, undefined, error);
    }
    if (response.ok) return response;
    return new TicketpayApiError(
      `TicketPAY request failed with HTTP ${response.status}`,
      response.status,
      isRetryableStatus(response.status),
      parseTicketpayRetryAfter(response.headers?.get("retry-after"))
    );
  }

  private async fetchWithTimeout(
    url: string,
    signal?: AbortSignal
  ): Promise<TicketpayFetchResponse> {
    const controller = new AbortController();
    const onCallerAbort = (): void => controller.abort(signal?.reason);
    if (signal?.aborted) onCallerAbort();
    else signal?.addEventListener("abort", onCallerAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImplementation(url, {
        method: "GET",
        headers: { accept: "application/json", authorization: this.apiKey },
        signal: controller.signal
      });
    } catch (cause) {
      if (signal?.aborted) throw abortedError(cause);
      if (controller.signal.aborted) {
        throw new TicketpayApiError(
          `TicketPAY request timed out after ${this.timeoutMs}ms`,
          0,
          true,
          undefined,
          cause
        );
      }
      throw cause;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onCallerAbort);
    }
  }
}

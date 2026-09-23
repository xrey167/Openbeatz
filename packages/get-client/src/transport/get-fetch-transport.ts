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
}
export interface GetFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export interface GetFetchInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}
export type GetFetch = (url: string, init: GetFetchInit) => Promise<GetFetchResponse>;
export class GetApiError extends IntegrationError {
  public constructor(
    message: string,
    public readonly status: number,
    retryable: boolean,
    cause?: unknown
  ) {
    super(message, "GET_API_ERROR", retryable, cause);
    this.name = "GetApiError";
  }
}
export class GetFetchTransport implements HttpTransport {
  private readonly baseUrl: string;
  private readonly fetchImplementation: GetFetch;
  private readonly bearerToken: string;
  public constructor(options: GetFetchTransportOptions) {
    this.baseUrl = (options.baseUrl ?? GET_API_BASE_URL).replace(/\/$/, "");
    const nativeFetch = (globalThis as unknown as { readonly fetch?: GetFetch }).fetch;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new GetApiError("A Fetch implementation must be provided in this runtime", 0, false);
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.bearerToken = options.bearerToken;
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
    let response: GetFetchResponse;
    try {
      response = await this.fetchImplementation(url, {
        method: request.method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${this.bearerToken}`,
          ...request.headers
        },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) })
      });
    } catch (cause) {
      throw new GetApiError("GET API network request failed", 0, true, cause);
    }
    if (!response.ok)
      throw new GetApiError(
        `GET API request failed with HTTP ${response.status}`,
        response.status,
        response.status === 408 || response.status === 429 || response.status >= 500
      );
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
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
  }
  public static create(options: GetFetchTransportOptions): GetFetchTransport {
    return new GetFetchTransport(options);
  }
}

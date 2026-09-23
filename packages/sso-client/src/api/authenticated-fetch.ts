import { SsoClientError } from "../models/index.js";
import type { SsoFetch } from "../transport/index.js";

export interface AuthorizationHeaderProvider {
  getAuthorizationHeader(): Promise<string>;
  invalidate?(): void;
}

export interface AuthenticatedFetchOptions {
  readonly tokenProvider: AuthorizationHeaderProvider;
  /** Exact HTTPS origins to which this wrapper may attach a bearer token. */
  readonly allowedOrigins: readonly string[];
  readonly fetch?: SsoFetch;
}

const normalizeOrigin = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SsoClientError("Allowed origin must be an absolute URL", "configuration");
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search !== "" || url.hash !== "")
    throw new SsoClientError(
      "Allowed origin must be an HTTPS origin without a path",
      "configuration"
    );
  return url.origin;
};

/**
 * Creates a fetch wrapper for a fixed set of trusted API origins.
 *
 * Redirects are rejected so a credential can never be forwarded to a redirect target, and a 401
 * invalidates the process-local cache so the next request obtains a replacement token.
 */
export const createAuthenticatedFetch = (options: AuthenticatedFetchOptions): SsoFetch => {
  if (typeof options.tokenProvider?.getAuthorizationHeader !== "function")
    throw new SsoClientError("An authorization header provider is required", "configuration");
  const fetchImplementation = options.fetch ?? globalThis.fetch;
  if (fetchImplementation === undefined)
    throw new SsoClientError(
      "A Fetch implementation must be provided in this runtime",
      "configuration"
    );
  const allowedOrigins = new Set(options.allowedOrigins.map(normalizeOrigin));
  if (allowedOrigins.size === 0)
    throw new SsoClientError("At least one allowed origin is required", "configuration");
  return async (input, init) => {
    const url = new URL(input.toString());
    if (!allowedOrigins.has(url.origin))
      throw new SsoClientError(
        "Refusing to attach a bearer token to an unapproved origin",
        "configuration"
      );
    const headers = new Headers(init?.headers);
    headers.set("authorization", await options.tokenProvider.getAuthorizationHeader());
    const response = await fetchImplementation(url, { ...init, headers, redirect: "error" });
    if (response.status === 401) options.tokenProvider.invalidate?.();
    return response;
  };
};

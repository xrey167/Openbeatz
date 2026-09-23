import { SsoClientError, type SsoToken } from "../models/index.js";

/** The narrow SSO surface needed to issue a service-account token. */
export interface ServiceTokenClient {
  issueClientCredentialsToken(options: {
    readonly clientSecret: string;
    readonly scopes?: readonly string[];
  }): Promise<SsoToken>;
}

export interface ServiceTokenProviderOptions {
  /** A discovery-aware SSO client configured with this service's confidential client ID. */
  readonly client: ServiceTokenClient;
  /** Resolves the secret at acquisition time; the provider never retains its result. */
  readonly getClientSecret: () => string | Promise<string>;
  /** Optional service scopes; omitting them lets the realm use its configured default scopes. */
  readonly scopes?: readonly string[];
  /** Milliseconds before expiry when the token becomes ineligible for reuse. Defaults to 60 seconds. */
  readonly refreshSkewMs?: number;
  /** A random additional early-refresh window that prevents fleet-wide refresh bursts. Defaults to 10 seconds. */
  readonly refreshJitterMs?: number;
  /** Injectable clock for deterministic tests. */
  readonly now?: () => number;
  /** Injectable random source for deterministic tests. Must produce a value in [0, 1). */
  readonly random?: () => number;
}

interface CachedToken {
  readonly token: SsoToken;
  readonly refreshAt: number;
}

const defaultRefreshSkewMs = 60_000;
const defaultRefreshJitterMs = 10_000;

const positiveDuration = (value: number, label: string): number => {
  if (!Number.isFinite(value) || value < 0)
    throw new SsoClientError(`${label} must be a non-negative finite number`, "configuration");
  return value;
};

/**
 * Process-local client-credentials token cache.
 *
 * This class intentionally retains only a short-lived access token. Client secrets are fetched only
 * while obtaining a token and are never persisted, serialized, or exposed by this API.
 */
export class ServiceTokenProvider {
  private readonly client: ServiceTokenClient;
  private readonly getClientSecret: () => string | Promise<string>;
  private readonly scopes: readonly string[] | undefined;
  private readonly refreshSkewMs: number;
  private readonly refreshJitterMs: number;
  private readonly now: () => number;
  private readonly random: () => number;
  private cachedToken: CachedToken | undefined;
  private tokenRequest: Promise<SsoToken> | undefined;
  private cacheGeneration = 0;

  public constructor(options: ServiceTokenProviderOptions) {
    this.client = options.client;
    this.getClientSecret = options.getClientSecret;
    this.scopes = options.scopes;
    this.refreshSkewMs = positiveDuration(
      options.refreshSkewMs ?? defaultRefreshSkewMs,
      "Refresh skew"
    );
    this.refreshJitterMs = positiveDuration(
      options.refreshJitterMs ?? defaultRefreshJitterMs,
      "Refresh jitter"
    );
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    if (typeof this.client?.issueClientCredentialsToken !== "function")
      throw new SsoClientError("A client-credentials token issuer is required", "configuration");
    if (typeof this.getClientSecret !== "function")
      throw new SsoClientError("A client secret resolver is required", "configuration");
  }

  /** Returns a cached token until its early-refresh deadline, otherwise obtains a replacement. */
  public async getToken(): Promise<SsoToken> {
    if (this.cachedToken !== undefined && this.now() < this.cachedToken.refreshAt)
      return this.cachedToken.token;
    if (this.tokenRequest !== undefined) return this.tokenRequest;

    const generation = this.cacheGeneration;
    const request = this.obtainToken(generation);
    this.tokenRequest = request;
    void request
      .finally(() => {
        if (this.tokenRequest === request) this.tokenRequest = undefined;
      })
      .catch(() => undefined);
    return request;
  }

  /** Returns the current service access token without exposing internal cache state. */
  public async getAccessToken(): Promise<string> {
    return (await this.getToken()).accessToken;
  }

  /** Returns a value ready to assign to an HTTP Authorization header. */
  public async getAuthorizationHeader(): Promise<string> {
    return `Bearer ${await this.getAccessToken()}`;
  }

  /** Clears the cached token, for example after an authoritative downstream 401 response. */
  public invalidate(): void {
    this.cacheGeneration += 1;
    this.cachedToken = undefined;
    this.tokenRequest = undefined;
  }

  private async obtainToken(generation: number): Promise<SsoToken> {
    const clientSecret = await this.getClientSecret();
    if (typeof clientSecret !== "string" || clientSecret.trim().length === 0)
      throw new SsoClientError("Client secret resolver returned no secret", "configuration");
    const token = await this.client.issueClientCredentialsToken({
      clientSecret,
      ...(this.scopes === undefined ? {} : { scopes: this.scopes })
    });
    const random = this.random();
    if (!Number.isFinite(random) || random < 0 || random >= 1)
      throw new SsoClientError("Random source must return a value in [0, 1)", "configuration");
    const expiresAt = this.now() + token.expiresIn * 1_000;
    const refreshAt = Math.max(
      this.now(),
      expiresAt - this.refreshSkewMs - Math.floor(random * this.refreshJitterMs)
    );
    if (this.cacheGeneration === generation) this.cachedToken = { token, refreshAt };
    return token;
  }
}

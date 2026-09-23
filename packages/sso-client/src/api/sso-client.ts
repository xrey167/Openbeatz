import { createRemoteJWKSet, customFetch, jwtVerify, type JWTPayload } from "jose";
import {
  OPENBEATZ_OIDC_ISSUER,
  parseKeycloakResourceAccess,
  parseKeycloakRoleClaim,
  oidcDiscoverySchema,
  parseOidcIdentity,
  ssoTokenSchema,
  SsoClientError,
  type OidcDiscovery,
  type OidcIdentity,
  type SsoToken,
  type VerifiedAccessToken,
  verifiedAccessTokenSchema
} from "../models/index.js";
import type { SsoFetch } from "../transport/index.js";

const defaultTimeoutMs = 15_000;
const defaultScopes = ["openid"] as const;

export interface SsoClientOptions {
  readonly clientId: string;
  readonly issuer?: string;
  readonly fetch?: SsoFetch;
  readonly timeoutMs?: number;
  readonly clockToleranceSeconds?: number;
}

export interface BeginAuthorizationOptions {
  readonly redirectUri: string;
  readonly scopes?: readonly string[];
  readonly state?: string;
  readonly nonce?: string;
}

export interface BeginAuthorizationResult {
  readonly authorizationUrl: string;
  readonly state: string;
  readonly codeVerifier: string;
  readonly nonce?: string;
}

export interface ValidateAuthorizationCallbackOptions {
  readonly callbackUrl: string | URL;
  readonly expectedState: string;
}

export interface AuthorizationCallback {
  readonly code: string;
}

export interface ExchangeAuthorizationCodeOptions {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
  readonly clientSecret?: string;
}

export interface IssueClientCredentialsTokenOptions {
  readonly clientSecret: string;
  readonly scopes?: readonly string[];
}

export interface RefreshTokenOptions {
  readonly refreshToken: string;
  readonly scopes?: readonly string[];
  readonly clientSecret?: string;
}

export interface RevokeTokenOptions {
  readonly token: string;
  readonly tokenTypeHint?: "access_token" | "refresh_token";
  readonly clientSecret?: string;
}

export interface CreateLogoutUrlOptions {
  readonly idTokenHint?: string;
  readonly postLogoutRedirectUri?: string;
  readonly state?: string;
}

export interface VerifyIdTokenOptions {
  readonly nonce?: string;
}

const normalizedUrl = (value: string, label: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new SsoClientError(`${label} must be an absolute URL`, "configuration");
  }
  if (parsed.protocol !== "https:")
    throw new SsoClientError(`${label} must use HTTPS`, "configuration");
  return parsed.toString().replace(/\/$/, "");
};

const required = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.trim().length === 0)
    throw new SsoClientError(`${label} is required`, "configuration");
  return value;
};

const scopes = (requested?: readonly string[]): string => {
  const values = requested ?? defaultScopes;
  const unique = new Set<string>(["openid"]);
  for (const scope of values) {
    if (scope.trim().length === 0 || /\s/.test(scope))
      throw new SsoClientError("Scopes must be non-empty space-free values", "configuration");
    unique.add(scope);
  }
  return [...unique].join(" ");
};

const serviceScopes = (requested?: readonly string[]): string | undefined => {
  if (requested === undefined) return undefined;
  const unique = new Set<string>();
  for (const scope of requested) {
    if (scope.trim().length === 0 || /\s/.test(scope))
      throw new SsoClientError("Scopes must be non-empty space-free values", "configuration");
    unique.add(scope);
  }
  return [...unique].join(" ");
};

const randomUrlSafeValue = (): string => {
  if (globalThis.crypto === undefined)
    throw new SsoClientError("Web Crypto is required for PKCE", "configuration");
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const sha256 = async (value: string): Promise<string> => {
  if (globalThis.crypto?.subtle === undefined)
    throw new SsoClientError("Web Crypto is required for PKCE", "configuration");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const identity = (payload: JWTPayload): OidcIdentity => {
  if (typeof payload.sub !== "string" || payload.sub.length === 0)
    throw new SsoClientError("OIDC identity did not contain a subject", "validation");
  const audience =
    typeof payload.aud === "string"
      ? [payload.aud]
      : Array.isArray(payload.aud)
        ? payload.aud
        : undefined;
  return parseOidcIdentity({
    subject: payload.sub,
    ...(typeof payload.iss === "string" ? { issuer: payload.iss } : {}),
    ...(audience === undefined ? {} : { audience }),
    ...(typeof payload.exp === "number" ? { expiresAt: payload.exp } : {}),
    ...(typeof payload.iat === "number" ? { issuedAt: payload.iat } : {}),
    ...(typeof payload.auth_time === "number" ? { authenticatedAt: payload.auth_time } : {}),
    ...(typeof payload.name === "string" ? { name: payload.name } : {}),
    ...(typeof payload.given_name === "string" ? { givenName: payload.given_name } : {}),
    ...(typeof payload.family_name === "string" ? { familyName: payload.family_name } : {}),
    ...(typeof payload.preferred_username === "string"
      ? { preferredUsername: payload.preferred_username }
      : {}),
    ...(typeof payload.email === "string" ? { email: payload.email } : {}),
    ...(typeof payload.email_verified === "boolean"
      ? { emailVerified: payload.email_verified }
      : {}),
    claims: payload
  });
};

const accessTokenIdentity = (payload: JWTPayload): VerifiedAccessToken => {
  const audience =
    typeof payload.aud === "string"
      ? [payload.aud]
      : Array.isArray(payload.aud) && payload.aud.every((value) => typeof value === "string")
        ? payload.aud
        : undefined;
  const scope = payload["scope"];
  const scopes =
    scope === undefined
      ? []
      : typeof scope === "string" && scope.trim().length > 0
        ? [...new Set(scope.trim().split(/\s+/))]
        : undefined;
  try {
    const realmRoles =
      payload["realm_access"] === undefined
        ? []
        : [...new Set(parseKeycloakRoleClaim(payload["realm_access"]))];
    const resourceRoles =
      payload["resource_access"] === undefined
        ? {}
        : Object.fromEntries(
            Object.entries(parseKeycloakResourceAccess(payload["resource_access"])).map(
              ([resource, roles]) => [resource, [...new Set(roles)]]
            )
          );
    const parsed = verifiedAccessTokenSchema.safeParse({
      subject: payload.sub,
      issuer: payload.iss,
      audience,
      expiresAt: payload.exp,
      issuedAt: payload.iat,
      ...(typeof payload.nbf === "number" ? { notBefore: payload.nbf } : {}),
      ...(typeof payload.azp === "string" ? { authorizedParty: payload.azp } : {}),
      ...(typeof payload["client_id"] === "string" ? { clientId: payload["client_id"] } : {}),
      scopes,
      realmRoles,
      resourceRoles,
      claims: payload
    });
    if (!parsed.success)
      throw new SsoClientError("Access token claims failed contract validation", "access_token");
    return parsed.data;
  } catch (error) {
    if (error instanceof SsoClientError) throw error;
    throw new SsoClientError("Access token claims failed contract validation", "access_token");
  }
};

/** Standards-based OIDC client for OpenBeatz and compatible issuers. */
export class SsoClient {
  private readonly clientId: string;
  private readonly issuer: string;
  private readonly fetchImplementation: SsoFetch;
  private readonly timeoutMs: number;
  private readonly clockToleranceSeconds: number;
  private discoveryRequest: Promise<OidcDiscovery> | undefined;
  private jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

  public constructor(options: SsoClientOptions) {
    this.clientId = required(options.clientId, "Client ID");
    this.issuer = normalizedUrl(options.issuer ?? OPENBEATZ_OIDC_ISSUER, "Issuer");
    const nativeFetch = globalThis.fetch as SsoFetch | undefined;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new SsoClientError(
        "A Fetch implementation must be provided in this runtime",
        "configuration"
      );
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
    this.clockToleranceSeconds = options.clockToleranceSeconds ?? 0;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0)
      throw new SsoClientError("Timeout must be a positive number", "configuration");
    if (!Number.isFinite(this.clockToleranceSeconds) || this.clockToleranceSeconds < 0)
      throw new SsoClientError("Clock tolerance must be a non-negative number", "configuration");
  }

  /** Fetches and validates issuer metadata, caching one in-flight and completed request per client. */
  public discover(): Promise<OidcDiscovery> {
    if (this.discoveryRequest === undefined) {
      const request = this.loadDiscovery();
      this.discoveryRequest = request;
      void request.catch(() => {
        if (this.discoveryRequest === request) this.discoveryRequest = undefined;
      });
    }
    return this.discoveryRequest;
  }

  /** Starts a caller-managed Authorization Code + PKCE transaction. */
  public async beginAuthorization(
    options: BeginAuthorizationOptions
  ): Promise<BeginAuthorizationResult> {
    const discovery = await this.discover();
    if (!discovery.code_challenge_methods_supported?.includes("S256"))
      throw new SsoClientError("Issuer does not support PKCE S256", "discovery");
    const redirectUri = normalizedUrl(options.redirectUri, "Redirect URI");
    const state =
      options.state === undefined ? randomUrlSafeValue() : required(options.state, "State");
    const nonce =
      options.nonce === undefined ? randomUrlSafeValue() : required(options.nonce, "Nonce");
    const codeVerifier = randomUrlSafeValue();
    const url = new URL(discovery.authorization_endpoint);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: scopes(options.scopes),
      state,
      nonce,
      code_challenge: await sha256(codeVerifier),
      code_challenge_method: "S256"
    }).toString();
    return { authorizationUrl: url.toString(), state, codeVerifier, nonce };
  }

  /** Validates a callback URL against the state retained by the caller. */
  public validateAuthorizationCallback(
    options: ValidateAuthorizationCallbackOptions
  ): AuthorizationCallback {
    const expectedState = required(options.expectedState, "Expected state");
    let callback: URL;
    try {
      callback = new URL(options.callbackUrl);
    } catch {
      throw new SsoClientError("Authorization callback must be an absolute URL", "configuration");
    }
    const error = callback.searchParams.get("error");
    if (error !== null) throw new SsoClientError("Authorization request failed", "oauth");
    const returnedState = callback.searchParams.get("state");
    if (returnedState === null || returnedState !== expectedState)
      throw new SsoClientError("Authorization callback state did not match", "oauth");
    const code = callback.searchParams.get("code");
    if (code === null || code.length === 0)
      throw new SsoClientError("Authorization callback did not contain a code", "oauth");
    return { code };
  }

  /** Exchanges an authorization code. Supply a secret only for confidential clients. */
  public async exchangeAuthorizationCode(
    options: ExchangeAuthorizationCodeOptions
  ): Promise<SsoToken> {
    return this.tokenRequest(
      {
        grant_type: "authorization_code",
        code: required(options.code, "Authorization code"),
        code_verifier: required(options.codeVerifier, "PKCE code verifier"),
        redirect_uri: normalizedUrl(options.redirectUri, "Redirect URI")
      },
      options.clientSecret
    );
  }

  /** Obtains a machine-to-machine token using client credentials. */
  public async issueClientCredentialsToken(
    options: IssueClientCredentialsTokenOptions
  ): Promise<SsoToken> {
    const scope = serviceScopes(options.scopes);
    return this.tokenRequest(
      { grant_type: "client_credentials", ...(scope === undefined ? {} : { scope }) },
      required(options.clientSecret, "Client secret")
    );
  }

  /** Refreshes an existing token; requesting a scope can only narrow its previous grant. */
  public async refreshToken(options: RefreshTokenOptions): Promise<SsoToken> {
    return this.tokenRequest(
      {
        grant_type: "refresh_token",
        refresh_token: required(options.refreshToken, "Refresh token"),
        ...(options.scopes === undefined ? {} : { scope: scopes(options.scopes) })
      },
      options.clientSecret
    );
  }

  /** Retrieves a minimal identity view from the discovered userinfo endpoint. */
  public async getUserInfo(accessToken: string): Promise<OidcIdentity> {
    const discovery = await this.discover();
    if (discovery.userinfo_endpoint === undefined)
      throw new SsoClientError("Issuer does not publish a userinfo endpoint", "discovery");
    const response = await this.request(discovery.userinfo_endpoint, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${required(accessToken, "Access token")}`
      }
    });
    if (!response.ok) throw new SsoClientError("Userinfo request failed", "oauth", response.status);
    const payload = await this.json(response, "Userinfo response");
    if (typeof payload !== "object" || payload === null || Array.isArray(payload))
      throw new SsoClientError("Userinfo response failed contract validation", "validation");
    return identity(payload as JWTPayload);
  }

  /** Revokes an access or refresh token when the issuer advertises a revocation endpoint. */
  public async revokeToken(options: RevokeTokenOptions): Promise<void> {
    const discovery = await this.discover();
    if (discovery.revocation_endpoint === undefined)
      throw new SsoClientError("Issuer does not publish a revocation endpoint", "discovery");
    const body = new URLSearchParams({
      token: required(options.token, "Token"),
      ...(options.tokenTypeHint === undefined ? {} : { token_type_hint: options.tokenTypeHint }),
      ...(options.clientSecret === undefined ? { client_id: this.clientId } : {})
    });
    const response = await this.request(discovery.revocation_endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        ...(options.clientSecret === undefined
          ? {}
          : { authorization: this.basicAuth(options.clientSecret) })
      },
      body: body.toString()
    });
    if (!response.ok)
      throw new SsoClientError("Token revocation request failed", "oauth", response.status);
  }

  /** Builds an end-session URL; the caller performs the redirect. */
  public async createLogoutUrl(options: CreateLogoutUrlOptions = {}): Promise<string> {
    const discovery = await this.discover();
    if (discovery.end_session_endpoint === undefined)
      throw new SsoClientError("Issuer does not publish an end-session endpoint", "discovery");
    const url = new URL(discovery.end_session_endpoint);
    if (options.idTokenHint !== undefined)
      url.searchParams.set("id_token_hint", options.idTokenHint);
    if (options.postLogoutRedirectUri !== undefined)
      url.searchParams.set(
        "post_logout_redirect_uri",
        normalizedUrl(options.postLogoutRedirectUri, "Post-logout redirect URI")
      );
    if (options.state !== undefined)
      url.searchParams.set("state", required(options.state, "State"));
    return url.toString();
  }

  /** Verifies an ID token against the issuer JWKS and returns normalized claims. */
  public async verifyIdToken(
    idToken: string,
    options: VerifyIdTokenOptions = {}
  ): Promise<OidcIdentity> {
    const discovery = await this.discover();
    this.jwks ??= createRemoteJWKSet(new URL(discovery.jwks_uri), {
      timeoutDuration: this.timeoutMs,
      [customFetch]: this.fetchImplementation
    });
    try {
      const { payload } = await jwtVerify(required(idToken, "ID token"), this.jwks, {
        issuer: this.issuer,
        audience: this.clientId,
        clockTolerance: this.clockToleranceSeconds
      });
      if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== this.clientId)
        throw new SsoClientError(
          "ID token authorized party did not match the configured client",
          "id_token"
        );
      if (options.nonce !== undefined && payload.nonce !== options.nonce)
        throw new SsoClientError("ID token nonce did not match", "id_token");
      return identity(payload);
    } catch (error) {
      if (error instanceof SsoClientError) throw error;
      throw new SsoClientError("ID token verification failed", "id_token");
    }
  }

  /** Verifies a bearer access token intended for this client's configured audience. */
  public async verifyAccessToken(accessToken: string): Promise<VerifiedAccessToken> {
    const discovery = await this.discover();
    this.jwks ??= createRemoteJWKSet(new URL(discovery.jwks_uri), {
      timeoutDuration: this.timeoutMs,
      [customFetch]: this.fetchImplementation
    });
    if (accessToken.trim().length === 0)
      throw new SsoClientError("Access token verification failed", "access_token");
    try {
      const { payload } = await jwtVerify(accessToken, this.jwks, {
        issuer: this.issuer,
        audience: this.clientId,
        clockTolerance: this.clockToleranceSeconds
      });
      return accessTokenIdentity(payload);
    } catch (error) {
      if (error instanceof SsoClientError) throw error;
      throw new SsoClientError("Access token verification failed", "access_token");
    }
  }

  private async loadDiscovery(): Promise<OidcDiscovery> {
    const response = await this.request(`${this.issuer}/.well-known/openid-configuration`, {
      method: "GET",
      headers: { accept: "application/json" }
    });
    if (!response.ok)
      throw new SsoClientError("OIDC discovery request failed", "discovery", response.status);
    const payload = await this.json(response, "OIDC discovery response");
    const parsed = oidcDiscoverySchema.safeParse(payload);
    if (!parsed.success)
      throw new SsoClientError("OIDC discovery response failed contract validation", "validation");
    if (normalizedUrl(parsed.data.issuer, "Discovered issuer") !== this.issuer)
      throw new SsoClientError(
        "OIDC discovery issuer did not match the configured issuer",
        "discovery"
      );
    return parsed.data;
  }

  private async tokenRequest(
    parameters: Readonly<Record<string, string>>,
    clientSecret?: string
  ): Promise<SsoToken> {
    const discovery = await this.discover();
    const body = new URLSearchParams({
      ...parameters,
      ...(clientSecret === undefined ? { client_id: this.clientId } : {})
    });
    const response = await this.request(discovery.token_endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        ...(clientSecret === undefined ? {} : { authorization: this.basicAuth(clientSecret) })
      },
      body: body.toString()
    });
    const payload = await this.json(response, "Token response");
    if (!response.ok) throw new SsoClientError("Token request failed", "oauth", response.status);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload))
      throw new SsoClientError("Token response failed contract validation", "validation");
    const token = payload as Record<string, unknown>;
    const tokenType = typeof token.token_type === "string" ? token.token_type : undefined;
    const parsed = ssoTokenSchema.safeParse({
      accessToken: token.access_token,
      tokenType: tokenType?.toLowerCase() === "bearer" ? "Bearer" : tokenType,
      expiresIn: token.expires_in,
      ...(typeof token.refresh_token === "string" ? { refreshToken: token.refresh_token } : {}),
      ...(typeof token.id_token === "string" ? { idToken: token.id_token } : {}),
      ...(typeof token.scope === "string" ? { scope: token.scope } : {})
    });
    if (!parsed.success)
      throw new SsoClientError("Token response failed contract validation", "validation");
    return parsed.data;
  }

  private basicAuth(clientSecret: string): string {
    return `Basic ${btoa(`${this.clientId}:${required(clientSecret, "Client secret")}`)}`;
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImplementation(url, { ...init, signal: controller.signal });
    } catch {
      if (controller.signal.aborted) throw new SsoClientError("OIDC request timed out", "timeout");
      throw new SsoClientError("OIDC network request failed", "network");
    } finally {
      clearTimeout(timer);
    }
  }

  private async json(response: Response, label: string): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new SsoClientError(`${label} was not valid JSON`, "protocol", response.status);
    }
  }
}

import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import { ValidationError } from "@openbeatz/integration-core";
import type { ControlPlaneProvider, ProviderOAuthClient, ProviderTokens } from "./contracts.js";

type ProviderFetch = (input: string | URL, init: RequestInit) => Promise<Response>;

export interface HttpProviderOAuthClientOptions {
  /** Resolves a provider client secret from the deployment secret manager at request time. */
  readonly getClientSecret: (providerCode: string) => Promise<string>;
  readonly fetch?: ProviderFetch;
  readonly now?: () => Date;
}

const nonEmpty = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !value.trim()) throw new ValidationError(`${label} is missing`);
  return value.trim();
};
const responseRecord = async (
  response: Response,
  label: string
): Promise<Record<string, unknown>> => {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ValidationError(`${label} returned invalid JSON`);
  }
  if (!response.ok) throw new ValidationError(`${label} rejected the request`);
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new ValidationError(`${label} returned an invalid response`);
  return body as Record<string, unknown>;
};

/**
 * OAuth/OIDC HTTP adapter. It validates ID-token signature, issuer, audience, expiry, and nonce,
 * then cross-checks UserInfo subject before any token reaches the connection secret store.
 */
export class HttpProviderOAuthClient implements ProviderOAuthClient {
  private readonly fetchImplementation: ProviderFetch;
  private readonly now: () => Date;

  public constructor(private readonly options: HttpProviderOAuthClientOptions) {
    const nativeFetch = globalThis.fetch;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new Error("A Fetch implementation is required for provider OAuth");
    this.fetchImplementation = options.fetch ?? nativeFetch;
    this.now = options.now ?? (() => new Date());
  }

  public async exchangeAuthorizationCode(input: {
    readonly provider: ControlPlaneProvider;
    readonly code: string;
    readonly pkceVerifier: string;
    readonly nonce: string;
  }): Promise<{
    readonly providerSubject: string;
    readonly scopes: readonly string[];
    readonly tokens: ProviderTokens;
  }> {
    const secret = await this.options.getClientSecret(input.provider.code);
    const body = await this.postToken(input.provider, {
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.provider.redirectUri,
      client_id: input.provider.clientId,
      client_secret: nonEmpty(secret, "Provider client secret"),
      code_verifier: input.pkceVerifier
    });
    const tokens = this.tokens(body);
    const idToken = nonEmpty(body.id_token, "Provider ID token");
    const verified = await jwtVerify(
      idToken,
      createRemoteJWKSet(new URL(input.provider.jwksUrl), {
        [customFetch]: (url, init) => this.fetchImplementation(url, init)
      }),
      {
        issuer: input.provider.issuer,
        audience: input.provider.clientId,
        currentDate: this.now()
      }
    ).catch(() => {
      throw new ValidationError("Provider ID token validation failed");
    });
    if (verified.payload.nonce !== input.nonce)
      throw new ValidationError("Provider ID token nonce is invalid");
    const providerSubject = nonEmpty(verified.payload.sub, "Provider ID token subject");
    const userInfo = await this.userInfo(input.provider, tokens.accessToken);
    if (nonEmpty(userInfo.sub, "Provider UserInfo subject") !== providerSubject)
      throw new ValidationError("Provider UserInfo identity does not match the ID token");
    const scope =
      typeof body.scope === "string"
        ? body.scope.trim().split(/\s+/).filter(Boolean)
        : input.provider.scopes;
    return { providerSubject, scopes: scope, tokens };
  }

  public async refresh(input: {
    readonly provider: ControlPlaneProvider;
    readonly refreshToken: string;
  }): Promise<ProviderTokens> {
    const secret = await this.options.getClientSecret(input.provider.code);
    const body = await this.postToken(input.provider, {
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.provider.clientId,
      client_secret: nonEmpty(secret, "Provider client secret")
    });
    const refreshed = this.tokens(body);
    return {
      ...refreshed,
      ...(refreshed.refreshToken === undefined ? { refreshToken: input.refreshToken } : {})
    };
  }

  public async revoke(input: {
    readonly provider: ControlPlaneProvider;
    readonly token: string;
  }): Promise<void> {
    if (input.provider.revocationUrl === undefined) return;
    const secret = await this.options.getClientSecret(input.provider.code);
    const response = await this.fetchImplementation(input.provider.revocationUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        token: input.token,
        client_id: input.provider.clientId,
        client_secret: nonEmpty(secret, "Provider client secret")
      }).toString()
    });
    if (!response.ok) throw new ValidationError("Provider token revocation failed");
  }

  private async postToken(
    provider: ControlPlaneProvider,
    parameters: Record<string, string>
  ): Promise<Record<string, unknown>> {
    const response = await this.fetchImplementation(provider.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(parameters).toString()
    });
    return responseRecord(response, "Provider token endpoint");
  }

  private async userInfo(
    provider: ControlPlaneProvider,
    accessToken: string
  ): Promise<Record<string, unknown>> {
    const response = await this.fetchImplementation(provider.userinfoUrl, {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }
    });
    return responseRecord(response, "Provider UserInfo endpoint");
  }

  private tokens(body: Record<string, unknown>): ProviderTokens {
    const expiresIn = body.expires_in;
    if (typeof expiresIn !== "number" || !Number.isInteger(expiresIn) || expiresIn <= 60)
      throw new ValidationError("Provider token expiry is missing or unsafe");
    return {
      accessToken: nonEmpty(body.access_token, "Provider access token"),
      ...(typeof body.refresh_token === "string" && body.refresh_token.trim()
        ? { refreshToken: body.refresh_token.trim() }
        : {}),
      expiresAt: this.now().getTime() + expiresIn * 1_000,
      ...(typeof body.scope === "string" && body.scope.trim() ? { scope: body.scope.trim() } : {})
    };
  }
}

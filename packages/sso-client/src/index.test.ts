import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import { SsoClient } from "./api/index.js";
import {
  isOidcDiscovery,
  isOidcIdentity,
  isSsoClientError,
  isSsoClientErrorKind,
  isSsoToken,
  parseOidcDiscovery,
  parseOidcIdentity,
  parseSsoClientErrorKind,
  parseSsoToken,
  SsoClientError,
  type SsoFetch
} from "./index.js";

const issuer = "https://identity.example.test/realms/openbeatz";
const discovery = {
  issuer,
  authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
  token_endpoint: `${issuer}/protocol/openid-connect/token`,
  jwks_uri: `${issuer}/protocol/openid-connect/certs`,
  userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
  revocation_endpoint: `${issuer}/protocol/openid-connect/revoke`,
  end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
  grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
  code_challenge_methods_supported: ["S256"]
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const urlString = (input: string | URL): string => (typeof input === "string" ? input : input.href);

const sha256 = async (value: string): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const rejectedSsoError = async (operation: Promise<unknown>): Promise<SsoClientError> => {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(SsoClientError);
    return error as SsoClientError;
  }
  throw new Error("Expected SsoClientError");
};

const thrownSsoError = (operation: () => unknown): SsoClientError => {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(SsoClientError);
    return error as SsoClientError;
  }
  throw new Error("Expected SsoClientError");
};

describe("SsoClient", () => {
  it("exports parsers and type guards for every public SSO model", () => {
    expect(parseOidcDiscovery(discovery).issuer).toBe(issuer);
    expect(isOidcDiscovery(discovery)).toBe(true);
    expect(isOidcDiscovery({ issuer })).toBe(false);

    const identity = {
      subject: "user-42",
      issuer,
      audience: ["browser-client"],
      email: "ada@example.test",
      claims: { sub: "user-42", email: "ada@example.test" }
    };
    expect(parseOidcIdentity(identity).subject).toBe("user-42");
    expect(isOidcIdentity(identity)).toBe(true);
    expect(isOidcIdentity({ ...identity, subject: "" })).toBe(false);

    const token = { accessToken: "access", tokenType: "Bearer", expiresIn: 300 };
    expect(parseSsoToken(token)).toEqual(token);
    expect(isSsoToken(token)).toBe(true);
    expect(isSsoToken({ ...token, expiresIn: 0 })).toBe(false);

    expect(parseSsoClientErrorKind("oauth")).toBe("oauth");
    expect(isSsoClientErrorKind("oauth")).toBe(true);
    expect(isSsoClientErrorKind("other")).toBe(false);
    expect(isSsoClientError(new SsoClientError("safe", "oauth"))).toBe(true);
    expect(isSsoClientError(new Error("safe"))).toBe(false);
  });

  it("discovers once and starts Authorization Code with PKCE, state, nonce, and minimal scope", async () => {
    let discoveryRequests = 0;
    const fetch: SsoFetch = (input) => {
      if (new URL(urlString(input)).pathname.endsWith("/.well-known/openid-configuration")) {
        discoveryRequests += 1;
        return Promise.resolve(json(discovery));
      }
      return Promise.resolve(json({}));
    };
    const client = new SsoClient({ clientId: "browser-client", issuer, fetch });

    const first = await client.beginAuthorization({
      redirectUri: "https://app.example.test/callback"
    });
    const second = await client.beginAuthorization({
      redirectUri: "https://app.example.test/callback",
      scopes: ["profile", "email"]
    });
    const authorizationUrl = new URL(first.authorizationUrl);

    expect(discoveryRequests).toBe(1);
    expect(authorizationUrl.searchParams.get("response_type")).toBe("code");
    expect(authorizationUrl.searchParams.get("client_id")).toBe("browser-client");
    expect(authorizationUrl.searchParams.get("scope")).toBe("openid");
    expect(authorizationUrl.searchParams.get("state")).toBe(first.state);
    expect(authorizationUrl.searchParams.get("nonce")).toBe(first.nonce);
    expect(authorizationUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorizationUrl.searchParams.get("code_challenge")).toBe(
      await sha256(first.codeVerifier)
    );
    expect(new URL(second.authorizationUrl).searchParams.get("scope")).toBe("openid profile email");

    expect(
      client.validateAuthorizationCallback({
        callbackUrl: `https://app.example.test/callback?code=code-1&state=${first.state}`,
        expectedState: first.state
      })
    ).toEqual({ code: "code-1" });
    expect(
      thrownSsoError(() =>
        client.validateAuthorizationCallback({
          callbackUrl: "https://app.example.test/callback?code=code-1&state=other",
          expectedState: first.state
        })
      )
    ).toMatchObject({ kind: "oauth" });
    expect(
      thrownSsoError(() =>
        client.validateAuthorizationCallback({
          callbackUrl: "https://app.example.test/callback?error=access_denied&state=state",
          expectedState: "state"
        })
      )
    ).toMatchObject({ kind: "oauth", message: "Authorization request failed" });
  });

  it("uses Basic client authentication for client credentials and public form requests for code exchange", async () => {
    const requests: Array<{ readonly url: URL; readonly init: RequestInit | undefined }> = [];
    const fetch: SsoFetch = (input, init) => {
      const url = new URL(urlString(input));
      requests.push({ url, init });
      if (url.pathname.endsWith("/.well-known/openid-configuration"))
        return Promise.resolve(json(discovery));
      return Promise.resolve(
        json({
          access_token: "access-token",
          token_type: "bearer",
          expires_in: 300,
          refresh_token: "refresh-token",
          id_token: "id-token",
          scope: "openid profile"
        })
      );
    };
    const client = new SsoClient({ clientId: "service-client", issuer, fetch });

    await expect(
      client.issueClientCredentialsToken({ clientSecret: "service-secret", scopes: ["shop"] })
    ).resolves.toEqual({
      accessToken: "access-token",
      tokenType: "Bearer",
      expiresIn: 300,
      refreshToken: "refresh-token",
      idToken: "id-token",
      scope: "openid profile"
    });
    await client.issueClientCredentialsToken({ clientSecret: "service-secret" });
    await client.exchangeAuthorizationCode({
      code: "code-1",
      codeVerifier: "verifier-1",
      redirectUri: "https://app.example.test/callback"
    });

    const credentials = requests[1];
    const unscopedCredentials = requests[2];
    const exchange = requests[3];
    expect(credentials?.url.href).toBe(discovery.token_endpoint);
    expect(new Headers(credentials?.init?.headers).get("authorization")).toBe(
      `Basic ${btoa("service-client:service-secret")}`
    );
    expect(new URLSearchParams(credentials?.init?.body as string)).toEqual(
      new URLSearchParams({ grant_type: "client_credentials", scope: "shop" })
    );
    expect(new URLSearchParams(unscopedCredentials?.init?.body as string)).toEqual(
      new URLSearchParams({ grant_type: "client_credentials" })
    );
    expect(new Headers(exchange?.init?.headers).get("authorization")).toBeNull();
    expect(new URLSearchParams(exchange?.init?.body as string)).toEqual(
      new URLSearchParams({
        grant_type: "authorization_code",
        code: "code-1",
        code_verifier: "verifier-1",
        redirect_uri: "https://app.example.test/callback",
        client_id: "service-client"
      })
    );
  });

  it("supports refresh, userinfo, revocation, and logout without storing caller tokens", async () => {
    const requests: Array<{ readonly url: URL; readonly init: RequestInit | undefined }> = [];
    const fetch: SsoFetch = (input, init) => {
      const url = new URL(urlString(input));
      requests.push({ url, init });
      if (url.pathname.endsWith("/.well-known/openid-configuration"))
        return Promise.resolve(json(discovery));
      if (url.pathname.endsWith("/userinfo"))
        return Promise.resolve(
          json({ sub: "user-42", email: "ada@example.test", email_verified: true })
        );
      if (url.pathname.endsWith("/token"))
        return Promise.resolve(
          json({ access_token: "next-access", token_type: "Bearer", expires_in: 300 })
        );
      return Promise.resolve(new Response(null, { status: 200 }));
    };
    const client = new SsoClient({ clientId: "browser-client", issuer, fetch });

    await client.refreshToken({ refreshToken: "refresh-token", scopes: ["profile"] });
    await expect(client.getUserInfo("access-token")).resolves.toMatchObject({
      subject: "user-42",
      email: "ada@example.test",
      emailVerified: true
    });
    await client.revokeToken({ token: "access-token", tokenTypeHint: "access_token" });
    const logout = await client.createLogoutUrl({
      idTokenHint: "id-token",
      postLogoutRedirectUri: "https://app.example.test/signed-out",
      state: "logout-state"
    });

    expect(new URLSearchParams(requests[1]?.init?.body as string)).toEqual(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: "refresh-token",
        scope: "openid profile",
        client_id: "browser-client"
      })
    );
    expect(new Headers(requests[2]?.init?.headers).get("authorization")).toBe(
      "Bearer access-token"
    );
    expect(new URLSearchParams(requests[3]?.init?.body as string)).toEqual(
      new URLSearchParams({
        token: "access-token",
        token_type_hint: "access_token",
        client_id: "browser-client"
      })
    );
    const logoutUrl = new URL(logout);
    expect(logoutUrl.href.startsWith(discovery.end_session_endpoint)).toBe(true);
    expect(logoutUrl.searchParams.get("post_logout_redirect_uri")).toBe(
      "https://app.example.test/signed-out"
    );
    expect(logoutUrl.searchParams.get("state")).toBe("logout-state");
  });

  it("rejects a mismatched discovery issuer and sanitizes token endpoint failures", async () => {
    const mismatch = new SsoClient({
      clientId: "client",
      issuer,
      fetch: () => Promise.resolve(json({ ...discovery, issuer: "https://attacker.example.test" }))
    });
    expect(await rejectedSsoError(mismatch.discover())).toMatchObject({ kind: "discovery" });

    const failedToken = new SsoClient({
      clientId: "client",
      issuer,
      fetch: (input) =>
        Promise.resolve(
          new URL(urlString(input)).pathname.endsWith("/.well-known/openid-configuration")
            ? json(discovery)
            : json({ error: "invalid_client", error_description: "secret-token" }, 401)
        )
    });
    expect(
      await rejectedSsoError(
        failedToken.issueClientCredentialsToken({ clientSecret: "secret-token" })
      )
    ).toMatchObject({ kind: "oauth", message: "Token request failed", status: 401 });
  });

  it("retries discovery after a transient failure", async () => {
    let attempts = 0;
    const client = new SsoClient({
      clientId: "client",
      issuer,
      fetch: () => {
        attempts += 1;
        return Promise.resolve(
          attempts === 1 ? json({ error: "unavailable" }, 503) : json(discovery)
        );
      }
    });

    await expect(client.discover()).rejects.toMatchObject({ kind: "discovery", status: 503 });
    await expect(client.discover()).resolves.toMatchObject({ issuer });
    expect(attempts).toBe(2);
  });

  it("verifies ID tokens through the discovered JWKS and rejects invalid claims", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    const makeIdToken = async (
      audience: string,
      nonce: string,
      expiration = "5m"
    ): Promise<string> =>
      new SignJWT({ nonce, email: "ada@example.test" })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject("user-42")
        .setIssuedAt()
        .setExpirationTime(expiration)
        .sign(privateKey);
    const validToken = await makeIdToken("browser-client", "nonce-1");
    const fetch: SsoFetch = (input) => {
      const url = new URL(urlString(input));
      if (url.pathname.endsWith("/.well-known/openid-configuration"))
        return Promise.resolve(json(discovery));
      if (url.pathname.endsWith("/certs"))
        return Promise.resolve(
          json({ keys: [{ ...jwk, kid: "test-key", use: "sig", alg: "RS256" }] })
        );
      return Promise.resolve(json({}));
    };
    const client = new SsoClient({ clientId: "browser-client", issuer, fetch });

    await expect(client.verifyIdToken(validToken, { nonce: "nonce-1" })).resolves.toMatchObject({
      subject: "user-42",
      issuer,
      audience: ["browser-client"],
      email: "ada@example.test"
    });
    expect(
      await rejectedSsoError(client.verifyIdToken(validToken, { nonce: "wrong" }))
    ).toMatchObject({
      kind: "id_token",
      message: "ID token nonce did not match"
    });
    expect(
      await rejectedSsoError(client.verifyIdToken(await makeIdToken("other-client", "nonce-1")))
    ).toMatchObject({ kind: "id_token" });
    const multiAudienceToken = await new SignJWT({ nonce: "nonce-1", azp: "other-client" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer(issuer)
      .setAudience(["browser-client", "other-client"])
      .setSubject("user-42")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    expect(await rejectedSsoError(client.verifyIdToken(multiAudienceToken))).toMatchObject({
      kind: "id_token",
      message: "ID token authorized party did not match the configured client"
    });
  });

  it("maps an aborted request to a timeout error", async () => {
    const client = new SsoClient({
      clientId: "client",
      issuer,
      timeoutMs: 1,
      fetch: (_input, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    });

    expect(await rejectedSsoError(client.discover())).toMatchObject({ kind: "timeout" });
  });
});

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import { AccessTokenVerifier } from "./access-token-verifier.js";
import { SsoClientError, type SsoFetch } from "../index.js";

const issuer = "https://identity.example.test/realms/openbeatz";
const audience = "odoo-mcp";
const discovery = {
  issuer,
  authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
  token_endpoint: `${issuer}/protocol/openid-connect/token`,
  jwks_uri: `${issuer}/protocol/openid-connect/certs`
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const urlString = (input: string | URL): string => (typeof input === "string" ? input : input.href);

const rejectedSsoError = async (operation: Promise<unknown>): Promise<SsoClientError> => {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(SsoClientError);
    return error as SsoClientError;
  }
  throw new Error("Expected SsoClientError");
};

describe("AccessTokenVerifier", () => {
  it("verifies an intended audience and normalizes scopes and Keycloak roles", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    const accessToken = await new SignJWT({
      scope: "odoo-mcp.invoke odoo-api.read",
      azp: "mcp-gateway",
      realm_access: { roles: ["operator"] },
      resource_access: { "odoo-mcp": { roles: ["caller"] } }
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject("service-account-mcp-gateway")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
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
    const verifier = new AccessTokenVerifier({ audience, issuer, fetch });

    await expect(verifier.verify(accessToken)).resolves.toMatchObject({
      subject: "service-account-mcp-gateway",
      issuer,
      audience: [audience],
      authorizedParty: "mcp-gateway",
      scopes: ["odoo-mcp.invoke", "odoo-api.read"],
      realmRoles: ["operator"],
      resourceRoles: { "odoo-mcp": ["caller"] }
    });
  });

  it("rejects a token for another audience and malformed authorization claims without leaking it", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    const makeToken = (claims: Record<string, unknown>, tokenAudience: string) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(issuer)
        .setAudience(tokenAudience)
        .setSubject("service-account")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
    const fetch: SsoFetch = (input) => {
      const url = new URL(urlString(input));
      if (url.pathname.endsWith("/.well-known/openid-configuration"))
        return Promise.resolve(json(discovery));
      return Promise.resolve(
        json({ keys: [{ ...jwk, kid: "test-key", use: "sig", alg: "RS256" }] })
      );
    };
    const verifier = new AccessTokenVerifier({ audience, issuer, fetch });

    expect(await rejectedSsoError(verifier.verify(await makeToken({}, "other-api")))).toMatchObject(
      {
        kind: "access_token",
        message: "Access token verification failed"
      }
    );
    const malformed = await makeToken({ realm_access: { roles: "not-an-array" } }, audience);
    expect(await rejectedSsoError(verifier.verify(malformed))).toMatchObject({
      kind: "access_token",
      message: "Access token claims failed contract validation"
    });
  });

  it("rejects expired and incorrectly signed access tokens", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const { privateKey: untrustedPrivateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    const makeToken = (signingKey: CryptoKey, expiration: string) =>
      new SignJWT({ scope: "odoo-mcp.invoke" })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject("service-account")
        .setIssuedAt()
        .setExpirationTime(expiration)
        .sign(signingKey);
    const fetch: SsoFetch = (input) => {
      const url = new URL(urlString(input));
      if (url.pathname.endsWith("/.well-known/openid-configuration"))
        return Promise.resolve(json(discovery));
      return Promise.resolve(
        json({ keys: [{ ...jwk, kid: "test-key", use: "sig", alg: "RS256" }] })
      );
    };
    const verifier = new AccessTokenVerifier({ audience, issuer, fetch });

    expect(
      await rejectedSsoError(verifier.verify(await makeToken(privateKey, "-1s")))
    ).toMatchObject({ kind: "access_token", message: "Access token verification failed" });
    expect(
      await rejectedSsoError(verifier.verify(await makeToken(untrustedPrivateKey, "5m")))
    ).toMatchObject({ kind: "access_token", message: "Access token verification failed" });
  });
});

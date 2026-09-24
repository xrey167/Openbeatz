import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { HttpProviderOAuthClient } from "./http-provider-oauth-client.js";

const provider = {
  code: "example",
  authorizationUrl: "https://provider.example.test/authorize",
  tokenUrl: "https://provider.example.test/token",
  userinfoUrl: "https://provider.example.test/userinfo",
  issuer: "https://provider.example.test",
  jwksUrl: "https://provider.example.test/jwks",
  clientId: "openbeatz-control-plane",
  redirectUri: "https://ai.openbeatz.example.test/v1/oauth/callback/example",
  scopes: ["openid", "agent.respond"],
  capabilities: ["campaign_assistance"],
  priority: 10,
  health: "healthy" as const
};

const signedToken = async (nonce: string) => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "provider-key";
  const token = await new SignJWT({ nonce })
    .setProtectedHeader({ alg: "RS256", kid: "provider-key" })
    .setIssuer(provider.issuer)
    .setAudience(provider.clientId)
    .setSubject("provider-user-7")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  return { token, jwk };
};

describe("HttpProviderOAuthClient", () => {
  it("requires a signed ID token with the transaction nonce and matching UserInfo identity", async () => {
    const { token, jwk } = await signedToken("expected-nonce");
    const requests: Request[] = [];
    const client = new HttpProviderOAuthClient({
      getClientSecret: () => Promise.resolve("provider-secret"),
      fetch: (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        if (request.url === provider.jwksUrl)
          return Promise.resolve(new Response(JSON.stringify({ keys: [jwk] })));
        if (request.url === provider.tokenUrl)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                access_token: "access",
                refresh_token: "refresh",
                expires_in: 3600,
                scope: "openid agent.respond",
                id_token: token
              })
            )
          );
        if (request.url === provider.userinfoUrl)
          return Promise.resolve(new Response(JSON.stringify({ sub: "provider-user-7" })));
        return Promise.resolve(new Response("not found", { status: 404 }));
      }
    });
    await expect(
      client.exchangeAuthorizationCode({
        provider,
        code: "code",
        pkceVerifier: "verifier",
        nonce: "expected-nonce"
      })
    ).resolves.toMatchObject({
      providerSubject: "provider-user-7",
      tokens: { accessToken: "access", refreshToken: "refresh" }
    });
    expect(await requests[0]?.text()).toContain("code_verifier=verifier");
    await expect(
      client.exchangeAuthorizationCode({
        provider,
        code: "code",
        pkceVerifier: "verifier",
        nonce: "wrong-nonce"
      })
    ).rejects.toThrow("nonce");
  });
});

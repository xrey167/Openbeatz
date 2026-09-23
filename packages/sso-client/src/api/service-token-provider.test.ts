import { describe, expect, it, vi } from "vitest";

import { ServiceTokenProvider } from "./service-token-provider.js";

describe("ServiceTokenProvider", () => {
  it("reuses a valid client-credentials token, then refreshes before expiry", async () => {
    let now = 1_000_000;
    const issueClientCredentialsToken = vi
      .fn()
      .mockResolvedValueOnce({
        accessToken: "first-access-token",
        tokenType: "Bearer" as const,
        expiresIn: 300
      })
      .mockResolvedValueOnce({
        accessToken: "second-access-token",
        tokenType: "Bearer" as const,
        expiresIn: 300
      });
    const provider = new ServiceTokenProvider({
      client: { issueClientCredentialsToken },
      getClientSecret: () => "service-secret",
      scopes: ["odoo-api.read"],
      now: () => now,
      refreshSkewMs: 1_000,
      refreshJitterMs: 0
    });

    await expect(provider.getAuthorizationHeader()).resolves.toBe("Bearer first-access-token");
    await expect(provider.getAccessToken()).resolves.toBe("first-access-token");
    expect(issueClientCredentialsToken).toHaveBeenCalledTimes(1);
    expect(issueClientCredentialsToken).toHaveBeenCalledWith({
      clientSecret: "service-secret",
      scopes: ["odoo-api.read"]
    });

    now += 299_000;
    await expect(provider.getAccessToken()).resolves.toBe("second-access-token");
    expect(issueClientCredentialsToken).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent acquisition and can explicitly invalidate its cache", async () => {
    let resolveToken:
      | ((token: { accessToken: string; tokenType: "Bearer"; expiresIn: number }) => void)
      | undefined;
    const issueClientCredentialsToken = vi.fn(
      () =>
        new Promise<{
          accessToken: string;
          tokenType: "Bearer";
          expiresIn: number;
        }>((resolve) => {
          resolveToken = resolve;
        })
    );
    const provider = new ServiceTokenProvider({
      client: { issueClientCredentialsToken },
      getClientSecret: () => Promise.resolve("service-secret"),
      refreshJitterMs: 0
    });

    const first = provider.getAccessToken();
    const second = provider.getAccessToken();
    await Promise.resolve();
    expect(issueClientCredentialsToken).toHaveBeenCalledTimes(1);

    resolveToken?.({ accessToken: "cached-access-token", tokenType: "Bearer", expiresIn: 300 });
    await expect(Promise.all([first, second])).resolves.toEqual([
      "cached-access-token",
      "cached-access-token"
    ]);

    provider.invalidate();
    const afterInvalidation = provider.getAccessToken();
    await Promise.resolve();
    expect(issueClientCredentialsToken).toHaveBeenCalledTimes(2);
    resolveToken?.({
      accessToken: "replacement-access-token",
      tokenType: "Bearer",
      expiresIn: 300
    });
    await expect(afterInvalidation).resolves.toBe("replacement-access-token");
  });
});

import { describe, expect, it, vi } from "vitest";

import { createAuthenticatedFetch } from "./authenticated-fetch.js";
import { SsoClientError, type SsoFetch } from "../index.js";

describe("createAuthenticatedFetch", () => {
  it("attaches a cached authorization header only to an approved origin and invalidates on 401", async () => {
    const invalidate = vi.fn();
    const fetch = vi.fn<SsoFetch>(() => Promise.resolve(new Response(null, { status: 401 })));
    const authenticatedFetch = createAuthenticatedFetch({
      tokenProvider: {
        getAuthorizationHeader: () => Promise.resolve("Bearer service-token"),
        invalidate
      },
      allowedOrigins: ["https://odoo-mcp.example.test"],
      fetch
    });

    await authenticatedFetch("https://odoo-mcp.example.test/mcp", { method: "POST" });
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(
      "Bearer service-token"
    );
    expect(fetch.mock.calls[0]?.[1]?.redirect).toBe("error");
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it("rejects unapproved origins without asking for a token", async () => {
    const getAuthorizationHeader = vi.fn(() => Promise.resolve("Bearer service-token"));
    const authenticatedFetch = createAuthenticatedFetch({
      tokenProvider: { getAuthorizationHeader },
      allowedOrigins: ["https://odoo-mcp.example.test"],
      fetch: () => Promise.resolve(new Response())
    });

    await expect(authenticatedFetch("https://attacker.example.test/mcp")).rejects.toBeInstanceOf(
      SsoClientError
    );
    expect(getAuthorizationHeader).not.toHaveBeenCalled();
  });
});

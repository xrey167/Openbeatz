import { describe, expect, it } from "vitest";

import {
  authenticateBearer,
  bearerAuthenticationChallenge,
  BearerAuthenticationError,
  extractBearerToken,
  requireScopes
} from "./bearer-authentication.js";
import type { VerifiedAccessToken } from "../models/index.js";

const identity: VerifiedAccessToken = {
  subject: "service-account",
  issuer: "https://identity.example.test/realms/openbeatz",
  audience: ["odoo-mcp"],
  expiresAt: 2_000_000_000,
  issuedAt: 1_999_999_000,
  scopes: ["odoo-mcp.invoke"],
  realmRoles: [],
  resourceRoles: {},
  claims: {}
};

const thrownBearerError = (operation: () => unknown): BearerAuthenticationError => {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(BearerAuthenticationError);
    return error as BearerAuthenticationError;
  }
  throw new Error("Expected BearerAuthenticationError");
};

describe("bearer authentication", () => {
  it("accepts only a bearer authorization header and verifies it", async () => {
    expect(extractBearerToken("Bearer token.value")).toBe("token.value");
    await expect(
      authenticateBearer("Bearer token.value", () => Promise.resolve(identity))
    ).resolves.toBe(identity);
    expect(thrownBearerError(() => extractBearerToken(undefined))).toMatchObject({
      kind: "missing_token"
    });
    expect(thrownBearerError(() => extractBearerToken("Basic credentials"))).toMatchObject({
      kind: "invalid_token"
    });
  });

  it("sanitizes verifier failures and differentiates insufficient scope", async () => {
    await expect(
      authenticateBearer("Bearer confidential-token", () =>
        Promise.reject(new Error("confidential-token"))
      )
    ).rejects.toMatchObject({ kind: "invalid_token", message: "Bearer token is invalid" });
    expect(thrownBearerError(() => requireScopes(identity, ["odoo-mcp.admin"]))).toMatchObject({
      kind: "insufficient_scope",
      requiredScopes: ["odoo-mcp.admin"]
    });
    const error = new BearerAuthenticationError(
      "Bearer token lacks a required scope",
      "insufficient_scope",
      ["odoo-mcp.admin"]
    );
    expect(bearerAuthenticationChallenge(error, "odoo-mcp")).toBe(
      'Bearer realm="odoo-mcp" error="insufficient_scope" scope="odoo-mcp.admin"'
    );
  });
});

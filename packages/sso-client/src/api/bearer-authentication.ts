import { SsoClientError, type VerifiedAccessToken } from "../models/index.js";

export type BearerTokenVerifier = (accessToken: string) => Promise<VerifiedAccessToken>;

export type BearerAuthenticationErrorKind =
  "missing_token" | "invalid_token" | "insufficient_scope";

/** A sanitized authentication/authorization error suitable for HTTP boundary mapping. */
export class BearerAuthenticationError extends Error {
  public constructor(
    message: string,
    public readonly kind: BearerAuthenticationErrorKind,
    public readonly requiredScopes: readonly string[] = []
  ) {
    super(message);
    this.name = "BearerAuthenticationError";
  }
}

export const isBearerAuthenticationError = (input: unknown): input is BearerAuthenticationError =>
  input instanceof BearerAuthenticationError;

const normalizedScopes = (requiredScopes: readonly string[]): readonly string[] => {
  const unique = new Set<string>();
  for (const scope of requiredScopes) {
    if (scope.trim().length === 0 || /\s/.test(scope))
      throw new SsoClientError(
        "Required scopes must be non-empty space-free values",
        "configuration"
      );
    unique.add(scope);
  }
  return [...unique];
};

/** Extracts a bearer token from one HTTP Authorization header; query-string tokens are unsupported. */
export const extractBearerToken = (authorization: string | undefined): string => {
  if (authorization === undefined || authorization.trim().length === 0)
    throw new BearerAuthenticationError("Bearer token is required", "missing_token");
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (match?.[1] === undefined)
    throw new BearerAuthenticationError(
      "Bearer authorization header is malformed",
      "invalid_token"
    );
  return match[1];
};

/** Verifies a bearer header and maps all verifier failures to a sanitized invalid-token error. */
export const authenticateBearer = async (
  authorization: string | undefined,
  verify: BearerTokenVerifier
): Promise<VerifiedAccessToken> => {
  const accessToken = extractBearerToken(authorization);
  try {
    return await verify(accessToken);
  } catch {
    throw new BearerAuthenticationError("Bearer token is invalid", "invalid_token");
  }
};

/** Requires every supplied scope. An empty requirement leaves the verified identity unchanged. */
export const requireScopes = (
  identity: VerifiedAccessToken,
  requiredScopes: readonly string[]
): VerifiedAccessToken => {
  const required = normalizedScopes(requiredScopes);
  const granted = new Set(identity.scopes);
  if (required.some((scope) => !granted.has(scope)))
    throw new BearerAuthenticationError(
      "Bearer token lacks a required scope",
      "insufficient_scope",
      required
    );
  return identity;
};

/** Builds the standards-compatible challenge header for a sanitized bearer authentication failure. */
export const bearerAuthenticationChallenge = (
  error: BearerAuthenticationError,
  realm?: string
): string => {
  const attributes = ["Bearer"];
  if (realm !== undefined) attributes.push(`realm="${realm.replaceAll('"', "")}"`);
  if (error.kind !== "missing_token") attributes.push(`error="${error.kind}"`);
  if (error.kind === "insufficient_scope" && error.requiredScopes.length > 0)
    attributes.push(`scope="${error.requiredScopes.join(" ")}"`);
  return attributes.join(" ");
};

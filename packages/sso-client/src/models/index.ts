import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);
const urlString = z.string().url();

/** The OpenBeatz Keycloak realm used unless a caller supplies another issuer. */
export const OPENBEATZ_OIDC_ISSUER = "https://identity.openbeatz.de/realms/openbeatz";

/** The validated OIDC discovery fields used by this client. */
export const oidcDiscoverySchema = z
  .object({
    issuer: urlString,
    authorization_endpoint: urlString,
    token_endpoint: urlString,
    jwks_uri: urlString,
    userinfo_endpoint: urlString.optional(),
    revocation_endpoint: urlString.optional(),
    end_session_endpoint: urlString.optional(),
    grant_types_supported: z.array(nonEmptyString).optional(),
    code_challenge_methods_supported: z.array(nonEmptyString).optional()
  })
  .passthrough();
export type OidcDiscovery = z.infer<typeof oidcDiscoverySchema>;
export const parseOidcDiscovery = (input: unknown): OidcDiscovery =>
  parseWithSchema(oidcDiscoverySchema, input, "OIDC discovery");
export const isOidcDiscovery = isWithSchema<OidcDiscovery>(oidcDiscoverySchema);

/** A normalized response from an OAuth token endpoint. */
export const ssoTokenSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number().int().positive(),
  refreshToken: z.string().min(1).optional(),
  idToken: z.string().min(1).optional(),
  scope: z.string().min(1).optional()
});
export type SsoToken = z.infer<typeof ssoTokenSchema>;
export const parseSsoToken = (input: unknown): SsoToken =>
  parseWithSchema(ssoTokenSchema, input, "SSO token");
export const isSsoToken = isWithSchema<SsoToken>(ssoTokenSchema);

/** Minimal normalized identity claims shared by ID tokens and userinfo. */
export const oidcIdentitySchema = z.object({
  subject: nonEmptyString,
  issuer: urlString.optional(),
  audience: z.array(nonEmptyString).min(1).optional(),
  expiresAt: z.number().int().nonnegative().optional(),
  issuedAt: z.number().int().nonnegative().optional(),
  authenticatedAt: z.number().int().nonnegative().optional(),
  name: nonEmptyString.optional(),
  givenName: nonEmptyString.optional(),
  familyName: nonEmptyString.optional(),
  preferredUsername: nonEmptyString.optional(),
  email: nonEmptyString.optional(),
  emailVerified: z.boolean().optional(),
  claims: z.record(z.string(), z.unknown())
});
export type OidcIdentity = z.infer<typeof oidcIdentitySchema>;
export const parseOidcIdentity = (input: unknown): OidcIdentity =>
  parseWithSchema(oidcIdentitySchema, input, "OIDC identity");
export const isOidcIdentity = isWithSchema<OidcIdentity>(oidcIdentitySchema);

const keycloakRoleClaimSchema = z.object({ roles: z.array(nonEmptyString) }).passthrough();
const keycloakResourceAccessSchema = z.record(nonEmptyString, keycloakRoleClaimSchema);

/** A verified, normalized access-token view for a receiving API or service. */
export const verifiedAccessTokenSchema = z.object({
  subject: nonEmptyString,
  issuer: urlString,
  audience: z.array(nonEmptyString).min(1),
  expiresAt: z.number().int().nonnegative(),
  issuedAt: z.number().int().nonnegative(),
  notBefore: z.number().int().nonnegative().optional(),
  authorizedParty: nonEmptyString.optional(),
  clientId: nonEmptyString.optional(),
  scopes: z.array(nonEmptyString),
  realmRoles: z.array(nonEmptyString),
  resourceRoles: z.record(nonEmptyString, z.array(nonEmptyString)),
  claims: z.record(z.string(), z.unknown())
});
export type VerifiedAccessToken = z.infer<typeof verifiedAccessTokenSchema>;
export const parseVerifiedAccessToken = (input: unknown): VerifiedAccessToken =>
  parseWithSchema(verifiedAccessTokenSchema, input, "Verified access token");
export const isVerifiedAccessToken = isWithSchema<VerifiedAccessToken>(verifiedAccessTokenSchema);

export const parseKeycloakRoleClaim = (input: unknown): readonly string[] =>
  parseWithSchema(keycloakRoleClaimSchema, input, "Keycloak role claim").roles;
export const isKeycloakRoleClaim = isWithSchema(keycloakRoleClaimSchema);
export const parseKeycloakResourceAccess = (input: unknown): Record<string, readonly string[]> =>
  Object.fromEntries(
    Object.entries(
      parseWithSchema(keycloakResourceAccessSchema, input, "Keycloak resource access")
    ).map(([resource, value]) => [resource, value.roles])
  );
export const isKeycloakResourceAccess = isWithSchema(keycloakResourceAccessSchema);

export const ssoClientErrorKindSchema = z.enum([
  "configuration",
  "discovery",
  "network",
  "oauth",
  "protocol",
  "timeout",
  "validation",
  "id_token",
  "access_token"
]);
export type SsoClientErrorKind = z.infer<typeof ssoClientErrorKindSchema>;
export const parseSsoClientErrorKind = (input: unknown): SsoClientErrorKind =>
  parseWithSchema(ssoClientErrorKindSchema, input, "SSO client error kind");
export const isSsoClientErrorKind = isWithSchema<SsoClientErrorKind>(ssoClientErrorKindSchema);

/** A sanitized error raised by the SSO boundary. Its message never contains credentials or tokens. */
export class SsoClientError extends Error {
  public constructor(
    message: string,
    public readonly kind: SsoClientErrorKind,
    public readonly status?: number
  ) {
    super(message);
    this.name = "SsoClientError";
  }
}
export const isSsoClientError = (input: unknown): input is SsoClientError =>
  input instanceof SsoClientError;

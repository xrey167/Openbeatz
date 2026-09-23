/** Stable public API for the SSO client. */
export {
  AccessTokenVerifier,
  authenticateBearer,
  bearerAuthenticationChallenge,
  BearerAuthenticationError,
  createAuthenticatedFetch,
  extractBearerToken,
  isBearerAuthenticationError,
  requireScopes,
  SsoClient,
  ServiceTokenProvider
} from "./api/index.js";
export type {
  AccessTokenVerifierOptions,
  AuthenticatedFetchOptions,
  AuthorizationHeaderProvider,
  BearerAuthenticationErrorKind,
  BearerTokenVerifier,
  ServiceTokenClient,
  ServiceTokenProviderOptions
} from "./api/index.js";
export {
  OPENBEATZ_OIDC_ISSUER,
  oidcDiscoverySchema,
  oidcIdentitySchema,
  verifiedAccessTokenSchema,
  ssoTokenSchema,
  ssoClientErrorKindSchema,
  SsoClientError,
  isOidcDiscovery,
  isOidcIdentity,
  isKeycloakResourceAccess,
  isKeycloakRoleClaim,
  isSsoClientError,
  isSsoClientErrorKind,
  isSsoToken,
  isVerifiedAccessToken,
  parseKeycloakResourceAccess,
  parseKeycloakRoleClaim,
  parseOidcDiscovery,
  parseOidcIdentity,
  parseSsoClientErrorKind,
  parseSsoToken,
  parseVerifiedAccessToken,
  type OidcDiscovery,
  type OidcIdentity,
  type SsoClientErrorKind,
  type SsoToken,
  type VerifiedAccessToken
} from "./models/index.js";
export type { SsoFetch } from "./transport/index.js";

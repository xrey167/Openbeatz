/** OAuth endpoint classes. They expose no target-system mapping. */
export {
  SsoClient,
  type AuthorizationCallback,
  type BeginAuthorizationOptions,
  type BeginAuthorizationResult,
  type CreateLogoutUrlOptions,
  type ExchangeAuthorizationCodeOptions,
  type IssueClientCredentialsTokenOptions,
  type RefreshTokenOptions,
  type RevokeTokenOptions,
  type SsoClientOptions,
  type ValidateAuthorizationCallbackOptions,
  type VerifyIdTokenOptions
} from "./sso-client.js";

export {
  ServiceTokenProvider,
  type ServiceTokenClient,
  type ServiceTokenProviderOptions
} from "./service-token-provider.js";

export { AccessTokenVerifier, type AccessTokenVerifierOptions } from "./access-token-verifier.js";

export {
  authenticateBearer,
  bearerAuthenticationChallenge,
  BearerAuthenticationError,
  extractBearerToken,
  isBearerAuthenticationError,
  requireScopes,
  type BearerAuthenticationErrorKind,
  type BearerTokenVerifier
} from "./bearer-authentication.js";

export {
  createAuthenticatedFetch,
  type AuthenticatedFetchOptions,
  type AuthorizationHeaderProvider
} from "./authenticated-fetch.js";

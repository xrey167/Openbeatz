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

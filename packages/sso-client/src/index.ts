/** Stable public API for the SSO client. */
export { SsoClient } from "./api/index.js";
export {
  OPENBEATZ_OIDC_ISSUER,
  oidcDiscoverySchema,
  oidcIdentitySchema,
  ssoTokenSchema,
  ssoClientErrorKindSchema,
  SsoClientError,
  isOidcDiscovery,
  isOidcIdentity,
  isSsoClientError,
  isSsoClientErrorKind,
  isSsoToken,
  parseOidcDiscovery,
  parseOidcIdentity,
  parseSsoClientErrorKind,
  parseSsoToken,
  type OidcDiscovery,
  type OidcIdentity,
  type SsoClientErrorKind,
  type SsoToken
} from "./models/index.js";
export type { SsoFetch } from "./transport/index.js";

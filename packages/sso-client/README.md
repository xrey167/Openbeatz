# SSO client

Standards-based OpenID Connect client for the OpenBeatz realm and compatible issuers. It supports
Authorization Code with PKCE for user sign-in and Client Credentials for service-to-service calls.
The package discovers endpoints from the issuer; it does not store tokens, manage sessions, or make
authorization decisions for the consuming application.

The default issuer is `https://identity.openbeatz.de/realms/openbeatz`. Supply `issuer` to use a
test or future environment.

## Browser or desktop sign-in

Create the client with the public client registration ID. Begin an authorization transaction, store
the returned `state`, `codeVerifier`, and `nonce` in the caller-owned session, then redirect the
user to `authorizationUrl`.

```ts
import { SsoClient } from "@openbeatz/sso-client";

const sso = new SsoClient({ clientId: "openbeatz-web" });
const transaction = await sso.beginAuthorization({
  redirectUri: "https://app.openbeatz.de/auth/callback",
  scopes: ["profile", "email"]
});

sessionStorage.setItem("oidc-transaction", JSON.stringify(transaction));
window.location.assign(transaction.authorizationUrl);
```

At the callback route, retrieve and remove that transaction before exchanging the code. Never put a
client secret in a browser or desktop bundle.

```ts
const transaction = JSON.parse(sessionStorage.getItem("oidc-transaction") ?? "{}");
const { code } = sso.validateAuthorizationCallback({
  callbackUrl: window.location.href,
  expectedState: transaction.state
});
const tokens = await sso.exchangeAuthorizationCode({
  code,
  codeVerifier: transaction.codeVerifier,
  redirectUri: "https://app.openbeatz.de/auth/callback"
});
const identity = tokens.idToken
  ? await sso.verifyIdToken(tokens.idToken, { nonce: transaction.nonce })
  : undefined;
```

The default scope is `openid`. Add `profile`, `email`, `roles`, `offline_access`, or an
application-specific scope only when the application needs it. Requesting `offline_access` is what
allows a realm to issue a refresh token.

## Service account

Use a separate confidential client with service accounts enabled. Retrieve its client secret from
the host's secret manager or injected environment; never commit it to source control.

```ts
import { SsoClient } from "@openbeatz/sso-client";

const sso = new SsoClient({ clientId: process.env.OPENBEATZ_SERVICE_CLIENT_ID ?? "" });
const token = await sso.issueClientCredentialsToken({
  clientSecret: process.env.OPENBEATZ_SERVICE_CLIENT_SECRET ?? "",
  scopes: ["shop"]
});
```

Client-credentials requests use `client_secret_basic`. Authorization-code and refresh requests are
public by default, but accept a client secret for confidential web applications.

Service-account calls omit the OAuth `scope` parameter unless the caller supplies `scopes`. This
lets the realm apply the confidential client's configured default scopes; supplied service scopes
are sent exactly as requested and do not receive an implicit `openid` scope. A transient discovery
failure is safe to retry with the same `SsoClient` instance.

## Token lifecycle

Callers own persistence, expiry scheduling, and bearer-token injection. The client exposes
`refreshToken()`, `getUserInfo()`, `revokeToken()`, and `createLogoutUrl()` to support those
lifecycle operations without retaining any token internally.

## Backend service identity

For a long-running backend, use `ServiceTokenProvider` instead of requesting a client-credentials
token per outbound call. It retains only a process-local access token, refreshes it before expiry
with jitter, deduplicates concurrent refreshes, and resolves the client secret only while issuing a
token.

```ts
import { ServiceTokenProvider, SsoClient } from "@openbeatz/sso-client";

const identity = new ServiceTokenProvider({
  client: new SsoClient({ clientId: process.env.OIDC_CLIENT_ID ?? "" }),
  getClientSecret: () => process.env.OIDC_CLIENT_SECRET ?? "",
  scopes: ["odoo-mcp.invoke"]
});

const response = await fetch("https://odoo-mcp.internal/mcp", {
  headers: { authorization: await identity.getAuthorizationHeader() }
});
if (response.status === 401) identity.invalidate();
```

For an API receiving requests, verify access tokens locally using the discovered JWKS. Always
require the API's own audience as well as its required scopes; a token for one OpenBeatz service
must not be accepted by another merely because it has the same issuer.

```ts
import { AccessTokenVerifier, authenticateBearer, requireScopes } from "@openbeatz/sso-client";

const verifier = new AccessTokenVerifier({ audience: "odoo-mcp" });
const identity = requireScopes(
  await authenticateBearer(request.headers.authorization, (token) => verifier.verify(token)),
  ["odoo-mcp.invoke"]
);
```

Verified tokens expose runtime-validated standard claims plus normalized `scopes`, Keycloak realm
roles, and resource roles. `authenticateBearer()` rejects malformed headers and maps verification
failures to sanitized authentication errors; use `bearerAuthenticationChallenge()` when mapping
those errors to an HTTP response.

## Realm registration requirements

- Use distinct public and confidential client registrations when both user sign-in and service
  access are needed.
- Enable Authorization Code and PKCE `S256` for public clients; do not enable implicit or password
  grants for this integration.
- Register exact HTTPS redirect and post-logout redirect URIs. Development registrations can use a
  local callback only where the realm's security policy explicitly permits it.
- Grant the smallest required scopes and test against a non-production registration before release.

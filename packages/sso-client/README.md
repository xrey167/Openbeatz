# SSO client

Typed SSO OAuth boundary with no target-system mapping.

## Structure

```text
src/api/        OAuth endpoint class
src/models/     validated token response and public type
src/transport/  shared HTTP transport contract
src/index.ts    stable public exports
```

## API

```ts
import { SsoClient } from "@openbeatz/sso-client";

const sso = new SsoClient(transport);
const token = await sso.issueClientCredentialsToken(clientId, clientSecret);
```

The caller supplies an `HttpTransport`, which owns authentication transport configuration, timeouts, retries and error handling for its runtime. `issueClientCredentialsToken()` validates its response against `ssoTokenSchema` before returning `SsoToken`.

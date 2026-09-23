---
"@openbeatz/sso-client": minor
---

Replace the placeholder OAuth wrapper with a standards-based OIDC client. It discovers the issuer,
supports Authorization Code with PKCE and Client Credentials, validates token responses, and verifies
ID tokens against the issuer JWKS.

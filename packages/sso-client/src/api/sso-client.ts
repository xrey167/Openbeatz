import type { HttpTransport } from "@openbeatz/integration-core";
import { ssoTokenSchema, type SsoToken } from "../models/index.js";

export class SsoClient {
  public constructor(private readonly transport: HttpTransport) {}

  public issueClientCredentialsToken(clientId: string, clientSecret: string): Promise<SsoToken> {
    return this.transport.request(
      {
        method: "POST",
        path: "/oauth/token",
        body: { clientId, clientSecret, grantType: "client_credentials" }
      },
      ssoTokenSchema
    );
  }
}

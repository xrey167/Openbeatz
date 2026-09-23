import { SsoClient, type SsoClientOptions } from "./sso-client.js";
import type { VerifiedAccessToken } from "../models/index.js";

export interface AccessTokenVerifierOptions {
  /** The audience assigned to the protected service in the issuer. */
  readonly audience: string;
  readonly issuer?: SsoClientOptions["issuer"];
  readonly fetch?: SsoClientOptions["fetch"];
  readonly timeoutMs?: SsoClientOptions["timeoutMs"];
  readonly clockToleranceSeconds?: SsoClientOptions["clockToleranceSeconds"];
}

/** Verifies JWT bearer access tokens for one protected service audience. */
export class AccessTokenVerifier {
  private readonly client: SsoClient;

  public constructor(options: AccessTokenVerifierOptions) {
    this.client = new SsoClient({
      clientId: options.audience,
      ...(options.issuer === undefined ? {} : { issuer: options.issuer }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      ...(options.clockToleranceSeconds === undefined
        ? {}
        : { clockToleranceSeconds: options.clockToleranceSeconds })
    });
  }

  public verify(accessToken: string): Promise<VerifiedAccessToken> {
    return this.client.verifyAccessToken(accessToken);
  }
}

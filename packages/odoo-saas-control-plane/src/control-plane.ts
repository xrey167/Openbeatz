import { createHash, randomBytes } from "node:crypto";
import { ValidationError, type AuditEvent } from "@openbeatz/integration-core";
import type { OdooJsonValue } from "@openbeatz/odoo-client";
import {
  type CampaignAgentResponse,
  type ControlPlaneDependencies,
  type ControlPlaneProvider,
  type OdooSaasPolicy,
  type OAuthTransaction,
  type ProviderConnection,
  type ProviderTokens,
  type WebhookSignal,
  campaignAgentResponseSchema,
  controlPlaneProviderSchema,
  createCorrelationId,
  isSafeCampaignContextValue,
  oauthTransactionSchema,
  parseOdooSaasPolicy,
  providerTokensSchema,
  webhookSignalSchema
} from "./contracts.js";

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
const nowIso = (now: () => Date) => now().toISOString();
const asRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ValidationError(`${label} must be an object`);
  return value as Record<string, unknown>;
};
const asPositiveId = (value: unknown, label: string): number => {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (
    Array.isArray(value) &&
    typeof value[0] === "number" &&
    Number.isInteger(value[0]) &&
    value[0] > 0
  )
    return value[0];
  throw new ValidationError(`${label} must contain a positive Odoo record ID`);
};
const asNonEmpty = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ValidationError(`${label} must be a non-empty string`);
  return value.trim();
};
const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

interface OdooRequest {
  readonly capability: string;
  readonly campaignId: number;
  readonly odooUserId: number;
  readonly status: string;
}

/**
 * Fixed-purpose Odoo Online data boundary. It never accepts a caller-selected model, field, or
 * method and therefore cannot become a generic ORM/MCP escape hatch.
 */
export class OdooSaasCampaignGateway {
  private readonly policy: OdooSaasPolicy;

  public constructor(
    private readonly odoo: Pick<ControlPlaneDependencies["odoo"], "execute">,
    policy: OdooSaasPolicy
  ) {
    this.policy = parseOdooSaasPolicy(policy);
  }

  public async loadRequest(requestId: number): Promise<OdooRequest> {
    const fields = [
      this.policy.requestCapabilityField,
      this.policy.requestCampaignField,
      this.policy.requestStatusField,
      "create_uid"
    ];
    const values = await this.odoo.execute<unknown[]>({
      model: this.policy.requestModel,
      method: "read",
      kwargs: { ids: [requestId], fields }
    });
    if (!Array.isArray(values) || values.length !== 1)
      throw new ValidationError("Odoo AI request was not found");
    const request = asRecord(values[0], "Odoo AI request");
    return {
      capability: asNonEmpty(
        request[this.policy.requestCapabilityField],
        "Odoo AI request capability"
      ),
      campaignId: asPositiveId(
        request[this.policy.requestCampaignField],
        "Odoo AI request campaign"
      ),
      odooUserId: asPositiveId(request.create_uid, "Odoo AI request creator"),
      status: asNonEmpty(request[this.policy.requestStatusField], "Odoo AI request status")
    };
  }

  public async loadCampaignContext(campaignId: number): Promise<Readonly<Record<string, unknown>>> {
    const values = await this.odoo.execute<unknown[]>({
      model: this.policy.campaignModel,
      method: "read",
      kwargs: { ids: [campaignId], fields: [...this.policy.campaignFields] }
    });
    if (!Array.isArray(values) || values.length !== 1)
      throw new ValidationError("Odoo campaign was not found");
    const raw = asRecord(values[0], "Odoo campaign");
    const context: Record<string, string | number | boolean | null> = {};
    for (const field of this.policy.campaignFields) {
      const value = raw[field];
      if (value === undefined) continue;
      if (!isSafeCampaignContextValue(value))
        throw new ValidationError(`Odoo campaign field ${field} is not an aggregate scalar`);
      context[field] = value;
    }
    if (jsonBytes(context) > this.policy.maximumContextBytes)
      throw new ValidationError(
        "Odoo campaign context exceeds the configured aggregate-data limit"
      );
    return context;
  }

  public async writeProposal(input: {
    readonly requestId: number;
    readonly providerCode: string;
    readonly correlationId: string;
    readonly response: CampaignAgentResponse;
  }): Promise<void> {
    const evidence = input.response.evidence.map((item) => ({
      title: item.title,
      ...(item.url === undefined ? {} : { url: item.url })
    }));
    const values: Record<string, OdooJsonValue> = {
      [this.policy.requestStatusField]: "proposed",
      [this.policy.requestApprovalField]: "pending",
      [this.policy.requestProposalField]: input.response.text,
      [this.policy.requestEvidenceField]: JSON.stringify(evidence),
      [this.policy.requestSuggestedActionsField]: JSON.stringify(input.response.suggestedActions),
      [this.policy.requestProviderField]: input.providerCode,
      [this.policy.requestCorrelationField]: input.correlationId
    };
    await this.odoo.execute({
      model: this.policy.requestModel,
      method: "write",
      kwargs: { ids: [input.requestId], values }
    });
  }
}

/** Per-user OAuth connection lifecycle; access and refresh tokens cross only the secret-store seam. */
export class OAuthConnectionService {
  private readonly providers: readonly ControlPlaneProvider[];
  private readonly now: () => Date;
  private readonly createRandom: () => string;

  public constructor(private readonly dependencies: ControlPlaneDependencies) {
    this.providers = dependencies.providers.map((provider) =>
      controlPlaneProviderSchema.parse(provider)
    );
    this.now = dependencies.now ?? (() => new Date());
    this.createRandom = dependencies.createRandom ?? (() => base64url(randomBytes(32)));
  }

  public async begin(
    oidcSubject: string,
    providerCode: string
  ): Promise<{ readonly authorizationUrl: string }> {
    const provider = this.provider(providerCode);
    if (provider.health !== "healthy")
      throw new ValidationError("Selected AI provider is not available");
    if ((await this.dependencies.identities.findByOidcSubject(oidcSubject)) === undefined)
      throw new ValidationError("OIDC subject has no approved Odoo identity mapping");
    const state = this.createRandom();
    const nonce = this.createRandom();
    const verifier = this.createRandom();
    const challenge = base64url(createHash("sha256").update(verifier).digest());
    const transaction: OAuthTransaction = oauthTransactionSchema.parse({
      state,
      nonce,
      pkceVerifier: verifier,
      oidcSubject: asNonEmpty(oidcSubject, "OIDC subject"),
      providerCode: provider.code,
      expiresAt: this.now().getTime() + 10 * 60_000
    });
    await this.dependencies.transactions.put(transaction);
    const url = new URL(provider.authorizationUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", provider.clientId);
    url.searchParams.set("redirect_uri", provider.redirectUri);
    url.searchParams.set("scope", provider.scopes.join(" "));
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    return { authorizationUrl: url.toString() };
  }

  public async complete(input: {
    readonly state: string;
    readonly code: string;
    readonly expectedProviderCode?: string;
  }): Promise<ProviderConnection> {
    const transaction = await this.dependencies.transactions.consume(
      input.state,
      input.expectedProviderCode
    );
    if (transaction === undefined)
      throw new ValidationError("OAuth state is invalid, expired, or already used");
    const provider = this.provider(transaction.providerCode);
    const result = await this.dependencies.oauth.exchangeAuthorizationCode({
      provider,
      code: asNonEmpty(input.code, "OAuth authorization code"),
      pkceVerifier: transaction.pkceVerifier,
      nonce: transaction.nonce
    });
    const timestamp = nowIso(this.now);
    const connection: ProviderConnection = {
      oidcSubject: transaction.oidcSubject,
      providerCode: provider.code,
      providerSubject: asNonEmpty(result.providerSubject, "Provider subject"),
      scopes: [...result.scopes],
      connectedAt: timestamp,
      updatedAt: timestamp
    };
    await this.dependencies.tokenSecrets.put(
      connection.oidcSubject,
      provider.code,
      providerTokensSchema.parse(result.tokens)
    );
    await this.dependencies.connections.put(connection);
    await this.audit("oauth.connection", "succeeded", connection.oidcSubject, "oauth_connection", {
      provider: provider.code
    });
    return connection;
  }

  public async disconnect(oidcSubject: string, providerCode: string): Promise<void> {
    const provider = this.provider(providerCode);
    const tokens = await this.dependencies.tokenSecrets.get(oidcSubject, provider.code);
    if (tokens !== undefined && provider.revocationUrl !== undefined) {
      try {
        await this.dependencies.oauth.revoke({
          provider,
          token: tokens.refreshToken ?? tokens.accessToken
        });
      } catch {
        await this.audit("oauth.disconnect", "failed", oidcSubject, "oauth_connection", {
          provider: provider.code
        });
        throw new ValidationError(
          "Provider token revocation failed; the connection remains active"
        );
      }
    }
    await this.dependencies.tokenSecrets.remove(oidcSubject, provider.code);
    await this.dependencies.connections.remove(oidcSubject, provider.code);
    await this.audit("oauth.disconnect", "succeeded", oidcSubject, "oauth_connection", {
      provider: provider.code
    });
  }

  public async accessToken(
    oidcSubject: string,
    provider: ControlPlaneProvider
  ): Promise<ProviderTokens> {
    const current = await this.dependencies.tokenSecrets.get(oidcSubject, provider.code);
    if (current === undefined)
      throw new ValidationError("No OAuth connection exists for the selected provider");
    if (current.expiresAt > this.now().getTime() + 60_000) return current;
    if (current.refreshToken === undefined)
      throw new ValidationError("OAuth connection has expired and must be reconnected");
    const refreshed = providerTokensSchema.parse(
      await this.dependencies.oauth.refresh({ provider, refreshToken: current.refreshToken })
    );
    await this.dependencies.tokenSecrets.put(oidcSubject, provider.code, refreshed);
    return refreshed;
  }

  private provider(code: string): ControlPlaneProvider {
    const provider = this.providers.find((item) => item.code === code);
    if (provider === undefined) throw new ValidationError("Unknown AI provider");
    return provider;
  }

  private audit(
    action: string,
    outcome: AuditEvent["outcome"],
    subjectId: string,
    subjectType: string,
    metadata: Readonly<Record<string, unknown>>
  ): Promise<void> {
    return this.dependencies.audit.record({
      occurredAt: nowIso(this.now),
      correlationId: createCorrelationId(),
      action,
      outcome,
      subjectType,
      subjectId,
      metadata
    });
  }
}

/** Routes a permitted request to the best connected OAuth provider, with auditable failover. */
export class CampaignProviderDispatcher {
  private readonly connections: OAuthConnectionService;
  private readonly now: () => Date;

  public constructor(
    private readonly dependencies: ControlPlaneDependencies,
    connections: OAuthConnectionService
  ) {
    this.connections = connections;
    this.now = dependencies.now ?? (() => new Date());
  }

  public async respond(input: {
    readonly oidcSubject: string;
    readonly capability: string;
    readonly correlationId: string;
    readonly context: Readonly<Record<string, unknown>>;
  }): Promise<{ readonly provider: string; readonly response: CampaignAgentResponse }> {
    const candidates = this.dependencies.providers
      .filter(
        (provider) =>
          provider.health === "healthy" && provider.capabilities.includes(input.capability)
      )
      .sort((left, right) => left.priority - right.priority);
    for (const provider of candidates) {
      const connection = await this.dependencies.connections.get(input.oidcSubject, provider.code);
      if (
        connection === undefined ||
        !provider.scopes.every((scope) => connection.scopes.includes(scope))
      )
        continue;
      try {
        const tokens = await this.connections.accessToken(input.oidcSubject, provider);
        const response = campaignAgentResponseSchema.parse(
          await this.dependencies.agent.respond({
            provider,
            accessToken: tokens.accessToken,
            capability: input.capability,
            correlationId: input.correlationId,
            context: input.context
          })
        );
        await this.dependencies.audit.record({
          occurredAt: nowIso(this.now),
          correlationId: input.correlationId,
          action: "campaign.assistance",
          outcome: "succeeded",
          subjectType: "odoo_user",
          subjectId: input.oidcSubject,
          metadata: { provider: provider.code, capability: input.capability }
        });
        return { provider: provider.code, response };
      } catch {
        await this.dependencies.audit.record({
          occurredAt: nowIso(this.now),
          correlationId: input.correlationId,
          action: "campaign.assistance",
          outcome: "failed",
          subjectType: "odoo_user",
          subjectId: input.oidcSubject,
          metadata: { provider: provider.code, capability: input.capability, fallback: true }
        });
      }
    }
    throw new ValidationError("No healthy OAuth provider connection can serve this capability");
  }
}

/** End-to-end handler for an at-least-once Studio signal. It only writes a reviewable proposal. */
export class OdooSaasControlPlane {
  public readonly oauth: OAuthConnectionService;
  private readonly gateway: OdooSaasCampaignGateway;
  private readonly dispatcher: CampaignProviderDispatcher;
  private readonly now: () => Date;

  public constructor(private readonly dependencies: ControlPlaneDependencies) {
    this.gateway = new OdooSaasCampaignGateway(dependencies.odoo, dependencies.policy);
    this.oauth = new OAuthConnectionService(dependencies);
    this.dispatcher = new CampaignProviderDispatcher(dependencies, this.oauth);
    this.now = dependencies.now ?? (() => new Date());
  }

  public async processWebhook(
    input: WebhookSignal
  ): Promise<"processed" | "duplicate" | "in_progress" | "skipped"> {
    const signal = webhookSignalSchema.parse(input);
    const claim = await this.dependencies.signalStore.claim(signal.eventId);
    if (claim !== "claimed") return claim;
    const correlationId = createCorrelationId();
    try {
      const request = await this.gateway.loadRequest(signal.recordId);
      if (request.status !== "queued") {
        await this.audit(correlationId, "request.processing", "skipped", signal.recordId, {
          status: request.status
        });
        await this.dependencies.signalStore.complete(signal.eventId);
        return "skipped";
      }
      const identity = await this.dependencies.identities.findByOdooUserId(request.odooUserId);
      if (identity === undefined)
        throw new ValidationError("Odoo request creator has no approved OIDC identity mapping");
      const context = await this.gateway.loadCampaignContext(request.campaignId);
      const result = await this.dispatcher.respond({
        oidcSubject: identity.oidcSubject,
        capability: request.capability,
        correlationId,
        context
      });
      await this.gateway.writeProposal({
        requestId: signal.recordId,
        providerCode: result.provider,
        correlationId,
        response: result.response
      });
      await this.audit(correlationId, "request.processing", "succeeded", signal.recordId, {
        provider: result.provider,
        capability: request.capability,
        odooUserId: request.odooUserId
      });
      await this.dependencies.signalStore.complete(signal.eventId);
      return "processed";
    } catch (error) {
      await this.dependencies.signalStore.release(signal.eventId);
      await this.audit(correlationId, "request.processing", "failed", signal.recordId, {
        errorKind: error instanceof Error ? error.name : "unknown"
      });
      throw error;
    }
  }

  private audit(
    correlationId: string,
    action: string,
    outcome: AuditEvent["outcome"],
    requestId: number,
    metadata: Readonly<Record<string, unknown>>
  ): Promise<void> {
    return this.dependencies.audit.record({
      occurredAt: nowIso(this.now),
      correlationId,
      action,
      outcome,
      subjectType: "odoo_ai_request",
      subjectId: String(requestId),
      metadata
    });
  }
}

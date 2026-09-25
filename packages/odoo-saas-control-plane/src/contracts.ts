import { randomUUID } from "node:crypto";
import { ValidationError, parseWithSchema, type AuditSink } from "@openbeatz/integration-core";
import type { OdooTransport } from "@openbeatz/odoo-client";
import { z } from "zod";

const nonEmpty = z.string().trim().min(1);
const providerCode = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_-]{1,63}$/);
const positiveId = z.number().int().positive();

export const controlPlaneProviderSchema = z
  .object({
    code: providerCode,
    authorizationUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    tokenUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    userinfoUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    issuer: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    jwksUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    revocationUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:")
      .optional(),
    clientId: nonEmpty,
    redirectUri: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    scopes: z.array(nonEmpty).min(1),
    capabilities: z.array(nonEmpty).min(1),
    priority: z.number().int().min(0).max(10_000),
    health: z.enum(["healthy", "unhealthy", "disabled"])
  })
  .strict();
export type ControlPlaneProvider = z.infer<typeof controlPlaneProviderSchema>;

export const odooUserIdentitySchema = z
  .object({
    oidcSubject: nonEmpty,
    odooUserId: positiveId,
    odooLogin: nonEmpty
  })
  .strict();
export type OdooUserIdentity = z.infer<typeof odooUserIdentitySchema>;

/** Durable mapping between the corporate OIDC subject and its Odoo Online user. */
export interface OdooIdentityDirectory {
  findByOidcSubject(subject: string): Promise<OdooUserIdentity | undefined>;
  findByOdooUserId(userId: number): Promise<OdooUserIdentity | undefined>;
  upsert(identity: OdooUserIdentity): Promise<void>;
}

/** Test-only identity directory. Production must use an atomic durable implementation. */
export class InMemoryOdooIdentityDirectory implements OdooIdentityDirectory {
  private readonly bySubject = new Map<string, OdooUserIdentity>();
  private readonly byOdooUser = new Map<number, OdooUserIdentity>();

  public findByOidcSubject(subject: string): Promise<OdooUserIdentity | undefined> {
    return Promise.resolve(this.bySubject.get(subject.trim()));
  }

  public findByOdooUserId(userId: number): Promise<OdooUserIdentity | undefined> {
    return Promise.resolve(this.byOdooUser.get(userId));
  }

  public upsert(input: OdooUserIdentity): Promise<void> {
    const identity = odooUserIdentitySchema.parse(input);
    const existingSubject = this.bySubject.get(identity.oidcSubject);
    const existingUser = this.byOdooUser.get(identity.odooUserId);
    if (
      (existingSubject !== undefined && existingSubject.odooUserId !== identity.odooUserId) ||
      (existingUser !== undefined && existingUser.oidcSubject !== identity.oidcSubject)
    ) {
      throw new ValidationError("OIDC and Odoo user identities must remain one-to-one");
    }
    this.bySubject.set(identity.oidcSubject, identity);
    this.byOdooUser.set(identity.odooUserId, identity);
    return Promise.resolve();
  }
}

export const providerConnectionSchema = z
  .object({
    oidcSubject: nonEmpty,
    providerCode,
    providerSubject: nonEmpty,
    scopes: z.array(nonEmpty),
    connectedAt: z.string().datetime(),
    updatedAt: z.string().datetime()
  })
  .strict();
export type ProviderConnection = z.infer<typeof providerConnectionSchema>;

/** Non-secret connection metadata. Tokens deliberately do not belong in this store. */
export interface ProviderConnectionStore {
  get(oidcSubject: string, providerCode: string): Promise<ProviderConnection | undefined>;
  put(connection: ProviderConnection): Promise<void>;
  remove(oidcSubject: string, providerCode: string): Promise<void>;
}

export const providerTokensSchema = z
  .object({
    accessToken: nonEmpty,
    refreshToken: nonEmpty.optional(),
    expiresAt: z.number().int().positive(),
    scope: nonEmpty.optional()
  })
  .strict();
export type ProviderTokens = z.infer<typeof providerTokensSchema>;

/**
 * Secret-manager boundary. Production implementations must encrypt at rest and never expose values
 * through logs, Odoo fields, system parameters, or browser storage.
 */
export interface ProviderTokenSecretStore {
  get(oidcSubject: string, providerCode: string): Promise<ProviderTokens | undefined>;
  put(oidcSubject: string, providerCode: string, tokens: ProviderTokens): Promise<void>;
  remove(oidcSubject: string, providerCode: string): Promise<void>;
}

const connectionKey = (subject: string, provider: string) => `${subject}\u0000${provider}`;

/** Test-only process-local store. It is intentionally unsuitable for production deployment. */
export class InMemoryProviderConnectionStore implements ProviderConnectionStore {
  private readonly connections = new Map<string, ProviderConnection>();
  private readonly tokens = new Map<string, ProviderTokens>();

  public get(oidcSubject: string, code: string): Promise<ProviderConnection | undefined> {
    return Promise.resolve(this.connections.get(connectionKey(oidcSubject, code)));
  }

  public put(input: ProviderConnection): Promise<void> {
    const connection = providerConnectionSchema.parse(input);
    this.connections.set(
      connectionKey(connection.oidcSubject, connection.providerCode),
      connection
    );
    return Promise.resolve();
  }

  public remove(oidcSubject: string, code: string): Promise<void> {
    const key = connectionKey(oidcSubject, code);
    this.connections.delete(key);
    this.tokens.delete(key);
    return Promise.resolve();
  }

  public getTokens(oidcSubject: string, code: string): Promise<ProviderTokens | undefined> {
    return Promise.resolve(this.tokens.get(connectionKey(oidcSubject, code)));
  }

  public putTokens(oidcSubject: string, code: string, input: ProviderTokens): Promise<void> {
    this.tokens.set(connectionKey(oidcSubject, code), providerTokensSchema.parse(input));
    return Promise.resolve();
  }

  public removeTokens(oidcSubject: string, code: string): Promise<void> {
    this.tokens.delete(connectionKey(oidcSubject, code));
    return Promise.resolve();
  }
}

// Separate method names keep the public metadata and secret-store contracts unambiguous.
export const connectionMetadataStore = (
  store: InMemoryProviderConnectionStore
): ProviderConnectionStore => ({
  get: store.get.bind(store),
  put: store.put.bind(store),
  remove: store.remove.bind(store)
});
export const connectionSecretStore = (
  store: InMemoryProviderConnectionStore
): ProviderTokenSecretStore => ({
  get: store.getTokens.bind(store),
  put: store.putTokens.bind(store),
  remove: store.removeTokens.bind(store)
});

export const oauthTransactionSchema = z
  .object({
    state: nonEmpty,
    nonce: nonEmpty,
    pkceVerifier: nonEmpty,
    oidcSubject: nonEmpty,
    providerCode,
    expiresAt: z.number().int().positive()
  })
  .strict();
export type OAuthTransaction = z.infer<typeof oauthTransactionSchema>;

/** Short-lived, single-use server-side OAuth state. */
export interface OAuthTransactionStore {
  put(transaction: OAuthTransaction): Promise<void>;
  /**
   * Atomically consumes a transaction only when it belongs to the callback route's provider.
   * A route mismatch must not invalidate the genuine callback transaction.
   */
  consume(state: string, expectedProviderCode?: string): Promise<OAuthTransaction | undefined>;
}

export class InMemoryOAuthTransactionStore implements OAuthTransactionStore {
  private readonly transactions = new Map<string, OAuthTransaction>();

  public put(input: OAuthTransaction): Promise<void> {
    const transaction = oauthTransactionSchema.parse(input);
    this.transactions.set(transaction.state, transaction);
    return Promise.resolve();
  }

  public consume(
    state: string,
    expectedProviderCode?: string
  ): Promise<OAuthTransaction | undefined> {
    const transaction = this.transactions.get(state);
    if (transaction === undefined) return Promise.resolve(undefined);
    if (transaction.expiresAt <= Date.now()) {
      this.transactions.delete(state);
      return Promise.resolve(undefined);
    }
    if (expectedProviderCode !== undefined && transaction.providerCode !== expectedProviderCode)
      return Promise.resolve(undefined);
    this.transactions.delete(state);
    return Promise.resolve(transaction);
  }
}

export const webhookSignalSchema = z
  .object({
    eventId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{1,128}$/),
    model: z.literal("x_openbeatz_ai_request"),
    recordId: positiveId,
    version: nonEmpty
  })
  .strict();
export type WebhookSignal = z.infer<typeof webhookSignalSchema>;

/** Durable, atomic idempotency boundary for at-least-once Studio webhook delivery. */
export interface SignalIdempotencyStore {
  claim(eventId: string): Promise<"claimed" | "duplicate" | "in_progress">;
  complete(eventId: string): Promise<void>;
  release(eventId: string): Promise<void>;
}

export class InMemorySignalIdempotencyStore implements SignalIdempotencyStore {
  private readonly state = new Map<string, "in_progress" | "complete">();

  public claim(eventId: string): Promise<"claimed" | "duplicate" | "in_progress"> {
    const state = this.state.get(eventId);
    if (state === "complete") return Promise.resolve("duplicate");
    if (state === "in_progress") return Promise.resolve("in_progress");
    this.state.set(eventId, "in_progress");
    return Promise.resolve("claimed");
  }

  public complete(eventId: string): Promise<void> {
    this.state.set(eventId, "complete");
    return Promise.resolve();
  }

  public release(eventId: string): Promise<void> {
    if (this.state.get(eventId) === "in_progress") this.state.delete(eventId);
    return Promise.resolve();
  }
}

/** Queue boundary between the short Studio webhook request and durable asynchronous processing. */
export interface WebhookSignalQueue {
  enqueue(signal: WebhookSignal): Promise<void>;
}

/** A leased item from the durable Studio-signal queue. */
export interface WebhookSignalWorkItem {
  readonly id: number;
  readonly signal: WebhookSignal;
  readonly attempts: number;
}

/**
 * Durable queue contract used by the background worker. Implementations must make a lease visible
 * to every worker so a process failure can be retried without executing one signal concurrently.
 */
export interface DurableWebhookSignalQueue extends WebhookSignalQueue {
  lease(limit: number, leaseMs: number): Promise<readonly WebhookSignalWorkItem[]>;
  acknowledge(id: number): Promise<void>;
  /** Makes a failed item eligible again only after a bounded durable delay. */
  retry(id: number, retryAfterMs?: number): Promise<void>;
}

/** Test-only queue; production must use a durable queue shared by all control-plane workers. */
export class InMemoryWebhookSignalQueue implements WebhookSignalQueue {
  public readonly signals: WebhookSignal[] = [];
  public enqueue(input: WebhookSignal): Promise<void> {
    this.signals.push(webhookSignalSchema.parse(input));
    return Promise.resolve();
  }
}

export interface OdooSaasPolicy {
  readonly requestModel: "x_openbeatz_ai_request";
  readonly campaignModel: "mailing.mailing";
  readonly requestCapabilityField: string;
  readonly requestCampaignField: string;
  readonly requestStatusField: string;
  readonly requestApprovalField: string;
  readonly requestProposalField: string;
  readonly requestEvidenceField: string;
  readonly requestSuggestedActionsField: string;
  readonly requestProviderField: string;
  readonly requestCorrelationField: string;
  readonly campaignFields: readonly string[];
  readonly maximumContextBytes: number;
}

export const odooSaasPolicySchema = z
  .object({
    requestModel: z.literal("x_openbeatz_ai_request").default("x_openbeatz_ai_request"),
    campaignModel: z.literal("mailing.mailing").default("mailing.mailing"),
    // Studio generates the technical name of every custom field. Requiring the deployed names
    // prevents the control plane from silently calling a guessed or stale field after a Studio edit.
    requestCapabilityField: nonEmpty,
    requestCampaignField: nonEmpty,
    requestStatusField: nonEmpty,
    requestApprovalField: nonEmpty,
    requestProposalField: nonEmpty,
    requestEvidenceField: nonEmpty,
    requestSuggestedActionsField: nonEmpty,
    requestProviderField: nonEmpty,
    requestCorrelationField: nonEmpty,
    campaignFields: z.array(nonEmpty).min(1).max(64),
    maximumContextBytes: z.number().int().min(1_024).max(131_072).default(16_384)
  })
  .strict();
const sensitiveCampaignField =
  /(?:recipient|contact|partner|email|e-mail|phone|mobile|attachment|binary|body|message|html|content|subject|address|street|postal|zip|domain|audience|member|subscriber)/i;
const aggregateMetricSuffix = /(?:_count|_total|_sum|_average|_avg|_rate|_percent|_percentage)$/i;
const relationalOrIdentityField = /(?:^id$|_id$|_ids$|_uid$|_uids$)/i;
const approvedCampaignAggregateFields = new Set([
  "state",
  "mailing_type",
  "total",
  "sent",
  "delivered",
  "opened",
  "clicked",
  "bounced"
]);
/**
 * A policy is not merely a caller-provided field list: fields that could contain identities,
 * message bodies, attachment payloads, or targeting definitions are categorically excluded.
 * Even a benign scalar is rejected unless Marketing has explicitly approved it for this fixed
 * Odoo Online campaign-context contract.
 */
export const parseOdooSaasPolicy = (input: unknown): OdooSaasPolicy => {
  const policy = parseWithSchema(odooSaasPolicySchema, input, "Odoo SaaS policy");
  const prohibited = policy.campaignFields.find(
    (field) =>
      relationalOrIdentityField.test(field) ||
      (sensitiveCampaignField.test(field) && !aggregateMetricSuffix.test(field))
  );
  if (prohibited !== undefined)
    throw new ValidationError(
      `Odoo SaaS policy prohibits non-aggregate campaign field: ${prohibited}`
    );
  const unapproved = policy.campaignFields.find(
    (field) => !approvedCampaignAggregateFields.has(field)
  );
  if (unapproved !== undefined)
    throw new ValidationError(`Odoo SaaS policy does not allow campaign field: ${unapproved}`);
  if (new Set(policy.campaignFields).size !== policy.campaignFields.length)
    throw new ValidationError("Odoo SaaS policy cannot repeat campaign fields");
  return policy;
};

/**
 * The external agent receives campaign metadata and aggregate measures, never nested Odoo values
 * such as many2one tuples, record arrays, structured targeting expressions, or attachments.
 */
export const isSafeCampaignContextValue = (
  value: unknown
): value is string | number | boolean | null =>
  value === null ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

export const campaignAgentResponseSchema = z
  .object({
    text: z.string().trim().min(1).max(20_000),
    evidence: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(500),
            url: z
              .url()
              .refine((value) => new URL(value).protocol === "https:", {
                message: "Evidence URL must use HTTPS"
              })
              .optional()
          })
          .strict()
      )
      .max(20),
    /** Suggestions are descriptive only; the control plane has no action-execution endpoint. */
    suggestedActions: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(300),
            description: z.string().trim().min(1).max(2_000)
          })
          .strict()
      )
      .max(20)
      .default([])
  })
  .strict();
export type CampaignAgentResponse = z.infer<typeof campaignAgentResponseSchema>;

export interface CampaignAgent {
  respond(input: {
    readonly provider: ControlPlaneProvider;
    readonly accessToken: string;
    readonly capability: string;
    readonly correlationId: string;
    readonly context: Readonly<Record<string, unknown>>;
  }): Promise<CampaignAgentResponse>;
}

export interface ProviderOAuthClient {
  exchangeAuthorizationCode(input: {
    readonly provider: ControlPlaneProvider;
    readonly code: string;
    readonly pkceVerifier: string;
    readonly nonce: string;
  }): Promise<{
    readonly providerSubject: string;
    readonly scopes: readonly string[];
    readonly tokens: ProviderTokens;
  }>;
  refresh(input: {
    readonly provider: ControlPlaneProvider;
    readonly refreshToken: string;
  }): Promise<ProviderTokens>;
  revoke(input: { readonly provider: ControlPlaneProvider; readonly token: string }): Promise<void>;
}

export interface ControlPlaneDependencies {
  readonly providers: readonly ControlPlaneProvider[];
  readonly odoo: Pick<OdooTransport, "execute">;
  readonly policy: OdooSaasPolicy;
  readonly identities: OdooIdentityDirectory;
  readonly connections: ProviderConnectionStore;
  readonly tokenSecrets: ProviderTokenSecretStore;
  readonly transactions: OAuthTransactionStore;
  readonly signalStore: SignalIdempotencyStore;
  readonly oauth: ProviderOAuthClient;
  readonly agent: CampaignAgent;
  readonly audit: AuditSink;
  readonly now?: () => Date;
  readonly createRandom?: () => string;
}

export const createCorrelationId = (): string => randomUUID();

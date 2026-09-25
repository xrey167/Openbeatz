import { type Server } from "node:http";
import { AccessTokenVerifier } from "@openbeatz/sso-client";
import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { createOdooJson2Transport } from "@openbeatz/odoo-client";
import { createOdooMcpClient } from "@openbeatz/odoo-mcp";
import { z } from "zod";
import {
  type ControlPlaneProvider,
  type OdooUserIdentity,
  controlPlaneProviderSchema,
  odooUserIdentitySchema,
  parseOdooSaasPolicy
} from "./contracts.js";
import { OdooSaasControlPlane } from "./control-plane.js";
import {
  createOidcConnectPortalAuthenticator,
  createOdooSaasControlPlaneHttpServer
} from "./http-host.js";
import { HttpProviderOAuthClient } from "./http-provider-oauth-client.js";
import { McpCampaignAgent, parseMcpCampaignAgentEndpoint } from "./mcp-campaign-agent.js";
import { OdooSaasNativeMcpTransport } from "./odoo-native-mcp-transport.js";
import { SqliteControlPlaneStore, StaticControlPlaneDataKeyProvider } from "./sqlite-store.js";
import { OdooSaasControlPlaneWorker } from "./worker.js";

const httpsUrl = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:");
const configSchema = z
  .object({
    port: z.number().int().min(1).max(65_535),
    bindHost: z.string().trim().min(1).max(255).optional(),
    odooUrl: httpsUrl,
    odooDatabase: z.string().trim().min(1).optional(),
    odooTransport: z.enum(["json2", "native-mcp"]).default("json2"),
    odooBotApiKey: z.string().trim().min(1).optional(),
    odooMcpToken: z.string().trim().min(1).optional(),
    oidcIssuer: httpsUrl,
    oidcAudience: z.string().trim().min(1),
    studioWebhookSecret: z.string().trim().min(32).max(512),
    storagePath: z.string().trim().min(1).max(4_096),
    dataKeyId: z.string().trim().min(1).max(128),
    dataKeyBase64: z.string().trim().min(40).max(256),
    identityMappings: z.array(odooUserIdentitySchema).max(10_000).default([]),
    providers: z.array(controlPlaneProviderSchema).min(1).max(32),
    providerClientSecrets: z.record(z.string(), z.string().trim().min(1)),
    policy: z.unknown(),
    agentEndpoint: httpsUrl,
    agentAllowedHosts: z.array(z.string().trim().min(1).max(253)).min(1).max(32),
    maxWebhookRequestBytes: z.number().int().min(256).max(1_048_576).default(16_384),
    workerPollMs: z.number().int().min(250).max(60_000).default(1_000),
    workerBatchSize: z.number().int().min(1).max(100).default(10),
    workerLeaseMs: z.number().int().min(1_000).max(3_600_000).default(60_000)
  })
  .strict();

export interface OdooSaasControlPlaneRuntimeConfig {
  readonly port: number;
  readonly bindHost?: string | undefined;
  readonly odooUrl: string;
  readonly odooDatabase?: string | undefined;
  /** JSON-2 remains the default; native MCP is the Odoo Online alternative. */
  readonly odooTransport: "json2" | "native-mcp";
  /** Odoo transport credential, never a model-provider credential. */
  readonly odooBotApiKey?: string | undefined;
  /** MCP-only Odoo credential, never a model-provider credential. */
  readonly odooMcpToken?: string | undefined;
  readonly oidcIssuer: string;
  readonly oidcAudience: string;
  readonly studioWebhookSecret: string;
  readonly storagePath: string;
  readonly dataKeyId: string;
  readonly dataKeyBase64: string;
  /** Administrator-controlled, non-secret corporate-OIDC to Odoo-user mappings. */
  readonly identityMappings: readonly OdooUserIdentity[];
  readonly providers: readonly ControlPlaneProvider[];
  readonly providerClientSecrets: Readonly<Record<string, string>>;
  readonly policy: ReturnType<typeof parseOdooSaasPolicy>;
  readonly agentEndpoint: string;
  readonly agentAllowedHosts: readonly string[];
  readonly maxWebhookRequestBytes: number;
  readonly workerPollMs: number;
  readonly workerBatchSize: number;
  readonly workerLeaseMs: number;
}

const parseJson = (value: string | undefined, label: string): unknown => {
  try {
    return JSON.parse(value ?? "");
  } catch (error) {
    throw new ValidationError(`${label} must be valid JSON`, error);
  }
};
const parseDataKey = (input: string): Uint8Array => {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(input))
    throw new ValidationError("Control-plane data key must be base64url");
  const bytes = Buffer.from(input, "base64url");
  if (bytes.byteLength !== 32) throw new ValidationError("Control-plane data key must be 32 bytes");
  return new Uint8Array(bytes);
};

/**
 * Applies invariants which Zod cannot express as a field-local schema rule. Keep this at the
 * composition boundary as well as the environment parser: runtime consumers may construct a
 * typed configuration without going through `parseOdooSaasControlPlaneRuntimeConfig`.
 */
const validateRuntimeConfiguration = (
  input: z.infer<typeof configSchema>
): OdooSaasControlPlaneRuntimeConfig => {
  const policy = parseOdooSaasPolicy(input.policy);
  if (input.odooTransport === "json2" && input.odooBotApiKey === undefined)
    throw new ValidationError("Odoo JSON-2 transport credential is missing");
  if (input.odooTransport === "native-mcp" && input.odooMcpToken === undefined)
    throw new ValidationError("Odoo native MCP transport credential is missing");
  const knownProviders = new Set(input.providers.map((provider) => provider.code));
  for (const provider of input.providers) {
    if (input.providerClientSecrets[provider.code] === undefined)
      throw new ValidationError(`Provider client secret is missing for ${provider.code}`);
  }
  for (const code of Object.keys(input.providerClientSecrets)) {
    if (!knownProviders.has(code))
      throw new ValidationError(`Provider client secret has no configured provider: ${code}`);
  }
  parseDataKey(input.dataKeyBase64);
  // This is deliberately part of the offline parsing boundary used by ExecStartPre. The worker
  // carries a user OAuth bearer token, so a host mismatch must prevent the process from starting
  // rather than being discovered only after the HTTP listener has come up.
  parseMcpCampaignAgentEndpoint(input.agentEndpoint, input.agentAllowedHosts);
  return { ...input, policy };
};

/**
 * Parses deployment-injected environment variables. Secrets are read only in this external
 * process; this function neither writes to Odoo nor emits configuration values to logs.
 */
export const parseOdooSaasControlPlaneRuntimeConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): OdooSaasControlPlaneRuntimeConfig => {
  const raw = parseWithSchema(
    configSchema,
    {
      port: Number(environment.PORT ?? "3000"),
      bindHost: environment.BIND_HOST,
      odooUrl: environment.OPENBEATZ_ODOO_URL,
      odooDatabase: environment.OPENBEATZ_ODOO_DATABASE,
      odooTransport: environment.OPENBEATZ_ODOO_TRANSPORT,
      odooBotApiKey: environment.OPENBEATZ_ODOO_BOT_API_KEY,
      odooMcpToken:
        environment.OPENBEATZ_ODOO_MCP_TOKEN ?? environment.OpenBeatz_AI_Bot_API_KEY_MCP,
      oidcIssuer: environment.OPENBEATZ_OIDC_ISSUER,
      oidcAudience: environment.OPENBEATZ_OIDC_AUDIENCE,
      studioWebhookSecret: environment.OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET,
      storagePath: environment.OPENBEATZ_AI_STORAGE_PATH,
      dataKeyId: environment.OPENBEATZ_AI_DATA_KEY_ID,
      dataKeyBase64: environment.OPENBEATZ_AI_DATA_KEY_BASE64,
      identityMappings: parseJson(
        environment.OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON ?? "[]",
        "OIDC identity mappings"
      ),
      providers: parseJson(environment.OPENBEATZ_AI_PROVIDERS_JSON, "AI providers"),
      providerClientSecrets: parseJson(
        environment.OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON,
        "Provider client secrets"
      ),
      policy: parseJson(environment.OPENBEATZ_AI_ODOO_POLICY_JSON, "Odoo SaaS policy"),
      agentEndpoint: environment.OPENBEATZ_AI_AGENT_ENDPOINT,
      agentAllowedHosts: (environment.OPENBEATZ_AI_AGENT_ALLOWED_HOSTS ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      maxWebhookRequestBytes: Number(environment.OPENBEATZ_AI_MAX_WEBHOOK_BYTES ?? "16384"),
      workerPollMs: Number(environment.OPENBEATZ_AI_WORKER_POLL_MS ?? "1000"),
      workerBatchSize: Number(environment.OPENBEATZ_AI_WORKER_BATCH_SIZE ?? "10"),
      workerLeaseMs: Number(environment.OPENBEATZ_AI_WORKER_LEASE_MS ?? "60000")
    },
    "Odoo SaaS control-plane configuration"
  );
  return validateRuntimeConfiguration(raw);
};

export interface OdooSaasControlPlaneRuntime {
  readonly config: OdooSaasControlPlaneRuntimeConfig;
  readonly store: SqliteControlPlaneStore;
  readonly controlPlane: OdooSaasControlPlane;
  readonly worker: OdooSaasControlPlaneWorker;
  readonly server: Server;
  initialize(): Promise<void>;
  listen(): Promise<Server>;
  close(): Promise<void>;
}

/** Builds the production composition; deployment owns TLS termination and secret injection. */
export const createOdooSaasControlPlaneRuntime = (
  config: OdooSaasControlPlaneRuntimeConfig
): OdooSaasControlPlaneRuntime => {
  const parsed = validateRuntimeConfiguration(
    parseWithSchema(configSchema, config, "Odoo SaaS control-plane configuration")
  );
  const policy = parsed.policy;
  const dataKey = new StaticControlPlaneDataKeyProvider({
    id: parsed.dataKeyId,
    value: parseDataKey(parsed.dataKeyBase64)
  });
  const store = new SqliteControlPlaneStore(parsed.storagePath, dataKey);
  const odoo =
    parsed.odooTransport === "native-mcp"
      ? new OdooSaasNativeMcpTransport({
          client: createOdooMcpClient({
            url: parsed.odooUrl,
            bearerToken: parsed.odooMcpToken!,
            ...(parsed.odooDatabase === undefined ? {} : { database: parsed.odooDatabase }),
            requestTimeoutMs: 15_000
          }),
          policy
        })
      : createOdooJson2Transport({
          url: parsed.odooUrl,
          apiKey: parsed.odooBotApiKey!,
          ...(parsed.odooDatabase === undefined ? {} : { database: parsed.odooDatabase }),
          requestTimeoutMs: 15_000
        });
  const oauth = new HttpProviderOAuthClient({
    getClientSecret: (providerCode) => {
      const secret = parsed.providerClientSecrets[providerCode];
      if (secret === undefined) throw new ValidationError("Provider client secret is unavailable");
      return Promise.resolve(secret);
    }
  });
  const agent = new McpCampaignAgent({
    endpoint: parsed.agentEndpoint,
    allowedHosts: parsed.agentAllowedHosts
  });
  const controlPlane = new OdooSaasControlPlane({
    providers: parsed.providers,
    odoo,
    policy,
    identities: store.identities,
    connections: store.connections,
    tokenSecrets: store.tokenSecrets,
    transactions: store.transactions,
    signalStore: store.signalStore,
    oauth,
    agent,
    audit: store.audit
  });
  const worker = new OdooSaasControlPlaneWorker({
    queue: store.queue,
    controlPlane,
    batchSize: parsed.workerBatchSize,
    leaseMs: parsed.workerLeaseMs
  });
  const verifier = new AccessTokenVerifier({
    issuer: parsed.oidcIssuer,
    audience: parsed.oidcAudience
  });
  let ready = false;
  const host = createOdooSaasControlPlaneHttpServer({
    controlPlane,
    signalQueue: store.queue,
    studioWebhookSecret: parsed.studioWebhookSecret,
    connectAuthenticator: createOidcConnectPortalAuthenticator(verifier),
    maximumRequestBytes: parsed.maxWebhookRequestBytes,
    isReady: () => ready
  });
  let initialized: Promise<void> | undefined;
  let closed = false;
  const initialize = (): Promise<void> => {
    initialized ??= Promise.all(
      parsed.identityMappings.map((identity) => store.identities.upsert(identity))
    ).then(() => {
      ready = true;
    });
    return initialized;
  };
  return {
    config: { ...parsed, policy },
    store,
    controlPlane,
    worker,
    server: host.server,
    initialize,
    listen: async () => {
      await initialize();
      return new Promise((resolve, reject) => {
        host.server.once("error", reject);
        host.server.listen(
          {
            port: parsed.port,
            ...(parsed.bindHost === undefined ? {} : { host: parsed.bindHost })
          },
          () => {
            host.server.off("error", reject);
            resolve(host.server);
          }
        );
      });
    },
    close: () => {
      ready = false;
      if (closed) return Promise.resolve();
      closed = true;
      if (!host.server.listening) {
        store.close();
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        host.server.close((error) => {
          store.close();
          if (error === undefined) resolve();
          else reject(error);
        });
      });
    }
  };
};

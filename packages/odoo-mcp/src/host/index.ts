import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { createOdooClient, OdooApiError, type OdooClient } from "@openbeatz/odoo-client";
import {
  authenticateBearer,
  bearerAuthenticationChallenge,
  BearerAuthenticationError,
  AccessTokenVerifier,
  requireScopes,
  type VerifiedAccessToken
} from "@openbeatz/sso-client";
import { z } from "zod";
import { createOdooMcpServer } from "../server/mcp-server.js";
import { odooToolPolicySchema, type OdooToolPolicy } from "../models/index.js";

const maxRequestBytes = 1_048_576;
const logLevels = ["debug", "info", "warn", "error"] as const;
type LogLevel = (typeof logLevels)[number];

export interface OdooMcpBridgeConfig {
  readonly port: number;
  readonly bindHost?: string | undefined;
  readonly odooUrl: string;
  readonly odooDatabase: string;
  readonly odooLogin: string;
  readonly odooCredential: string;
  readonly odooRequestTimeoutMs: number;
  readonly gatewayBearerToken?: string | undefined;
  readonly previousGatewayBearerToken?: string | undefined;
  readonly oidcIssuer?: string | undefined;
  readonly oidcAudience?: string | undefined;
  readonly oidcRequiredScopes?: readonly string[] | undefined;
  readonly policy: OdooToolPolicy;
  readonly logLevel: LogLevel;
}

export interface OdooMcpBridgeOptions {
  readonly config: OdooMcpBridgeConfig;
  readonly client?: OdooClient;
  readonly writeLog?: (entry: Readonly<Record<string, unknown>>) => void;
  readonly accessTokenVerifier?: Pick<AccessTokenVerifier, "verify">;
}

const bridgeConfigSchema = z
  .object({
    port: z.number().int().min(1).max(65_535),
    bindHost: z.string().trim().min(1).max(255).optional(),
    odooUrl: z.string().url(),
    odooDatabase: z.string().trim().min(1),
    odooLogin: z.string().trim().min(1),
    odooCredential: z.string().min(1),
    odooRequestTimeoutMs: z.number().int().positive().max(300_000),
    gatewayBearerToken: z.string().min(32).optional(),
    previousGatewayBearerToken: z.string().min(32).optional(),
    oidcIssuer: z.string().url().optional(),
    oidcAudience: z.string().trim().min(1).optional(),
    oidcRequiredScopes: z.array(z.string().trim().min(1)).min(1).optional(),
    policy: odooToolPolicySchema,
    logLevel: z.enum(logLevels)
  })
  .superRefine((value, context) => {
    const oidcValues = [value.oidcIssuer, value.oidcAudience, value.oidcRequiredScopes];
    if (
      oidcValues.some((entry) => entry !== undefined) &&
      oidcValues.some((entry) => entry === undefined)
    )
      context.addIssue({
        code: "custom",
        message: "OIDC issuer, audience, and required scopes must be configured together"
      });
    if (value.gatewayBearerToken === undefined && value.oidcIssuer === undefined)
      context.addIssue({
        code: "custom",
        message: "Configure OIDC authentication or a transition gateway bearer token"
      });
    if (value.previousGatewayBearerToken !== undefined && value.gatewayBearerToken === undefined)
      context.addIssue({
        code: "custom",
        path: ["previousGatewayBearerToken"],
        message: "Previous gateway token requires a current gateway token"
      });
  });

/** Parse bridge configuration without ever echoing the supplied secret values. */
export const parseOdooMcpBridgeConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): OdooMcpBridgeConfig => {
  let policy: unknown;
  try {
    policy = JSON.parse(environment.ODOO_MCP_POLICY_JSON ?? "");
  } catch (cause) {
    throw new ValidationError("ODOO_MCP_POLICY_JSON must be valid JSON", cause);
  }
  const port = Number(environment.PORT ?? "3000");
  const timeout = Number(environment.ODOO_REQUEST_TIMEOUT_MS ?? "10000");
  return parseWithSchema(
    bridgeConfigSchema,
    {
      port,
      bindHost: environment.BIND_HOST,
      odooUrl: environment.ODOO_URL,
      odooDatabase: environment.ODOO_DATABASE,
      odooLogin: environment.ODOO_LOGIN,
      odooCredential: environment.ODOO_CREDENTIAL,
      odooRequestTimeoutMs: timeout,
      gatewayBearerToken: environment.MCP_GATEWAY_BEARER_TOKEN,
      previousGatewayBearerToken: environment.MCP_GATEWAY_PREVIOUS_BEARER_TOKEN,
      oidcIssuer: environment.OIDC_ISSUER,
      oidcAudience: environment.OIDC_AUDIENCE,
      oidcRequiredScopes: environment.OIDC_REQUIRED_SCOPES?.split(" ").filter(Boolean),
      policy,
      logLevel: environment.LOG_LEVEL ?? "info"
    },
    "Odoo MCP bridge configuration"
  ) as OdooMcpBridgeConfig;
};

export const isOdooMcpBridgeConfig = (input: unknown): input is OdooMcpBridgeConfig =>
  bridgeConfigSchema.safeParse(input).success;

const bearerMatches = (provided: string | undefined, expected: string): boolean => {
  if (provided === undefined) return false;
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return (
    providedBytes.length === expectedBytes.length && timingSafeEqual(providedBytes, expectedBytes)
  );
};

export const isBridgeAuthorized = (
  authorization: string | undefined,
  config: Pick<OdooMcpBridgeConfig, "gatewayBearerToken" | "previousGatewayBearerToken">
): boolean => {
  if (config.gatewayBearerToken === undefined) return false;
  const value = authorization?.match(/^Bearer (.+)$/i)?.[1];
  return (
    bearerMatches(value, config.gatewayBearerToken) ||
    (config.previousGatewayBearerToken !== undefined &&
      bearerMatches(value, config.previousGatewayBearerToken))
  );
};

const oidcCaller = (identity: VerifiedAccessToken): string =>
  identity.clientId ?? identity.authorizedParty ?? identity.subject;

export interface BridgeAuthorization {
  readonly callerId: string;
  readonly mechanism: "oidc" | "static_token";
}

/**
 * Authorizes one bridge request without exposing the presented bearer token to logs or callers.
 * The static-token path is solely a staged migration aid; OIDC callers must satisfy every scope.
 */
export const authorizeBridgeRequest = async (
  authorization: string | undefined,
  config: OdooMcpBridgeConfig,
  accessTokenVerifier: Pick<AccessTokenVerifier, "verify"> | undefined
): Promise<BridgeAuthorization> => {
  if (isBridgeAuthorized(authorization, config))
    return { callerId: "gateway-token", mechanism: "static_token" };
  if (accessTokenVerifier === undefined)
    throw new BearerAuthenticationError("Bearer token is required", "missing_token");
  const identity = requireScopes(
    await authenticateBearer(authorization, (token) => accessTokenVerifier.verify(token)),
    config.oidcRequiredScopes ?? []
  );
  return { callerId: oidcCaller(identity), mechanism: "oidc" };
};

class Metrics {
  private readonly counters = new Map<string, number>();
  private readiness = false;

  public increment(name: string, labels: Readonly<Record<string, string>> = {}): void {
    const key = `${name}${this.labels(labels)}`;
    this.counters.set(key, (this.counters.get(key) ?? 0) + 1);
  }

  public setReady(value: boolean): void {
    this.readiness = value;
  }

  public exposition(): string {
    const rows = [
      "# HELP openbeatz_odoo_mcp_ready Whether the authenticated Odoo dependency is ready.",
      "# TYPE openbeatz_odoo_mcp_ready gauge",
      `openbeatz_odoo_mcp_ready ${this.readiness ? 1 : 0}`,
      "# HELP openbeatz_odoo_mcp_requests_total Bridge requests by outcome.",
      "# TYPE openbeatz_odoo_mcp_requests_total counter",
      "# HELP openbeatz_odoo_mcp_authorization_failures_total Rejected bearer authorization attempts by sanitized reason.",
      "# TYPE openbeatz_odoo_mcp_authorization_failures_total counter",
      "# HELP openbeatz_odoo_mcp_mcp_methods_total MCP requests by bounded method category.",
      "# TYPE openbeatz_odoo_mcp_mcp_methods_total counter",
      "# HELP openbeatz_odoo_mcp_policy_rejections_total Requests rejected by policy guardrails.",
      "# TYPE openbeatz_odoo_mcp_policy_rejections_total counter",
      "# HELP openbeatz_odoo_mcp_failures_total Bridge failures by sanitized kind.",
      "# TYPE openbeatz_odoo_mcp_failures_total counter"
    ];
    for (const [key, value] of this.counters) rows.push(`${key} ${value}`);
    return `${rows.join("\n")}\n`;
  }

  private labels(labels: Readonly<Record<string, string>>): string {
    const entries = Object.entries(labels);
    return entries.length === 0
      ? ""
      : `{${entries.map(([key, value]) => `${key}="${value.replaceAll('"', '\\"')}"`).join(",")}}`;
  }
}

/** Process-local protection against accidental or autonomous-client request bursts.
 * Platform-wide rate limiting remains the deployment ingress's responsibility. */
class RequestBudget {
  private active = 0;
  private readonly requests = new Map<string, number[]>();
  public tryAcquire(key: string, config: OdooToolPolicy["requestBudget"]): boolean {
    const now = Date.now();
    const maximumConcurrency = config?.maxConcurrency;
    if (maximumConcurrency !== undefined && this.active >= maximumConcurrency) return false;
    const maximumRequests = config?.maxRequestsPerMinute;
    if (maximumRequests !== undefined) {
      const recent = (this.requests.get(key) ?? []).filter((timestamp) => timestamp > now - 60_000);
      if (recent.length >= maximumRequests) return false;
      recent.push(now);
      this.requests.set(key, recent);
    }
    this.active += 1;
    return true;
  }
  public release(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

const callerKey = (authorization: string | undefined): string =>
  createHash("sha256")
    .update(authorization ?? "missing")
    .digest("hex")
    .slice(0, 16);
const methodLabel = (body: unknown): string => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "invalid";
  const method = (body as Record<string, unknown>).method;
  return method === "initialize" ||
    method === "tools/list" ||
    method === "tools/call" ||
    method === "resources/read"
    ? method
    : "other";
};

const json = (response: ServerResponse, status: number, payload: unknown): void => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
};

const bearerFailure = (response: ServerResponse, error: BearerAuthenticationError): void => {
  const status = error.kind === "insufficient_scope" ? 403 : 401;
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "www-authenticate": bearerAuthenticationChallenge(error, "odoo-mcp")
  });
  response.end(
    JSON.stringify({ error: error.kind === "insufficient_scope" ? "forbidden" : "unauthorized" })
  );
};

const requestBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk as Uint8Array);
    size += bytes.length;
    if (size > maxRequestBytes) throw new ValidationError("MCP request exceeds 1 MiB");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (cause) {
    throw new ValidationError("MCP request body must be JSON", cause);
  }
};

const correlationIdFor = (request: IncomingMessage): string => {
  const supplied = request.headers["x-request-id"];
  return typeof supplied === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(supplied)
    ? supplied
    : randomUUID();
};

/** A stateless, container-friendly Streamable HTTP MCP bridge for an Odoo client. */
export const createOdooMcpBridge = (options: OdooMcpBridgeOptions) => {
  const config = parseWithSchema(
    bridgeConfigSchema,
    options.config,
    "Odoo MCP bridge configuration"
  ) as OdooMcpBridgeConfig;
  const client =
    options.client ??
    createOdooClient({
      url: config.odooUrl,
      database: config.odooDatabase,
      login: config.odooLogin,
      credential: config.odooCredential,
      requestTimeoutMs: config.odooRequestTimeoutMs
    });
  const metrics = new Metrics();
  const budget = new RequestBudget();
  const accessTokenVerifier =
    options.accessTokenVerifier ??
    (config.oidcIssuer === undefined || config.oidcAudience === undefined
      ? undefined
      : new AccessTokenVerifier({ issuer: config.oidcIssuer, audience: config.oidcAudience }));
  const writeLog =
    options.writeLog ?? ((entry) => process.stdout.write(`${JSON.stringify(entry)}\n`));
  const log = (
    level: LogLevel,
    event: string,
    correlationId: string,
    extra: Readonly<Record<string, unknown>> = {}
  ) => writeLog({ timestamp: new Date().toISOString(), level, event, correlationId, ...extra });

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const correlationId = correlationIdFor(request);
    const startedAt = Date.now();
    const finish = (
      outcome: string,
      status: number,
      extra: Readonly<Record<string, unknown>> = {}
    ) => {
      metrics.increment("openbeatz_odoo_mcp_requests_total", { outcome, status: String(status) });
      log("info", "http.request", correlationId, {
        outcome,
        status,
        durationMs: Date.now() - startedAt,
        ...extra
      });
    };
    if (request.url === "/healthz" && request.method === "GET") {
      json(response, 200, { status: "ok" });
      finish("ok", 200);
      return;
    }
    if (request.url === "/metrics" && request.method === "GET") {
      response.writeHead(200, { "content-type": "text/plain; version=0.0.4; charset=utf-8" });
      response.end(metrics.exposition());
      finish("ok", 200);
      return;
    }
    if (request.url === "/readyz" && request.method === "GET") {
      try {
        await client.authenticate();
        metrics.setReady(true);
        json(response, 200, { status: "ready" });
        finish("ok", 200);
      } catch (error) {
        metrics.setReady(false);
        json(response, 503, { status: "unready" });
        finish("odoo_error", 503, {
          errorKind: error instanceof OdooApiError ? error.kind : "unknown"
        });
      }
      return;
    }
    if (request.url !== "/mcp") {
      json(response, 404, { error: "not_found" });
      finish("not_found", 404);
      return;
    }
    if (request.method !== "POST") {
      json(response, 405, { error: "method_not_allowed" });
      finish("method_not_allowed", 405);
      return;
    }
    let callerId: string;
    try {
      callerId = (
        await authorizeBridgeRequest(request.headers.authorization, config, accessTokenVerifier)
      ).callerId;
    } catch (error) {
      if (error instanceof BearerAuthenticationError) {
        metrics.increment("openbeatz_odoo_mcp_authorization_failures_total", { kind: error.kind });
        bearerFailure(response, error);
        finish(error.kind, error.kind === "insufficient_scope" ? 403 : 401);
        return;
      }
      metrics.increment("openbeatz_odoo_mcp_authorization_failures_total", {
        kind: "invalid_token"
      });
      json(response, 401, { error: "unauthorized" });
      finish("invalid_token", 401);
      return;
    }
    if (!budget.tryAcquire(callerKey(callerId), config.policy.requestBudget)) {
      metrics.increment("openbeatz_odoo_mcp_policy_rejections_total", { kind: "request_budget" });
      json(response, 429, { error: "request_budget_exceeded" });
      finish("request_budget_exceeded", 429);
      return;
    }
    try {
      const body = await requestBody(request);
      metrics.increment("openbeatz_odoo_mcp_mcp_methods_total", { method: methodLabel(body) });
      const server = createOdooMcpServer(client, { policy: config.policy });
      const transport = new StreamableHTTPServerTransport();
      // SDK 1.30 declarations predate exactOptionalPropertyTypes; runtime transport is compatible.
      await server.connect(transport as unknown as Transport);
      await transport.handleRequest(request, response, body);
      await transport.close();
      await server.close();
      finish("ok", response.statusCode || 200, { callerId });
    } catch (error) {
      const errorKind =
        error instanceof OdooApiError
          ? error.kind
          : error instanceof ValidationError
            ? "validation"
            : "internal";
      metrics.increment("openbeatz_odoo_mcp_failures_total", { kind: errorKind });
      if (!response.headersSent)
        json(response, error instanceof ValidationError ? 400 : 500, { error: "request_failed" });
      finish(errorKind, response.statusCode || 500, { errorKind });
    } finally {
      budget.release();
    }
  };

  const server = createServer((request, response) => void handler(request, response));
  return {
    server,
    config,
    listen: (): Promise<Server> =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(
          {
            port: config.port,
            ...(config.bindHost === undefined ? {} : { host: config.bindHost })
          },
          () => {
            server.off("error", reject);
            writeLog({
              timestamp: new Date().toISOString(),
              level: "info",
              event: "bridge.listening",
              port: config.port,
              ...(config.bindHost === undefined ? {} : { bindHost: config.bindHost })
            });
            resolve(server);
          }
        );
      })
  };
};

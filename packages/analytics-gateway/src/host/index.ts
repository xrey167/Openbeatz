import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { createGetClient } from "@openbeatz/get-client";
import { createGetMcpServer, type GetMcpPolicy } from "@openbeatz/get-mcp";
import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import {
  AccessTokenVerifier,
  authenticateBearer,
  BearerAuthenticationError,
  requireScopes,
  type VerifiedAccessToken
} from "@openbeatz/sso-client";
import { createTicketpayClient } from "@openbeatz/ticketpay-client";
import { createTicketpayMcpServer, type TicketpayMcpPolicy } from "@openbeatz/ticketpay-mcp";
import { z } from "zod";

const configSchema = z
  .object({
    port: z.number().int().min(1).max(65535),
    bindHost: z.string().trim().min(1).max(255).optional(),
    oidcIssuer: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:"),
    oidcAudience: z.string().trim().min(1),
    oidcRequiredScopes: z.array(z.string().trim().min(1)).min(1).default(["analytics.read"]),
    getApiToken: z.string().min(1),
    getApiBaseUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:")
      .optional(),
    getPolicy: z
      .object({
        tenantId: z.string().trim().min(1),
        allowedProjectIds: z.array(z.string().trim().min(1)).min(1),
        maxRecords: z.number().int().min(1).max(500).optional()
      })
      .strict(),
    ticketpayApiKey: z.string().min(1),
    ticketpayApiBaseUrl: z
      .string()
      .url()
      .refine((value) => new URL(value).protocol === "https:")
      .optional(),
    ticketpayPolicy: z
      .object({
        tenantId: z.string().trim().min(1),
        allowedEventIds: z
          .array(z.union([z.string().trim().min(1), z.number().int().positive()]))
          .min(1),
        maxRecords: z.number().int().min(1).max(500).optional()
      })
      .strict(),
    maxRequestBytes: z.number().int().min(1024).max(1_048_576).default(1_048_576)
  })
  .strict();

export interface AnalyticsGatewayConfig {
  readonly port: number;
  readonly bindHost?: string;
  readonly oidcIssuer: string;
  readonly oidcAudience: string;
  readonly oidcRequiredScopes: readonly string[];
  readonly getApiToken: string;
  readonly getApiBaseUrl?: string;
  readonly getPolicy: GetMcpPolicy;
  readonly ticketpayApiKey: string;
  readonly ticketpayApiBaseUrl?: string;
  readonly ticketpayPolicy: TicketpayMcpPolicy;
  readonly maxRequestBytes: number;
}

export interface AnalyticsGatewayOptions {
  readonly config: AnalyticsGatewayConfig;
  readonly accessTokenVerifier?: Pick<AccessTokenVerifier, "verify">;
}

/** Build strict gateway configuration from deployment-injected secrets; never log these values. */
export const parseAnalyticsGatewayConfig = (
  environment: Readonly<Record<string, string | undefined>> = process.env
): AnalyticsGatewayConfig => {
  let getPolicy: unknown;
  let ticketpayPolicy: unknown;
  try {
    getPolicy = JSON.parse(environment.ANALYTICS_GET_POLICY_JSON ?? "");
    ticketpayPolicy = JSON.parse(environment.ANALYTICS_TICKETPAY_POLICY_JSON ?? "");
  } catch (cause) {
    throw new ValidationError("Analytics source policies must be valid JSON", cause);
  }
  return parseWithSchema(
    configSchema,
    {
      port: Number(environment.PORT ?? "3000"),
      bindHost: environment.BIND_HOST,
      oidcIssuer: environment.OIDC_ISSUER,
      oidcAudience: environment.OIDC_AUDIENCE,
      oidcRequiredScopes: (environment.OIDC_REQUIRED_SCOPES ?? "analytics.read")
        .split(/\s+/)
        .filter(Boolean),
      getApiToken: environment.GET_API_TOKEN,
      getApiBaseUrl: environment.GET_API_BASE_URL,
      getPolicy,
      ticketpayApiKey: environment.TICKETPAY_API_KEY,
      ticketpayApiBaseUrl: environment.TICKETPAY_API_BASE_URL,
      ticketpayPolicy,
      maxRequestBytes: Number(environment.MCP_MAX_REQUEST_BYTES ?? "1048576")
    },
    "Analytics gateway configuration"
  ) as AnalyticsGatewayConfig;
};

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
};

const readBody = async (request: IncomingMessage, maximum: number): Promise<unknown> => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk as Uint8Array);
    size += bytes.length;
    if (size > maximum) throw new ValidationError("MCP request exceeds configured limit");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (cause) {
    throw new ValidationError("MCP request body must be JSON", cause);
  }
};

class RequestBudget {
  private active = 0;
  private readonly recent = new Map<string, number[]>();
  private readonly maximumSubjects = 10_000;

  public acquire(subject: string): boolean {
    const now = Date.now();
    const key = createHash("sha256").update(subject).digest("hex").slice(0, 24);
    if (!this.recent.has(key) && this.recent.size >= this.maximumSubjects) {
      for (const [subjectKey, seen] of this.recent) {
        if (seen.length === 0 || seen[seen.length - 1]! <= now - 60_000) this.recent.delete(subjectKey);
      }
      if (this.recent.size >= this.maximumSubjects) return false;
    }
    const timestamps = (this.recent.get(key) ?? []).filter((timestamp) => timestamp > now - 60_000);
    if (this.active >= 8 || timestamps.length >= 120) return false;
    timestamps.push(now);
    this.recent.set(key, timestamps);
    this.active += 1;
    return true;
  }

  public release(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

/** A stateless OIDC-protected HTTP host with isolated, allow-listed source toolsets. */
export const createAnalyticsGateway = (options: AnalyticsGatewayOptions) => {
  const config = parseWithSchema(
    configSchema,
    options.config,
    "Analytics gateway configuration"
  ) as AnalyticsGatewayConfig;
  const verifier =
    options.accessTokenVerifier ??
    new AccessTokenVerifier({ issuer: config.oidcIssuer, audience: config.oidcAudience });
  const getClient = createGetClient({
    bearerToken: config.getApiToken,
    ...(config.getApiBaseUrl ? { baseUrl: config.getApiBaseUrl } : {})
  });
  const ticketpayClient = createTicketpayClient({
    apiKey: config.ticketpayApiKey,
    ...(config.ticketpayApiBaseUrl ? { baseUrl: config.ticketpayApiBaseUrl } : {})
  });
  const requestBudget = new RequestBudget();

  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method === "GET" && request.url === "/healthz")
      return json(response, 200, { status: "ok" });
    if (request.url !== "/mcp/get" && request.url !== "/mcp/ticketpay")
      return json(response, 404, { error: "not_found" });
    if (request.method !== "POST") return json(response, 405, { error: "method_not_allowed" });
    let caller: VerifiedAccessToken;
    try {
      caller = requireScopes(
        await authenticateBearer(request.headers.authorization, (token) => verifier.verify(token)),
        config.oidcRequiredScopes
      );
    } catch (error) {
      const forbidden =
        error instanceof BearerAuthenticationError && error.kind === "insufficient_scope";
      response.writeHead(forbidden ? 403 : 401, {
        "content-type": "application/json; charset=utf-8",
        "www-authenticate": `Bearer error="${forbidden ? "insufficient_scope" : "invalid_token"}"`
      });
      response.end(JSON.stringify({ error: forbidden ? "forbidden" : "unauthorized" }));
      return;
    }
    if (!requestBudget.acquire(caller.subject))
      return json(response, 429, { error: "request_budget_exceeded" });
    try {
      const body = await readBody(request, config.maxRequestBytes);
      const getSource = request.url === "/mcp/get";
      const mcp = getSource
        ? createGetMcpServer(getClient, {
            policy: config.getPolicy,
            getCaller: () => Promise.resolve(caller)
          })
        : createTicketpayMcpServer(ticketpayClient, {
            policy: config.ticketpayPolicy,
            getCaller: () => Promise.resolve(caller)
          });
      const transport = new StreamableHTTPServerTransport();
      await mcp.connect(transport as unknown as Transport);
      await transport.handleRequest(request, response, body);
      await transport.close();
      await mcp.close();
    } catch (error) {
      const status = error instanceof ValidationError ? 400 : 500;
      if (!response.headersSent)
        json(response, status, { error: status === 400 ? "invalid_request" : "request_failed" });
      process.stderr.write(
        `${JSON.stringify({ event: "analytics_mcp.request_failed", source: request.url === "/mcp/get" ? "get" : "ticketpay", errorKind: error instanceof Error ? error.name : "unknown" })}\n`
      );
    } finally {
      requestBudget.release();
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
          { port: config.port, ...(config.bindHost ? { host: config.bindHost } : {}) },
          () => {
            server.off("error", reject);
            process.stdout.write(
              `${JSON.stringify({ event: "analytics_mcp.listening", port: config.port, ...(config.bindHost ? { bindHost: config.bindHost } : {}) })}\n`
            );
            resolve(server);
          }
        );
      })
  };
};

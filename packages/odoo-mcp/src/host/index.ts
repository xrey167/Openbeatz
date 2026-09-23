import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ValidationError, parseWithSchema } from "@openbeatz/integration-core";
import { createOdooClient, OdooApiError, type OdooClient } from "@openbeatz/odoo-client";
import { z } from "zod";
import { createOdooMcpServer } from "../server/mcp-server.js";
import { odooToolPolicySchema, type OdooToolPolicy } from "../models/index.js";

const maxRequestBytes = 1_048_576;
const logLevels = ["debug", "info", "warn", "error"] as const;
type LogLevel = (typeof logLevels)[number];

export interface OdooMcpBridgeConfig {
  readonly port: number;
  readonly odooUrl: string;
  readonly odooDatabase: string;
  readonly odooLogin: string;
  readonly odooCredential: string;
  readonly odooRequestTimeoutMs: number;
  readonly gatewayBearerToken: string;
  readonly previousGatewayBearerToken?: string;
  readonly policy: OdooToolPolicy;
  readonly logLevel: LogLevel;
}

export interface OdooMcpBridgeOptions {
  readonly config: OdooMcpBridgeConfig;
  readonly client?: OdooClient;
  readonly writeLog?: (entry: Readonly<Record<string, unknown>>) => void;
}

const bridgeConfigSchema = z.object({
  port: z.number().int().min(1).max(65_535),
  odooUrl: z.string().url(),
  odooDatabase: z.string().trim().min(1),
  odooLogin: z.string().trim().min(1),
  odooCredential: z.string().min(1),
  odooRequestTimeoutMs: z.number().int().positive().max(300_000),
  gatewayBearerToken: z.string().min(32),
  previousGatewayBearerToken: z.string().min(32).optional(),
  policy: odooToolPolicySchema,
  logLevel: z.enum(logLevels)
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
      odooUrl: environment.ODOO_URL,
      odooDatabase: environment.ODOO_DATABASE,
      odooLogin: environment.ODOO_LOGIN,
      odooCredential: environment.ODOO_CREDENTIAL,
      odooRequestTimeoutMs: timeout,
      gatewayBearerToken: environment.MCP_GATEWAY_BEARER_TOKEN,
      previousGatewayBearerToken: environment.MCP_GATEWAY_PREVIOUS_BEARER_TOKEN,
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
  return providedBytes.length === expectedBytes.length && timingSafeEqual(providedBytes, expectedBytes);
};

export const isBridgeAuthorized = (
  authorization: string | undefined,
  config: Pick<OdooMcpBridgeConfig, "gatewayBearerToken" | "previousGatewayBearerToken">
): boolean => {
  const value = authorization?.match(/^Bearer (.+)$/i)?.[1];
  return (
    bearerMatches(value, config.gatewayBearerToken) ||
    (config.previousGatewayBearerToken !== undefined &&
      bearerMatches(value, config.previousGatewayBearerToken))
  );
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
      "# TYPE openbeatz_odoo_mcp_requests_total counter"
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

const json = (response: ServerResponse, status: number, payload: unknown): void => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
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
  const config = parseWithSchema(bridgeConfigSchema, options.config, "Odoo MCP bridge configuration") as OdooMcpBridgeConfig;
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
  const writeLog = options.writeLog ?? ((entry) => process.stdout.write(`${JSON.stringify(entry)}\n`));
  const log = (level: LogLevel, event: string, correlationId: string, extra: Readonly<Record<string, unknown>> = {}) =>
    writeLog({ timestamp: new Date().toISOString(), level, event, correlationId, ...extra });

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const correlationId = correlationIdFor(request);
    const startedAt = Date.now();
    const finish = (outcome: string, status: number, extra: Readonly<Record<string, unknown>> = {}) => {
      metrics.increment("openbeatz_odoo_mcp_requests_total", { outcome, status: String(status) });
      log("info", "http.request", correlationId, { outcome, status, durationMs: Date.now() - startedAt, ...extra });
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
        finish("odoo_error", 503, { errorKind: error instanceof OdooApiError ? error.kind : "unknown" });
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
    if (!isBridgeAuthorized(request.headers.authorization, config)) {
      metrics.increment("openbeatz_odoo_mcp_authorization_failures_total");
      json(response, 401, { error: "unauthorized" });
      finish("unauthorized", 401);
      return;
    }
    try {
      const body = await requestBody(request);
      const server = createOdooMcpServer(client, { policy: config.policy });
      const transport = new StreamableHTTPServerTransport();
      // SDK 1.30 declarations predate exactOptionalPropertyTypes; runtime transport is compatible.
      await server.connect(transport as unknown as Transport);
      await transport.handleRequest(request, response, body);
      await transport.close();
      await server.close();
      finish("ok", response.statusCode || 200);
    } catch (error) {
      const errorKind = error instanceof OdooApiError ? error.kind : error instanceof ValidationError ? "validation" : "internal";
      metrics.increment("openbeatz_odoo_mcp_failures_total", { kind: errorKind });
      if (!response.headersSent) json(response, error instanceof ValidationError ? 400 : 500, { error: "request_failed" });
      finish(errorKind, response.statusCode || 500, { errorKind });
    }
  };

  const server = createServer((request, response) => void handler(request, response));
  return {
    server,
    config,
    listen: (): Promise<Server> =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(config.port, () => {
          server.off("error", reject);
          writeLog({ timestamp: new Date().toISOString(), level: "info", event: "bridge.listening", port: config.port });
          resolve(server);
        });
      })
  };
};

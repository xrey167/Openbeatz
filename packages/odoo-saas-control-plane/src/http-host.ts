import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ValidationError as ValidationErrorValue } from "@openbeatz/integration-core";
import {
  authenticateBearer,
  bearerAuthenticationChallenge,
  BearerAuthenticationError,
  type AccessTokenVerifier
} from "@openbeatz/sso-client";
import type { WebhookSignal, WebhookSignalQueue } from "./contracts.js";
import { webhookSignalSchema } from "./contracts.js";
import type { OdooSaasControlPlane } from "./control-plane.js";

export interface ConnectPortalAuthenticator {
  authenticate(authorization: string | undefined): Promise<{ readonly subject: string }>;
}

/** Adapts the existing OpenBeatz OIDC verifier to the Connect Portal boundary. */
export const createOidcConnectPortalAuthenticator = (
  verifier: Pick<AccessTokenVerifier, "verify">
): ConnectPortalAuthenticator => ({
  authenticate: async (authorization) => {
    const identity = await authenticateBearer(authorization, (token) => verifier.verify(token));
    return { subject: identity.subject };
  }
});

export interface OdooSaasControlPlaneHttpOptions {
  readonly controlPlane: OdooSaasControlPlane;
  readonly signalQueue: WebhookSignalQueue;
  /** Random per-automation path secret. It must come from the deployment secret manager. */
  readonly studioWebhookSecret: string;
  readonly connectAuthenticator: ConnectPortalAuthenticator;
  readonly maximumRequestBytes?: number;
  /** Returns false until durable initialization completes. It must not perform network I/O. */
  readonly isReady?: () => boolean;
}

const json = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(body));
};
const readJson = async (request: IncomingMessage, maximum: number): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk as Uint8Array);
    size += bytes.length;
    if (size > maximum)
      throw new ValidationErrorValue("Webhook request exceeds the configured size limit");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationErrorValue("Webhook request body must be JSON");
  }
};
const sameSecret = (candidate: string, secret: string): boolean => {
  const digest = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(candidate), digest(secret));
};
const routeParts = (request: IncomingMessage): readonly string[] =>
  new URL(request.url ?? "/", "http://control-plane.invalid").pathname.split("/").filter(Boolean);

/**
 * HTTP ingress with exactly three public behaviors: enqueue a Studio signal, begin an OAuth
 * connection, and complete/disconnect that connection. It never accepts Odoo data or AI prompts.
 */
export const createOdooSaasControlPlaneHttpServer = (options: OdooSaasControlPlaneHttpOptions) => {
  if (!options.studioWebhookSecret.trim()) throw new Error("Studio webhook secret is required");
  const maximum = options.maximumRequestBytes ?? 16_384;
  if (!Number.isInteger(maximum) || maximum < 256 || maximum > 1_048_576)
    throw new Error("maximumRequestBytes must be an integer between 256 and 1048576");
  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const parts = routeParts(request);
    try {
      if (request.method === "GET" && parts.length === 1 && parts[0] === "healthz")
        return json(response, 200, { status: "ok" });
      if (request.method === "GET" && parts.length === 1 && parts[0] === "readyz") {
        let ready = false;
        try {
          ready = options.isReady?.() ?? true;
        } catch {
          ready = false;
        }
        return json(response, ready ? 200 : 503, { status: ready ? "ready" : "not_ready" });
      }
      if (
        request.method === "POST" &&
        parts.length === 4 &&
        parts[0] === "v1" &&
        parts[1] === "webhooks" &&
        parts[2] === "odoo"
      ) {
        if (!sameSecret(parts[3] ?? "", options.studioWebhookSecret))
          return json(response, 404, { error: "not_found" });
        const signal = webhookSignalSchema.parse(await readJson(request, maximum));
        await options.signalQueue.enqueue(signal);
        return json(response, 202, { status: "accepted", eventId: signal.eventId });
      }
      if (
        request.method === "GET" &&
        parts.length === 4 &&
        parts[0] === "v1" &&
        parts[1] === "oauth" &&
        parts[2] === "callback" &&
        request.url !== undefined
      ) {
        const url = new URL(request.url, "http://control-plane.invalid");
        const result = await options.controlPlane.oauth.complete({
          state: url.searchParams.get("state") ?? "",
          code: url.searchParams.get("code") ?? "",
          expectedProviderCode: parts[3] ?? ""
        });
        return json(response, 200, { provider: result.providerCode, status: "connected" });
      }
      if (
        parts.length !== 4 ||
        parts[0] !== "v1" ||
        parts[1] !== "oauth" ||
        parts[2] !== "connections"
      )
        return json(response, 404, { error: "not_found" });
      const providerCode = parts[3] ?? "";
      if (request.method === "POST") {
        const caller = await options.connectAuthenticator.authenticate(
          request.headers.authorization
        );
        const result = await options.controlPlane.oauth.begin(caller.subject, providerCode);
        return json(response, 200, result);
      }
      if (request.method === "DELETE") {
        const caller = await options.connectAuthenticator.authenticate(
          request.headers.authorization
        );
        await options.controlPlane.oauth.disconnect(caller.subject, providerCode);
        return json(response, 204, {});
      }
      return json(response, 405, { error: "method_not_allowed" });
    } catch (error) {
      if (error instanceof BearerAuthenticationError) {
        response.writeHead(401, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "www-authenticate": bearerAuthenticationChallenge(error, "openbeatz-ai")
        });
        response.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      if (error instanceof ValidationErrorValue)
        return json(response, 400, { error: "invalid_request" });
      return json(response, 500, { error: "request_failed" });
    }
  };
  const server = createServer((request, response) => void handler(request, response));
  return { server, handler };
};

/** Worker entry point. A durable queue consumer invokes this after accepting the Studio signal. */
export const processOdooSaasWebhookSignal = (
  controlPlane: OdooSaasControlPlane,
  signal: WebhookSignal
): Promise<"processed" | "duplicate" | "in_progress" | "skipped"> =>
  controlPlane.processWebhook(signal);

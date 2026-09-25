import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { BearerAuthenticationError } from "@openbeatz/sso-client";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryWebhookSignalQueue } from "./contracts.js";
import { createOdooSaasControlPlaneHttpServer } from "./http-host.js";
import type { OdooSaasControlPlane } from "./control-plane.js";

const servers: { close(callback: (error?: Error) => void): void }[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error === undefined ? resolve() : reject(error)));
        })
    )
  );
});

describe("createOdooSaasControlPlaneHttpServer", () => {
  it("exposes only a non-sensitive liveness result at healthz", async () => {
    const { server } = createOdooSaasControlPlaneHttpServer({
      controlPlane: {} as OdooSaasControlPlane,
      signalQueue: new InMemoryWebhookSignalQueue(),
      studioWebhookSecret: "studio-secret-42",
      connectAuthenticator: { authenticate: () => Promise.resolve({ subject: "oidc-user" }) }
    });
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/healthz`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("reports readiness separately from liveness without probing an external system", async () => {
    let ready = false;
    const { server } = createOdooSaasControlPlaneHttpServer({
      controlPlane: {} as OdooSaasControlPlane,
      signalQueue: new InMemoryWebhookSignalQueue(),
      studioWebhookSecret: "studio-secret-42",
      connectAuthenticator: { authenticate: () => Promise.resolve({ subject: "oidc-user" }) },
      isReady: () => ready
    });
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const endpoint = `http://127.0.0.1:${address.port}/readyz`;

    const before = await fetch(endpoint);
    expect(before.status).toBe(503);
    await expect(before.json()).resolves.toEqual({ status: "not_ready" });

    ready = true;
    const after = await fetch(endpoint);
    expect(after.status).toBe(200);
    await expect(after.json()).resolves.toEqual({ status: "ready" });
  });

  it("accepts only the bounded secret Studio signal and queues it without processing Odoo data", async () => {
    const queue = new InMemoryWebhookSignalQueue();
    const { server } = createOdooSaasControlPlaneHttpServer({
      controlPlane: {} as OdooSaasControlPlane,
      signalQueue: queue,
      studioWebhookSecret: "studio-secret-42",
      connectAuthenticator: { authenticate: () => Promise.resolve({ subject: "oidc-user" }) }
    });
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const accepted = await fetch(`${baseUrl}/v1/webhooks/odoo/studio-secret-42`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        eventId: "event-1",
        model: "x_openbeatz_ai_request",
        recordId: 7,
        version: "3"
      })
    });
    expect(accepted.status).toBe(202);
    expect(queue.signals).toEqual([
      { eventId: "event-1", model: "x_openbeatz_ai_request", recordId: 7, version: "3" }
    ]);
    const rejected = await fetch(`${baseUrl}/v1/webhooks/odoo/wrong-secret`, {
      method: "POST",
      body: "{}"
    });
    expect(rejected.status).toBe(404);
    expect(queue.signals).toHaveLength(1);
  });

  it("maps an invalid Connect Portal bearer token to a sanitized 401 response", async () => {
    const { server } = createOdooSaasControlPlaneHttpServer({
      controlPlane: {} as OdooSaasControlPlane,
      signalQueue: new InMemoryWebhookSignalQueue(),
      studioWebhookSecret: "studio-secret-42",
      connectAuthenticator: {
        authenticate: () =>
          Promise.reject(new BearerAuthenticationError("invalid", "invalid_token"))
      }
    });
    servers.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/oauth/connections/example`, {
      method: "POST"
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
  });
});

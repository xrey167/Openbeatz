import { once } from "node:events";
import { createServer } from "node:http";
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  createOpenBeatzAiReferenceAgent,
  createUserInfoVerifier
} from "./openbeatz-ai-reference-agent.mjs";

const servers = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve)))
  );
});

const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  servers.push(server);
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
};

const request = (providerCode = "openai") => ({
  jsonrpc: "2.0",
  id: "request-1",
  method: "tools/call",
  params: {
    name: "openbeatz.agent.respond",
    arguments: {
      contractVersion: "1.0",
      requestId: "request-1",
      providerCode,
      capability: "campaign_assistance",
      messages: [{ role: "user", content: "What needs attention?" }],
      context: { campaign: { code: "campaign-1" }, audience: { total: 4, eligible: 3, blocked: 1 } }
    }
  }
});

describe("OpenBeatz AI reference MCP agent", () => {
  it("rejects an absent OAuth bearer token", async () => {
    const server = createOpenBeatzAiReferenceAgent({
      verifyBearer: async () => ({ subject: "user-1" })
    });
    const baseUrl = await listen(server);

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request())
    });

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
  });

  it("returns the versioned structured response after provider token verification", async () => {
    const verified = [];
    const server = createOpenBeatzAiReferenceAgent({
      verifyBearer: async (providerCode, token) => {
        verified.push({ providerCode, token });
        return { subject: "provider-user-1" };
      }
    });
    const baseUrl = await listen(server);

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer delegated-oauth-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(request())
    });

    assert.equal(response.status, 200);
    assert.deepEqual(verified, [{ providerCode: "openai", token: "delegated-oauth-token" }]);
    assert.deepEqual(await response.json(), {
      jsonrpc: "2.0",
      id: "request-1",
      result: {
        content: [
          { type: "text", text: "Reference agent accepted the aggregate campaign context." }
        ],
        structuredContent: {
          text: "Reference agent accepted the aggregate campaign context.",
          sources: [{ label: "server_authorized_campaign_context" }],
          suggestedActions: []
        }
      }
    });
  });

  it("can return the same JSON-RPC result as an SSE event", async () => {
    const server = createOpenBeatzAiReferenceAgent({
      responseTransport: "sse",
      verifyBearer: async () => ({ subject: "provider-user-1" })
    });
    const baseUrl = await listen(server);

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer delegated-oauth-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(request())
    });

    assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
    assert.match(await response.text(), /"structuredContent"/);
  });

  it("rejects restricted fields before invoking the token verifier", async () => {
    let verifierWasCalled = false;
    const server = createOpenBeatzAiReferenceAgent({
      verifyBearer: async () => {
        verifierWasCalled = true;
        return { subject: "provider-user-1" };
      }
    });
    const baseUrl = await listen(server);
    const body = request();
    body.params.arguments.context.email = "must-not-leave-odoo@example.test";

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer delegated-oauth-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "restricted_context" });
    assert.equal(verifierWasCalled, false);
  });

  it("rejects raw contact data in a message before invoking the token verifier", async () => {
    let verifierWasCalled = false;
    const server = createOpenBeatzAiReferenceAgent({
      verifyBearer: async () => {
        verifierWasCalled = true;
        return { subject: "provider-user-1" };
      }
    });
    const baseUrl = await listen(server);
    const body = request();
    body.params.arguments.messages[0].content = "Email attendee@example.test about this campaign.";

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer delegated-oauth-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "restricted_message" });
    assert.equal(verifierWasCalled, false);
  });

  it("rejects an empty message list before invoking the token verifier", async () => {
    let verifierWasCalled = false;
    const server = createOpenBeatzAiReferenceAgent({
      verifyBearer: async () => {
        verifierWasCalled = true;
        return { subject: "provider-user-1" };
      }
    });
    const baseUrl = await listen(server);
    const body = request();
    body.params.arguments.messages = [];

    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer delegated-oauth-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_request" });
    assert.equal(verifierWasCalled, false);
  });

  it("times out a non-responsive UserInfo endpoint", async () => {
    let receivedSignal;
    const verifier = createUserInfoVerifier(
      { openai: "https://userinfo.example.test/me" },
      {
        fetchImpl: async (_endpoint, { signal }) => {
          receivedSignal = signal;
          return new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
        },
        timeoutMs: 20
      }
    );

    assert.equal(await verifier("openai", "delegated-oauth-token"), null);
    assert.equal(receivedSignal.aborted, true);
  });
});

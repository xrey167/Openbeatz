import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditSink } from "@openbeatz/integration-core";
import {
  CampaignProviderDispatcher,
  InMemoryOdooIdentityDirectory,
  InMemoryOAuthTransactionStore,
  InMemoryProviderConnectionStore,
  InMemorySignalIdempotencyStore,
  OdooSaasControlPlane,
  OdooSaasCampaignGateway,
  OAuthConnectionService,
  connectionMetadataStore,
  connectionSecretStore,
  parseOdooSaasPolicy,
  type CampaignAgent,
  type ControlPlaneDependencies,
  type ProviderOAuthClient
} from "./index.js";

const provider = {
  code: "example",
  authorizationUrl: "https://provider.example.test/authorize",
  tokenUrl: "https://provider.example.test/token",
  userinfoUrl: "https://provider.example.test/userinfo",
  issuer: "https://provider.example.test",
  jwksUrl: "https://provider.example.test/jwks",
  revocationUrl: "https://provider.example.test/revoke",
  clientId: "openbeatz-control-plane",
  redirectUri: "https://ai.openbeatz.example.test/v1/oauth/callback/example",
  scopes: ["openid", "agent.respond"],
  capabilities: ["campaign_assistance"],
  priority: 10,
  health: "healthy" as const
};

const studioRequestFields = {
  requestCapabilityField: "x_studio_capability",
  requestCampaignField: "x_studio_mailing",
  requestStatusField: "x_studio_status",
  requestApprovalField: "x_studio_approval_status",
  requestProposalField: "x_studio_proposal",
  requestEvidenceField: "x_studio_evidence",
  requestSuggestedActionsField: "x_studio_suggested_actions",
  requestProviderField: "x_studio_provider",
  requestCorrelationField: "x_studio_correlation_id"
};

const createStudioPolicy = (input: { readonly campaignFields: readonly string[] }) =>
  parseOdooSaasPolicy({ ...studioRequestFields, ...input });

class CapturingAuditSink implements AuditSink {
  public readonly events: AuditEvent[] = [];
  public record(event: AuditEvent): Promise<void> {
    this.events.push(event);
    return Promise.resolve();
  }
}

const createDependencies = () => {
  const identities = new InMemoryOdooIdentityDirectory();
  const connectionStore = new InMemoryProviderConnectionStore();
  const audit = new CapturingAuditSink();
  const calls: unknown[] = [];
  const agent: CampaignAgent = {
    respond: (input) =>
      Promise.resolve({
        text: `Proposal for ${String(input.context.state)}`,
        evidence: [{ title: "Campaign brief", url: "https://evidence.example.test/brief" }],
        suggestedActions: []
      })
  };
  const oauth: ProviderOAuthClient = {
    exchangeAuthorizationCode: () =>
      Promise.resolve({
        providerSubject: "provider-user-7",
        scopes: ["openid", "agent.respond"],
        tokens: {
          accessToken: "provider-access",
          refreshToken: "provider-refresh",
          expiresAt: Date.now() + 3_600_000
        }
      }),
    refresh: () =>
      Promise.resolve({
        accessToken: "refreshed",
        refreshToken: "provider-refresh",
        expiresAt: Date.now() + 3_600_000
      }),
    revoke: () => Promise.resolve()
  };
  const dependencies: ControlPlaneDependencies = {
    providers: [provider],
    odoo: {
      execute: <T>(request: { readonly model: string; readonly method: string }) => {
        calls.push(request);
        if (request.model === "x_openbeatz_ai_request" && request.method === "read")
          return Promise.resolve([
            {
              x_studio_capability: "campaign_assistance",
              x_studio_mailing: [42, "Launch"],
              x_studio_status: "queued",
              create_uid: [9, "Admin"]
            }
          ] as T);
        if (request.model === "mailing.mailing" && request.method === "read")
          return Promise.resolve([{ state: "draft", total: 450, recipients: [1, 2, 3] }] as T);
        if (request.model === "x_openbeatz_ai_request" && request.method === "write")
          return Promise.resolve(true as T);
        throw new Error("Unexpected Odoo operation");
      }
    },
    policy: createStudioPolicy({ campaignFields: ["state", "total"] }),
    identities,
    connections: connectionMetadataStore(connectionStore),
    tokenSecrets: connectionSecretStore(connectionStore),
    transactions: new InMemoryOAuthTransactionStore(),
    signalStore: new InMemorySignalIdempotencyStore(),
    oauth,
    agent,
    audit,
    createRandom: (() => {
      let sequence = 0;
      return () => `random-${++sequence}`;
    })()
  };
  return { dependencies, identities, audit, calls };
};

describe("OAuthConnectionService", () => {
  it("uses server-side PKCE state and stores provider tokens only through the secret store", async () => {
    const { dependencies, identities } = createDependencies();
    await identities.upsert({
      oidcSubject: "oidc-user-9",
      odooUserId: 9,
      odooLogin: "admin@example.test"
    });
    const service = new OAuthConnectionService(dependencies);
    const start = await service.begin("oidc-user-9", "example");
    const url = new URL(start.authorizationUrl);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe("random-1");
    await expect(
      service.complete({
        state: "random-1",
        code: "wrong-callback-route",
        expectedProviderCode: "another-provider"
      })
    ).rejects.toThrow("OAuth state");
    await expect(
      service.complete({
        state: "random-1",
        code: "provider-code",
        expectedProviderCode: "example"
      })
    ).resolves.toMatchObject({
      oidcSubject: "oidc-user-9",
      providerCode: "example"
    });
    await expect(service.complete({ state: "random-1", code: "replayed" })).rejects.toThrow(
      "OAuth state"
    );
  });

  it("does not start an OAuth flow for an unmapped company identity", async () => {
    const { dependencies } = createDependencies();
    const service = new OAuthConnectionService(dependencies);
    await expect(service.begin("unmapped-oidc-user", "example")).rejects.toThrow(
      "identity mapping"
    );
  });
});

describe("OdooSaasControlPlane", () => {
  it("rejects sensitive or unapproved campaign fields even when an administrator lists them in policy", () => {
    expect(() => createStudioPolicy({ campaignFields: ["state", "recipient_ids"] })).toThrow(
      "prohibits non-aggregate"
    );
    expect(() => createStudioPolicy({ campaignFields: ["state", "recipient_count"] })).toThrow(
      "does not allow campaign field"
    );
    expect(() => createStudioPolicy({ campaignFields: ["state", "owner_id"] })).toThrow(
      "prohibits non-aggregate"
    );
    expect(() => createStudioPolicy({ campaignFields: ["state", "subject"] })).toThrow(
      "prohibits non-aggregate"
    );
    expect(() => createStudioPolicy({ campaignFields: ["name"] })).toThrow(
      "does not allow campaign field"
    );
  });

  it("fails closed when an allowed field returns nested Odoo data", async () => {
    const gateway = new OdooSaasCampaignGateway(
      {
        execute: <T>() => Promise.resolve([{ state: [9, "A relation"] }] as T)
      },
      createStudioPolicy({ campaignFields: ["state"] })
    );
    await expect(gateway.loadCampaignContext(42)).rejects.toThrow("not an aggregate scalar");
  });

  it("loads only allow-listed aggregate fields and writes a proposal without a business action", async () => {
    const { dependencies, identities, calls, audit } = createDependencies();
    await identities.upsert({
      oidcSubject: "oidc-user-9",
      odooUserId: 9,
      odooLogin: "admin@example.test"
    });
    const oauth = new OAuthConnectionService(dependencies);
    await oauth.begin("oidc-user-9", "example");
    await oauth.complete({ state: "random-1", code: "provider-code" });
    const controlPlane = new OdooSaasControlPlane(dependencies);
    await expect(
      controlPlane.processWebhook({
        eventId: "event-1",
        model: "x_openbeatz_ai_request",
        recordId: 11,
        version: "1"
      })
    ).resolves.toBe("processed");
    await expect(
      controlPlane.processWebhook({
        eventId: "event-1",
        model: "x_openbeatz_ai_request",
        recordId: 11,
        version: "1"
      })
    ).resolves.toBe("duplicate");
    expect(calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          model: "mailing.mailing",
          method: "read",
          kwargs: { ids: [42], fields: ["state", "total"] }
        }),
        expect.objectContaining({ model: "x_openbeatz_ai_request", method: "write" })
      ])
    );
    const write = calls.find((value) => (value as { method?: string }).method === "write") as {
      kwargs: { values: Record<string, unknown> };
    };
    expect(write.kwargs.values).toMatchObject({
      x_studio_status: "proposed",
      x_studio_approval_status: "pending",
      x_studio_provider: "example",
      x_studio_suggested_actions: "[]"
    });
    expect(JSON.stringify(calls)).not.toContain("recipients");
    expect(audit.events.some((event) => event.outcome === "succeeded")).toBe(true);
  });

  it("fails closed when the requester has no approved OIDC identity mapping", async () => {
    const { dependencies, calls } = createDependencies();
    const controlPlane = new OdooSaasControlPlane(dependencies);
    await expect(
      controlPlane.processWebhook({
        eventId: "event-2",
        model: "x_openbeatz_ai_request",
        recordId: 11,
        version: "1"
      })
    ).rejects.toThrow("identity mapping");
    expect(calls.some((value) => (value as { method?: string }).method === "write")).toBe(false);
  });

  it("uses the next healthy connected provider after a provider failure", async () => {
    const { dependencies } = createDependencies();
    const second = { ...provider, code: "backup", priority: 20 };
    const stores = new InMemoryProviderConnectionStore();
    const connections = connectionMetadataStore(stores);
    const tokenSecrets = connectionSecretStore(stores);
    const fallbackDependencies: ControlPlaneDependencies = {
      ...dependencies,
      providers: [provider, second],
      connections,
      tokenSecrets,
      agent: {
        respond: (input) => {
          if (input.provider.code === "example") throw new Error("provider unavailable");
          return Promise.resolve({ text: "backup proposal", evidence: [], suggestedActions: [] });
        }
      }
    };
    await connections.put({
      oidcSubject: "oidc-user",
      providerCode: "example",
      providerSubject: "p",
      scopes: ["openid", "agent.respond"],
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    await connections.put({
      oidcSubject: "oidc-user",
      providerCode: "backup",
      providerSubject: "p2",
      scopes: ["openid", "agent.respond"],
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    await tokenSecrets.put("oidc-user", "example", {
      accessToken: "first",
      expiresAt: Date.now() + 3_600_000
    });
    await tokenSecrets.put("oidc-user", "backup", {
      accessToken: "second",
      expiresAt: Date.now() + 3_600_000
    });
    const dispatcher = new CampaignProviderDispatcher(
      fallbackDependencies,
      new OAuthConnectionService(fallbackDependencies)
    );
    await expect(
      dispatcher.respond({
        oidcSubject: "oidc-user",
        capability: "campaign_assistance",
        correlationId: "corr-1",
        context: { total: 10 }
      })
    ).resolves.toMatchObject({ provider: "backup" });
  });
});

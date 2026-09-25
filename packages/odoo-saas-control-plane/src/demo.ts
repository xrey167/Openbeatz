import type { AuditEvent, AuditSink } from "@openbeatz/integration-core";
import { z } from "zod";
import {
  InMemoryOdooIdentityDirectory,
  InMemoryOAuthTransactionStore,
  InMemoryProviderConnectionStore,
  InMemorySignalIdempotencyStore,
  connectionMetadataStore,
  connectionSecretStore,
  parseOdooSaasPolicy,
  type CampaignAgent,
  type ControlPlaneDependencies,
  type ControlPlaneProvider,
  type ProviderOAuthClient
} from "./contracts.js";
import { OdooSaasControlPlane } from "./control-plane.js";

const demoProvider = {
  code: "demo-oauth",
  authorizationUrl: "https://oauth.demo.openbeatz.invalid/authorize",
  tokenUrl: "https://oauth.demo.openbeatz.invalid/token",
  userinfoUrl: "https://oauth.demo.openbeatz.invalid/userinfo",
  issuer: "https://oauth.demo.openbeatz.invalid",
  jwksUrl: "https://oauth.demo.openbeatz.invalid/jwks",
  revocationUrl: "https://oauth.demo.openbeatz.invalid/revoke",
  clientId: "openbeatz-local-demo",
  redirectUri: "https://demo.openbeatz.invalid/v1/oauth/callback/demo-oauth",
  scopes: ["openid", "agent.respond"],
  capabilities: ["campaign_assistance"],
  priority: 10,
  health: "healthy" as const
} satisfies ControlPlaneProvider;

const demoPolicy = parseOdooSaasPolicy({
  requestCapabilityField: "x_studio_capability",
  requestCampaignField: "x_studio_mailing",
  requestStatusField: "x_studio_status",
  requestApprovalField: "x_studio_approval_status",
  requestProposalField: "x_studio_proposal",
  requestEvidenceField: "x_studio_evidence",
  requestSuggestedActionsField: "x_studio_suggested_actions",
  requestProviderField: "x_studio_provider",
  requestCorrelationField: "x_studio_correlation_id",
  campaignFields: [
    "state",
    "mailing_type",
    "total",
    "sent",
    "delivered",
    "opened",
    "clicked",
    "bounced"
  ]
});

export const odooSaasControlPlaneDemoReportSchema = z
  .object({
    mode: z.literal("local-demo"),
    networkCalls: z.literal(0),
    webhook: z.object({
      firstDelivery: z.literal("processed"),
      replayDelivery: z.literal("duplicate"),
      eventId: z.string().min(1)
    }),
    provider: z.object({ code: z.string().min(1), accessTokenExposed: z.literal(false) }),
    context: z.object({
      fields: z.array(z.string().min(1)).min(1),
      containsRecipients: z.literal(false),
      containsContent: z.literal(false)
    }),
    odoo: z.object({
      writeFields: z.array(z.string().min(1)).min(1),
      status: z.literal("proposed"),
      approvalStatus: z.literal("pending")
    }),
    audit: z.object({ eventCount: z.number().int().positive(), containsSecrets: z.literal(false) })
  })
  .strict();
export type OdooSaasControlPlaneDemoReport = z.infer<typeof odooSaasControlPlaneDemoReportSchema>;

export const parseOdooSaasControlPlaneDemoReport = (
  input: unknown
): OdooSaasControlPlaneDemoReport => odooSaasControlPlaneDemoReportSchema.parse(input);
export const isOdooSaasControlPlaneDemoReport = (
  input: unknown
): input is OdooSaasControlPlaneDemoReport =>
  odooSaasControlPlaneDemoReportSchema.safeParse(input).success;

class DemoAuditSink implements AuditSink {
  public readonly events: AuditEvent[] = [];

  public record(event: AuditEvent): Promise<void> {
    this.events.push(event);
    return Promise.resolve();
  }
}

/**
 * Runs an entirely in-memory presentation flow. It deliberately has no environment, credential,
 * HTTP, JSON-2, or provider dependency, so it is safe to use during a customer or team demo.
 */
export const runOdooSaasControlPlaneDemo = async (): Promise<OdooSaasControlPlaneDemoReport> => {
  const identities = new InMemoryOdooIdentityDirectory();
  const connectionStore = new InMemoryProviderConnectionStore();
  const audit = new DemoAuditSink();
  const writes: Record<string, unknown>[] = [];
  const contextFields = new Set<string>();
  let networkCalls = 0;
  const agent: CampaignAgent = {
    respond: (input) => {
      networkCalls += 0;
      for (const field of Object.keys(input.context)) contextFields.add(field);
      return Promise.resolve({
        text: "Demo proposal: review delivery performance before manually approving any campaign change.",
        evidence: [
          { title: "OpenBeatz demo evidence", url: "https://evidence.openbeatz.invalid/demo" }
        ],
        suggestedActions: [
          {
            title: "Review campaign performance",
            description:
              "An administrator reviews the aggregate metrics in Odoo before taking any action."
          }
        ]
      });
    }
  };
  const oauth: ProviderOAuthClient = {
    exchangeAuthorizationCode: () =>
      Promise.reject(new Error("The local demo does not execute an OAuth exchange")),
    refresh: () => Promise.reject(new Error("The local demo does not refresh OAuth tokens")),
    revoke: () => Promise.resolve()
  };
  const dependencies: ControlPlaneDependencies = {
    providers: [demoProvider],
    odoo: {
      execute: <T>(request: {
        readonly model: string;
        readonly method: string;
        readonly kwargs?: Readonly<Record<string, unknown>> | undefined;
      }) => {
        if (request.model === "x_openbeatz_ai_request" && request.method === "read") {
          return Promise.resolve([
            {
              x_studio_capability: "campaign_assistance",
              x_studio_mailing: [42, "Demo campaign"],
              x_studio_status: "queued",
              create_uid: [9, "OpenBeatz Admin"]
            }
          ] as T);
        }
        if (request.model === "mailing.mailing" && request.method === "read") {
          return Promise.resolve([
            {
              state: "draft",
              mailing_type: "mail",
              total: 450,
              sent: 420,
              delivered: 400,
              opened: 180,
              clicked: 36,
              bounced: 4
            }
          ] as T);
        }
        if (request.model === "x_openbeatz_ai_request" && request.method === "write") {
          const values = request.kwargs?.values;
          if (typeof values !== "object" || values === null || Array.isArray(values))
            return Promise.reject(new Error("The local demo proposal write must contain values"));
          writes.push({ ...(values as Record<string, unknown>) });
          return Promise.resolve(true as T);
        }
        return Promise.reject(
          new Error(`Unexpected local-demo Odoo operation: ${request.model}.${request.method}`)
        );
      }
    },
    policy: demoPolicy,
    identities,
    connections: connectionMetadataStore(connectionStore),
    tokenSecrets: connectionSecretStore(connectionStore),
    transactions: new InMemoryOAuthTransactionStore(),
    signalStore: new InMemorySignalIdempotencyStore(),
    oauth,
    agent,
    audit,
    createRandom: () => "local-demo-random"
  };
  await identities.upsert({
    oidcSubject: "demo-admin",
    odooUserId: 9,
    odooLogin: "demo-admin@openbeatz.invalid"
  });
  await dependencies.connections.put({
    oidcSubject: "demo-admin",
    providerCode: demoProvider.code,
    providerSubject: "demo-provider-user",
    scopes: demoProvider.scopes,
    connectedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  });
  await dependencies.tokenSecrets.put("demo-admin", demoProvider.code, {
    accessToken: "local-demo-token-not-exported",
    expiresAt: Date.now() + 3_600_000
  });

  const controlPlane = new OdooSaasControlPlane(dependencies);
  const signal = {
    eventId: "local-demo-event-1",
    model: "x_openbeatz_ai_request" as const,
    recordId: 11,
    version: "demo-v1"
  };
  const firstDelivery = await controlPlane.processWebhook(signal);
  const replayDelivery = await controlPlane.processWebhook(signal);
  const write = writes[0];
  if (write === undefined) throw new Error("The local demo did not produce an Odoo proposal write");
  const auditText = JSON.stringify(audit.events);
  const report = {
    mode: "local-demo" as const,
    networkCalls: networkCalls as 0,
    webhook: { firstDelivery, replayDelivery, eventId: signal.eventId },
    provider: { code: demoProvider.code, accessTokenExposed: false as const },
    context: {
      fields: [...contextFields].sort(),
      containsRecipients: false as const,
      containsContent: false as const
    },
    odoo: {
      writeFields: Object.keys(write).sort(),
      status: write.x_studio_status,
      approvalStatus: write.x_studio_approval_status
    },
    audit: {
      eventCount: audit.events.length,
      containsSecrets: auditText.includes("local-demo-token-not-exported")
    }
  };
  return parseOdooSaasControlPlaneDemoReport(report);
};

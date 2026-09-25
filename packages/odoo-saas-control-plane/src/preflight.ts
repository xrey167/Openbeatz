import { z } from "zod";
import { type OdooSaasControlPlaneRuntimeConfig } from "./runtime.js";

const publicOrigin = (value: string): string => new URL(value).origin;

/**
 * Redacted deployment-readiness report. It deliberately has no field that can carry an Odoo key,
 * webhook secret, OAuth client secret, encryption key, or provider token.
 */
export const odooSaasControlPlanePreflightReportSchema = z
  .object({
    status: z.literal("ready"),
    odoo: z
      .object({
        origin: z.string().url(),
        databaseConfigured: z.boolean(),
        transport: z.enum(["json2", "native-mcp"]),
        transportCredentialConfigured: z.literal(true)
      })
      .strict(),
    connectPortal: z
      .object({
        oidcIssuer: z.string().url(),
        audienceConfigured: z.literal(true),
        identityMappingCount: z.number().int().nonnegative()
      })
      .strict(),
    providers: z
      .array(
        z
          .object({
            code: z.string().min(1),
            health: z.enum(["healthy", "disabled"]),
            priority: z.number().int(),
            capabilities: z.array(z.string().min(1)).min(1)
          })
          .strict()
      )
      .min(1),
    agent: z
      .object({ endpointOrigin: z.string().url(), allowedHostCount: z.number().int().positive() })
      .strict(),
    webhook: z
      .object({
        secretConfigured: z.literal(true),
        maximumRequestBytes: z.number().int().positive()
      })
      .strict(),
    storage: z
      .object({
        encryptionKeyConfigured: z.literal(true),
        workerPollMs: z.number().int().positive(),
        workerBatchSize: z.number().int().positive(),
        workerLeaseMs: z.number().int().positive()
      })
      .strict(),
    policy: z
      .object({
        campaignFields: z.array(z.string().min(1)).min(1),
        maximumContextBytes: z.number().int().positive(),
        writableRequestFields: z.array(z.string().min(1)).min(1)
      })
      .strict()
  })
  .strict();

export type OdooSaasControlPlanePreflightReport = z.infer<
  typeof odooSaasControlPlanePreflightReportSchema
>;

export const parseOdooSaasControlPlanePreflightReport = (
  input: unknown
): OdooSaasControlPlanePreflightReport => odooSaasControlPlanePreflightReportSchema.parse(input);

export const isOdooSaasControlPlanePreflightReport = (
  input: unknown
): input is OdooSaasControlPlanePreflightReport =>
  odooSaasControlPlanePreflightReportSchema.safeParse(input).success;

/**
 * Converts already-validated runtime configuration into a human- and CI-readable readiness
 * report. This is intentionally offline: calling it must not open a database, contact Odoo, or
 * contact an OAuth provider or MCP agent.
 */
export const createOdooSaasControlPlanePreflightReport = (
  config: OdooSaasControlPlaneRuntimeConfig
): OdooSaasControlPlanePreflightReport =>
  parseOdooSaasControlPlanePreflightReport({
    status: "ready",
    odoo: {
      origin: publicOrigin(config.odooUrl),
      databaseConfigured: config.odooDatabase !== undefined,
      transport: config.odooTransport,
      transportCredentialConfigured: true
    },
    connectPortal: {
      oidcIssuer: publicOrigin(config.oidcIssuer),
      audienceConfigured: true,
      identityMappingCount: config.identityMappings.length
    },
    providers: config.providers.map((provider) => ({
      code: provider.code,
      health: provider.health,
      priority: provider.priority,
      capabilities: [...provider.capabilities]
    })),
    agent: {
      endpointOrigin: publicOrigin(config.agentEndpoint),
      allowedHostCount: config.agentAllowedHosts.length
    },
    webhook: {
      secretConfigured: true,
      maximumRequestBytes: config.maxWebhookRequestBytes
    },
    storage: {
      encryptionKeyConfigured: true,
      workerPollMs: config.workerPollMs,
      workerBatchSize: config.workerBatchSize,
      workerLeaseMs: config.workerLeaseMs
    },
    policy: {
      campaignFields: [...config.policy.campaignFields],
      maximumContextBytes: config.policy.maximumContextBytes,
      writableRequestFields: [
        config.policy.requestStatusField,
        config.policy.requestApprovalField,
        config.policy.requestProposalField,
        config.policy.requestEvidenceField,
        config.policy.requestSuggestedActionsField,
        config.policy.requestProviderField,
        config.policy.requestCorrelationField
      ]
    }
  });

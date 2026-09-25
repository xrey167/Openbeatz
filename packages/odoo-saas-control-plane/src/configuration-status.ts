import { z } from "zod";

const configurationSectionSchema = z
  .object({
    configured: z.boolean(),
    missing: z.array(z.string().min(1)),
    invalid: z.array(z.string().min(1))
  })
  .strict();

const configurationStatusSchema = z
  .object({
    status: z.enum(["ready_for_preflight", "incomplete"]),
    transport: z.enum(["json2", "native-mcp", "invalid"]),
    sections: z
      .object({
        odoo: configurationSectionSchema,
        oidc: configurationSectionSchema,
        webhook: configurationSectionSchema,
        storage: configurationSectionSchema,
        identities: configurationSectionSchema,
        providers: configurationSectionSchema,
        policy: configurationSectionSchema,
        agent: configurationSectionSchema
      })
      .strict()
  })
  .strict();

export type OdooSaasControlPlaneConfigurationStatus = z.infer<typeof configurationStatusSchema>;

export const parseOdooSaasControlPlaneConfigurationStatus = (
  input: unknown
): OdooSaasControlPlaneConfigurationStatus => configurationStatusSchema.parse(input);

export const isOdooSaasControlPlaneConfigurationStatus = (
  input: unknown
): input is OdooSaasControlPlaneConfigurationStatus =>
  configurationStatusSchema.safeParse(input).success;

type Environment = Readonly<Record<string, string | undefined>>;
type SectionName = keyof OdooSaasControlPlaneConfigurationStatus["sections"];

const isPresent = (value: string | undefined): boolean => (value?.trim().length ?? 0) !== 0;

const jsonIsValid = (value: string | undefined): boolean => {
  if (!isPresent(value)) return false;
  try {
    JSON.parse(value!);
    return true;
  } catch {
    return false;
  }
};

const section = (missing: readonly string[], invalid: readonly string[] = []) => ({
  configured: missing.length === 0 && invalid.length === 0,
  missing: [...missing],
  invalid: [...invalid]
});

/**
 * Reports only configuration shape and variable names. It never parses or serializes a secret
 * value and makes no database, Odoo, OIDC, OAuth-provider, or MCP request.
 */
export const inspectOdooSaasControlPlaneConfiguration = (
  environment: Environment = process.env
): OdooSaasControlPlaneConfigurationStatus => {
  const requestedTransport = environment.OPENBEATZ_ODOO_TRANSPORT ?? "json2";
  const transport =
    requestedTransport === "json2" || requestedTransport === "native-mcp"
      ? requestedTransport
      : "invalid";
  const credentialName =
    transport === "native-mcp" ? "OPENBEATZ_ODOO_MCP_TOKEN" : "OPENBEATZ_ODOO_BOT_API_KEY";
  const mcpCredentialPresent =
    isPresent(environment.OPENBEATZ_ODOO_MCP_TOKEN) ||
    isPresent(environment.OpenBeatz_AI_Bot_API_KEY_MCP);
  const sections: OdooSaasControlPlaneConfigurationStatus["sections"] = {
    odoo: section(
      [
        ...(isPresent(environment.OPENBEATZ_ODOO_URL) ? [] : ["OPENBEATZ_ODOO_URL"]),
        ...(transport === "invalid"
          ? []
          : transport === "native-mcp"
            ? mcpCredentialPresent
              ? []
              : [credentialName]
            : isPresent(environment.OPENBEATZ_ODOO_BOT_API_KEY)
              ? []
              : [credentialName])
      ],
      transport === "invalid" ? ["OPENBEATZ_ODOO_TRANSPORT"] : []
    ),
    oidc: section([
      ...(isPresent(environment.OPENBEATZ_OIDC_ISSUER) ? [] : ["OPENBEATZ_OIDC_ISSUER"]),
      ...(isPresent(environment.OPENBEATZ_OIDC_AUDIENCE) ? [] : ["OPENBEATZ_OIDC_AUDIENCE"])
    ]),
    webhook: section(
      isPresent(environment.OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET)
        ? []
        : ["OPENBEATZ_AI_STUDIO_WEBHOOK_SECRET"]
    ),
    storage: section([
      ...(isPresent(environment.OPENBEATZ_AI_STORAGE_PATH) ? [] : ["OPENBEATZ_AI_STORAGE_PATH"]),
      ...(isPresent(environment.OPENBEATZ_AI_DATA_KEY_ID) ? [] : ["OPENBEATZ_AI_DATA_KEY_ID"]),
      ...(isPresent(environment.OPENBEATZ_AI_DATA_KEY_BASE64)
        ? []
        : ["OPENBEATZ_AI_DATA_KEY_BASE64"])
    ]),
    identities: section(
      isPresent(environment.OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON)
        ? []
        : ["OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON"],
      isPresent(environment.OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON) &&
        !jsonIsValid(environment.OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON)
        ? ["OPENBEATZ_AI_IDENTITY_MAPPINGS_JSON"]
        : []
    ),
    providers: section(
      [
        ...(isPresent(environment.OPENBEATZ_AI_PROVIDERS_JSON)
          ? []
          : ["OPENBEATZ_AI_PROVIDERS_JSON"]),
        ...(isPresent(environment.OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON)
          ? []
          : ["OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON"])
      ],
      [
        ...(isPresent(environment.OPENBEATZ_AI_PROVIDERS_JSON) &&
        !jsonIsValid(environment.OPENBEATZ_AI_PROVIDERS_JSON)
          ? ["OPENBEATZ_AI_PROVIDERS_JSON"]
          : []),
        ...(isPresent(environment.OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON) &&
        !jsonIsValid(environment.OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON)
          ? ["OPENBEATZ_AI_PROVIDER_CLIENT_SECRETS_JSON"]
          : [])
      ]
    ),
    policy: section(
      isPresent(environment.OPENBEATZ_AI_ODOO_POLICY_JSON) ? [] : ["OPENBEATZ_AI_ODOO_POLICY_JSON"],
      isPresent(environment.OPENBEATZ_AI_ODOO_POLICY_JSON) &&
        !jsonIsValid(environment.OPENBEATZ_AI_ODOO_POLICY_JSON)
        ? ["OPENBEATZ_AI_ODOO_POLICY_JSON"]
        : []
    ),
    agent: section([
      ...(isPresent(environment.OPENBEATZ_AI_AGENT_ENDPOINT)
        ? []
        : ["OPENBEATZ_AI_AGENT_ENDPOINT"]),
      ...(isPresent(environment.OPENBEATZ_AI_AGENT_ALLOWED_HOSTS)
        ? []
        : ["OPENBEATZ_AI_AGENT_ALLOWED_HOSTS"])
    ])
  };
  const configured = (Object.keys(sections) as SectionName[]).every(
    (name) => sections[name].configured
  );
  return parseOdooSaasControlPlaneConfigurationStatus({
    status: configured ? "ready_for_preflight" : "incomplete",
    transport,
    sections
  });
};

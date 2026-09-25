import {
  createOdooClient,
  createOdooJson2Transport,
  OdooApiError,
  OdooJson2TransportError,
  OdooJsonRpcClientTransport,
  type OdooClientOptions,
  type OdooFetch,
  type OdooJson2Fetch,
  type OdooOperationRequest,
  type OdooTransport,
  parseOdooJsonValue,
  type OdooJsonValue
} from "@openbeatz/odoo-client";
import type { OdooMarketingIngestionGateway } from "@openbeatz/marketing-ingestion";

const operationArguments: Readonly<Record<string, readonly string[]>> = {
  "openbeatz.marketing.ingestion.ingest": ["event"],
  "openbeatz.marketing.sync.checkpoint.get_source_sync_capabilities": [],
  "openbeatz.marketing.sync.checkpoint.get_for_scope": ["source", "resource", "scope_key"],
  "openbeatz.marketing.sync.checkpoint.begin_scope": ["source", "resource", "scope_key"],
  "openbeatz.marketing.sync.checkpoint.commit_page": [
    "source",
    "resource",
    "scope_key",
    "cursor",
    "watermark",
    "counts",
    "complete",
    "lease_token"
  ],
  "openbeatz.marketing.sync.checkpoint.record_failure": [
    "source",
    "resource",
    "scope_key",
    "failure_class"
  ],
  "openbeatz.marketing.sync.checkpoint.acquire_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_seconds"
  ],
  "openbeatz.marketing.sync.checkpoint.renew_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_token",
    "lease_seconds"
  ],
  "openbeatz.marketing.sync.checkpoint.release_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_token"
  ]
};

export interface OdooMarketingAddonCapabilities {
  readonly contractVersion: 1;
}

export class OdooMarketingAddonCompatibilityError extends Error {
  public constructor(
    message = "OpenBeatz marketing addon contract version 1 is missing or incompatible"
  ) {
    super(message);
    this.name = "OdooMarketingAddonCompatibilityError";
  }
}

export const isOdooMarketingAddonCapabilities = (
  input: unknown
): input is OdooMarketingAddonCapabilities =>
  typeof input === "object" &&
  input !== null &&
  !Array.isArray(input) &&
  (input as Record<string, unknown>).contractVersion === 1;

export const parseOdooMarketingAddonCapabilities = (
  input: unknown
): OdooMarketingAddonCapabilities => {
  if (isOdooMarketingAddonCapabilities(input)) return { contractVersion: 1 };
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const contractVersion = (input as Record<string, unknown>).contractVersion;
    if (typeof contractVersion === "number") {
      throw new OdooMarketingAddonCompatibilityError(
        `OpenBeatz marketing addon contract version ${contractVersion} is not supported; expected version 1`
      );
    }
  }
  throw new OdooMarketingAddonCompatibilityError(
    "OpenBeatz marketing addon capabilities are invalid; expected contract version 1"
  );
};

const isMissingCapabilitiesMethod = (error: unknown): boolean =>
  error instanceof OdooApiError &&
  error.kind === "remote" &&
  error.remoteData?.name?.endsWith("AttributeError") === true &&
  error.message.includes("get_source_sync_capabilities");

export interface OdooMarketingVersionedGatewayOptions {
  readonly url: string;
  readonly apiKey: string;
  readonly database?: string | undefined;
  readonly login?: string | undefined;
  readonly requestTimeoutMs?: number | undefined;
  readonly fetch?: OdooFetch | undefined;
  readonly resolveMajorVersion?: (() => Promise<number>) | undefined;
  readonly createJsonRpc?: (() => OdooTransport) | undefined;
  readonly createJson2?: (() => OdooTransport) | undefined;
}

const majorVersionFrom = (version: unknown): number => {
  if (typeof version !== "string") throw new Error("Odoo server version is missing");
  const match = version.match(/^\s*(\d+)/);
  const major = match?.[1] === undefined ? undefined : Number(match[1]);
  if (major === undefined || !Number.isSafeInteger(major))
    throw new Error("Odoo server version is invalid");
  return major;
};

const adaptFetchForJson2 =
  (fetch: OdooFetch): OdooJson2Fetch =>
  async (url, init) => {
    const { signal, ...request } = init;
    return fetch(url, { ...request, ...(signal === undefined ? {} : { signal }) });
  };

const operationValues = (
  model: string,
  method: string,
  args: readonly unknown[],
  kwargs: Readonly<Record<string, unknown>>
): {
  readonly names: readonly string[];
  readonly positional: readonly OdooJsonValue[];
  readonly named: Readonly<Record<string, OdooJsonValue>>;
} => {
  const names = operationArguments[`${model}.${method}`];
  if (names === undefined) throw new TypeError("Odoo marketing operation is not allowed");
  if (args.length > 0 && Object.keys(kwargs).length > 0)
    throw new TypeError("Use either positional or named Odoo marketing arguments, not both");

  const values: Record<string, OdooJsonValue> = {};
  if (args.length > 0) {
    if (args.length !== names.length)
      throw new TypeError("Odoo marketing operation has an incomplete argument list");
    for (const [index, value] of args.entries()) {
      const name = names[index];
      if (name === undefined) throw new TypeError("Odoo marketing argument position is invalid");
      values[name] = parseOdooJsonValue(value);
    }
  } else {
    for (const [name, value] of Object.entries(kwargs)) {
      if (!names.includes(name)) throw new TypeError("Odoo marketing argument name is not allowed");
      values[name] = parseOdooJsonValue(value);
    }
  }
  if (Object.keys(values).length !== names.length)
    throw new TypeError("Odoo marketing operation is missing required arguments");
  const positional = names.map((name) => values[name]!);
  return { names, positional, named: values };
};

/** Selects only the supported Odoo transport while keeping the marketing call allowlist narrow. */
export class OdooMarketingVersionedGateway implements OdooMarketingIngestionGateway {
  private readonly resolveMajorVersion: () => Promise<number>;
  private majorVersionPromise: Promise<number> | undefined;
  private transportPromise: Promise<OdooTransport> | undefined;

  public constructor(private readonly options: OdooMarketingVersionedGatewayOptions) {
    this.resolveMajorVersion = options.resolveMajorVersion ?? (() => this.probeMajorVersion());
  }

  public async executeKw(
    model: string,
    method: string,
    args: readonly unknown[] = [],
    kwargs: Readonly<Record<string, unknown>> = {}
  ): Promise<unknown> {
    const values = operationValues(model, method, args, kwargs);
    const major = await this.discoverMajorVersion();
    const transport = await this.transportForMajor(major);
    const request: OdooOperationRequest =
      major === 19
        ? { model, method, kwargs: values.named }
        : { model, method, args: values.positional, kwargs: {} };
    return transport.execute(request);
  }

  public async getMarketingAddonCapabilities(): Promise<OdooMarketingAddonCapabilities> {
    const major = await this.discoverMajorVersion();
    if (major !== 19) {
      throw new OdooMarketingAddonCompatibilityError(
        `Odoo ${major} source sync currently requires the Odoo 19 OpenBeatz marketing addon series; transport support alone does not establish addon compatibility`
      );
    }

    let response: unknown;
    try {
      response = await this.executeKw(
        "openbeatz.marketing.sync.checkpoint",
        "get_source_sync_capabilities"
      );
    } catch (error) {
      if (error instanceof OdooJson2TransportError && error.status === 404) {
        throw new OdooMarketingAddonCompatibilityError(
          "Odoo JSON-2 returned HTTP 404 while checking the marketing addon contract. Verify the Odoo base URL and JSON-2 route, and confirm openbeatz_marketing_core is installed with source-sync contract version 1."
        );
      }
      if (isMissingCapabilitiesMethod(error)) {
        throw new OdooMarketingAddonCompatibilityError(
          "Required OpenBeatz marketing addon contract is missing. Install/update openbeatz_marketing_core and grant the integration user the Marketing Integrator group."
        );
      }
      throw error;
    }
    return parseOdooMarketingAddonCapabilities(response);
  }

  private async discoverMajorVersion(): Promise<number> {
    const attempt = (this.majorVersionPromise ??= Promise.resolve().then(this.resolveMajorVersion));
    try {
      return await attempt;
    } catch (error) {
      if (this.majorVersionPromise === attempt) this.majorVersionPromise = undefined;
      throw error;
    }
  }

  private async probeMajorVersion(): Promise<number> {
    const probeOptions: OdooClientOptions = {
      url: this.options.url,
      database: this.options.database ?? "source-sync-version-probe",
      login: this.options.login ?? "source-sync-version-probe",
      credential: this.options.apiKey,
      ...(this.options.fetch === undefined ? {} : { fetch: this.options.fetch }),
      ...(this.options.requestTimeoutMs === undefined
        ? {}
        : { requestTimeoutMs: this.options.requestTimeoutMs })
    };
    const version = await createOdooClient(probeOptions).version();
    return majorVersionFrom(version.serverVersion);
  }

  private transportForMajor(major: number): Promise<OdooTransport> {
    if (major < 15 || major > 19)
      return Promise.reject(
        new Error(`Odoo ${major} is outside the supported source-sync range 15-19`)
      );
    this.transportPromise ??= Promise.resolve().then(() => {
      if (major === 19) {
        if (this.options.createJson2 !== undefined) return this.options.createJson2();
        return createOdooJson2Transport({
          url: this.options.url,
          apiKey: this.options.apiKey,
          ...(this.options.database === undefined ? {} : { database: this.options.database }),
          ...(this.options.fetch === undefined
            ? {}
            : { fetch: adaptFetchForJson2(this.options.fetch) }),
          ...(this.options.requestTimeoutMs === undefined
            ? {}
            : { requestTimeoutMs: this.options.requestTimeoutMs })
        });
      }

      if (this.options.createJsonRpc !== undefined) return this.options.createJsonRpc();
      if (this.options.database === undefined || this.options.login === undefined)
        throw new Error("Odoo 15-18 require OPENBEATZ_ODOO_DATABASE and OPENBEATZ_ODOO_LOGIN");
      return new OdooJsonRpcClientTransport(
        createOdooClient({
          url: this.options.url,
          database: this.options.database,
          login: this.options.login,
          credential: this.options.apiKey,
          ...(this.options.fetch === undefined ? {} : { fetch: this.options.fetch }),
          ...(this.options.requestTimeoutMs === undefined
            ? {}
            : { requestTimeoutMs: this.options.requestTimeoutMs })
        })
      );
    });
    return this.transportPromise;
  }
}

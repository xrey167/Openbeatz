import { ValidationError } from "@openbeatz/integration-core";

/** Jobs in their fixed order (audit B1, plan T-30 to T-33). */
export const PROJECTOR_JOBS = [
  "source_projection",
  "bridge",
  "event_master",
  "item_catalog"
] as const;
export type ProjectorJob = (typeof PROJECTOR_JOBS)[number];

export interface ProjectorConfig {
  readonly tenantKey: string;
  /** Same secret as the source-store loader: source-record HMACs must match. */
  readonly hmacSecret: string;
  readonly ticketpayDatabaseUrl: string;
  readonly getDatabaseUrl: string;
  readonly openbeatzDatabaseUrl: string;
  /** Optional role the projector switches to in the OpenBeatz Store (e.g. `openbeatz_store_writer`). */
  readonly openbeatzRole?: string;
  /** Selected jobs, always executed in the order of {@link PROJECTOR_JOBS}. */
  readonly jobs: readonly ProjectorJob[];
  readonly batchSize: number;
  /** Checked OB26 product mapping (data/article-mapping/ob26-ticketpay-products.csv). */
  readonly articleMappingPath: string;
  /** Run although a source store has a running sync run (the fence is then the last finished run). */
  readonly ignoreRunningSync: boolean;
}

export interface ProjectorOptions {
  readonly jobs?: readonly string[];
  readonly batchSize?: number;
  readonly articleMappingPath?: string;
  readonly ignoreRunningSync?: boolean;
}

/**
 * Environment: TICKETPAY_STORE_DATABASE_URL, GET_STORE_DATABASE_URL,
 * OPENBEATZ_STORE_DATABASE_URL, OPENBEATZ_STORE_TENANT_KEY (default
 * `openbeatz`), OPENBEATZ_STORE_HMAC_SECRET (≥ 32 characters, the loader's),
 * optional OPENBEATZ_STORE_WRITER_ROLE, OPENBEATZ_PROJECTOR_BATCH_SIZE and
 * OPENBEATZ_ARTICLE_MAPPING_CSV.
 */
export const parseProjectorConfig = (
  environment: Readonly<Record<string, string | undefined>>,
  options: ProjectorOptions = {}
): ProjectorConfig => {
  const value = (name: string): string | undefined => {
    const raw = environment[name]?.trim();
    return raw === undefined || raw === "" ? undefined : raw;
  };
  const missing: string[] = [];
  const hmacSecret = value("OPENBEATZ_STORE_HMAC_SECRET");
  if (hmacSecret === undefined || hmacSecret.length < 32)
    missing.push("OPENBEATZ_STORE_HMAC_SECRET (≥ 32 Zeichen)");
  const ticketpayDatabaseUrl = value("TICKETPAY_STORE_DATABASE_URL");
  const getDatabaseUrl = value("GET_STORE_DATABASE_URL");
  const openbeatzDatabaseUrl = value("OPENBEATZ_STORE_DATABASE_URL");
  if (ticketpayDatabaseUrl === undefined) missing.push("TICKETPAY_STORE_DATABASE_URL");
  if (getDatabaseUrl === undefined) missing.push("GET_STORE_DATABASE_URL");
  if (openbeatzDatabaseUrl === undefined) missing.push("OPENBEATZ_STORE_DATABASE_URL");
  if (missing.length > 0) throw new ValidationError(`Missing configuration: ${missing.join(", ")}`);

  const tenantKey = value("OPENBEATZ_STORE_TENANT_KEY") ?? "openbeatz";
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(tenantKey))
    throw new ValidationError("OPENBEATZ_STORE_TENANT_KEY must be a lower-case key");
  const role = value("OPENBEATZ_STORE_WRITER_ROLE");
  if (role !== undefined && !/^[a-z_][a-z0-9_]*$/.test(role))
    throw new ValidationError("OPENBEATZ_STORE_WRITER_ROLE must be a role name");

  const requested = options.jobs ?? PROJECTOR_JOBS;
  const unknown = requested.filter((job) => !(PROJECTOR_JOBS as readonly string[]).includes(job));
  if (unknown.length > 0) throw new ValidationError(`Unknown projector job: ${unknown.join(", ")}`);
  const jobs = PROJECTOR_JOBS.filter((job) => requested.includes(job));
  if (jobs.length === 0) throw new ValidationError("No projector job selected");

  const batchSize =
    options.batchSize ?? Number.parseInt(value("OPENBEATZ_PROJECTOR_BATCH_SIZE") ?? "5000", 10);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100_000)
    throw new ValidationError("The batch size must be an integer between 1 and 100000");

  return {
    tenantKey,
    hmacSecret: hmacSecret as string,
    ticketpayDatabaseUrl: ticketpayDatabaseUrl as string,
    getDatabaseUrl: getDatabaseUrl as string,
    openbeatzDatabaseUrl: openbeatzDatabaseUrl as string,
    ...(role === undefined ? {} : { openbeatzRole: role }),
    jobs,
    batchSize,
    articleMappingPath:
      options.articleMappingPath ??
      value("OPENBEATZ_ARTICLE_MAPPING_CSV") ??
      "data/article-mapping/ob26-ticketpay-products.csv",
    ignoreRunningSync: options.ignoreRunningSync ?? false
  };
};

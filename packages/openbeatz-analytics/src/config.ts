import { ValidationError } from "@openbeatz/integration-core";

export interface AnalyticsConfig {
  readonly tenantKey: string;
  readonly ticketpayDatabaseUrl: string;
  readonly openbeatzDatabaseUrl: string;
  /**
   * Optional roles the job switches to in the OpenBeatz Store. `readRole` reads
   * the canonical tables and the identity result (`openbeatz_store_writer`),
   * `factRole` writes calc runs, facts, partitions and quality results
   * (`openbeatz_analytics_job`), `customerRole` writes customer snapshots and
   * event statistics (`openbeatz_profile_writer`). Without a role the
   * connection user is used as is.
   */
  readonly readRole?: string;
  readonly factRole?: string;
  readonly customerRole?: string;
  /**
   * Optional role the job switches to in the TicketPAY store
   * (`ticketpay_store_writer` holds the read grants on the source tables).
   */
  readonly ticketpayRole?: string;
  /** KPI calculation version (`ob_kpi_calc_version.calc_version_code`), must be approved. */
  readonly calcVersionCode: string;
  /** Snapshot time; recency in days is measured against it. */
  readonly asOf: Date;
  /** `retention_until` of customer objects = as-of date + this many years. */
  readonly retentionYears: number;
  /** Compute and gate everything but write nothing. */
  readonly dryRun: boolean;
}

export interface AnalyticsOptions {
  readonly calcVersionCode?: string;
  readonly asOf?: Date;
  readonly retentionYears?: number;
  readonly dryRun?: boolean;
}

/**
 * Environment: TICKETPAY_STORE_DATABASE_URL, OPENBEATZ_STORE_DATABASE_URL,
 * OPENBEATZ_STORE_TENANT_KEY (default `openbeatz`), optional
 * OPENBEATZ_ANALYTICS_READ_ROLE, OPENBEATZ_ANALYTICS_FACT_ROLE,
 * OPENBEATZ_ANALYTICS_CUSTOMER_ROLE, OPENBEATZ_ANALYTICS_TICKETPAY_ROLE,
 * OPENBEATZ_ANALYTICS_CALC_VERSION (default
 * `KPI-2026.1`) and OPENBEATZ_ANALYTICS_RETENTION_YEARS (default 3).
 */
export const parseAnalyticsConfig = (
  environment: Readonly<Record<string, string | undefined>>,
  options: AnalyticsOptions = {}
): AnalyticsConfig => {
  const value = (name: string): string | undefined => {
    const raw = environment[name]?.trim();
    return raw === undefined || raw === "" ? undefined : raw;
  };
  const ticketpayDatabaseUrl = value("TICKETPAY_STORE_DATABASE_URL");
  const openbeatzDatabaseUrl = value("OPENBEATZ_STORE_DATABASE_URL");
  const missing: string[] = [];
  if (ticketpayDatabaseUrl === undefined) missing.push("TICKETPAY_STORE_DATABASE_URL");
  if (openbeatzDatabaseUrl === undefined) missing.push("OPENBEATZ_STORE_DATABASE_URL");
  if (ticketpayDatabaseUrl === undefined || openbeatzDatabaseUrl === undefined)
    throw new ValidationError(`Missing configuration: ${missing.join(", ")}`);

  const tenantKey = value("OPENBEATZ_STORE_TENANT_KEY") ?? "openbeatz";
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(tenantKey))
    throw new ValidationError("OPENBEATZ_STORE_TENANT_KEY must be a lower-case key");
  const role = (name: string): string | undefined => {
    const found = value(name);
    if (found !== undefined && !/^[a-z_][a-z0-9_]*$/.test(found))
      throw new ValidationError(`${name} must be a role name`);
    return found;
  };
  const readRole = role("OPENBEATZ_ANALYTICS_READ_ROLE");
  const factRole = role("OPENBEATZ_ANALYTICS_FACT_ROLE");
  const customerRole = role("OPENBEATZ_ANALYTICS_CUSTOMER_ROLE");
  const ticketpayRole = role("OPENBEATZ_ANALYTICS_TICKETPAY_ROLE");
  const calcVersionCode =
    options.calcVersionCode ?? value("OPENBEATZ_ANALYTICS_CALC_VERSION") ?? "KPI-2026.1";
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(calcVersionCode))
    throw new ValidationError("The calculation version code is malformed");
  const retentionYears =
    options.retentionYears ??
    Number.parseInt(value("OPENBEATZ_ANALYTICS_RETENTION_YEARS") ?? "3", 10);
  if (!Number.isInteger(retentionYears) || retentionYears < 1 || retentionYears > 30)
    throw new ValidationError("The retention must be an integer between 1 and 30 years");
  const asOf = options.asOf ?? new Date();
  if (Number.isNaN(asOf.getTime())) throw new ValidationError("The as-of time is not a date");

  return {
    tenantKey,
    ticketpayDatabaseUrl,
    openbeatzDatabaseUrl,
    ...(readRole === undefined ? {} : { readRole }),
    ...(factRole === undefined ? {} : { factRole }),
    ...(customerRole === undefined ? {} : { customerRole }),
    ...(ticketpayRole === undefined ? {} : { ticketpayRole }),
    calcVersionCode,
    asOf,
    retentionYears,
    dryRun: options.dryRun ?? false
  };
};

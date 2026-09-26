import { randomUUID } from "node:crypto";
import { Pool, type PoolConfig } from "pg";
import { parseAnalyticsSecureSourceLocator } from "@openbeatz/analytics-store";

import {
  parseAnalyticsAccount,
  parseAnalyticsEventKey,
  parseAnalyticsPasswordCredentialSnapshot,
  parseEventOverview,
  parseFinanceReconciliationWrite,
  parseFinanceReport,
  parseLiveDetailRequest,
  parseSyncHealth,
  type AnalyticsAccount,
  type AnalyticsPasswordCredentialSnapshot,
  type FinanceReconciliationWrite,
  type FinanceReport
} from "./contracts.js";
import type { LiveSourceLocatorReader } from "./live-ticketpay.js";
import {
  parseAnalyticsAuditEvent,
  parseAnalyticsLoginCompletion,
  parseAnalyticsStoredSession,
  type AccountPort,
  type AnalyticsAuditEvent,
  type AnalyticsAuditPort,
  type FinanceReconciliationPort,
  type AnalyticsReaderPort,
  type AnalyticsSessionPort,
  type AnalyticsStoredSession
} from "./host.js";

type PgRow = Record<string, unknown>;

export interface AnalyticsAdminPgQueryResult<Row extends PgRow = PgRow> {
  readonly rows: readonly Row[];
}

/** The minimal pg PoolClient surface needed by the adapter and its tests. */
export interface AnalyticsAdminPgClient {
  query<Row extends PgRow = PgRow>(
    text: string,
    values?: unknown[]
  ): Promise<AnalyticsAdminPgQueryResult<Row>>;
  release(): void;
}

/** The minimal pg Pool surface needed by the adapter and its tests. */
export interface AnalyticsAdminPgPool {
  connect(): Promise<AnalyticsAdminPgClient>;
}

export interface PostgresAnalyticsAdminPortOptions {
  /** Existing application pool. The caller retains its lifecycle. */
  readonly pool?: AnalyticsAdminPgPool | undefined;
  /** Used only when the composition should create and own a pg Pool. */
  readonly connectionString?: string | undefined;
  readonly poolConfig?: Omit<PoolConfig, "connectionString"> | undefined;
  readonly tenantKey: string;
  readonly syncStaleAfterSeconds?: number | undefined;
  /** Injected by tests or a deployment-wide correlation policy. */
  readonly correlationIdFactory?: (() => string) | undefined;
  readonly now?: (() => Date) | undefined;
}

export interface PostgresAnalyticsAdminPorts {
  readonly accounts: AccountPort;
  readonly sessions: AnalyticsSessionPort;
  readonly audit: AnalyticsAuditPort;
  readonly analytics: AnalyticsReaderPort;
  readonly finance: FinanceReconciliationPort;
  /** Ends only a pool created from connectionString; otherwise this is a no-op. */
  close(): Promise<void>;
}

export interface PostgresTicketpayLiveLocatorReaderOptions {
  /** Existing live-proxy pool. The caller retains its lifecycle. */
  readonly pool?: AnalyticsAdminPgPool | undefined;
  /** Dedicated login with membership in analytics_live_proxy. */
  readonly connectionString?: string | undefined;
  readonly poolConfig?: Omit<PoolConfig, "connectionString"> | undefined;
  readonly tenantKey: string;
}

export interface PostgresTicketpayLiveLocatorReader extends LiveSourceLocatorReader {
  /** Ends only a pool created from connectionString; otherwise this is a no-op. */
  close(): Promise<void>;
}

const requiredString = (value: unknown, name: string): string => {
  if (typeof value !== "string" || value.trim().length === 0)
    throw new TypeError(`PostgreSQL ${name} is missing`);
  return value;
};

const isoDateTime = (value: unknown, name: string): string => {
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "string") throw new TypeError(`PostgreSQL ${name} is not a timestamp`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new TypeError(`PostgreSQL ${name} is not a timestamp`);
  return parsed.toISOString();
};

const nullableIsoDateTime = (value: unknown, name: string): string | undefined =>
  value === null || value === undefined ? undefined : isoDateTime(value, name);

const isoDate = (value: unknown, name: string): string => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new TypeError(`PostgreSQL ${name} is not an ISO date`);
  return value;
};

const integer = (value: unknown, name: string): number => {
  const result = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(result))
    throw new TypeError(`PostgreSQL ${name} is not a safe integer`);
  return result;
};

const nullableInteger = (value: unknown, name: string): number | null =>
  value === null || value === undefined ? null : integer(value, name);

const toFinanceReport = (row: PgRow): FinanceReport =>
  parseFinanceReport({
    eventKey: requiredString(row.event_key, "event_key"),
    currency: requiredString(row.currency_code, "currency_code"),
    sourceObservedCents: nullableInteger(row.source_amount_cents, "source_amount_cents"),
    reconciledCents: nullableInteger(row.reconciled_amount_cents, "reconciled_amount_cents"),
    varianceCents: nullableInteger(row.variance_cents, "variance_cents"),
    status: requiredString(row.status, "status"),
    periodFrom: isoDate(row.period_start, "period_start"),
    periodTo: isoDate(row.period_end, "period_end")
  });

const tenantKeyIsValid = (value: string): boolean =>
  value.trim().length > 0 && value.length <= 128 && !/[\r\n]/.test(value);

const toAccount = (row: PgRow): AnalyticsAccount => {
  const emailVerifiedAt = nullableIsoDateTime(row.email_verified_at, "email_verified_at");
  const disabledAt = nullableIsoDateTime(row.disabled_at, "disabled_at");
  return parseAnalyticsAccount({
    accountId: requiredString(row.account_id, "account_id"),
    email: requiredString(row.email, "email"),
    emailVerified: emailVerifiedAt !== undefined,
    ...(emailVerifiedAt === undefined ? {} : { emailVerifiedAt }),
    createdAt: isoDateTime(row.created_at, "created_at"),
    ...(disabledAt === undefined ? {} : { disabledAt }),
    role: row.role ?? "reader"
  });
};

const toStoredSession = (row: PgRow): AnalyticsStoredSession => {
  const revokedAt = nullableIsoDateTime(row.revoked_at, "revoked_at");
  return parseAnalyticsStoredSession({
    accountId: requiredString(row.account_id, "account_id"),
    tokenHash: requiredString(row.token_hmac, "token_hmac"),
    csrfTokenHash: requiredString(row.csrf_token_hmac, "csrf_token_hmac"),
    issuedAt: isoDateTime(row.created_at, "created_at"),
    expiresAt: isoDateTime(row.expires_at, "expires_at"),
    ...(revokedAt === undefined ? {} : { revokedAt })
  });
};

const toPasswordCredentialSnapshot = (row: PgRow): AnalyticsPasswordCredentialSnapshot =>
  parseAnalyticsPasswordCredentialSnapshot({
    passwordHash: requiredString(row.password_hash, "password_hash"),
    authEpoch: integer(row.auth_epoch, "auth_epoch")
  });

const isPast = (timestamp: string, now: Date): boolean =>
  new Date(timestamp).getTime() <= now.getTime();

const auditReasons = new Set(["duplicate", "invalid", "locked", "disabled", "unverified"]);
const auditResources = new Set([
  "shops",
  "events",
  "products",
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "shopVisitors",
  "vouchers",
  "donations",
  "fees",
  "campaigns"
]);
const filteredAuditMetadata = (
  metadata: Readonly<Record<string, boolean | number | string>>
): Readonly<Record<string, boolean | number | string>> =>
  Object.fromEntries(
    Object.entries(metadata).filter(([key, value]) => {
      if (key === "reason") return typeof value === "string" && auditReasons.has(value);
      return key === "resource" && typeof value === "string" && auditResources.has(value);
    })
  );

const liveAuditResources = new Set([
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "vouchers",
  "donations",
  "fees"
]);

const asLiveAuditResource = (value: unknown): string | undefined =>
  typeof value === "string" && liveAuditResources.has(value) ? value : undefined;

const databaseAuditOutcome = (outcome: AnalyticsAuditEvent["outcome"]): string => outcome;

const withTenantTransaction = async <Result>(
  pool: AnalyticsAdminPgPool,
  tenantKey: string,
  work: (client: AnalyticsAdminPgClient) => Promise<Result>
): Promise<Result> => {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    // The dedicated application login must be a member of this NOLOGIN role.
    // Enter it explicitly so a mistakenly configured owner URL fails closed
    // instead of silently running the admin API with migration privileges.
    await client.query("SET LOCAL ROLE analytics_admin_api");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
    const result = await work(client);
    await client.query("COMMIT");
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original database error; the client will be discarded by pg if needed.
      }
    }
    throw error;
  } finally {
    client.release();
  }
};

const accountSelect = `
  SELECT
    account.row_id::text AS account_id,
    account.email_canonical AS email,
    account.email_verified_at,
    account.created_at,
    account.disabled_at,
    account.role
  FROM security.account AS account`;

/**
 * Creates the PostgreSQL implementations for the dependency-injected admin host.
 * Every operation starts a fresh transaction and sets `app.tenant_key` locally,
 * so connection pooling cannot leak a tenant setting across requests.
 */
export const createPostgresAnalyticsAdminPorts = (
  options: PostgresAnalyticsAdminPortOptions
): PostgresAnalyticsAdminPorts => {
  if (!tenantKeyIsValid(options.tenantKey))
    throw new TypeError("tenantKey must be a non-empty value of at most 128 characters");
  if (options.pool !== undefined && options.connectionString !== undefined)
    throw new TypeError("Provide either pool or connectionString, not both");
  if (options.pool === undefined && options.connectionString === undefined)
    throw new TypeError("A PostgreSQL pool or connectionString is required");
  if (
    options.syncStaleAfterSeconds !== undefined &&
    (!Number.isSafeInteger(options.syncStaleAfterSeconds) || options.syncStaleAfterSeconds <= 0)
  )
    throw new TypeError("syncStaleAfterSeconds must be a positive integer");

  const ownedPool =
    options.connectionString === undefined
      ? undefined
      : new Pool({ ...(options.poolConfig ?? {}), connectionString: options.connectionString });
  const pool = (options.pool ?? ownedPool) as AnalyticsAdminPgPool;
  const clock = options.now ?? (() => new Date());
  const correlationId = options.correlationIdFactory ?? randomUUID;
  const staleAfterSeconds = options.syncStaleAfterSeconds ?? 900;
  const transaction = <Result>(
    work: (client: AnalyticsAdminPgClient) => Promise<Result>
  ): Promise<Result> => withTenantTransaction(pool, options.tenantKey, work);

  const accounts: AccountPort = {
    async findByEmail(email) {
      const rows = await transaction((client) =>
        client.query(`${accountSelect}\n  WHERE account.email_canonical = $1\n  LIMIT 1`, [email])
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toAccount(row);
    },
    async findById(accountId) {
      const rows = await transaction((client) =>
        client.query(`${accountSelect}\n  WHERE account.row_id = $1::uuid\n  LIMIT 1`, [accountId])
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toAccount(row);
    },
    async create(input) {
      return transaction(async (client) => {
        const account = await client.query(
          `INSERT INTO security.account (
             tenant_key, email_canonical, status, created_at, updated_at
           ) VALUES ($1, $2, 'pending_verification', $3::timestamptz, $3::timestamptz)
           RETURNING row_id::text AS account_id,
             email_canonical AS email,
             email_verified_at,
             created_at,
             disabled_at,
             role`,
          [options.tenantKey, input.email, input.now]
        );
        const row = account.rows[0];
        if (row === undefined) throw new Error("Account insert did not return an account");
        const accountId = requiredString(row.account_id, "account_id");
        await client.query(
          `INSERT INTO security.password_credential (
             tenant_key, account_row_id, password_hash,
             email_verification_token_hmac, email_verification_expires_at,
             created_at, updated_at
           ) VALUES ($1, $2::uuid, $3, $4, $5::timestamptz, $6::timestamptz, $6::timestamptz)`,
          [
            options.tenantKey,
            accountId,
            input.passwordHash,
            input.verificationTokenHash,
            input.verificationExpiresAt,
            input.now
          ]
        );
        return toAccount(row);
      });
    },
    async getPasswordCredentialSnapshot(accountId) {
      const rows = await transaction((client) =>
        client.query(
          `SELECT credential.password_hash, account.auth_epoch
           FROM security.password_credential AS credential
           INNER JOIN security.account AS account
             ON account.row_id = credential.account_row_id
           WHERE credential.account_row_id = $1::uuid
           LIMIT 1`,
          [accountId]
        )
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toPasswordCredentialSnapshot(row);
    },
    async getLoginState(accountId) {
      const rows = await transaction((client) =>
        client.query(
          `SELECT account.locked_until
           FROM security.account AS account
           WHERE account.row_id = $1::uuid
           LIMIT 1`,
          [accountId]
        )
      );
      const lockedUntil =
        rows.rows[0] === undefined
          ? undefined
          : nullableIsoDateTime(rows.rows[0].locked_until, "locked_until");
      return lockedUntil === undefined ? {} : { lockedUntil };
    },
    async recordFailedLogin(input) {
      const rows = await transaction((client) =>
        client.query(
          `WITH current_state AS (
             SELECT
               account.row_id,
               CASE
                 WHEN account.locked_until IS NOT NULL
                   AND account.locked_until <= $3::timestamptz THEN 1
                 ELSE account.failed_login_count + 1
               END AS next_failed_login_count
             FROM security.account AS account
           WHERE account.row_id = $1::uuid
             AND account.auth_epoch = $2::bigint
             FOR UPDATE
           )
           UPDATE security.account AS account
           SET
             failed_login_count = current_state.next_failed_login_count,
             locked_until = CASE
               WHEN current_state.next_failed_login_count >= $4::integer
                 THEN $3::timestamptz + make_interval(secs => $5::integer)
               ELSE NULL
             END,
             updated_at = $3::timestamptz
           FROM current_state
           WHERE account.row_id = current_state.row_id
           RETURNING account.locked_until`,
          [
            input.accountId,
            input.expectedAuthEpoch,
            input.now,
            input.maximumFailures,
            input.lockSeconds
          ]
        )
      );
      const row = rows.rows[0];
      if (row === undefined) return {};
      const lockedUntil = nullableIsoDateTime(row.locked_until, "locked_until");
      return lockedUntil === undefined ? {} : { lockedUntil };
    },
    async completeLogin(input) {
      const parsed = parseAnalyticsLoginCompletion(input);
      const rows = await transaction((client) =>
        client.query(
          `WITH completed_account AS (
             UPDATE security.account AS account
             SET
               failed_login_count = 0,
               locked_until = NULL,
               updated_at = $3::timestamptz
             WHERE account.row_id = $1::uuid
               AND account.auth_epoch = $2::bigint
               AND account.status = 'active'
               AND account.email_verified_at IS NOT NULL
               AND account.disabled_at IS NULL
               AND (account.locked_until IS NULL OR account.locked_until <= $3::timestamptz)
             RETURNING account.row_id,
               account.auth_epoch,
               account.email_canonical AS email,
               account.email_verified_at,
               account.created_at,
               account.disabled_at,
               account.role
           ),
           inserted_session AS (
             INSERT INTO security.session (
               tenant_key, account_row_id, token_hmac, csrf_token_hmac,
               created_at, expires_at, revoked_at, auth_epoch
             )
             SELECT
               $4,
               completed_account.row_id,
               $5,
               $6,
               $7::timestamptz,
               $8::timestamptz,
               NULL,
               completed_account.auth_epoch
             FROM completed_account
             RETURNING account_row_id
           )
           SELECT completed_account.row_id::text AS account_id,
             completed_account.email,
             completed_account.email_verified_at,
             completed_account.created_at,
             completed_account.disabled_at,
             completed_account.role
           FROM completed_account
           INNER JOIN inserted_session
             ON inserted_session.account_row_id = completed_account.row_id`,
          [
            parsed.accountId,
            parsed.expectedAuthEpoch,
            parsed.now,
            options.tenantKey,
            parsed.session.tokenHash,
            parsed.session.csrfTokenHash,
            parsed.session.issuedAt,
            parsed.session.expiresAt
          ]
        )
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toAccount(row);
    },
    async verifyEmail(input) {
      const rows = await transaction((client) =>
        client.query(
          `WITH consumed AS (
             UPDATE security.password_credential AS credential
             SET
               email_verification_token_hmac = NULL,
               email_verification_expires_at = NULL,
               email_verification_consumed_at = $2::timestamptz,
               updated_at = $2::timestamptz
             FROM security.account AS account
             WHERE credential.account_row_id = account.row_id
               AND credential.email_verification_token_hmac = $1
               AND credential.email_verification_expires_at > $2::timestamptz
               AND credential.email_verification_consumed_at IS NULL
               AND account.status = 'pending_verification'
             RETURNING credential.account_row_id
           )
           UPDATE security.account AS account
           SET status = 'active', email_verified_at = $2::timestamptz, updated_at = $2::timestamptz
           FROM consumed
           WHERE account.row_id = consumed.account_row_id
           RETURNING account.row_id::text AS account_id,
             account.email_canonical AS email,
             account.email_verified_at,
             account.created_at,
             account.disabled_at,
             account.role`,
          [input.verificationTokenHash, input.now]
        )
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toAccount(row);
    },
    async reissueEmailVerification(input) {
      const rows = await transaction((client) =>
        client.query(
          `UPDATE security.password_credential AS credential
           SET
             email_verification_token_hmac = $2,
             email_verification_expires_at = $3::timestamptz,
             email_verification_consumed_at = NULL,
             updated_at = $4::timestamptz
           FROM security.account AS account
           WHERE credential.account_row_id = account.row_id
             AND account.email_canonical = $1
             AND account.status = 'pending_verification'
             AND account.email_verified_at IS NULL
             AND credential.email_verification_consumed_at IS NULL
             AND credential.updated_at <= $5::timestamptz
           RETURNING account.row_id::text AS account_id,
             account.email_canonical AS email,
             account.email_verified_at,
             account.created_at,
             account.disabled_at,
             account.role`,
          [
            input.email,
            input.verificationTokenHash,
            input.verificationExpiresAt,
            input.now,
            input.notBefore
          ]
        )
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toAccount(row);
    },
    async beginPasswordReset(input) {
      await transaction((client) =>
        client.query(
          `UPDATE security.password_credential AS credential
           SET
             password_reset_token_hmac = $2,
             password_reset_expires_at = $3::timestamptz,
             password_reset_consumed_at = NULL,
             updated_at = $4::timestamptz
           FROM security.account AS account
           WHERE credential.account_row_id = account.row_id
             AND account.row_id = $1::uuid
             AND account.status = 'active'`,
          [input.accountId, input.resetTokenHash, input.resetExpiresAt, input.now]
        )
      );
    },
    async resetPassword(input) {
      return transaction(async (client) => {
        const rows = await client.query(
          `WITH consumed AS (
             UPDATE security.password_credential AS credential
             SET
               password_hash = $2,
               password_changed_at = $3::timestamptz,
               password_reset_token_hmac = NULL,
               password_reset_expires_at = NULL,
               password_reset_consumed_at = $3::timestamptz,
               updated_at = $3::timestamptz
             FROM security.account AS account
             WHERE credential.account_row_id = account.row_id
               AND credential.password_reset_token_hmac = $1
               AND credential.password_reset_expires_at > $3::timestamptz
               AND credential.password_reset_consumed_at IS NULL
               AND account.status = 'active'
             RETURNING credential.account_row_id
           ),
           reset_account AS (
             UPDATE security.account AS account
             SET
               failed_login_count = 0,
               locked_until = NULL,
               auth_epoch = account.auth_epoch + 1,
               updated_at = $3::timestamptz
             FROM consumed
             WHERE account.row_id = consumed.account_row_id
             RETURNING account.row_id,
               account.email_canonical AS email,
               account.email_verified_at,
               account.created_at,
               account.disabled_at,
               account.role
           )
           SELECT reset_account.row_id::text AS account_id,
             reset_account.email,
             reset_account.email_verified_at,
             reset_account.created_at,
             reset_account.disabled_at,
             reset_account.role
           FROM reset_account`,
          [input.resetTokenHash, input.passwordHash, input.now]
        );
        const row = rows.rows[0];
        if (row === undefined) return undefined;
        // PostgreSQL uses one MVCC snapshot per statement. The account epoch
        // update above can wait behind a stale completion that inserts a
        // session, so revoke in this second statement's fresh snapshot before
        // the transaction commits. The session epoch check is an additional
        // fail-closed guard if a row ever escapes this update.
        await client.query(
          `UPDATE security.session AS session
           SET revoked_at = COALESCE(session.revoked_at, $2::timestamptz)
           WHERE session.account_row_id = $1::uuid`,
          [requiredString(row.account_id, "account_id"), input.now]
        );
        return toAccount(row);
      });
    }
  };

  const sessions: AnalyticsSessionPort = {
    async findByTokenHash(tokenHash) {
      const rows = await transaction((client) =>
        client.query(
          `SELECT
             session.account_row_id::text AS account_id,
             session.token_hmac,
             session.csrf_token_hmac,
             session.created_at,
             session.expires_at,
             session.revoked_at
           FROM security.session AS session
           INNER JOIN security.account AS account
             ON account.row_id = session.account_row_id
           WHERE session.token_hmac = $1
             AND session.auth_epoch = account.auth_epoch
           LIMIT 1`,
          [tokenHash]
        )
      );
      const row = rows.rows[0];
      return row === undefined ? undefined : toStoredSession(row);
    },
    async revokeByTokenHash(tokenHash) {
      await transaction((client) =>
        client.query(
          `UPDATE security.session
           SET revoked_at = COALESCE(revoked_at, clock_timestamp())
           WHERE token_hmac = $1`,
          [tokenHash]
        )
      );
    }
  };

  const audit: AnalyticsAuditPort = {
    async record(event) {
      const parsed = parseAnalyticsAuditEvent(event);
      const metadata = filteredAuditMetadata(parsed.metadata);
      const auditCorrelationId = correlationId();
      await transaction(async (client) => {
        await client.query(
          `INSERT INTO security.auth_audit (
             tenant_key, account_row_id, action, outcome, correlation_id,
             subject_hmac, metadata, occurred_at
           ) VALUES (
             $1,
             (
               SELECT account.row_id
               FROM security.account AS account
               WHERE encode(digest(account.row_id::text, 'sha256'), 'hex') = $2
               LIMIT 1
             ),
             $3, $4, $5, $6, $7::jsonb, $8::timestamptz
           )`,
          [
            options.tenantKey,
            parsed.accountKey ?? null,
            parsed.action,
            databaseAuditOutcome(parsed.outcome),
            auditCorrelationId,
            parsed.subjectKey ?? null,
            JSON.stringify(metadata),
            parsed.occurredAt
          ]
        );

        const resource = asLiveAuditResource(metadata.resource);
        if (
          parsed.action === "live_detail.read" &&
          parsed.accountKey !== undefined &&
          parsed.subjectKey !== undefined &&
          resource !== undefined
        ) {
          await client.query(
            `INSERT INTO security.live_access_audit (
               tenant_key, account_row_id, source_system, resource,
               subject_hmac, correlation_id, outcome, occurred_at
             )
             SELECT $1, account.row_id, 'ticketpay', $3, $4, $5, $6, $7::timestamptz
             FROM security.account AS account
             WHERE encode(digest(account.row_id::text, 'sha256'), 'hex') = $2
             LIMIT 1`,
            [
              options.tenantKey,
              parsed.accountKey,
              resource,
              parsed.subjectKey,
              auditCorrelationId,
              parsed.outcome === "succeeded" ? "succeeded" : "failed",
              parsed.occurredAt
            ]
          );
        }
      });
    }
  };

  const analytics: AnalyticsReaderPort = {
    async listEventOverviews() {
      const rows = await transaction((client) =>
        client.query(
          `SELECT
             event_row_id::text AS event_key,
             event_name,
             product_count,
             order_count,
             ticket_count,
             cancellation_count,
             visitor_total,
             shop_display_name,
             checked_in_ticket_count,
             data_freshness_at,
             scope_status,
             latest_cycle_status
           FROM analytics.v_ticketpay_event_overview
           ORDER BY observed_at DESC, event_name ASC`
        )
      );
      return rows.rows.map((row) =>
        parseEventOverview({
          eventKey: requiredString(row.event_key, "event_key"),
          name: requiredString(row.event_name, "event_name"),
          metrics: {
            productCount: integer(row.product_count, "product_count"),
            orderCount: integer(row.order_count, "order_count"),
            ticketCount: integer(row.ticket_count, "ticket_count"),
            checkedInTicketCount: integer(row.checked_in_ticket_count, "checked_in_ticket_count"),
            cancellationCount: integer(row.cancellation_count, "cancellation_count"),
            ...(row.visitor_total === null || row.visitor_total === undefined
              ? {}
              : { visitorTotal: integer(row.visitor_total, "visitor_total") })
          },
          ...(row.shop_display_name === null || row.shop_display_name === undefined
            ? {}
            : { shopName: requiredString(row.shop_display_name, "shop_display_name") }),
          freshAt: isoDateTime(row.data_freshness_at, "data_freshness_at"),
          cycleStatus:
            requiredString(row.latest_cycle_status, "latest_cycle_status") === "failed"
              ? "failed"
              : requiredString(row.scope_status, "scope_status")
        })
      );
    },
    async getSyncHealth() {
      const rows = await transaction((client) =>
        client.query(
          `SELECT status, scope_status, observed_at, last_published_at, latest_cycle_status
           FROM analytics.v_ticketpay_sync_health
           LIMIT 1`
        )
      );
      const row = rows.rows[0];
      if (row === undefined) return parseSyncHealth({ status: "not_ready" });
      const freshAt = nullableIsoDateTime(row.last_published_at, "last_published_at");
      const databaseStatus = requiredString(row.status, "status");
      const status =
        databaseStatus === "failed"
          ? "failed"
          : freshAt === undefined
            ? "degraded"
            : isPast(
                  new Date(new Date(freshAt).getTime() + staleAfterSeconds * 1_000).toISOString(),
                  clock()
                )
              ? "degraded"
              : databaseStatus;
      const cycleStatus =
        requiredString(row.latest_cycle_status, "latest_cycle_status") === "failed"
          ? "failed"
          : requiredString(row.scope_status, "scope_status");
      return parseSyncHealth({
        status,
        ...(freshAt === undefined ? {} : { freshAt }),
        cycleStatus,
        staleAfterSeconds
      });
    },
    async getFinanceReport(input) {
      const rows = await transaction((client) =>
        client.query(
          `SELECT
             event_row_id::text AS event_key,
             currency_code,
             source_amount_cents,
             reconciled_amount_cents,
             variance_cents,
             status,
             period_start,
             period_end
           FROM analytics.v_ticketpay_finance_report
           WHERE event_row_id::text = $1
           -- If source-only daily evidence and a manual reconciliation share
           -- an end date, prefer the operator's immutable reconciliation.
           -- This keeps a monthly reconciliation visible instead of letting
           -- the same-day daily source row win on period_start.
           ORDER BY
             period_end DESC,
             CASE WHEN revision > 0 THEN 0 ELSE 1 END,
             period_start DESC,
             revision DESC,
             reconciliation_id
           LIMIT 1`,
          [input.eventKey]
        )
      );
      const row = rows.rows[0];
      if (row === undefined) return undefined;
      return toFinanceReport(row);
    }
  };

  const finance: FinanceReconciliationPort = {
    async record(input: FinanceReconciliationWrite): Promise<FinanceReport | undefined> {
      const parsed = parseFinanceReconciliationWrite(input);
      return transaction(async (client) => {
        // A tenant-local advisory lock makes the monotonically increasing
        // revision safe even when two finance operators submit the same
        // event/currency/period at the same time. It is released on COMMIT.
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [
          options.tenantKey,
          `${parsed.eventKey}:${parsed.currency}:${parsed.periodFrom}:${parsed.periodTo}`
        ]);
        const event = await client.query(
          `SELECT row_id
           FROM analytics.tp_event_dim
           WHERE row_id = $1::uuid
           LIMIT 1
           FOR KEY SHARE`,
          [parsed.eventKey]
        );
        if (event.rows[0] === undefined) return undefined;
        const providerObserved = await client.query(
          `SELECT analytics.ticketpay_provider_observed_amount(
             $1::uuid,
             $2,
             $3::date,
             $4::date
           ) AS source_amount_cents`,
          [parsed.eventKey, parsed.currency, parsed.periodFrom, parsed.periodTo]
        );
        const sourceObservedCents =
          providerObserved.rows[0] === undefined
            ? null
            : nullableInteger(providerObserved.rows[0].source_amount_cents, "source_amount_cents");
        const derivedStatus =
          parsed.reconciledCents === null
            ? "awaiting_reconciliation"
            : sourceObservedCents === null
              ? "awaiting_reconciliation"
              : sourceObservedCents === parsed.reconciledCents
                ? "reconciled"
                : "variance";
        const recordedAt = clock().toISOString();
        const inserted = await client.query(
          `WITH next_revision AS (
             SELECT COALESCE(MAX(revision), 0) + 1 AS revision
             FROM analytics.finance_reconciliation
             WHERE tenant_key = $1
               AND event_row_id = $2::uuid
               AND currency_code = $3
               AND period_start = $4::date
               AND period_end = $5::date
           )
           INSERT INTO analytics.finance_reconciliation (
             tenant_key, source_system, event_row_id, currency_code, period_start, period_end,
             source_amount_cents, reconciled_amount_cents, status, revision, approval_status,
             approved_at, evidence_reference, mapping_version, recorded_at
           )
           SELECT
             $1, 'ticketpay', $2::uuid, $3, $4::date, $5::date,
             $6::bigint, $7::bigint, $8, next_revision.revision, $9,
             CASE WHEN $9 = 'approved' THEN $10::timestamptz ELSE NULL END,
             $11, 1, $10::timestamptz
           FROM next_revision
           RETURNING revision`,
          [
            options.tenantKey,
            parsed.eventKey,
            parsed.currency,
            parsed.periodFrom,
            parsed.periodTo,
            sourceObservedCents,
            parsed.reconciledCents,
            derivedStatus,
            parsed.approvalStatus,
            recordedAt,
            parsed.evidenceReference ?? null
          ]
        );
        if (inserted.rows[0] === undefined)
          throw new Error("Finance reconciliation insert did not return a revision");
        const reportRows = await client.query(
          `SELECT
             event_row_id::text AS event_key,
             currency_code,
             source_amount_cents,
             reconciled_amount_cents,
             variance_cents,
             status,
             period_start,
             period_end
           FROM analytics.v_ticketpay_finance_report
           WHERE event_row_id = $1::uuid
             AND currency_code = $2
             AND period_start = $3::date
             AND period_end = $4::date
           LIMIT 1`,
          [parsed.eventKey, parsed.currency, parsed.periodFrom, parsed.periodTo]
        );
        const report = reportRows.rows[0];
        if (report === undefined)
          throw new Error("Finance reconciliation did not produce a reporting row");
        return toFinanceReport(report);
      });
    }
  };

  return {
    accounts,
    sessions,
    audit,
    analytics,
    finance,
    close: async () => {
      if (ownedPool !== undefined) await ownedPool.end();
    }
  };
};

/**
 * Creates the distinct high-risk locator reader. Every query explicitly enters
 * `analytics_live_proxy`; the normal admin API role has no locator grant and
 * cannot substitute its pool for this one without PostgreSQL rejecting SET ROLE.
 */
export const createPostgresTicketpayLiveLocatorReader = (
  options: PostgresTicketpayLiveLocatorReaderOptions
): PostgresTicketpayLiveLocatorReader => {
  if (!tenantKeyIsValid(options.tenantKey))
    throw new TypeError("tenantKey must be a non-empty value of at most 128 characters");
  if (options.pool !== undefined && options.connectionString !== undefined)
    throw new TypeError("Provide either pool or connectionString, not both");
  if (options.pool === undefined && options.connectionString === undefined)
    throw new TypeError("A live-proxy PostgreSQL pool or connectionString is required");
  const ownedPool =
    options.connectionString === undefined
      ? undefined
      : new Pool({ ...(options.poolConfig ?? {}), connectionString: options.connectionString });
  const pool = (options.pool ?? ownedPool) as AnalyticsAdminPgPool;

  const transaction = async <Result>(
    work: (client: AnalyticsAdminPgClient) => Promise<Result>
  ): Promise<Result> => {
    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      await client.query("SET LOCAL ROLE analytics_live_proxy");
      await client.query("SELECT set_config('app.tenant_key', $1, true)", [options.tenantKey]);
      const result = await work(client);
      await client.query("COMMIT");
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Preserve the original database error without adding provider details.
        }
      }
      throw error;
    } finally {
      client.release();
    }
  };

  return {
    async resolve(input) {
      const request = parseLiveDetailRequest({
        eventKey: parseAnalyticsEventKey(input.eventKey),
        resource: input.resource,
        subjectKey: input.subjectKey
      });
      return transaction(async (client) => {
        const result = await client.query<{
          ciphertext: string;
          nonce: string;
          auth_tag: string;
          key_version: number;
        }>(
          `SELECT
             encode(ciphertext, 'base64') AS ciphertext,
             encode(nonce, 'base64') AS nonce,
             encode(auth_tag, 'base64') AS auth_tag,
             key_version
           FROM security.resolve_ticketpay_source_locator($1, $2, $3::uuid)`,
          [request.resource, request.subjectKey, request.eventKey]
        );
        const row = result.rows[0];
        if (row === undefined) return undefined;
        return parseAnalyticsSecureSourceLocator({
          resource: request.resource,
          subjectHmac: request.subjectKey,
          ciphertext: Buffer.from(requiredString(row.ciphertext, "ciphertext"), "base64").toString(
            "base64url"
          ),
          nonce: Buffer.from(requiredString(row.nonce, "nonce"), "base64").toString("base64url"),
          authTag: Buffer.from(requiredString(row.auth_tag, "auth_tag"), "base64").toString(
            "base64url"
          ),
          keyVersion: integer(row.key_version, "key_version")
        });
      });
    },
    close: async () => {
      if (ownedPool !== undefined) await ownedPool.end();
    }
  };
};

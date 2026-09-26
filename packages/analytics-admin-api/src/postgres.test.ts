import { describe, expect, it } from "vitest";

import {
  createPostgresAnalyticsAdminPorts,
  createPostgresTicketpayLiveLocatorReader,
  type AnalyticsAdminPgPool
} from "./postgres.js";

interface RecordedQuery {
  readonly text: string;
  readonly values: readonly unknown[] | undefined;
}

class RecordedClient {
  public readonly queries: RecordedQuery[] = [];

  public query<T extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[]
  ): Promise<{ readonly rows: readonly T[] }> {
    this.queries.push({ text, values });
    if (text.includes("security.resolve_ticketpay_source_locator")) {
      return Promise.resolve({
        rows: [
          {
            ciphertext: Buffer.from("encrypted-locator-envelope").toString("base64"),
            nonce: Buffer.alloc(12, 3).toString("base64"),
            auth_tag: Buffer.alloc(16, 4).toString("base64"),
            key_version: 1
          } as unknown as T
        ]
      });
    }
    if (
      text.includes("FROM security.account") &&
      text.includes("email_canonical") &&
      !text.includes("UPDATE security.password_credential")
    ) {
      return Promise.resolve({
        rows: [
          {
            account_id: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
            email: "admin@example.test",
            email_verified_at: "2026-09-25T12:00:00.000Z",
            created_at: "2026-09-25T11:00:00.000Z",
            disabled_at: null
          } as unknown as T
        ]
      });
    }
    if (text.includes("SELECT credential.password_hash, account.auth_epoch")) {
      return Promise.resolve({
        rows: [
          {
            password_hash: "argon2id$v=1$m=65536,t=3,p=4$test-salt$test-derived-value",
            auth_epoch: 1
          } as unknown as T
        ]
      });
    }
    if (text.includes("WITH completed_account AS")) {
      return Promise.resolve({
        rows: [
          {
            account_id: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
            email: "admin@example.test",
            email_verified_at: "2026-09-25T12:00:00.000Z",
            created_at: "2026-09-25T11:00:00.000Z",
            disabled_at: null,
            role: "reader"
          } as unknown as T
        ]
      });
    }
    if (
      text.includes("UPDATE security.password_credential") &&
      text.includes("account.status = 'pending_verification'")
    ) {
      return Promise.resolve({
        rows: [
          {
            account_id: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
            email: "admin@example.test",
            email_verified_at: null,
            created_at: "2026-09-25T11:00:00.000Z",
            disabled_at: null,
            role: "reader"
          } as unknown as T
        ]
      });
    }
    if (text.includes("WITH consumed AS") && text.includes("auth_epoch = account.auth_epoch + 1")) {
      return Promise.resolve({
        rows: [
          {
            account_id: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
            email: "admin@example.test",
            email_verified_at: "2026-09-25T12:00:00.000Z",
            created_at: "2026-09-25T11:00:00.000Z",
            disabled_at: null,
            role: "reader"
          } as unknown as T
        ]
      });
    }
    if (text.includes("analytics.ticketpay_provider_observed_amount")) {
      return Promise.resolve({ rows: [{ source_amount_cents: 1200 } as unknown as T] });
    }
    if (text.includes("FROM analytics.v_ticketpay_finance_report")) {
      return Promise.resolve({
        rows: [
          {
            event_key: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
            currency_code: "EUR",
            source_amount_cents: 1200,
            reconciled_amount_cents: 1200,
            variance_cents: 0,
            status: "reconciled",
            period_start: "2026-09-01",
            period_end: "2026-09-01"
          } as unknown as T
        ]
      });
    }
    if (text.includes("FROM analytics.tp_event_dim")) {
      return Promise.resolve({
        rows: [{ row_id: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0" } as unknown as T]
      });
    }
    if (text.includes("INSERT INTO analytics.finance_reconciliation")) {
      return Promise.resolve({ rows: [{ revision: 1 } as unknown as T] });
    }
    return Promise.resolve({ rows: [] });
  }

  public release(): void {}
}

class RecordedPool implements AnalyticsAdminPgPool {
  public readonly client = new RecordedClient();

  public connect(): Promise<RecordedClient> {
    return Promise.resolve(this.client);
  }
}

describe("PostgreSQL analytics admin adapters", () => {
  it("enters the admin role, sets the tenant locally, and binds credentials as values rather than SQL text", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({
      pool,
      tenantKey: "openbeatz"
    });

    await expect(ports.accounts.findByEmail("admin@example.test")).resolves.toMatchObject({
      accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
      email: "admin@example.test",
      emailVerified: true
    });

    const [begin, setRole, setTenant, lookup, commit] = pool.client.queries;
    expect(begin).toMatchObject({ text: "BEGIN" });
    expect(setRole).toMatchObject({ text: "SET LOCAL ROLE analytics_admin_api" });
    expect(setTenant).toMatchObject({
      text: "SELECT set_config('app.tenant_key', $1, true)",
      values: ["openbeatz"]
    });
    expect(lookup?.text).toContain("WHERE account.email_canonical = $1");
    expect(lookup?.values).toEqual(["admin@example.test"]);
    expect(commit).toMatchObject({ text: "COMMIT" });
  });

  it("never interpolates hashes, tokens, or live payload values into query text", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });
    const resetHash = "a".repeat(64);
    const sessionHash = "b".repeat(64);

    await ports.accounts.beginPasswordReset({
      accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
      resetTokenHash: resetHash,
      resetExpiresAt: "2026-09-25T13:00:00.000Z",
      now: "2026-09-25T12:00:00.000Z"
    });
    await ports.accounts.completeLogin({
      accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
      expectedAuthEpoch: 1,
      now: "2026-09-25T12:00:00.000Z",
      session: {
        accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
        tokenHash: sessionHash,
        csrfTokenHash: "c".repeat(64),
        issuedAt: "2026-09-25T12:00:00.000Z",
        expiresAt: "2026-09-25T13:00:00.000Z"
      }
    });
    await ports.audit.record({
      occurredAt: "2026-09-25T12:00:00.000Z",
      action: "live_detail.read",
      outcome: "succeeded",
      accountKey: "d".repeat(64),
      subjectKey: "e".repeat(64),
      metadata: {
        resource: "tickets",
        attemptedPayload: "raw-provider-qr-value",
        reason: "raw-provider-qr-value"
      }
    });

    const queryText = pool.client.queries.map((query) => query.text).join("\n");
    expect(queryText).not.toContain(resetHash);
    expect(queryText).not.toContain(sessionHash);
    expect(queryText).not.toContain("raw-provider-qr-value");
    expect(queryText).not.toContain("openbeatz");
    expect(JSON.stringify(pool.client.queries.map((query) => query.values))).not.toContain(
      "raw-provider-qr-value"
    );
    expect(pool.client.queries.some((query) => query.values?.includes(resetHash))).toBe(true);
    expect(pool.client.queries.some((query) => query.values?.includes(sessionHash))).toBe(true);
    expect(
      pool.client.queries.filter(
        (query) => query.text === "SELECT set_config('app.tenant_key', $1, true)"
      )
    ).toHaveLength(pool.client.queries.filter((query) => query.text === "BEGIN").length);
  });

  it("uses a separate live-proxy transaction and only calls the fixed encrypted-locator resolver", async () => {
    const pool = new RecordedPool();
    const reader = createPostgresTicketpayLiveLocatorReader({ pool, tenantKey: "openbeatz" });
    const subjectKey = "a".repeat(64);

    await expect(
      reader.resolve({
        eventKey: "1d3413c1-5f52-4e40-989b-55b6cee4760d",
        resource: "vouchers",
        subjectKey
      })
    ).resolves.toMatchObject({ resource: "vouchers", subjectHmac: subjectKey, keyVersion: 1 });

    const queryText = pool.client.queries.map((query) => query.text).join("\n");
    expect(queryText).toContain("SET LOCAL ROLE analytics_live_proxy");
    expect(queryText).toContain("security.resolve_ticketpay_source_locator($1, $2, $3::uuid)");
    expect(queryText).not.toContain("FROM security.secure_source_locator");
    expect(queryText).not.toContain("ticketpay-voucher-provider-id");
    expect(
      pool.client.queries.find((query) => query.text.includes("resolve_ticketpay_source_locator"))
        ?.values
    ).toEqual(["vouchers", subjectKey, "1d3413c1-5f52-4e40-989b-55b6cee4760d"]);
  });

  it("uses a persisted cooldown and pending-only predicate when reissuing verification", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });
    const verificationHash = "f".repeat(64);

    await expect(
      ports.accounts.reissueEmailVerification({
        email: "admin@example.test",
        verificationTokenHash: verificationHash,
        verificationExpiresAt: "2026-09-25T13:00:00.000Z",
        notBefore: "2026-09-25T11:59:00.000Z",
        now: "2026-09-25T12:00:00.000Z"
      })
    ).resolves.toMatchObject({ accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0" });

    const query = pool.client.queries.find((candidate) =>
      candidate.text.includes("credential.updated_at <= $5::timestamptz")
    );
    expect(query).toBeDefined();
    expect(query?.text).toContain("account.status = 'pending_verification'");
    expect(query?.text).toContain("account.email_verified_at IS NULL");
    expect(query?.text).not.toContain("admin@example.test");
    expect(query?.text).not.toContain(verificationHash);
    expect(query?.values).toEqual([
      "admin@example.test",
      verificationHash,
      "2026-09-25T13:00:00.000Z",
      "2026-09-25T12:00:00.000Z",
      "2026-09-25T11:59:00.000Z"
    ]);
  });

  it("resets credentials, consumes the token, clears lockout, and revokes sessions in one transaction", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });
    const resetHash = "a".repeat(64);

    await expect(
      ports.accounts.resetPassword({
        resetTokenHash: resetHash,
        passwordHash: "argon2id$test-password-hash",
        now: "2026-09-25T12:00:00.000Z"
      })
    ).resolves.toMatchObject({ accountId: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0" });

    const resetQuery = pool.client.queries.find(
      (candidate) =>
        candidate.text.includes("WITH consumed AS") &&
        candidate.text.includes("auth_epoch = account.auth_epoch + 1")
    );
    const revokeQuery = pool.client.queries.find(
      (candidate) =>
        candidate.text.includes("UPDATE security.session AS session") &&
        candidate.text.includes("WHERE session.account_row_id = $1::uuid")
    );
    expect(resetQuery).toBeDefined();
    expect(resetQuery?.text).toContain("password_reset_consumed_at = $3::timestamptz");
    expect(resetQuery?.text).toContain("failed_login_count = 0");
    expect(resetQuery?.text).toContain("locked_until = NULL");
    expect(resetQuery?.text).toContain("auth_epoch = account.auth_epoch + 1");
    expect(resetQuery?.text).not.toContain("revoked_sessions AS");
    expect(resetQuery?.text).not.toContain(resetHash);
    expect(resetQuery?.values).toContain(resetHash);
    expect(revokeQuery).toBeDefined();
    expect(revokeQuery?.values).toEqual([
      "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
      "2026-09-25T12:00:00.000Z"
    ]);
    expect(pool.client.queries.indexOf(revokeQuery!)).toBeGreaterThan(
      pool.client.queries.indexOf(resetQuery!)
    );
    expect(pool.client.queries.filter((query) => query.text === "BEGIN")).toHaveLength(1);
    expect(pool.client.queries.filter((query) => query.text === "COMMIT")).toHaveLength(1);
    expect(pool.client.queries.filter((query) => query.text === "ROLLBACK")).toHaveLength(0);
  });

  it("atomically validates the observed auth epoch and current account state before inserting a session", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });
    const accountId = "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0";

    await expect(ports.accounts.getPasswordCredentialSnapshot(accountId)).resolves.toMatchObject({
      authEpoch: 1
    });
    await expect(
      ports.accounts.completeLogin({
        accountId,
        expectedAuthEpoch: 1,
        now: "2026-09-25T12:00:00.000Z",
        session: {
          accountId,
          tokenHash: "a".repeat(64),
          csrfTokenHash: "b".repeat(64),
          issuedAt: "2026-09-25T12:00:00.000Z",
          expiresAt: "2026-09-25T13:00:00.000Z"
        }
      })
    ).resolves.toMatchObject({ accountId });

    const completion = pool.client.queries.find((candidate) =>
      candidate.text.includes("WITH completed_account AS")
    );
    expect(completion).toBeDefined();
    expect(completion?.text).toContain("account.auth_epoch = $2::bigint");
    expect(completion?.text).toContain("account.status = 'active'");
    expect(completion?.text).toContain("account.email_verified_at IS NOT NULL");
    expect(completion?.text).toContain("account.disabled_at IS NULL");
    expect(completion?.text).toContain("account.locked_until IS NULL");
    expect(completion?.text).toContain("INSERT INTO security.session");
    expect(completion?.text).toContain("revoked_at, auth_epoch");
    expect(completion?.text).toContain("completed_account.auth_epoch");
    expect(completion?.text).toContain("failed_login_count = 0");
    expect(completion?.values).toEqual([
      accountId,
      1,
      "2026-09-25T12:00:00.000Z",
      "openbeatz",
      "a".repeat(64),
      "b".repeat(64),
      "2026-09-25T12:00:00.000Z",
      "2026-09-25T13:00:00.000Z"
    ]);

    await expect(ports.sessions.findByTokenHash("c".repeat(64))).resolves.toBeUndefined();
    const lookup = pool.client.queries.find((candidate) =>
      candidate.text.includes("WHERE session.token_hmac = $1")
    );
    expect(lookup?.text).toContain("INNER JOIN security.account AS account");
    expect(lookup?.text).toContain("session.auth_epoch = account.auth_epoch");
  });

  it("appends a finance revision under a tenant-local transaction without a delete path", async () => {
    const pool = new RecordedPool();
    const ports = createPostgresAnalyticsAdminPorts({ pool, tenantKey: "openbeatz" });
    await expect(
      ports.finance.record({
        eventKey: "a5ad2737-2f76-45e6-b9bb-0a6960a2e4e0",
        currency: "EUR",
        periodFrom: "2026-09-01",
        periodTo: "2026-09-01",
        reconciledCents: 1200,
        status: "reconciled",
        approvalStatus: "approved",
        evidenceReference: "payout-ref-2026-09"
      })
    ).resolves.toMatchObject({ status: "reconciled", varianceCents: 0 });

    const queryText = pool.client.queries.map((query) => query.text).join("\n");
    expect(queryText).toContain("pg_advisory_xact_lock");
    expect(queryText).toContain("INSERT INTO analytics.finance_reconciliation");
    expect(queryText).not.toContain("DELETE FROM analytics.finance_reconciliation");
    expect(queryText).not.toContain("payout-ref-2026-09");
    expect(pool.client.queries.some((query) => query.values?.includes("payout-ref-2026-09"))).toBe(
      true
    );
  });
});

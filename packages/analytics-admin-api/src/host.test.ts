import { createHash } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import {
  createAnalyticsAdminApi,
  type AccountPort,
  type AnalyticsAdminApiConfig,
  type AnalyticsAccount,
  type AnalyticsAuditPort,
  type AnalyticsReaderPort,
  type AnalyticsSessionPort,
  type AnalyticsStoredSession,
  type EmailVerificationDeliveryPort,
  type FinanceReconciliationPort,
  type LiveTicketpayDetailLoader,
  type PasswordHasherPort,
  type PasswordResetDeliveryPort
} from "./index.js";

const now = () => new Date("2026-09-25T12:00:00.000Z");
const eventKey = "1d3413c1-5f52-4e40-989b-55b6cee4760d";
const liveSubjectKey = "a".repeat(64);

class FakeAccounts implements AccountPort {
  private readonly byEmail = new Map<string, AnalyticsAccount>();
  private readonly credentials = new Map<string, string>();
  private readonly verificationTokens = new Map<string, { accountId: string; expiresAt: string }>();
  private readonly verificationIssuedAt = new Map<string, string>();
  private readonly passwordResetTokens = new Map<
    string,
    { accountId: string; expiresAt: string }
  >();
  private readonly failures = new Map<string, { count: number; lockedUntil?: string }>();
  private readonly authEpochs = new Map<string, number>();
  private nextLoginCompletionGate:
    | {
        readonly reached: () => void;
        readonly release: Promise<void>;
      }
    | undefined;
  private nextPasswordResetBeforeEpochGate:
    | {
        readonly reached: () => void;
        readonly release: Promise<void>;
      }
    | undefined;

  public constructor(private readonly sessions: FakeSessions) {}

  public findByEmail(email: string): Promise<AnalyticsAccount | undefined> {
    return Promise.resolve(this.byEmail.get(email));
  }

  public setRole(email: string, role: AnalyticsAccount["role"]): void {
    const account = this.byEmail.get(email);
    if (account === undefined) throw new Error("Account not found");
    this.byEmail.set(email, { ...account, role });
  }

  public findById(accountId: string): Promise<AnalyticsAccount | undefined> {
    return Promise.resolve(
      [...this.byEmail.values()].find((account) => account.accountId === accountId)
    );
  }

  public create(input: {
    readonly email: string;
    readonly passwordHash: string;
    readonly verificationTokenHash: string;
    readonly verificationExpiresAt: string;
    readonly now: string;
  }): Promise<AnalyticsAccount> {
    const account: AnalyticsAccount = {
      accountId: `account-${this.byEmail.size + 1}`,
      email: input.email,
      emailVerified: false,
      createdAt: input.now,
      role: "reader"
    };
    this.byEmail.set(account.email, account);
    this.credentials.set(account.accountId, input.passwordHash);
    this.authEpochs.set(account.accountId, 1);
    this.verificationTokens.set(input.verificationTokenHash, {
      accountId: account.accountId,
      expiresAt: input.verificationExpiresAt
    });
    this.verificationIssuedAt.set(account.accountId, input.now);
    return Promise.resolve(account);
  }

  public getPasswordCredentialSnapshot(
    accountId: string
  ): Promise<{ readonly passwordHash: string; readonly authEpoch: number } | undefined> {
    const passwordHash = this.credentials.get(accountId);
    const authEpoch = this.authEpochs.get(accountId);
    return Promise.resolve(
      passwordHash === undefined || authEpoch === undefined
        ? undefined
        : { passwordHash, authEpoch }
    );
  }

  public getLoginState(accountId: string): Promise<{ readonly lockedUntil?: string }> {
    return Promise.resolve(this.failures.get(accountId) ?? {});
  }

  public recordFailedLogin(input: {
    readonly accountId: string;
    readonly expectedAuthEpoch: number;
    readonly now: string;
    readonly maximumFailures: number;
    readonly lockSeconds: number;
  }): Promise<{ readonly lockedUntil?: string }> {
    if (this.authEpochs.get(input.accountId) !== input.expectedAuthEpoch)
      return Promise.resolve({});
    const current = this.failures.get(input.accountId) ?? { count: 0 };
    const count = current.count + 1;
    const lockedUntil =
      count >= input.maximumFailures
        ? new Date(new Date(input.now).getTime() + input.lockSeconds * 1_000).toISOString()
        : undefined;
    const state = { count, ...(lockedUntil === undefined ? {} : { lockedUntil }) };
    this.failures.set(input.accountId, state);
    return Promise.resolve(state);
  }

  public pauseNextLoginCompletion(): {
    readonly reached: Promise<void>;
    readonly release: () => void;
  } {
    let markReached: (() => void) | undefined;
    let permit: (() => void) | undefined;
    const reached = new Promise<void>((resolve) => {
      markReached = resolve;
    });
    const release = new Promise<void>((resolve) => {
      permit = resolve;
    });
    if (markReached === undefined || permit === undefined)
      throw new Error("Unable to create deterministic login completion gate");
    this.nextLoginCompletionGate = { reached: markReached, release };
    return { reached, release: permit };
  }

  public pauseNextPasswordResetBeforeEpoch(): {
    readonly reached: Promise<void>;
    readonly release: () => void;
  } {
    let markReached: (() => void) | undefined;
    let permit: (() => void) | undefined;
    const reached = new Promise<void>((resolve) => {
      markReached = resolve;
    });
    const release = new Promise<void>((resolve) => {
      permit = resolve;
    });
    if (markReached === undefined || permit === undefined)
      throw new Error("Unable to create deterministic password reset gate");
    this.nextPasswordResetBeforeEpochGate = { reached: markReached, release };
    return { reached, release: permit };
  }

  public async completeLogin(input: {
    readonly accountId: string;
    readonly expectedAuthEpoch: number;
    readonly session: AnalyticsStoredSession;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined> {
    const gate = this.nextLoginCompletionGate;
    this.nextLoginCompletionGate = undefined;
    if (gate !== undefined) {
      gate.reached();
      await gate.release;
    }
    const account = await this.findById(input.accountId);
    const state = this.failures.get(input.accountId);
    if (
      account === undefined ||
      !account.emailVerified ||
      account.disabledAt !== undefined ||
      this.authEpochs.get(input.accountId) !== input.expectedAuthEpoch ||
      (state?.lockedUntil !== undefined && state.lockedUntil > input.now)
    )
      return undefined;
    this.failures.delete(input.accountId);
    await this.sessions.createForCompletedLogin(input.session);
    return account;
  }

  public async verifyEmail(input: {
    readonly verificationTokenHash: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined> {
    const token = this.verificationTokens.get(input.verificationTokenHash);
    if (token === undefined || token.expiresAt < input.now) return undefined;
    const account = await this.findById(token.accountId);
    if (account === undefined) return undefined;
    const verified = { ...account, emailVerified: true, emailVerifiedAt: input.now };
    this.byEmail.set(verified.email, verified);
    this.verificationTokens.delete(input.verificationTokenHash);
    return verified;
  }

  public reissueEmailVerification(input: {
    readonly email: string;
    readonly verificationTokenHash: string;
    readonly verificationExpiresAt: string;
    readonly notBefore: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined> {
    const account = this.byEmail.get(input.email);
    const lastIssuedAt =
      account === undefined ? undefined : this.verificationIssuedAt.get(account.accountId);
    if (
      account === undefined ||
      account.emailVerified ||
      account.disabledAt !== undefined ||
      lastIssuedAt === undefined ||
      lastIssuedAt > input.notBefore
    )
      return Promise.resolve(undefined);
    for (const [tokenHash, pending] of this.verificationTokens) {
      if (pending.accountId === account.accountId) this.verificationTokens.delete(tokenHash);
    }
    this.verificationTokens.set(input.verificationTokenHash, {
      accountId: account.accountId,
      expiresAt: input.verificationExpiresAt
    });
    this.verificationIssuedAt.set(account.accountId, input.now);
    return Promise.resolve(account);
  }

  public beginPasswordReset(input: {
    readonly accountId: string;
    readonly resetTokenHash: string;
    readonly resetExpiresAt: string;
  }): Promise<void> {
    this.passwordResetTokens.set(input.resetTokenHash, {
      accountId: input.accountId,
      expiresAt: input.resetExpiresAt
    });
    return Promise.resolve();
  }

  public async resetPassword(input: {
    readonly resetTokenHash: string;
    readonly passwordHash: string;
    readonly now: string;
  }): Promise<AnalyticsAccount | undefined> {
    const token = this.passwordResetTokens.get(input.resetTokenHash);
    if (token === undefined || token.expiresAt < input.now) return undefined;
    const account = await this.findById(token.accountId);
    if (account === undefined) return undefined;
    this.credentials.set(account.accountId, input.passwordHash);
    this.passwordResetTokens.delete(input.resetTokenHash);
    const gate = this.nextPasswordResetBeforeEpochGate;
    this.nextPasswordResetBeforeEpochGate = undefined;
    if (gate !== undefined) {
      gate.reached();
      await gate.release;
    }
    this.failures.delete(account.accountId);
    this.authEpochs.set(account.accountId, (this.authEpochs.get(account.accountId) ?? 0) + 1);
    await this.sessions.revokeAllForAccount(account.accountId);
    return account;
  }
}

class FakeSessions implements AnalyticsSessionPort {
  private readonly sessions = new Map<string, AnalyticsStoredSession>();
  public revokeAllCount = 0;

  public createForCompletedLogin(input: AnalyticsStoredSession): Promise<void> {
    this.sessions.set(input.tokenHash, input);
    return Promise.resolve();
  }

  public activeCountForAccount(accountId: string): number {
    return [...this.sessions.values()].filter(
      (session) => session.accountId === accountId && session.revokedAt === undefined
    ).length;
  }

  public findByTokenHash(tokenHash: string): Promise<AnalyticsStoredSession | undefined> {
    return Promise.resolve(this.sessions.get(tokenHash));
  }

  public revokeByTokenHash(tokenHash: string): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session !== undefined)
      this.sessions.set(tokenHash, { ...session, revokedAt: now().toISOString() });
    return Promise.resolve();
  }

  public revokeAllForAccount(accountId: string): Promise<void> {
    this.revokeAllCount += 1;
    for (const [tokenHash, session] of this.sessions) {
      if (session.accountId === accountId)
        this.sessions.set(tokenHash, { ...session, revokedAt: now().toISOString() });
    }
    return Promise.resolve();
  }
}

const events: AnalyticsReaderPort = {
  listEventOverviews: () =>
    Promise.resolve([
      {
        eventKey,
        name: "Open Beatz",
        metrics: { ordersCount: 3, ticketsCount: 5 },
        freshAt: "2026-09-25T11:00:00.000Z",
        cycleStatus: "complete"
      }
    ]),
  getSyncHealth: () => Promise.resolve({ status: "healthy", freshAt: "2026-09-25T11:00:00.000Z" }),
  getFinanceReport: ({ eventKey }) =>
    Promise.resolve({
      eventKey,
      currency: "EUR",
      sourceObservedCents: 1200,
      reconciledCents: null,
      varianceCents: null,
      status: "awaiting_reconciliation"
    })
};

const auditEvents: Array<{
  readonly action: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}> = [];
const audit: AnalyticsAuditPort = {
  record: (event) => {
    auditEvents.push(event);
    return Promise.resolve();
  }
};

const deliveryTokens: string[] = [];
const delivery: EmailVerificationDeliveryPort = {
  deliver: (input) => {
    deliveryTokens.push(input.verificationToken);
    return Promise.resolve();
  }
};

const passwordResetTokens: string[] = [];
const passwordResetExpirations: string[] = [];
const passwordResetDelivery: PasswordResetDeliveryPort = {
  deliver: (input) => {
    passwordResetTokens.push(input.resetToken);
    passwordResetExpirations.push(input.expiresAt);
    return Promise.resolve();
  }
};

const liveLoader: LiveTicketpayDetailLoader = {
  load: (input) =>
    Promise.resolve({
      eventKey: input.eventKey,
      resource: input.resource,
      subjectKey: input.subjectKey,
      qrCode: "raw-value"
    })
};

const financeWrites: unknown[] = [];
const finance: FinanceReconciliationPort = {
  record: (input) => {
    financeWrites.push(input);
    return Promise.resolve({
      eventKey: input.eventKey,
      currency: input.currency,
      sourceObservedCents: 1200,
      reconciledCents: input.reconciledCents,
      varianceCents: input.reconciledCents === null ? null : input.reconciledCents - 1200,
      status: input.status,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo
    });
  }
};

/**
 * Production hashing is memory-hard argon2id (about 250 ms per derivation on an idle machine and
 * several seconds under CPU load), so almost every test would otherwise spend its time there. Only
 * the test that asserts the production hash format opts into the real hasher.
 */
const fastPasswordHasher: PasswordHasherPort = {
  hash: (password) =>
    Promise.resolve(`test-hash$${createHash("sha256").update(password).digest("base64url")}`),
  verify: (password, encodedHash) =>
    Promise.resolve(
      encodedHash === `test-hash$${createHash("sha256").update(password).digest("base64url")}`
    )
};

const start = async (
  liveRawDetailsEnabled = false,
  configOverrides: Partial<AnalyticsAdminApiConfig> = {},
  dependencies: {
    readonly verificationDelivery?: EmailVerificationDeliveryPort | undefined;
    readonly clock?: (() => Date) | undefined;
    readonly useProductionPasswordHashing?: boolean | undefined;
  } = {}
) => {
  auditEvents.length = 0;
  deliveryTokens.length = 0;
  passwordResetTokens.length = 0;
  passwordResetExpirations.length = 0;
  financeWrites.length = 0;
  const sessions = new FakeSessions();
  const accounts = new FakeAccounts(sessions);
  const api = createAnalyticsAdminApi({
    accounts,
    sessions,
    audit,
    analytics: events,
    finance,
    liveDetails: liveLoader,
    verificationDelivery: dependencies.verificationDelivery ?? delivery,
    passwordResetDelivery,
    passwordHasher:
      dependencies.useProductionPasswordHashing === true ? undefined : fastPasswordHasher,
    config: {
      liveRawDetailsEnabled,
      sessionTtlSeconds: 3_600,
      csrfHeaderName: "x-csrf-token",
      ...configOverrides
    },
    now: dependencies.clock ?? now
  });
  api.server.listen(0, "127.0.0.1");
  await once(api.server, "listening");
  const address = api.server.address() as AddressInfo;
  return { api, accounts, sessions, baseUrl: `http://127.0.0.1:${address.port}` };
};

const servers: Array<ReturnType<typeof createAnalyticsAdminApi>["server"]> = [];
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve()))
          )
      )
  );
});

describe("analytics admin API", () => {
  it("bounds requests per client before parsing untrusted input", async () => {
    const { api, baseUrl } = await start(false, { maxRequestsPerMinute: 1 });
    servers.push(api.server);

    expect((await fetch(`${baseUrl}/healthz`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/healthz`)).status).toBe(429);
  });

  it("registers an unverified account, verifies it, and creates an opaque protected session", async () => {
    const { api, accounts, baseUrl } = await start(
      false,
      {},
      { useProductionPasswordHashing: true }
    );
    servers.push(api.server);

    const registration = await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "admin@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(registration.status).toBe(201);
    await expect(registration.json()).resolves.toMatchObject({
      account: { email: "admin@example.test", emailVerified: false },
      verificationRequired: true
    });
    expect(deliveryTokens).toHaveLength(1);
    await expect(accounts.getPasswordCredentialSnapshot("account-1")).resolves.toMatchObject({
      passwordHash: expect.stringMatching(/^argon2id\$v=1\$m=65536,t=3,p=4\$/) as unknown
    });

    const beforeVerification = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "admin@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(beforeVerification.status).toBe(403);

    const verification = await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });
    expect(verification.status).toBe(200);

    const login = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "admin@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    const session = (await login.json()) as { readonly session: { readonly csrfToken: string } };

    const response = await fetch(`${baseUrl}/v1/events`, { headers: { cookie } });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      events: [{ eventKey }]
    });

    const health = await fetch(`${baseUrl}/v1/sync/health`, { headers: { cookie } });
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toEqual({
      health: { status: "healthy", freshAt: "2026-09-25T11:00:00.000Z" }
    });

    const finance = await fetch(`${baseUrl}/v1/finance/events/${eventKey}`, {
      headers: { cookie }
    });
    expect(finance.status).toBe(200);
    await expect(finance.json()).resolves.toMatchObject({
      report: { eventKey, status: "awaiting_reconciliation" }
    });

    const logoutWithoutCsrf = await fetch(`${baseUrl}/v1/auth/logout`, {
      method: "POST",
      headers: { cookie }
    });
    expect(logoutWithoutCsrf.status).toBe(403);

    const logout = await fetch(`${baseUrl}/v1/auth/logout`, {
      method: "POST",
      headers: { cookie, "x-csrf-token": session.session.csrfToken }
    });
    expect(logout.status).toBe(204);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
    // Three real argon2id derivations (register, rejected login, login) at about 250 ms each on an
    // idle machine; CPU contention multiplies that, so this single test gets an explicit budget.
  }, 60_000);

  it("keeps a failed verification delivery recoverable through a non-enumerating, cooldown-limited resend", async () => {
    let current = new Date("2026-09-25T12:00:00.000Z");
    const delivered: string[] = [];
    let failedDeliveries = 1;
    const flakyDelivery: EmailVerificationDeliveryPort = {
      deliver: (input) => {
        if (failedDeliveries > 0) {
          failedDeliveries -= 1;
          return Promise.reject(new Error("SMTP temporarily unavailable"));
        }
        delivered.push(input.verificationToken);
        return Promise.resolve();
      }
    };
    const { api, baseUrl } = await start(
      false,
      { emailVerificationResendCooldownSeconds: 30 },
      { verificationDelivery: flakyDelivery, clock: () => current }
    );
    servers.push(api.server);

    const registration = await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "delivery-retry@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(registration.status).toBe(201);
    expect(delivered).toHaveLength(0);

    const immediate = await fetch(`${baseUrl}/v1/auth/verification/resend`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "delivery-retry@example.test" })
    });
    const unknown = await fetch(`${baseUrl}/v1/auth/verification/resend`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "missing@example.test" })
    });
    expect(immediate.status).toBe(202);
    expect(unknown.status).toBe(202);
    await expect(immediate.json()).resolves.toEqual({ status: "accepted" });
    await expect(unknown.json()).resolves.toEqual({ status: "accepted" });
    expect(delivered).toHaveLength(0);

    current = new Date(current.getTime() + 31_000);
    const reissued = await fetch(`${baseUrl}/v1/auth/verification/resend`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "delivery-retry@example.test" })
    });
    expect(reissued.status).toBe(202);
    await expect(reissued.json()).resolves.toEqual({ status: "accepted" });
    expect(delivered).toHaveLength(1);

    const verified = await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: delivered[0] })
    });
    expect(verified.status).toBe(200);
    expect(JSON.stringify(auditEvents)).not.toContain(delivered[0]!);
  });

  it("keeps raw TicketPAY detail disabled until the explicit flag is enabled and audits no raw values", async () => {
    const disabled = await start(false);
    servers.push(disabled.api.server);
    const enabled = await start(true);
    servers.push(enabled.api.server);

    const authenticate = async (baseUrl: string) => {
      await fetch(`${baseUrl}/v1/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: `${baseUrl.length}@example.test`,
          password: "correct horse battery staple"
        })
      });
      const token = deliveryTokens.at(-1)!;
      await fetch(`${baseUrl}/v1/auth/verify-email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ verificationToken: token })
      });
      const login = await fetch(`${baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: `${baseUrl.length}@example.test`,
          password: "correct horse battery staple"
        })
      });
      return login.headers.get("set-cookie")!;
    };

    const disabledCookie = await authenticate(disabled.baseUrl);
    const disabledResponse = await fetch(
      `${disabled.baseUrl}/v1/events/${eventKey}/live/tickets/${liveSubjectKey}`,
      { headers: { cookie: disabledCookie } }
    );
    expect(disabledResponse.status).toBe(404);

    const enabledCookie = await authenticate(enabled.baseUrl);
    const enabledResponse = await fetch(
      `${enabled.baseUrl}/v1/events/${eventKey}/live/tickets/${liveSubjectKey}`,
      { headers: { cookie: enabledCookie } }
    );
    expect(enabledResponse.status).toBe(200);
    expect(enabledResponse.headers.get("cache-control")).toBe("no-store");
    await expect(enabledResponse.json()).resolves.toEqual({
      detail: { eventKey, resource: "tickets", subjectKey: liveSubjectKey, qrCode: "raw-value" }
    });
    expect(JSON.stringify(auditEvents)).not.toContain("raw-value");
    expect(JSON.stringify(auditEvents)).not.toContain(eventKey);
    expect(auditEvents.some((event) => event.action === "live_detail.read")).toBe(true);
  });

  it("permits immutable reconciliation revisions only to finance or system accounts", async () => {
    const { api, accounts, baseUrl } = await start();
    servers.push(api.server);
    const email = "finance@example.test";
    await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "correct horse battery staple" })
    });
    await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });
    const readerLogin = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "correct horse battery staple" })
    });
    const readerSession = (await readerLogin.json()) as {
      readonly session: { readonly csrfToken: string };
    };
    const readerWrite = await fetch(`${baseUrl}/v1/finance/reconciliations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: readerLogin.headers.get("set-cookie")!,
        "x-csrf-token": readerSession.session.csrfToken
      },
      body: JSON.stringify({
        eventKey: "1d3413c1-5f52-4e40-989b-55b6cee4760d",
        currency: "EUR",
        periodFrom: "2026-09-01",
        periodTo: "2026-09-01",
        reconciledCents: 1200,
        status: "reconciled",
        approvalStatus: "approved",
        evidenceReference: "payout-2026-09-01"
      })
    });
    expect(readerWrite.status).toBe(403);

    accounts.setRole(email, "finance");
    const financeLogin = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "correct horse battery staple" })
    });
    const financeSession = (await financeLogin.json()) as {
      readonly session: { readonly csrfToken: string };
    };
    const financeWrite = await fetch(`${baseUrl}/v1/finance/reconciliations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: financeLogin.headers.get("set-cookie")!,
        "x-csrf-token": financeSession.session.csrfToken
      },
      body: JSON.stringify({
        eventKey: "1d3413c1-5f52-4e40-989b-55b6cee4760d",
        currency: "EUR",
        periodFrom: "2026-09-01",
        periodTo: "2026-09-01",
        reconciledCents: 1200,
        status: "reconciled",
        approvalStatus: "approved",
        evidenceReference: "payout-2026-09-01"
      })
    });
    expect(financeWrite.status).toBe(201);
    await expect(financeWrite.json()).resolves.toMatchObject({
      report: { status: "reconciled", varianceCents: 0 }
    });
    expect(financeWrites).toHaveLength(1);
    expect(JSON.stringify(auditEvents)).not.toContain("payout-2026-09-01");
  });

  it("locks repeated bad password attempts without exposing a session", async () => {
    const { api, baseUrl } = await start();
    servers.push(api.server);
    await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "lockout@example.test",
        password: "correct horse battery staple"
      })
    });
    await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "lockout@example.test",
          password: "wrong correct horse battery"
        })
      });
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
    }

    const locked = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "lockout@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(locked.status).toBe(429);
    expect(locked.headers.get("set-cookie")).toBeNull();
  });

  it("does not enumerate reset requests and atomically clears lockout while revoking all sessions", async () => {
    const { api, accounts, sessions, baseUrl } = await start();
    servers.push(api.server);
    await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "reset@example.test",
        password: "correct horse battery staple"
      })
    });
    await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });
    const beforeReset = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "reset@example.test",
        password: "correct horse battery staple"
      })
    });
    const priorCookie = beforeReset.headers.get("set-cookie")!;
    const account = await accounts.findByEmail("reset@example.test");
    if (account === undefined) throw new Error("Test account was not created");
    await accounts.recordFailedLogin({
      accountId: account.accountId,
      expectedAuthEpoch: 1,
      now: now().toISOString(),
      maximumFailures: 1,
      lockSeconds: 900
    });
    expect((await accounts.getLoginState(account.accountId)).lockedUntil).toBeDefined();

    const existing = await fetch(`${baseUrl}/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "reset@example.test" })
    });
    const unknown = await fetch(`${baseUrl}/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "missing@example.test" })
    });
    expect(existing.status).toBe(202);
    expect(unknown.status).toBe(202);
    await expect(existing.json()).resolves.toEqual({ status: "accepted" });
    await expect(unknown.json()).resolves.toEqual({ status: "accepted" });
    expect(passwordResetTokens).toHaveLength(1);
    expect(passwordResetTokens[0]).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(passwordResetExpirations).toEqual(["2026-09-25T13:00:00.000Z"]);

    const completed = await fetch(`${baseUrl}/v1/auth/password-reset/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resetToken: passwordResetTokens[0],
        password: "new correct horse battery staple"
      })
    });
    expect(completed.status).toBe(200);
    expect(JSON.stringify(auditEvents)).not.toContain(passwordResetTokens[0]!);
    expect(await accounts.getLoginState(account.accountId)).toEqual({});
    // The fake implements this as part of AccountPort.resetPassword. A second
    // host-level revocation would make the count two.
    expect(sessions.revokeAllCount).toBe(1);

    const revoked = await fetch(`${baseUrl}/v1/events`, { headers: { cookie: priorCookie } });
    expect(revoked.status).toBe(401);
    const oldPassword = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "reset@example.test",
        password: "correct horse battery staple"
      })
    });
    expect(oldPassword.status).toBe(401);
    const newPassword = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "reset@example.test",
        password: "new correct horse battery staple"
      })
    });
    expect(newPassword.status).toBe(200);
  });

  it("rejects a login verified against a pre-reset epoch and revokes a session that completed first", async () => {
    const { api, accounts, sessions, baseUrl } = await start();
    servers.push(api.server);
    const email = "epoch-race@example.test";
    const initialPassword = "correct horse battery staple";
    const firstResetPassword = "first reset battery staple";
    const secondResetPassword = "second reset battery staple";

    await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: initialPassword })
    });
    await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });
    const account = await accounts.findByEmail(email);
    if (account === undefined) throw new Error("Test account was not created");

    // Completion before a reset is safe because the reset revokes it in its
    // own transaction.
    const completedBeforeReset = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: initialPassword })
    });
    expect(completedBeforeReset.status).toBe(200);
    expect(sessions.activeCountForAccount(account.accountId)).toBe(1);
    await fetch(`${baseUrl}/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email })
    });
    const firstReset = await fetch(`${baseUrl}/v1/auth/password-reset/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resetToken: passwordResetTokens.at(-1),
        password: firstResetPassword
      })
    });
    expect(firstReset.status).toBe(200);
    expect(sessions.activeCountForAccount(account.accountId)).toBe(0);

    // Pause after Argon2id has verified the current password but before the
    // account port's atomic epoch/state/session completion. Resetting during
    // that gap must make the stale completion return no session.
    const gate = accounts.pauseNextLoginCompletion();
    const staleLogin = fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: firstResetPassword })
    });
    await gate.reached;
    await fetch(`${baseUrl}/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email })
    });
    const secondReset = await fetch(`${baseUrl}/v1/auth/password-reset/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resetToken: passwordResetTokens.at(-1),
        password: secondResetPassword
      })
    });
    expect(secondReset.status).toBe(200);
    gate.release();

    const rejected = await staleLogin;
    expect(rejected.status).toBe(401);
    expect(rejected.headers.get("set-cookie")).toBeNull();
    expect(sessions.activeCountForAccount(account.accountId)).toBe(0);

    const currentLogin = await fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: secondResetPassword })
    });
    expect(currentLogin.status).toBe(200);
    expect(sessions.activeCountForAccount(account.accountId)).toBe(1);
  });

  it("revokes a stale session when reset has started but login obtains the account lock first", async () => {
    const { api, accounts, sessions, baseUrl } = await start();
    servers.push(api.server);
    const email = "reset-first-race@example.test";
    const oldPassword = "correct horse battery staple";
    const newPassword = "fresh reset battery staple";

    await fetch(`${baseUrl}/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: oldPassword })
    });
    await fetch(`${baseUrl}/v1/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationToken: deliveryTokens[0] })
    });
    const account = await accounts.findByEmail(email);
    if (account === undefined) throw new Error("Test account was not created");

    await fetch(`${baseUrl}/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email })
    });
    const loginGate = accounts.pauseNextLoginCompletion();
    const staleLogin = fetch(`${baseUrl}/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: oldPassword })
    });
    await loginGate.reached;

    // The reset has consumed/written the credential but has not obtained the
    // account lock to increment its epoch yet. Release the old verification so
    // it wins that lock and inserts a session, precisely the former CTE-snapshot
    // race that the fresh revocation statement must close.
    const resetGate = accounts.pauseNextPasswordResetBeforeEpoch();
    const reset = fetch(`${baseUrl}/v1/auth/password-reset/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ resetToken: passwordResetTokens.at(-1), password: newPassword })
    });
    await resetGate.reached;
    loginGate.release();
    const staleResponse = await staleLogin;
    expect(staleResponse.status).toBe(200);
    const staleCookie = staleResponse.headers.get("set-cookie")!;
    expect(sessions.activeCountForAccount(account.accountId)).toBe(1);

    resetGate.release();
    expect((await reset).status).toBe(200);
    expect(sessions.activeCountForAccount(account.accountId)).toBe(0);
    expect((await fetch(`${baseUrl}/v1/events`, { headers: { cookie: staleCookie } })).status).toBe(
      401
    );
  });
});

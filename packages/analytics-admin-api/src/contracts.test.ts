import { describe, expect, it } from "vitest";

import {
  isAnalyticsAuthEpoch,
  isAnalyticsLoginCompletion,
  isAnalyticsPasswordCredentialSnapshot,
  isAuthSession,
  isEmailVerificationResendRequest,
  isEventOverview,
  isFinanceReport,
  isLiveDetailRequest,
  isLoginRequest,
  isPasswordResetConfirmRequest,
  isPasswordResetRequest,
  isRegistrationRequest,
  parseAnalyticsAuthEpoch,
  parseAnalyticsLoginCompletion,
  parseAnalyticsPasswordCredentialSnapshot,
  parseAuthSession,
  parseEmailVerificationResendRequest,
  parseEventOverview,
  parseFinanceReport,
  parseLiveDetailRequest,
  parseLoginRequest,
  parsePasswordResetConfirmRequest,
  parsePasswordResetRequest,
  parseRegistrationRequest
} from "./index.js";

describe("analytics admin API contracts", () => {
  it("pairs runtime parsers and guards at every public request/result boundary", () => {
    const eventKey = "1d3413c1-5f52-4e40-989b-55b6cee4760d";
    const subjectKey = "a".repeat(64);
    const registration = parseRegistrationRequest({
      email: "Admin@Example.test",
      password: "correct horse battery staple"
    });
    expect(registration.email).toBe("admin@example.test");
    expect(
      isRegistrationRequest({ email: "not-an-email", password: "correct horse battery staple" })
    ).toBe(false);

    expect(parseLoginRequest(registration)).toEqual(registration);
    expect(isLoginRequest({ email: "admin@example.test", password: "too-short" })).toBe(false);

    expect(parseAnalyticsAuthEpoch(1)).toBe(1);
    expect(isAnalyticsAuthEpoch(0)).toBe(false);
    const credentialSnapshot = parseAnalyticsPasswordCredentialSnapshot({
      passwordHash: "argon2id$v=1$m=65536,t=3,p=4$test-salt$test-derived-value",
      authEpoch: 1
    });
    expect(isAnalyticsPasswordCredentialSnapshot(credentialSnapshot)).toBe(true);
    expect(isAnalyticsPasswordCredentialSnapshot({ ...credentialSnapshot, authEpoch: 0 })).toBe(
      false
    );

    expect(parsePasswordResetRequest({ email: "Admin@Example.test" }).email).toBe(
      "admin@example.test"
    );
    expect(isPasswordResetRequest({ email: "admin@example.test", unexpected: "field" })).toBe(
      false
    );
    expect(parseEmailVerificationResendRequest({ email: "Admin@Example.test" }).email).toBe(
      "admin@example.test"
    );
    expect(
      isEmailVerificationResendRequest({ email: "admin@example.test", unexpected: "field" })
    ).toBe(false);
    expect(
      isPasswordResetConfirmRequest(
        parsePasswordResetConfirmRequest({
          resetToken: "eJYdS9Tj_5z2Ftcw8PzSq3CzvkP3AAMYVwrOwuKaxrU",
          password: "new correct horse battery staple"
        })
      )
    ).toBe(true);

    const session = parseAuthSession({
      accountId: "account-1",
      email: "admin@example.test",
      emailVerified: true,
      expiresAt: "2026-09-25T13:00:00.000Z",
      csrfToken: "eJYdS9Tj_5z2Ftcw8PzSq3CzvkP3AAMYVwrOwuKaxrU"
    });
    expect(isAuthSession(session)).toBe(true);
    const completion = parseAnalyticsLoginCompletion({
      accountId: "account-1",
      expectedAuthEpoch: 1,
      session: {
        accountId: "account-1",
        tokenHash: "a".repeat(64),
        csrfTokenHash: "b".repeat(64),
        issuedAt: "2026-09-25T12:00:00.000Z",
        expiresAt: "2026-09-25T13:00:00.000Z"
      },
      now: "2026-09-25T12:00:00.000Z"
    });
    expect(isAnalyticsLoginCompletion(completion)).toBe(true);
    expect(
      isAnalyticsLoginCompletion({
        ...completion,
        session: { ...completion.session, accountId: "other-account" }
      })
    ).toBe(false);

    const request = parseLiveDetailRequest({ eventKey, resource: "tickets", subjectKey });
    expect(isLiveDetailRequest(request)).toBe(true);
    expect(isLiveDetailRequest({ eventKey, resource: "employees", subjectKey })).toBe(false);
    expect(isLiveDetailRequest({ eventKey, resource: "tickets" })).toBe(false);

    const overview = parseEventOverview({
      eventKey,
      name: "Open Beatz",
      metrics: { ordersCount: 3 },
      freshAt: "2026-09-25T11:00:00.000Z",
      cycleStatus: "complete"
    });
    expect(isEventOverview(overview)).toBe(true);

    const finance = parseFinanceReport({
      eventKey,
      currency: "EUR",
      sourceObservedCents: 1200,
      reconciledCents: null,
      varianceCents: null,
      status: "awaiting_reconciliation"
    });
    expect(isFinanceReport(finance)).toBe(true);
  });
});

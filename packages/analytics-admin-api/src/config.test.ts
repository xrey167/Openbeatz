import { describe, expect, it } from "vitest";

import { isAnalyticsAdminRuntimeConfig, parseAnalyticsAdminRuntimeConfig } from "./config.js";

const requiredEnvironment = {
  ANALYTICS_ADMIN_DATABASE_URL:
    "postgresql://analytics_admin:secret@db.example.test:5432/openbeatz",
  ANALYTICS_TENANT_KEY: "openbeatz",
  ANALYTICS_ADMIN_SMTP_HOST: "smtp.example.test",
  ANALYTICS_ADMIN_SMTP_FROM: "analytics@example.test",
  ANALYTICS_ADMIN_PUBLIC_BASE_URL: "https://analytics.example.test"
} as const;

const enabledLiveEnvironment = {
  LIVE_RAW_DETAILS_ENABLED: "true",
  LIVE_RAW_DETAILS_APPROVAL_REFERENCE: "DPIA-2026-analytics-live-001",
  ANALYTICS_LIVE_PROXY_DATABASE_URL:
    "postgresql://analytics_live_proxy:separate-secret@db.example.test:5432/openbeatz",
  TICKETPAY_API_KEY: "ticketpay-api-key",
  TICKETPAY_ANALYTICS_HMAC_SECRET: "ticketpay-live-hmac-secret",
  ANALYTICS_LIVE_LOCATOR_KEY: Buffer.alloc(32, 7).toString("base64"),
  ANALYTICS_LIVE_LOCATOR_KEY_VERSION: "1"
} as const;

describe("analytics admin runtime configuration", () => {
  it("uses a loopback bind and keeps raw TicketPAY details disabled by default", () => {
    const config = parseAnalyticsAdminRuntimeConfig({
      ...requiredEnvironment,
      ANALYTICS_ADMIN_EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS: "90"
    });

    expect(config).toMatchObject({
      databaseUrl: requiredEnvironment.ANALYTICS_ADMIN_DATABASE_URL,
      tenantKey: "openbeatz",
      host: {
        bindHost: "127.0.0.1",
        port: 3_001,
        liveRawDetailsEnabled: false,
        emailVerificationResendCooldownSeconds: 90
      },
      smtp: {
        host: "smtp.example.test",
        port: 587,
        secure: false,
        from: "analytics@example.test"
      }
    });
    expect(isAnalyticsAdminRuntimeConfig(config)).toBe(true);
    expect(isAnalyticsAdminRuntimeConfig({ ...config, unexpected: true })).toBe(false);
  });

  it("requires every dedicated dependency before an operator can enable raw provider access", () => {
    expect(() =>
      parseAnalyticsAdminRuntimeConfig({
        ...requiredEnvironment,
        LIVE_RAW_DETAILS_ENABLED: "true"
      })
    ).toThrow();

    expect(() =>
      parseAnalyticsAdminRuntimeConfig({
        ...requiredEnvironment,
        ...enabledLiveEnvironment,
        LIVE_RAW_DETAILS_APPROVAL_REFERENCE: undefined
      })
    ).toThrow();

    expect(() =>
      parseAnalyticsAdminRuntimeConfig({
        ...requiredEnvironment,
        ...enabledLiveEnvironment,
        ANALYTICS_LIVE_LOCATOR_KEY: "a".repeat(44)
      })
    ).toThrow();

    const config = parseAnalyticsAdminRuntimeConfig({
      ...requiredEnvironment,
      ...enabledLiveEnvironment
    });
    expect(config.host.liveRawDetailsEnabled).toBe(true);
    expect(config.live).toMatchObject({
      approvalReference: "DPIA-2026-analytics-live-001",
      locatorKeyVersion: 1
    });
    expect(JSON.stringify(config)).not.toContain(enabledLiveEnvironment.TICKETPAY_API_KEY);
    expect(JSON.stringify(config)).not.toContain(enabledLiveEnvironment.ANALYTICS_LIVE_LOCATOR_KEY);
  });

  it("requires distinct admin database and mail configuration without exposing secret values", () => {
    expect(() =>
      parseAnalyticsAdminRuntimeConfig({
        ANALYTICS_TENANT_KEY: "openbeatz",
        ANALYTICS_ADMIN_SMTP_HOST: "smtp.example.test",
        ANALYTICS_ADMIN_SMTP_FROM: "analytics@example.test",
        ANALYTICS_ADMIN_PUBLIC_BASE_URL: "https://analytics.example.test"
      })
    ).toThrow();
    expect(() =>
      parseAnalyticsAdminRuntimeConfig({
        ...requiredEnvironment,
        ANALYTICS_ADMIN_PUBLIC_BASE_URL: "http://analytics.example.test"
      })
    ).toThrow();
    expect(
      isAnalyticsAdminRuntimeConfig({
        databaseUrl: "postgresql://analytics_admin:secret@db.example.test/openbeatz"
      })
    ).toBe(false);
  });
});

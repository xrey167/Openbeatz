import { describe, expect, it } from "vitest";

import { parseAnalyticsAdminRuntimeConfig } from "./config.js";
import { createAnalyticsAdminRuntime } from "./runtime.js";

describe("analytics admin deployment runtime", () => {
  it("composes PostgreSQL and SMTP ports while keeping raw provider access unavailable", async () => {
    const runtime = createAnalyticsAdminRuntime(
      parseAnalyticsAdminRuntimeConfig({
        ANALYTICS_ADMIN_DATABASE_URL:
          "postgresql://analytics_admin:secret@db.example.test:5432/openbeatz",
        ANALYTICS_TENANT_KEY: "openbeatz",
        ANALYTICS_ADMIN_SMTP_HOST: "smtp.example.test",
        ANALYTICS_ADMIN_SMTP_FROM: "analytics@example.test",
        ANALYTICS_ADMIN_PUBLIC_BASE_URL: "https://analytics.example.test"
      })
    );

    expect(runtime.api.config.liveRawDetailsEnabled).toBe(false);
    expect(runtime.api.config.exposeVerificationTokenForTesting).toBe(false);
    expect(runtime.api.server.listening).toBe(false);

    await runtime.close();
  });

  it("composes the dedicated live proxy only after the explicit approval gate is present", async () => {
    const runtime = createAnalyticsAdminRuntime(
      parseAnalyticsAdminRuntimeConfig({
        ANALYTICS_ADMIN_DATABASE_URL:
          "postgresql://analytics_admin:secret@db.example.test:5432/openbeatz",
        ANALYTICS_TENANT_KEY: "openbeatz",
        ANALYTICS_ADMIN_SMTP_HOST: "smtp.example.test",
        ANALYTICS_ADMIN_SMTP_FROM: "analytics@example.test",
        ANALYTICS_ADMIN_PUBLIC_BASE_URL: "https://analytics.example.test",
        LIVE_RAW_DETAILS_ENABLED: "true",
        LIVE_RAW_DETAILS_APPROVAL_REFERENCE: "DPIA-2026-analytics-live-001",
        ANALYTICS_LIVE_PROXY_DATABASE_URL:
          "postgresql://analytics_live_proxy:separate-secret@db.example.test:5432/openbeatz",
        TICKETPAY_API_KEY: "ticketpay-api-key",
        TICKETPAY_ANALYTICS_HMAC_SECRET: "ticketpay-live-detail-test-secret",
        ANALYTICS_LIVE_LOCATOR_KEY: Buffer.alloc(32, 31).toString("base64"),
        ANALYTICS_LIVE_LOCATOR_KEY_VERSION: "1"
      })
    );

    expect(runtime.api.config.liveRawDetailsEnabled).toBe(true);
    await runtime.close();
  });
});

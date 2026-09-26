import { describe, expect, it } from "vitest";

import {
  createAnalyticsSyncRuntime,
  isAnalyticsSyncRuntimeConfig,
  parseAnalyticsSyncRuntimeConfig,
  parseAnalyticsSyncCommand,
  runAnalyticsSyncCli,
  type AnalyticsSyncRuntime
} from "./runtime.js";

const environment = {
  ANALYTICS_DATABASE_URL:
    "postgresql://analytics_writer:database-secret@db.example.test:5432/openbeatz",
  ANALYTICS_TENANT_KEY: "openbeatz",
  ANALYTICS_SYNC_HOLDER_ID: "sync-worker-1",
  TICKETPAY_API_KEY: "ticketpay-secret",
  TICKETPAY_ANALYTICS_HMAC_SECRET: "1234567890abcdef"
} as const;

describe("analytics sync runtime configuration", () => {
  it("builds an account-wide standalone TicketPAY/PostgreSQL configuration without exposing secrets", () => {
    const config = parseAnalyticsSyncRuntimeConfig(environment);

    expect(config).toMatchObject({
      tenantKey: "openbeatz",
      holderId: "sync-worker-1",
      pageSize: 100,
      maxPagesPerResource: 1_000,
      capThreshold: 10_000,
      mappingVersion: 1,
      pollIntervalMs: 300_000
    });
    expect(config).not.toHaveProperty("eventIds");
    expect(isAnalyticsSyncRuntimeConfig(config)).toBe(true);
    expect(JSON.stringify(config)).not.toContain(environment.TICKETPAY_API_KEY);
    expect(JSON.stringify(config)).not.toContain(environment.TICKETPAY_ANALYTICS_HMAC_SECRET);
  });

  it("rejects missing credentials and an insecure TicketPAY base URL", () => {
    expect(() =>
      parseAnalyticsSyncRuntimeConfig({
        ...environment,
        TICKETPAY_API_KEY: undefined
      })
    ).toThrow();
    expect(() =>
      parseAnalyticsSyncRuntimeConfig({
        ...environment,
        TICKETPAY_API_BASE_URL: "http://ticketpay.example.test"
      })
    ).toThrow();
  });

  it("composes the concrete PostgreSQL, TicketPAY, and normalizer boundaries without an eager source call", async () => {
    const runtime = createAnalyticsSyncRuntime(parseAnalyticsSyncRuntimeConfig(environment));

    try {
      expect(runtime.config.tenantKey).toBe("openbeatz");
    } finally {
      await runtime.close();
    }
  });
});

describe("analytics sync CLI dispatch", () => {
  it("runs one fenced account sync and emits only a safe summary", async () => {
    const output: string[] = [];
    const calls: string[] = [];
    const runtime: AnalyticsSyncRuntime = {
      config: parseAnalyticsSyncRuntimeConfig(environment),
      doctor: () => Promise.resolve({ database: "migrated", provider: "configured" }),
      syncOnce: () =>
        Promise.resolve({
          tenantKey: "openbeatz",
          cycleId: "0d2c1e2a-3a0b-4cc6-a00d-5fd339bdd89b",
          status: "published",
          eventCount: 2,
          pageCount: 5,
          projectionCount: 12
        }),
      close: () => {
        calls.push("close");
        return Promise.resolve();
      }
    };

    await runAnalyticsSyncCli({
      args: ["sync", "--once"],
      environment,
      createRuntime: () => runtime,
      write: (record) => output.push(JSON.stringify(record))
    });

    expect(calls).toEqual(["close"]);
    expect(output).toEqual([
      JSON.stringify({
        event: "analytics_sync.run_succeeded",
        status: "published",
        cycleId: "0d2c1e2a-3a0b-4cc6-a00d-5fd339bdd89b",
        eventCount: 2,
        pageCount: 5,
        projectionCount: 12
      })
    ]);
    expect(output.join("\n")).not.toContain(environment.TICKETPAY_API_KEY);
    expect(output.join("\n")).not.toContain(environment.TICKETPAY_ANALYTICS_HMAC_SECRET);
  });

  it("runs the daemon through its doctor check, stops on signal, and rejects ambiguous commands", async () => {
    const output: string[] = [];
    const calls: string[] = [];
    const controller = new AbortController();
    const runtime: AnalyticsSyncRuntime = {
      config: parseAnalyticsSyncRuntimeConfig(environment),
      doctor: () => {
        calls.push("doctor");
        return Promise.resolve({ database: "migrated", provider: "configured" });
      },
      syncOnce: () => {
        calls.push("sync");
        controller.abort();
        return Promise.resolve({
          tenantKey: "openbeatz",
          cycleId: "0d2c1e2a-3a0b-4cc6-a00d-5fd339bdd89b",
          status: "published",
          eventCount: 0,
          pageCount: 0,
          projectionCount: 0
        });
      },
      close: () => {
        calls.push("close");
        return Promise.resolve();
      }
    };

    await runAnalyticsSyncCli({
      args: ["daemon"],
      environment,
      createRuntime: () => runtime,
      signal: controller.signal,
      write: (record) => output.push(String(record.event))
    });

    expect(calls).toEqual(["doctor", "sync", "close"]);
    expect(output).toEqual([
      "analytics_sync.daemon_started",
      "analytics_sync.doctor_succeeded",
      "analytics_sync.run_succeeded",
      "analytics_sync.daemon_stopped"
    ]);
    expect(() => parseAnalyticsSyncCommand(["sync"])).toThrow("sync --once");
  });
});

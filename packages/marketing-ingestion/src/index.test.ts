import { describe, expect, it } from "vitest";
import {
  MarketingReplayWorker,
  OdooMarketingIngestionPort,
  OdooMarketingReplayPort,
  OdooMarketingSyncCheckpointPort,
  OdooMarketingSyncLeasePort,
  parseMarketingIngestionResponse,
  parseNormalizedMarketingEvent
} from "./index.js";

const event = {
  source: "ticketpay",
  entityType: "ticket",
  externalId: "T-42",
  occurredAt: "2026-09-23T12:00:00.000Z",
  correlationId: "test-correlation",
  versionOrHash: "sha256:123",
  payloadReference: "vault://ticketpay/T-42",
  data: { engagementType: "purchase" }
};

describe("normalized marketing ingestion contract", () => {
  it("preserves a complete versioned source event", () => {
    expect(parseNormalizedMarketingEvent(event)).toEqual(event);
  });

  it("rejects a payload without a stable external identity", () => {
    expect(() => parseNormalizedMarketingEvent({ ...event, externalId: " " })).toThrow(
      "externalId must be a non-empty string"
    );
  });

  it("accepts review and replay outcomes without inventing target identifiers", () => {
    expect(
      parseMarketingIngestionResponse({ outcome: "reviewRequired", runId: 3, reviewId: 9 })
    ).toEqual({
      outcome: "reviewRequired",
      runId: 3,
      reviewId: 9
    });
    expect(parseMarketingIngestionResponse({ outcome: "idempotentReplay", runId: 4 })).toEqual({
      outcome: "idempotentReplay",
      runId: 4
    });
    expect(parseMarketingIngestionResponse({ outcome: "updated", runId: 5, targetId: 12 })).toEqual(
      {
        outcome: "updated",
        runId: 5,
        targetId: 12
      }
    );
  });

  it("uses Odoo's named ingestion service rather than direct model writes", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingIngestionPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        return Promise.resolve({ outcome: "accepted", runId: 7, targetId: 11 });
      }
    });

    await expect(port.ingest(event)).resolves.toEqual({
      outcome: "accepted",
      runId: 7,
      targetId: 11
    });
    expect(calls).toEqual([["openbeatz.marketing.ingestion", "ingest", [event]]]);
  });

  it("leases and re-ingests only the exact source event requested by Odoo", async () => {
    const calls: unknown[][] = [];
    const gateway = {
      executeKw: (model: string, method: string, args: readonly unknown[] = []) => {
        calls.push([model, method, args]);
        if (method === "list_requested") {
          return Promise.resolve([
            {
              replayId: 8,
              source: event.source,
              entityType: event.entityType,
              externalId: event.externalId,
              correlationId: event.correlationId,
              occurredAt: event.occurredAt,
              versionOrHash: event.versionOrHash,
              payloadReference: event.payloadReference
            }
          ]);
        }
        if (method === "claim_replay") {
          return Promise.resolve({
            replayId: 8,
            claimId: "lease-8",
            source: event.source,
            entityType: event.entityType,
            externalId: event.externalId,
            correlationId: event.correlationId,
            // Odoo serializes its UTC datetime field without a timezone.
            occurredAt: "2026-09-23 12:00:00",
            versionOrHash: event.versionOrHash,
            payloadReference: event.payloadReference
          });
        }
        return Promise.resolve({ outcome: "accepted", runId: 8 });
      }
    };
    const worker = new MarketingReplayWorker(
      new OdooMarketingReplayPort(gateway),
      new OdooMarketingIngestionPort(gateway),
      { loadReplay: () => Promise.resolve(event) },
      "worker-1"
    );

    await expect(worker.processNext()).resolves.toMatchObject({ outcome: "accepted", runId: 8 });
    expect(calls.map(([, method]) => method)).toEqual(["list_requested", "claim_replay", "ingest"]);
  });

  it("reports a mismatched replay payload instead of sending it to ingestion", async () => {
    const failures: unknown[][] = [];
    const replayPort = {
      listRequested: () =>
        Promise.resolve([
          {
            replayId: 8,
            source: event.source,
            entityType: event.entityType,
            externalId: event.externalId,
            correlationId: event.correlationId,
            occurredAt: event.occurredAt,
            versionOrHash: event.versionOrHash
          }
        ]),
      claim: () =>
        Promise.resolve({
          replayId: 8,
          claimId: "lease-8",
          source: event.source,
          entityType: event.entityType,
          externalId: event.externalId,
          correlationId: event.correlationId,
          occurredAt: event.occurredAt,
          versionOrHash: event.versionOrHash
        }),
      reportFailure: (...args: unknown[]) => {
        failures.push(args);
        return Promise.resolve();
      }
    };
    const worker = new MarketingReplayWorker(
      replayPort,
      { ingest: () => Promise.resolve({ outcome: "accepted" }) },
      { loadReplay: () => Promise.resolve({ ...event, externalId: "wrong-event" }) },
      "worker-1"
    );

    await expect(worker.processNext()).rejects.toThrow("does not match");
    expect(failures).toEqual([
      ["lease-8", "Replay payload does not match the claimed source event"]
    ]);
  });

  it("rejects an updated payload with the same external identity", async () => {
    const failures: unknown[][] = [];
    const replayPort = {
      listRequested: () =>
        Promise.resolve([
          {
            replayId: 8,
            source: event.source,
            entityType: event.entityType,
            externalId: event.externalId,
            correlationId: event.correlationId,
            occurredAt: event.occurredAt,
            versionOrHash: event.versionOrHash
          }
        ]),
      claim: () =>
        Promise.resolve({
          replayId: 8,
          claimId: "lease-8",
          source: event.source,
          entityType: event.entityType,
          externalId: event.externalId,
          correlationId: event.correlationId,
          occurredAt: "2026-09-23 12:00:00",
          versionOrHash: event.versionOrHash
        }),
      reportFailure: (...args: unknown[]) => {
        failures.push(args);
        return Promise.resolve();
      }
    };
    const worker = new MarketingReplayWorker(
      replayPort,
      { ingest: () => Promise.resolve({ outcome: "accepted" }) },
      { loadReplay: () => Promise.resolve({ ...event, versionOrHash: "sha256:updated" }) },
      "worker-1"
    );

    await expect(worker.processNext()).rejects.toThrow("does not match");
    expect(failures).toEqual([
      ["lease-8", "Replay payload does not match the claimed source event"]
    ]);
  });
});

describe("durable source sync checkpoint contract", () => {
  const scope = { source: "get" as const, resource: "projects", scopeKey: "project-42" };
  const counts = { processed: 4, created: 3, updated: 1, skipped: 0, failed: 0 };

  it("loads a checkpoint from the Odoo-owned scope state", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        return Promise.resolve({
          ...scope,
          status: "running",
          cursor: "page-token-2",
          counts: { processed: 4, created: 3, updated: 1, skipped: 0, failed: 0 }
        });
      }
    });

    await expect(port.load(scope)).resolves.toMatchObject({
      ...scope,
      status: "running",
      cursor: "page-token-2",
      counts: { processed: 4, created: 3, updated: 1, skipped: 0, failed: 0 }
    });
    expect(calls).toEqual([
      ["openbeatz.marketing.sync.checkpoint", "get_for_scope", ["get", "projects", "project-42"]]
    ]);
  });

  it("begins a scope and commits a completed page through named Odoo methods", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        if (method === "begin_scope")
          return Promise.resolve({ ...scope, status: "running", counts });
        return Promise.resolve({
          ...scope,
          status: "complete",
          watermark: "2026-09-24 10:00:00",
          lastSuccessAt: "2026-09-24 10:01:00",
          counts
        });
      }
    });

    await expect(port.begin(scope)).resolves.toMatchObject({ ...scope, status: "running" });
    await expect(
      port.commitPage(scope, {
        watermark: "2026-09-24T10:00:00Z",
        counts,
        complete: true,
        leaseToken: "lease-token-1234567890"
      })
    ).resolves.toMatchObject({
      ...scope,
      status: "complete",
      watermark: "2026-09-24 10:00:00",
      lastSuccessAt: "2026-09-24 10:01:00"
    });
    expect(calls).toEqual([
      ["openbeatz.marketing.sync.checkpoint", "begin_scope", ["get", "projects", "project-42"]],
      [
        "openbeatz.marketing.sync.checkpoint",
        "commit_page",
        [
          "get",
          "projects",
          "project-42",
          false,
          "2026-09-24T10:00:00Z",
          counts,
          true,
          "lease-token-1234567890"
        ]
      ]
    ]);
  });

  it("rejects a provider cursor that exceeds the configured boundary", async () => {
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: () =>
        Promise.resolve({
          ...scope,
          status: "running",
          cursor: "x".repeat(4097),
          counts: { processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 }
        })
    });

    await expect(port.load(scope)).rejects.toThrow("cursor exceeds 4096 characters");
  });

  it("rejects failure details instead of forwarding potentially sensitive text", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        return Promise.resolve({
          ...scope,
          status: "failed",
          failureClass: "provider_auth",
          counts: { processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 }
        });
      }
    });

    await expect(port.fail(scope, "401 api key sk-example-secret")).rejects.toThrow(
      "failureClass must be a short, non-sensitive class name"
    );
    expect(calls).toEqual([]);
  });

  it("acquires, renews, and releases an Odoo-owned scope lease without exposing it in checkpoints", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncLeasePort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        if (method === "acquire_scope_lease") return Promise.resolve("lease-token-1234567890");
        return Promise.resolve(true);
      }
    });

    await expect(port.acquire(scope, 120)).resolves.toBe("lease-token-1234567890");
    await expect(port.renew(scope, "lease-token-1234567890", 120)).resolves.toBe(true);
    await expect(port.release(scope, "lease-token-1234567890")).resolves.toBe(true);
    expect(calls).toEqual([
      [
        "openbeatz.marketing.sync.checkpoint",
        "acquire_scope_lease",
        ["get", "projects", "project-42", 120]
      ],
      [
        "openbeatz.marketing.sync.checkpoint",
        "renew_scope_lease",
        ["get", "projects", "project-42", "lease-token-1234567890", 120]
      ],
      [
        "openbeatz.marketing.sync.checkpoint",
        "release_scope_lease",
        ["get", "projects", "project-42", "lease-token-1234567890"]
      ]
    ]);
  });

  it("rejects a malformed lease token returned by Odoo", async () => {
    let calls = 0;
    const port = new OdooMarketingSyncLeasePort({
      executeKw: () => {
        calls += 1;
        return Promise.resolve("malformed token returned by the server");
      }
    });

    await expect(port.acquire(scope, 120)).rejects.toThrow("URL-safe");
    expect(calls).toBe(1);
  });

  it("fences checkpoint page commits with the scope lease token", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        return Promise.resolve({ ...scope, status: "complete", counts });
      }
    });

    await port.commitPage(scope, {
      cursor: "page-2",
      counts,
      complete: false,
      leaseToken: "lease-token-1234567890"
    });
    expect(calls).toEqual([
      [
        "openbeatz.marketing.sync.checkpoint",
        "commit_page",
        ["get", "projects", "project-42", "page-2", false, counts, false, "lease-token-1234567890"]
      ]
    ]);
  });

  it("rejects a missing or malformed lease before calling Odoo", async () => {
    const calls: unknown[][] = [];
    const port = new OdooMarketingSyncCheckpointPort({
      executeKw: (model, method, args = []) => {
        calls.push([model, method, args]);
        return Promise.resolve({ ...scope, status: "complete", counts });
      }
    });

    await expect(
      port.commitPage(scope, {
        counts,
        complete: false,
        leaseToken: "short"
      })
    ).rejects.toThrow("valid sync lease token");
    expect(calls).toEqual([]);
  });
});

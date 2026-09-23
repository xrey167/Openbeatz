import { describe, expect, it } from "vitest";
import {
  MarketingReplayWorker,
  OdooMarketingIngestionPort,
  OdooMarketingReplayPort,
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

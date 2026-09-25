import { describe, expect, it } from "vitest";
import type { DurableWebhookSignalQueue, WebhookSignal } from "./contracts.js";
import type { OdooSaasControlPlane } from "./control-plane.js";
import { OdooSaasControlPlaneWorker } from "./worker.js";

describe("OdooSaasControlPlaneWorker", () => {
  it("does not discard a signal that is actively leased by another processor", async () => {
    const calls: Array<{ readonly operation: string; readonly retryAfterMs?: number }> = [];
    const signal: WebhookSignal = {
      eventId: "event-1",
      model: "x_openbeatz_ai_request",
      recordId: 1,
      version: "1"
    };
    const queue: DurableWebhookSignalQueue = {
      enqueue: () => Promise.resolve(),
      lease: () => Promise.resolve([{ id: 4, signal, attempts: 1 }]),
      acknowledge: () => {
        calls.push({ operation: "ack" });
        return Promise.resolve();
      },
      retry: (_id, retryAfterMs) => {
        calls.push({
          operation: "retry",
          ...(retryAfterMs === undefined ? {} : { retryAfterMs })
        });
        return Promise.resolve();
      }
    };
    const worker = new OdooSaasControlPlaneWorker({
      queue,
      controlPlane: {
        processWebhook: () => Promise.resolve("in_progress")
      } as unknown as OdooSaasControlPlane
    });
    await expect(worker.runOnce()).resolves.toEqual({ processed: 0, retried: 1 });
    expect(calls).toEqual([{ operation: "retry", retryAfterMs: 1_000 }]);
  });

  it("exponentially backs off a failed signal instead of retrying it on every poll", async () => {
    const delays: number[] = [];
    const signal: WebhookSignal = {
      eventId: "event-2",
      model: "x_openbeatz_ai_request",
      recordId: 2,
      version: "1"
    };
    const worker = new OdooSaasControlPlaneWorker({
      queue: {
        enqueue: () => Promise.resolve(),
        lease: () => Promise.resolve([{ id: 5, signal, attempts: 3 }]),
        acknowledge: () => Promise.resolve(),
        retry: (_id, retryAfterMs) => {
          delays.push(retryAfterMs ?? 0);
          return Promise.resolve();
        }
      },
      controlPlane: {
        processWebhook: () => Promise.reject(new Error("provider unavailable"))
      } as unknown as OdooSaasControlPlane
    });

    await expect(worker.runOnce()).resolves.toEqual({ processed: 0, retried: 1 });
    expect(delays).toEqual([4_000]);
  });
});

import { describe, expect, it } from "vitest";
import type { DurableWebhookSignalQueue, WebhookSignal } from "./contracts.js";
import type { OdooSaasControlPlane } from "./control-plane.js";
import { OdooSaasControlPlaneWorker } from "./worker.js";

describe("OdooSaasControlPlaneWorker", () => {
  it("does not discard a signal that is actively leased by another processor", async () => {
    const calls: string[] = [];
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
        calls.push("ack");
        return Promise.resolve();
      },
      retry: () => {
        calls.push("retry");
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
    expect(calls).toEqual(["retry"]);
  });
});

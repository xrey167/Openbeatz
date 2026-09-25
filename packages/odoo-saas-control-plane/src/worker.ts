import { ValidationError } from "@openbeatz/integration-core";
import type { DurableWebhookSignalQueue } from "./contracts.js";
import type { OdooSaasControlPlane } from "./control-plane.js";

export interface OdooSaasControlPlaneWorkerOptions {
  readonly queue: DurableWebhookSignalQueue;
  readonly controlPlane: OdooSaasControlPlane;
  readonly batchSize?: number;
  readonly leaseMs?: number;
}

/**
 * Bounded queue consumer. It retries a failed signal and relies on the queue lease plus the
 * separate signal-idempotency store to survive worker crashes and at-least-once Studio delivery.
 */
export class OdooSaasControlPlaneWorker {
  private readonly batchSize: number;
  private readonly leaseMs: number;

  public constructor(private readonly options: OdooSaasControlPlaneWorkerOptions) {
    this.batchSize = options.batchSize ?? 10;
    this.leaseMs = options.leaseMs ?? 60_000;
    if (!Number.isInteger(this.batchSize) || this.batchSize < 1 || this.batchSize > 100)
      throw new ValidationError("Control-plane worker batch size must be between 1 and 100");
    if (!Number.isInteger(this.leaseMs) || this.leaseMs < 1_000 || this.leaseMs > 3_600_000)
      throw new ValidationError("Control-plane worker lease duration is invalid");
  }

  /**
   * Back off retries independently of the poll interval. This keeps a missing connection or
   * unavailable provider from consuming every worker pass while retaining durable at-least-once
   * delivery. The cap makes recovery timely after an extended outage.
   */
  private retryDelay(attempts: number): number {
    return Math.min(5 * 60_000, 1_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 8));
  }

  /** Processes at most one bounded batch; the hosting process controls scheduling and shutdown. */
  public async runOnce(): Promise<{ readonly processed: number; readonly retried: number }> {
    const items = await this.options.queue.lease(this.batchSize, this.leaseMs);
    let processed = 0;
    let retried = 0;
    for (const item of items) {
      try {
        const outcome = await this.options.controlPlane.processWebhook(item.signal);
        // Another worker owns the durable idempotency lease. Keep the queue item so a crashed
        // owner can expire and be recovered; acknowledging it here would lose the Studio signal.
        if (outcome === "in_progress") {
          await this.options.queue.retry(item.id, this.retryDelay(item.attempts));
          retried += 1;
          continue;
        }
        await this.options.queue.acknowledge(item.id);
        processed += 1;
      } catch {
        await this.options.queue.retry(item.id, this.retryDelay(item.attempts));
        retried += 1;
      }
    }
    return { processed, retried };
  }
}

import { describe, expect, it, vi } from "vitest";
import {
  InMemoryOdooActionIdempotencyStore,
  InMemoryOdooEventStore,
  OdooActionExecutor,
  OdooCommand,
  OdooHookRunner,
  OdooReactionDispatcher,
  parseOdooActionRequest,
  parseOdooEvent,
  parseOdooOperationRequest,
  parseOdooRelationCommand,
  isOdooOperationRequest,
  type OdooOperationRequest,
  type OdooTransport
} from "./automation.js";

const transport = (calls: OdooOperationRequest[]): OdooTransport => ({
  kind: "jsonrpc",
  discoverCapabilities: () => Promise.resolve({
    transport: "jsonrpc",
    supportsNamedArguments: false,
    supportsSessionAuthentication: true,
    supportsApiKeyAuthentication: false
  }),
  execute: <T>(request: OdooOperationRequest): Promise<T> => {
    calls.push(request);
    return Promise.resolve({ ok: true } as T);
  }
});

describe("Odoo automation client contracts", () => {
  it("serializes all supported relation commands to the documented Odoo wire form", () => {
    expect(OdooCommand.toWire(OdooCommand.create({ name: "Line" }))).toEqual([0, 0, { name: "Line" }]);
    expect(OdooCommand.toWire(OdooCommand.update(4, { name: "Changed" }))).toEqual([1, 4, { name: "Changed" }]);
    expect(OdooCommand.toWire(OdooCommand.delete(4))).toEqual([2, 4, 0]);
    expect(OdooCommand.toWire(OdooCommand.unlink(4))).toEqual([3, 4, 0]);
    expect(OdooCommand.toWire(OdooCommand.link(4))).toEqual([4, 4, 0]);
    expect(OdooCommand.toWire(OdooCommand.clear())).toEqual([5, 0, 0]);
    expect(OdooCommand.toWire(OdooCommand.set([4, 8]))).toEqual([6, 0, [4, 8]]);
  });

  it("runs observational hooks around a validated operation without allowing request replacement", async () => {
    const order: string[] = [];
    const calls: OdooOperationRequest[] = [];
    const runner = new OdooHookRunner([
      {
        beforeRequest: ({ request }) => { order.push(`before:${request.method}`); },
        afterResponse: ({ durationMs }) => { order.push(typeof durationMs === "number" ? "after" : "missing"); }
      }
    ]);
    const result = await runner.execute<{ ok: boolean }>(transport(calls), {
      model: "res.partner",
      method: "search_read",
      kwargs: { limit: 1 },
      correlationId: "request-42"
    });
    expect(result.value).toEqual({ ok: true });
    expect(order).toEqual(["before:search_read", "after"]);
    expect(calls).toEqual([
      { model: "res.partner", method: "search_read", kwargs: { limit: 1 }, correlationId: "request-42" }
    ]);
  });

  it("never lets observational hook failures change a successful result or replace a transport error", async () => {
    const hookFailures: string[] = [];
    const runner = new OdooHookRunner([{
      afterResponse: () => { throw new Error("metrics unavailable"); },
      onError: () => { throw new Error("logging unavailable"); },
      onHookError: ({ phase }) => { hookFailures.push(phase); }
    }]);
    await expect(runner.execute<{ ok: boolean }>(transport([]), {
      model: "res.partner",
      method: "search_read"
    })).resolves.toMatchObject({ value: { ok: true } });

    const original = new Error("Odoo rejected request");
    const failingTransport: OdooTransport = {
      kind: "jsonrpc",
      discoverCapabilities: () => Promise.resolve({
        transport: "jsonrpc",
        supportsNamedArguments: false,
        supportsSessionAuthentication: true,
        supportsApiKeyAuthentication: false
      }),
      execute: () => Promise.reject(original)
    };
    await expect(runner.execute(failingTransport, {
      model: "res.partner",
      method: "search_read"
    })).rejects.toBe(original);
    expect(hookFailures).toEqual(["after_response", "on_error"]);
  });

  it("rejects non-JSON values and cycles before an operation can reach a transport", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const invalid = [
      { value: undefined },
      { value: () => true },
      { value: Symbol("secret") },
      { value: BigInt(1) },
      { value: Number.NaN },
      { value: Number.POSITIVE_INFINITY },
      { value: new Date() },
      { value: circular }
    ];
    for (const kwargs of invalid) {
      const request = { model: "res.partner", method: "write", kwargs };
      expect(isOdooOperationRequest(request)).toBe(false);
      expect(() => parseOdooOperationRequest(request)).toThrow();
    }
    expect(() => parseOdooRelationCommand({ kind: "create", values: { hook: () => true } })).toThrow();
  });

  it("maps only explicitly allowed business actions to their fixed Odoo methods", async () => {
    const calls: OdooOperationRequest[] = [];
    const actions = new OdooActionExecutor({ allowedActions: ["sale.confirm"] });
    await actions.execute(transport(calls), {
      type: "sale.confirm",
      ids: [42],
      idempotencyKey: "sale-42-confirm"
    });
    expect(calls).toEqual([
      {
        model: "sale.order",
        method: "action_confirm",
        args: [[42]],
        correlationId: undefined,
        idempotencyKey: "sale-42-confirm"
      }
    ]);
    expect(() =>
      actions.execute(transport(calls), {
        type: "invoice.post",
        ids: [7],
        idempotencyKey: "invoice-7-post"
      })
    ).toThrow("not allowed by policy");
  });

  it("atomically deduplicates actions with the same idempotency key", async () => {
    const store = new InMemoryOdooActionIdempotencyStore();
    const firstCalls: OdooOperationRequest[] = [];
    const secondCalls: OdooOperationRequest[] = [];
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    const completedPromise = new Promise<void>((resolve) => { release = resolve; });
    const firstTransport: OdooTransport = {
      ...transport(firstCalls),
      execute: async <T>(request: OdooOperationRequest): Promise<T> => {
        firstCalls.push(request);
        started?.();
        await completedPromise;
        return { ok: true } as T;
      }
    };
    const first = new OdooActionExecutor({ allowedActions: ["sale.confirm"] }, new OdooHookRunner(), {
      idempotencyStore: store,
      ownerId: "worker-a",
      createLeaseId: () => "action-lease-a"
    });
    const second = new OdooActionExecutor({ allowedActions: ["sale.confirm"] }, new OdooHookRunner(), {
      idempotencyStore: store,
      ownerId: "worker-b",
      createLeaseId: () => "action-lease-b"
    });
    const action = { type: "sale.confirm" as const, ids: [42], idempotencyKey: "sale-42-confirm" };
    const executing = first.execute(firstTransport, action);
    await startedPromise;
    await expect(second.execute(transport(secondCalls), action)).rejects.toThrow("already in progress");
    release?.();
    await expect(executing).resolves.toMatchObject({ value: { ok: true } });
    await expect(second.execute(transport(secondCalls), action)).rejects.toThrow("already completed");
    expect(firstCalls).toHaveLength(1);
    expect(secondCalls).toHaveLength(0);
  });

  it("releases an action idempotency claim after failure so it can be retried", async () => {
    const store = new InMemoryOdooActionIdempotencyStore();
    const executor = new OdooActionExecutor({ allowedActions: ["sale.confirm"] }, new OdooHookRunner(), {
      idempotencyStore: store,
      ownerId: "worker-a",
      createLeaseId: (() => { let count = 0; return () => `action-lease-${++count}`; })()
    });
    const action = { type: "sale.confirm" as const, ids: [42], idempotencyKey: "sale-42-retry" };
    const failing: OdooTransport = {
      ...transport([]),
      execute: () => Promise.reject(new Error("temporary Odoo failure"))
    };
    await expect(executor.execute(failing, action)).rejects.toThrow("temporary Odoo failure");
    await expect(executor.execute(transport([]), action)).resolves.toMatchObject({ value: { ok: true } });
  });

  it("renews an action idempotency lease while the Odoo call is still running", async () => {
    vi.useFakeTimers();
    try {
      const store = new InMemoryOdooActionIdempotencyStore();
      let release: (() => void) | undefined;
      let started: (() => void) | undefined;
      const startedPromise = new Promise<void>((resolve) => { started = resolve; });
      const completedPromise = new Promise<void>((resolve) => { release = resolve; });
      const firstTransport: OdooTransport = {
        ...transport([]),
        execute: async <T>(): Promise<T> => {
          started?.();
          await completedPromise;
          return { ok: true } as T;
        }
      };
      const first = new OdooActionExecutor({ allowedActions: ["sale.confirm"] }, new OdooHookRunner(), {
        idempotencyStore: store,
        idempotencyLeaseDurationMs: 1_000,
        ownerId: "worker-a",
        createLeaseId: () => "action-heartbeat-a"
      });
      const competing = new OdooActionExecutor({ allowedActions: ["sale.confirm"] }, new OdooHookRunner(), {
        idempotencyStore: store,
        idempotencyLeaseDurationMs: 1_000,
        ownerId: "worker-b",
        createLeaseId: () => "action-heartbeat-b"
      });
      const action = { type: "sale.confirm" as const, ids: [43], idempotencyKey: "sale-43-heartbeat" };
      const executing = first.execute(firstTransport, action);
      await startedPromise;
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(competing.execute(transport([]), action)).rejects.toThrow("already in progress");
      release?.();
      await expect(executing).resolves.toMatchObject({ value: { ok: true } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("atomically claims concurrent events and exposes duplicate versus in-progress delivery", async () => {
    const store = new InMemoryOdooEventStore();
    const handled: string[] = [];
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    const completedPromise = new Promise<void>((resolve) => { release = resolve; });
    const dispatcher = new OdooReactionDispatcher(store, [
      {
        name: "partner-sync",
        supports: (event) => event.model === "res.partner",
        handle: async (event) => {
          handled.push(event.eventId);
          started?.();
          await completedPromise;
        }
      }
    ], { ownerId: "worker-a", createLeaseId: () => "lease-a" });
    const competingDispatcher = new OdooReactionDispatcher(store, [
      { name: "partner-sync", supports: () => true, handle: () => Promise.resolve() }
    ], { ownerId: "worker-b", createLeaseId: () => "lease-b" });
    const event = parseOdooEvent({
      eventId: "evt-1",
      occurredAt: "2026-09-23T12:00:00Z",
      model: "res.partner",
      operation: "updated",
      recordIds: [7],
      changedFields: ["email"]
    });
    const first = dispatcher.dispatch(event);
    await startedPromise;
    await expect(competingDispatcher.dispatch(event)).resolves.toEqual({ status: "in_progress", handledBy: [] });
    release?.();
    await expect(first).resolves.toEqual({ status: "handled", handledBy: ["partner-sync"] });
    await expect(dispatcher.dispatch(event)).resolves.toEqual({ status: "duplicate", handledBy: [] });
    expect(handled).toEqual(["evt-1"]);
  });

  it("renews an event lease while a reaction is still running", async () => {
    vi.useFakeTimers();
    try {
      const store = new InMemoryOdooEventStore();
      let release: (() => void) | undefined;
      let started: (() => void) | undefined;
      const startedPromise = new Promise<void>((resolve) => { started = resolve; });
      const completedPromise = new Promise<void>((resolve) => { release = resolve; });
      const first = new OdooReactionDispatcher(store, [{
        name: "slow-sync",
        supports: () => true,
        handle: async () => {
          started?.();
          await completedPromise;
        }
      }], { ownerId: "worker-a", leaseDurationMs: 1_000, createLeaseId: () => "event-lease-a" });
      const competing = new OdooReactionDispatcher(store, [
        { name: "slow-sync", supports: () => true, handle: () => Promise.resolve() }
      ], { ownerId: "worker-b", leaseDurationMs: 1_000, createLeaseId: () => "event-lease-b" });
      const event = parseOdooEvent({
        eventId: "evt-heartbeat",
        occurredAt: "2026-09-23T12:02:00Z",
        model: "res.partner",
        operation: "updated",
        recordIds: [9]
      });
      const executing = first.dispatch(event);
      await startedPromise;
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(competing.dispatch(event)).resolves.toEqual({ status: "in_progress", handledBy: [] });
      release?.();
      await expect(executing).resolves.toEqual({ status: "handled", handledBy: ["slow-sync"] });
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries failed events without repeating reactions already completed under the prior lease", async () => {
    const store = new InMemoryOdooEventStore();
    let firstCalls = 0;
    let secondCalls = 0;
    let shouldFail = true;
    const reactions = [
      {
        name: "first",
        supports: () => true,
        handle: () => { firstCalls += 1; return Promise.resolve(); }
      },
      {
        name: "second",
        supports: () => true,
        handle: () => {
          secondCalls += 1;
          return shouldFail ? Promise.reject(new Error("temporary failure")) : Promise.resolve();
        }
      }
    ];
    const dispatcher = new OdooReactionDispatcher(store, reactions, {
      ownerId: "worker-a",
      createLeaseId: (() => { let number = 0; return () => `lease-${++number}`; })()
    });
    const retryable = parseOdooEvent({
      eventId: "evt-retry",
      occurredAt: "2026-09-23T12:01:00Z",
      model: "res.partner",
      operation: "updated",
      recordIds: [8]
    });
    await expect(dispatcher.dispatch(retryable)).rejects.toThrow("temporary failure");
    shouldFail = false;
    await expect(dispatcher.dispatch(retryable)).resolves.toEqual({ status: "handled", handledBy: ["second"] });
    expect({ firstCalls, secondCalls }).toEqual({ firstCalls: 1, secondCalls: 2 });
  });

  it("rejects actions whose declared model conflicts with their fixed action type", () => {
    expect(() => parseOdooActionRequest({
      type: "sale.confirm",
      model: "account.move",
      ids: [1],
      idempotencyKey: "conflict"
    })).toThrow("validation");
  });
});

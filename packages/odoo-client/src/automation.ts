import { parseWithSchema, isWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";
import type { OdooClient } from "./api/odoo-client.js";

const nonEmptyString = z.string().trim().min(1);
const idSchema = z.number().int().positive();
const idempotencyKeySchema = z.string().trim().min(1).max(256);
const maxJsonDepth = 64;
const maxJsonNodes = 10_000;

export interface OdooJsonObject {
  readonly [key: string]: OdooJsonValue;
}
export type OdooJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly OdooJsonValue[]
  | OdooJsonObject;
const odooJsonValueSchema: z.ZodType<OdooJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number().finite(),
    z.string(),
    z.array(odooJsonValueSchema),
    z.record(z.string(), odooJsonValueSchema)
  ])
);
const odooJsonRecordSchema: z.ZodType<Readonly<Record<string, OdooJsonValue>>> = z.record(
  z.string(),
  odooJsonValueSchema
);

const assertJsonValue = (input: unknown): void => {
  const active = new Set<object>();
  const stack: { readonly value: unknown; readonly depth: number; readonly leave?: boolean }[] = [
    { value: input, depth: 0 }
  ];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.leave) {
      active.delete(current.value as object);
      continue;
    }
    nodes += 1;
    if (nodes > maxJsonNodes) throw new TypeError(`Odoo JSON value exceeds ${maxJsonNodes} nodes`);
    if (current.depth > maxJsonDepth)
      throw new TypeError(`Odoo JSON value exceeds ${maxJsonDepth} levels of nesting`);
    const { value } = current;
    if (value === null || typeof value === "boolean" || typeof value === "string") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new TypeError("Odoo JSON values must contain finite numbers");
      continue;
    }
    if (typeof value !== "object" || value === null)
      throw new TypeError("Odoo JSON values must contain only JSON-compatible values");
    if (active.has(value)) throw new TypeError("Odoo JSON values must not contain cyclic references");
    const prototype = Reflect.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
      throw new TypeError("Odoo JSON values must contain only plain objects");
    active.add(value);
    stack.push({ value, depth: current.depth, leave: true });
    const objectValue = value as Record<string, unknown>;
    const entries: readonly unknown[] = Array.isArray(value)
      ? (value as readonly unknown[])
      : Object.keys(objectValue).map((key) => objectValue[key]);
    for (let index = entries.length - 1; index >= 0; index -= 1)
      stack.push({ value: entries[index], depth: current.depth + 1 });
  }
};

export const parseOdooJsonValue = (input: unknown): OdooJsonValue => {
  assertJsonValue(input);
  return parseWithSchema(odooJsonValueSchema, input, "Odoo JSON value");
};
export const isOdooJsonValue = (input: unknown): input is OdooJsonValue => {
  try {
    return parseOdooJsonValue(input) !== undefined;
  } catch {
    return false;
  }
};

/** A transport-neutral Odoo operation. JSON-2 callers use named `kwargs`; JSON-RPC may use both. */
export interface OdooOperationRequest {
  readonly model: string;
  readonly method: string;
  readonly args?: readonly OdooJsonValue[] | undefined;
  readonly kwargs?: Readonly<Record<string, OdooJsonValue>> | undefined;
  readonly correlationId?: string | undefined;
  readonly idempotencyKey?: string | undefined;
}
export const odooOperationRequestSchema = z.object({
  model: nonEmptyString,
  method: nonEmptyString.regex(/^[A-Za-z][A-Za-z0-9_]*$/),
  args: z.array(odooJsonValueSchema).max(100).optional(),
  kwargs: odooJsonRecordSchema.optional(),
  correlationId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/).optional(),
  idempotencyKey: idempotencyKeySchema.optional()
});
export const parseOdooOperationRequest = (input: unknown): OdooOperationRequest => {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return parseWithSchema(odooOperationRequestSchema, input, "Odoo operation request");
  const candidate = input as { readonly args?: unknown; readonly kwargs?: unknown };
  if (candidate.args !== undefined) assertJsonValue(candidate.args);
  if (candidate.kwargs !== undefined) assertJsonValue(candidate.kwargs);
  return parseWithSchema(odooOperationRequestSchema, input, "Odoo operation request");
};
export const isOdooOperationRequest = (input: unknown): input is OdooOperationRequest => {
  try {
    parseOdooOperationRequest(input);
    return true;
  } catch {
    return false;
  }
};

export interface OdooOperationResponse<T = unknown> {
  readonly value: T;
  readonly transport: "json2" | "jsonrpc" | "native-mcp";
  readonly durationMs: number;
}
export const odooOperationResponseSchema = z.object({
  value: z.unknown(),
  transport: z.enum(["json2", "jsonrpc", "native-mcp"]),
  durationMs: z.number().finite().nonnegative()
});
export const parseOdooOperationResponse = <T = unknown>(input: unknown): OdooOperationResponse<T> =>
  parseWithSchema(odooOperationResponseSchema, input, "Odoo operation response") as OdooOperationResponse<T>;
export const isOdooOperationResponse = <T = unknown>(input: unknown): input is OdooOperationResponse<T> =>
  odooOperationResponseSchema.safeParse(input).success;

export interface OdooTransportCapabilities {
  readonly transport: "json2" | "jsonrpc" | "native-mcp";
  readonly supportsNamedArguments: boolean;
  readonly supportsSessionAuthentication: boolean;
  readonly supportsApiKeyAuthentication: boolean;
}
export const odooTransportCapabilitiesSchema = z.object({
  transport: z.enum(["json2", "jsonrpc", "native-mcp"]),
  supportsNamedArguments: z.boolean(),
  supportsSessionAuthentication: z.boolean(),
  supportsApiKeyAuthentication: z.boolean()
});
export const parseOdooTransportCapabilities = (input: unknown): OdooTransportCapabilities =>
  parseWithSchema(odooTransportCapabilitiesSchema, input, "Odoo transport capabilities");
export const isOdooTransportCapabilities = isWithSchema<OdooTransportCapabilities>(
  odooTransportCapabilitiesSchema
);

/** Structural boundary for transport implementations. Behavior is verified through contract tests. */
export interface OdooTransport {
  readonly kind: "json2" | "jsonrpc" | "native-mcp";
  discoverCapabilities(): Promise<OdooTransportCapabilities>;
  execute<T = unknown>(request: OdooOperationRequest): Promise<T>;
}
export const isOdooTransport = (input: unknown): input is OdooTransport => {
  const value = input as Partial<OdooTransport> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    (value.kind === "json2" || value.kind === "jsonrpc" || value.kind === "native-mcp") &&
    typeof value.discoverCapabilities === "function" &&
    typeof value.execute === "function"
  );
};

/** Adapts the existing authenticated JSON-RPC client to the transport-neutral contract. */
export class OdooJsonRpcClientTransport implements OdooTransport {
  public readonly kind = "jsonrpc" as const;
  public constructor(private readonly client: OdooClient) {}
  public async discoverCapabilities(): Promise<OdooTransportCapabilities> {
    await this.client.version();
    return {
      transport: this.kind,
      supportsNamedArguments: false,
      supportsSessionAuthentication: true,
      supportsApiKeyAuthentication: false
    };
  }
  public execute<T = unknown>(request: OdooOperationRequest): Promise<T> {
    const values = parseOdooOperationRequest(request);
    return this.client.executeKw<T>(values.model, values.method, values.args, values.kwargs);
  }
}

export type OdooRelationCommand =
  | { readonly kind: "create"; readonly values: Readonly<Record<string, OdooJsonValue>> }
  | { readonly kind: "update"; readonly id: number; readonly values: Readonly<Record<string, OdooJsonValue>> }
  | { readonly kind: "delete"; readonly id: number }
  | { readonly kind: "unlink"; readonly id: number }
  | { readonly kind: "link"; readonly id: number }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly ids: readonly number[] };
export const odooRelationCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), values: odooJsonRecordSchema }),
  z.object({ kind: z.literal("update"), id: idSchema, values: odooJsonRecordSchema }),
  z.object({ kind: z.literal("delete"), id: idSchema }),
  z.object({ kind: z.literal("unlink"), id: idSchema }),
  z.object({ kind: z.literal("link"), id: idSchema }),
  z.object({ kind: z.literal("clear") }),
  z.object({ kind: z.literal("set"), ids: z.array(idSchema).max(10_000) })
]);
export const parseOdooRelationCommand = (input: unknown): OdooRelationCommand => {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const values = (input as { readonly values?: unknown }).values;
    if (values !== undefined) assertJsonValue(values);
  }
  return parseWithSchema(odooRelationCommandSchema, input, "Odoo relation command");
};
export const isOdooRelationCommand = (input: unknown): input is OdooRelationCommand => {
  try {
    parseOdooRelationCommand(input);
    return true;
  } catch {
    return false;
  }
};

/** Validated helpers for Odoo's seven x2many command forms. */
export const OdooCommand = {
  create: (values: Readonly<Record<string, OdooJsonValue>>): OdooRelationCommand =>
    parseOdooRelationCommand({ kind: "create", values }),
  update: (id: number, values: Readonly<Record<string, OdooJsonValue>>): OdooRelationCommand =>
    parseOdooRelationCommand({ kind: "update", id, values }),
  delete: (id: number): OdooRelationCommand => parseOdooRelationCommand({ kind: "delete", id }),
  unlink: (id: number): OdooRelationCommand => parseOdooRelationCommand({ kind: "unlink", id }),
  link: (id: number): OdooRelationCommand => parseOdooRelationCommand({ kind: "link", id }),
  clear: (): OdooRelationCommand => ({ kind: "clear" }),
  set: (ids: readonly number[]): OdooRelationCommand => parseOdooRelationCommand({ kind: "set", ids }),
  toWire: (input: OdooRelationCommand): readonly unknown[] => {
    const command = parseOdooRelationCommand(input);
    switch (command.kind) {
      case "create": return [0, 0, command.values];
      case "update": return [1, command.id, command.values];
      case "delete": return [2, command.id, 0];
      case "unlink": return [3, command.id, 0];
      case "link": return [4, command.id, 0];
      case "clear": return [5, 0, 0];
      case "set": return [6, 0, command.ids];
    }
  }
} as const;

export interface OdooHookEvent {
  readonly request: OdooOperationRequest;
  readonly transport: OdooTransport["kind"];
  readonly durationMs?: number | undefined;
  readonly errorKind?: string | undefined;
}
export const odooHookEventSchema = z.object({
  request: odooOperationRequestSchema,
  transport: z.enum(["json2", "jsonrpc", "native-mcp"]),
  durationMs: z.number().finite().nonnegative().optional(),
  errorKind: z.string().trim().min(1).max(128).optional()
});
export const parseOdooHookEvent = (input: unknown): OdooHookEvent =>
  parseWithSchema(odooHookEventSchema, input, "Odoo hook event");
export const isOdooHookEvent = isWithSchema<OdooHookEvent>(
  odooHookEventSchema
);

export interface OdooClientHooks {
  /** Guard hook: throwing here rejects the operation before transport I/O. */
  beforeRequest?(event: OdooHookEvent): Promise<void> | void;
  /** Observational hook: failures are reported through onHookError and never affect the result. */
  afterResponse?(event: OdooHookEvent): Promise<void> | void;
  /** Observational hook: failures never replace the original transport error. */
  onError?(event: OdooHookEvent): Promise<void> | void;
  onHookError?(event: OdooHookFailureEvent): Promise<void> | void;
}
export const isOdooClientHooks = (input: unknown): input is OdooClientHooks => {
  const value = input as Partial<OdooClientHooks> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    (value.beforeRequest === undefined || typeof value.beforeRequest === "function") &&
    (value.afterResponse === undefined || typeof value.afterResponse === "function") &&
    (value.onError === undefined || typeof value.onError === "function") &&
    (value.onHookError === undefined || typeof value.onHookError === "function")
  );
};

export interface OdooHookFailureEvent {
  readonly phase: "after_response" | "on_error";
  readonly hookIndex: number;
  readonly transport: OdooTransport["kind"];
  readonly correlationId?: string | undefined;
  readonly errorKind: string;
}
export const odooHookFailureEventSchema = z.object({
  phase: z.enum(["after_response", "on_error"]),
  hookIndex: z.number().int().nonnegative(),
  transport: z.enum(["json2", "jsonrpc", "native-mcp"]),
  correlationId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/).optional(),
  errorKind: z.string().trim().min(1).max(128)
});
export const parseOdooHookFailureEvent = (input: unknown): OdooHookFailureEvent =>
  parseWithSchema(odooHookFailureEventSchema, input, "Odoo hook failure event");
export const isOdooHookFailureEvent = isWithSchema<OdooHookFailureEvent>(
  odooHookFailureEventSchema
);

/** Runs a guard before I/O and observational hooks that cannot alter the operation outcome. */
export class OdooHookRunner {
  public constructor(private readonly hooks: readonly OdooClientHooks[] = []) {
    if (!hooks.every(isOdooClientHooks)) throw new TypeError("Invalid Odoo client hooks");
  }
  public async execute<T>(transport: OdooTransport, input: OdooOperationRequest): Promise<OdooOperationResponse<T>> {
    if (!isOdooTransport(transport)) throw new TypeError("Invalid Odoo transport");
    const request = parseOdooOperationRequest(input);
    const before = { request, transport: transport.kind } as const;
    for (const hook of this.hooks) await hook.beforeRequest?.(before);
    const startedAt = performance.now();
    let value: T;
    try {
      value = await transport.execute<T>(request);
    } catch (error) {
      const event = { request, transport: transport.kind, durationMs: performance.now() - startedAt, errorKind: error instanceof Error ? error.name : "unknown" } as const;
      await this.observe("on_error", event);
      throw error;
    }
    const durationMs = performance.now() - startedAt;
    const event = { request, transport: transport.kind, durationMs } as const;
    await this.observe("after_response", event);
    return { value, transport: transport.kind, durationMs };
  }
  private async observe(
    phase: OdooHookFailureEvent["phase"],
    event: OdooHookEvent
  ): Promise<void> {
    for (const [hookIndex, hook] of this.hooks.entries()) {
      try {
        if (phase === "after_response") await hook.afterResponse?.(event);
        else await hook.onError?.(event);
      } catch (error) {
        const failure = {
          phase,
          hookIndex,
          transport: event.transport,
          ...(event.request.correlationId === undefined ? {} : { correlationId: event.request.correlationId }),
          errorKind: error instanceof Error ? error.name : "unknown"
        } as const;
        for (const observer of this.hooks) {
          try {
            await observer.onHookError?.(failure);
          } catch {
            // A failure observer must never recurse into business execution.
          }
        }
      }
    }
  }
}

export const odooActionTypeSchema = z.enum([
  "sale.confirm",
  "invoice.post",
  "picking.validate",
  "record.archive"
]);
export type OdooActionType = z.infer<typeof odooActionTypeSchema>;
export interface OdooActionRequest {
  readonly type: OdooActionType;
  readonly ids: readonly number[];
  readonly model?: string | undefined;
  readonly idempotencyKey: string;
  readonly correlationId?: string | undefined;
}
export const odooActionRequestSchema = z.object({
  type: odooActionTypeSchema,
  ids: z.array(idSchema).min(1).max(100),
  model: nonEmptyString.optional(),
  idempotencyKey: idempotencyKeySchema,
  correlationId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/).optional()
}).superRefine((value, context) => {
  const expected = value.type === "sale.confirm" ? "sale.order" : value.type === "invoice.post" ? "account.move" : value.type === "picking.validate" ? "stock.picking" : undefined;
  if (expected !== undefined && value.model !== undefined && value.model !== expected)
    context.addIssue({ code: "custom", path: ["model"], message: `${value.type} requires model ${expected}` });
  if (value.type === "record.archive" && value.model === undefined)
    context.addIssue({ code: "custom", path: ["model"], message: "record.archive requires a model" });
});
export const parseOdooActionRequest = (input: unknown): OdooActionRequest =>
  parseWithSchema(odooActionRequestSchema, input, "Odoo action request");
export const isOdooActionRequest = isWithSchema<OdooActionRequest>(
  odooActionRequestSchema
);

/** Converts a fixed business action into the exact, auditable Odoo operation it may invoke. */
export const operationForOdooAction = (input: OdooActionRequest): OdooOperationRequest => {
  const action = parseOdooActionRequest(input);
  const common = { correlationId: action.correlationId, idempotencyKey: action.idempotencyKey };
  switch (action.type) {
    case "sale.confirm": return { model: "sale.order", method: "action_confirm", args: [action.ids], ...common };
    case "invoice.post": return { model: "account.move", method: "action_post", args: [action.ids], ...common };
    case "picking.validate": return { model: "stock.picking", method: "button_validate", args: [action.ids], ...common };
    case "record.archive": return { model: action.model!, method: "write", args: [action.ids, { active: false }], ...common };
  }
};

export interface OdooActionPolicy {
  readonly allowedActions: readonly OdooActionType[];
}
export const odooActionPolicySchema = z.object({
  allowedActions: z.array(odooActionTypeSchema).min(1)
});
export const parseOdooActionPolicy = (input: unknown): OdooActionPolicy =>
  parseWithSchema(odooActionPolicySchema, input, "Odoo action policy");
export const isOdooActionPolicy = isWithSchema<OdooActionPolicy>(
  odooActionPolicySchema
);

export interface OdooEvent {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly model: string;
  readonly operation: "created" | "updated" | "deleted" | "workflow";
  readonly recordIds: readonly number[];
  readonly changedFields?: readonly string[] | undefined;
  readonly correlationId?: string | undefined;
  readonly causationId?: string | undefined;
}
export const odooEventSchema = z.object({
  eventId: idempotencyKeySchema,
  occurredAt: z.string().datetime({ offset: true }),
  model: nonEmptyString,
  operation: z.enum(["created", "updated", "deleted", "workflow"]),
  recordIds: z.array(idSchema).min(1).max(10_000),
  changedFields: z.array(nonEmptyString).max(1_000).optional(),
  correlationId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/).optional(),
  causationId: idempotencyKeySchema.optional()
});
export const parseOdooEvent = (input: unknown): OdooEvent =>
  parseWithSchema(odooEventSchema, input, "Odoo event");
export const isOdooEvent = isWithSchema<OdooEvent>(odooEventSchema);

export type OdooEventClaimResult =
  | { readonly status: "claimed"; readonly leaseId: string; readonly expiresAt: number }
  | { readonly status: "duplicate" }
  | { readonly status: "in_progress"; readonly expiresAt: number };
export const odooEventClaimResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("claimed"), leaseId: idempotencyKeySchema, expiresAt: z.number().int().positive() }),
  z.object({ status: z.literal("duplicate") }),
  z.object({ status: z.literal("in_progress"), expiresAt: z.number().int().positive() })
]);
export const parseOdooEventClaimResult = (input: unknown): OdooEventClaimResult =>
  parseWithSchema(odooEventClaimResultSchema, input, "Odoo event claim result");
export const isOdooEventClaimResult = isWithSchema<OdooEventClaimResult>(odooEventClaimResultSchema);

export type OdooActionClaimResult = OdooEventClaimResult;
export const parseOdooActionClaimResult = (input: unknown): OdooActionClaimResult =>
  parseWithSchema(odooEventClaimResultSchema, input, "Odoo action claim result");
export const isOdooActionClaimResult = isWithSchema<OdooActionClaimResult>(odooEventClaimResultSchema);

/**
 * An atomic lease store. Production implementations must make claim, reaction completion, and
 * terminal completion compare-and-set operations in their durable backing store.
 */
export interface OdooEventStore {
  claim(eventId: string, leaseId: string, ownerId: string, leaseDurationMs: number): Promise<OdooEventClaimResult>;
  renew(eventId: string, leaseId: string, leaseDurationMs: number): Promise<boolean>;
  complete(eventId: string, leaseId: string): Promise<boolean>;
  release(eventId: string, leaseId: string): Promise<void>;
  isReactionCompleted(eventId: string, reactionName: string): Promise<boolean>;
  markReactionCompleted(eventId: string, leaseId: string, reactionName: string): Promise<boolean>;
}
export const isOdooEventStore = (input: unknown): input is OdooEventStore => {
  const value = input as Partial<OdooEventStore> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.claim === "function" &&
    typeof value.renew === "function" &&
    typeof value.complete === "function" &&
    typeof value.release === "function" &&
    typeof value.isReactionCompleted === "function" &&
    typeof value.markReactionCompleted === "function"
  );
};

interface InMemoryEventState {
  completed: boolean;
  lease?: { readonly id: string; readonly expiresAt: number; readonly ownerId: string } | undefined;
  readonly completedReactions: Set<string>;
}

/** Process-local atomic lease store for tests and development. Use a durable store in production. */
export class InMemoryOdooEventStore implements OdooEventStore {
  private readonly events = new Map<string, InMemoryEventState>();
  public claim(
    eventId: string,
    leaseId: string,
    ownerId: string,
    leaseDurationMs: number
  ): Promise<OdooEventClaimResult> {
    const now = Date.now();
    const event = this.event(eventId);
    if (event.completed) return Promise.resolve({ status: "duplicate" });
    if (event.lease !== undefined && event.lease.expiresAt > now)
      return Promise.resolve({ status: "in_progress", expiresAt: event.lease.expiresAt });
    const expiresAt = now + leaseDurationMs;
    event.lease = { id: leaseId, expiresAt, ownerId };
    return Promise.resolve({ status: "claimed", leaseId, expiresAt });
  }
  public renew(eventId: string, leaseId: string, leaseDurationMs: number): Promise<boolean> {
    const event = this.events.get(eventId);
    if (event?.completed || event?.lease?.id !== leaseId) return Promise.resolve(false);
    event.lease = { ...event.lease, expiresAt: Date.now() + leaseDurationMs };
    return Promise.resolve(true);
  }
  public complete(eventId: string, leaseId: string): Promise<boolean> {
    const event = this.events.get(eventId);
    if (event?.completed || event?.lease?.id !== leaseId) return Promise.resolve(false);
    event.completed = true;
    event.lease = undefined;
    return Promise.resolve(true);
  }
  public release(eventId: string, leaseId: string): Promise<void> {
    const event = this.events.get(eventId);
    if (event?.lease?.id === leaseId) event.lease = undefined;
    return Promise.resolve();
  }
  public isReactionCompleted(eventId: string, reactionName: string): Promise<boolean> {
    return Promise.resolve(this.events.get(eventId)?.completedReactions.has(reactionName) ?? false);
  }
  public markReactionCompleted(
    eventId: string,
    leaseId: string,
    reactionName: string
  ): Promise<boolean> {
    const event = this.events.get(eventId);
    if (event?.completed || event?.lease?.id !== leaseId) return Promise.resolve(false);
    event.completedReactions.add(reactionName);
    return Promise.resolve(true);
  }
  private event(eventId: string): InMemoryEventState {
    let event = this.events.get(eventId);
    if (event === undefined) {
      event = { completed: false, completedReactions: new Set<string>() };
      this.events.set(eventId, event);
    }
    return event;
  }
}

/**
 * Atomically claims action idempotency keys. Production implementations must be durable and shared
 * by every process which can issue the same action.
 */
export interface OdooActionIdempotencyStore {
  claim(key: string, leaseId: string, ownerId: string, leaseDurationMs: number): Promise<OdooActionClaimResult>;
  renew(key: string, leaseId: string, leaseDurationMs: number): Promise<boolean>;
  complete(key: string, leaseId: string): Promise<boolean>;
  release(key: string, leaseId: string): Promise<void>;
}
export const isOdooActionIdempotencyStore = (input: unknown): input is OdooActionIdempotencyStore => {
  const value = input as Partial<OdooActionIdempotencyStore> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.claim === "function" &&
    typeof value.renew === "function" &&
    typeof value.complete === "function" &&
    typeof value.release === "function"
  );
};

interface InMemoryActionState {
  completed: boolean;
  lease?: { readonly id: string; readonly expiresAt: number; readonly ownerId: string } | undefined;
}

/** Process-local action idempotency store for tests and development. Use a durable store in production. */
export class InMemoryOdooActionIdempotencyStore implements OdooActionIdempotencyStore {
  private readonly actions = new Map<string, InMemoryActionState>();
  public claim(
    key: string,
    leaseId: string,
    ownerId: string,
    leaseDurationMs: number
  ): Promise<OdooActionClaimResult> {
    const now = Date.now();
    const action = this.action(key);
    if (action.completed) return Promise.resolve({ status: "duplicate" });
    if (action.lease !== undefined && action.lease.expiresAt > now)
      return Promise.resolve({ status: "in_progress", expiresAt: action.lease.expiresAt });
    const expiresAt = now + leaseDurationMs;
    action.lease = { id: leaseId, expiresAt, ownerId };
    return Promise.resolve({ status: "claimed", leaseId, expiresAt });
  }
  public renew(key: string, leaseId: string, leaseDurationMs: number): Promise<boolean> {
    const action = this.actions.get(key);
    if (action?.completed || action?.lease?.id !== leaseId) return Promise.resolve(false);
    action.lease = { ...action.lease, expiresAt: Date.now() + leaseDurationMs };
    return Promise.resolve(true);
  }
  public complete(key: string, leaseId: string): Promise<boolean> {
    const action = this.actions.get(key);
    if (action?.completed || action?.lease?.id !== leaseId) return Promise.resolve(false);
    action.completed = true;
    action.lease = undefined;
    return Promise.resolve(true);
  }
  public release(key: string, leaseId: string): Promise<void> {
    const action = this.actions.get(key);
    if (action?.lease?.id === leaseId) action.lease = undefined;
    return Promise.resolve();
  }
  private action(key: string): InMemoryActionState {
    let action = this.actions.get(key);
    if (action === undefined) {
      action = { completed: false };
      this.actions.set(key, action);
    }
    return action;
  }
}
const defaultOdooActionIdempotencyStore = new InMemoryOdooActionIdempotencyStore();

export interface OdooReaction {
  readonly name: string;
  supports(event: OdooEvent): boolean;
  handle(event: OdooEvent): Promise<void>;
}
export const isOdooReaction = (input: unknown): input is OdooReaction => {
  const value = input as Partial<OdooReaction> | null;
  return typeof value === "object" && value !== null && typeof value.name === "string" && typeof value.supports === "function" && typeof value.handle === "function";
};

export interface OdooReactionDispatcherOptions {
  readonly ownerId?: string | undefined;
  readonly leaseDurationMs?: number | undefined;
  readonly createLeaseId?: () => string;
}
const leaseDuration = (value: number | undefined): number => {
  const duration = value ?? 30_000;
  if (!Number.isInteger(duration) || duration < 1_000 || duration > 3_600_000)
    throw new TypeError("Odoo reaction leaseDurationMs must be an integer between 1000 and 3600000");
  return duration;
};
const randomLeaseId = (): string => {
  if (typeof globalThis.crypto?.randomUUID !== "function")
    throw new Error("This runtime does not provide crypto.randomUUID for Odoo event leases");
  return globalThis.crypto.randomUUID();
};

interface OdooRenewableLeaseStore {
  renew(key: string, leaseId: string, leaseDurationMs: number): Promise<boolean>;
}

interface OdooLeaseHeartbeat {
  assertHeld(): Promise<void>;
  stop(): void;
}

/** Keeps a claimed lease alive from its claim through its terminal store operation. */
const createLeaseHeartbeat = (
  store: OdooRenewableLeaseStore,
  key: string,
  leaseId: string,
  leaseDurationMs: number,
  description: string
): OdooLeaseHeartbeat => {
  let stopped = false;
  let lost = false;
  let renewal: Promise<void> | undefined;
  const heartbeat = (): void => {
    if (stopped || renewal !== undefined) return;
    renewal = store.renew(key, leaseId, leaseDurationMs).then(
      (renewed) => { if (!renewed) lost = true; },
      () => { lost = true; }
    ).finally(() => { renewal = undefined; });
  };
  const timer = setInterval(heartbeat, Math.max(250, Math.floor(leaseDurationMs / 3)));
  return {
    assertHeld: async (): Promise<void> => {
    await renewal;
    if (lost || !await store.renew(key, leaseId, leaseDurationMs))
      throw new Error(`Odoo ${description} lease was lost before completion`);
    },
    stop: (): void => {
      stopped = true;
      clearInterval(timer);
    }
  };
};

export interface OdooActionExecutorOptions {
  readonly idempotencyStore?: OdooActionIdempotencyStore | undefined;
  readonly idempotencyLeaseDurationMs?: number | undefined;
  readonly ownerId?: string | undefined;
  readonly createLeaseId?: (() => string) | undefined;
}
export const isOdooActionExecutorOptions = (input: unknown): input is OdooActionExecutorOptions => {
  const value = input as Partial<OdooActionExecutorOptions> | null;
  return (
    typeof value === "object" &&
    value !== null &&
    (value.idempotencyStore === undefined || isOdooActionIdempotencyStore(value.idempotencyStore)) &&
    (value.idempotencyLeaseDurationMs === undefined || typeof value.idempotencyLeaseDurationMs === "number") &&
    (value.ownerId === undefined || typeof value.ownerId === "string") &&
    (value.createLeaseId === undefined || typeof value.createLeaseId === "function")
  );
};

/** Enforces named-action policy and an atomic idempotency claim before transport I/O. */
export class OdooActionExecutor {
  private readonly policy: OdooActionPolicy;
  private readonly store: OdooActionIdempotencyStore;
  private readonly leaseDurationMs: number;
  private readonly ownerId: string;
  private readonly createLeaseId: () => string;
  public constructor(
    policy: OdooActionPolicy,
    private readonly hooks = new OdooHookRunner(),
    options: OdooActionExecutorOptions = {}
  ) {
    if (!isOdooActionExecutorOptions(options)) throw new TypeError("Invalid Odoo action executor options");
    this.policy = parseOdooActionPolicy(policy);
    this.store = options.idempotencyStore ?? defaultOdooActionIdempotencyStore;
    this.leaseDurationMs = leaseDuration(options.idempotencyLeaseDurationMs);
    this.ownerId = options.ownerId?.trim() || randomLeaseId();
    this.createLeaseId = options.createLeaseId ?? randomLeaseId;
  }
  public execute<T>(transport: OdooTransport, input: OdooActionRequest): Promise<OdooOperationResponse<T>> {
    const action = parseOdooActionRequest(input);
    if (!this.policy.allowedActions.includes(action.type))
      throw new Error(`Odoo action ${action.type} is not allowed by policy`);
    return this.executeClaimed<T>(transport, action);
  }
  private async executeClaimed<T>(
    transport: OdooTransport,
    action: OdooActionRequest
  ): Promise<OdooOperationResponse<T>> {
    const leaseId = this.createLeaseId();
    const key = `action:${action.idempotencyKey}`;
    const claim = await this.store.claim(key, leaseId, this.ownerId, this.leaseDurationMs);
    if (claim.status === "duplicate")
      throw new Error(`Odoo action ${action.idempotencyKey} was already completed`);
    if (claim.status === "in_progress")
      throw new Error(`Odoo action ${action.idempotencyKey} is already in progress`);
    const heartbeat = createLeaseHeartbeat(this.store, key, leaseId, this.leaseDurationMs, "action");
    try {
      const response = await this.hooks.execute<T>(transport, operationForOdooAction(action));
      await heartbeat.assertHeld();
      if (!await this.store.complete(key, leaseId))
        throw new Error("Odoo action lease was lost before completion");
      return response;
    } catch (error) {
      try {
        await this.store.release(key, leaseId);
      } catch {
        // Preserve the transport error; durable stores report release failures independently.
      }
      throw error;
    } finally {
      heartbeat.stop();
    }
  }
}

/** At-least-once dispatcher with atomic ownership and per-reaction progress. */
export class OdooReactionDispatcher {
  private readonly ownerId: string;
  private readonly leaseDurationMs: number;
  private readonly createLeaseId: () => string;
  public constructor(
    private readonly store: OdooEventStore,
    private readonly reactions: readonly OdooReaction[],
    options: OdooReactionDispatcherOptions = {}
  ) {
    if (!isOdooEventStore(store) || !reactions.every(isOdooReaction))
      throw new TypeError("Invalid Odoo reaction dispatcher dependencies");
    this.ownerId = options.ownerId?.trim() || randomLeaseId();
    this.leaseDurationMs = leaseDuration(options.leaseDurationMs);
    this.createLeaseId = options.createLeaseId ?? randomLeaseId;
  }
  public async dispatch(input: OdooEvent): Promise<{
    readonly status: "handled" | "duplicate" | "in_progress";
    readonly handledBy: readonly string[];
  }> {
    const event = parseOdooEvent(input);
    const leaseId = this.createLeaseId();
    const claim = await this.store.claim(event.eventId, leaseId, this.ownerId, this.leaseDurationMs);
    if (claim.status === "duplicate") return { status: "duplicate", handledBy: [] };
    if (claim.status === "in_progress") return { status: "in_progress", handledBy: [] };
    const handledBy: string[] = [];
    const heartbeat = createLeaseHeartbeat(this.store, event.eventId, leaseId, this.leaseDurationMs, "event");
    try {
      for (const reaction of this.reactions) {
        if (!reaction.supports(event) || await this.store.isReactionCompleted(event.eventId, reaction.name))
          continue;
        await heartbeat.assertHeld();
        await reaction.handle(event);
        await heartbeat.assertHeld();
        if (!await this.store.markReactionCompleted(event.eventId, leaseId, reaction.name))
          throw new Error("Odoo event lease was lost before reaction completion");
        handledBy.push(reaction.name);
      }
      await heartbeat.assertHeld();
      if (!await this.store.complete(event.eventId, leaseId))
        throw new Error("Odoo event lease was lost before completion");
      return { status: "handled", handledBy };
    } catch (error) {
      try {
        await this.store.release(event.eventId, leaseId);
      } catch {
        // Preserve the business error; durable stores report release failures independently.
      }
      throw error;
    } finally {
      heartbeat.stop();
    }
  }
}

export interface ExternalIdentityReference {
  readonly source: string;
  readonly entityType: string;
  readonly externalId: string;
}

export interface NormalizedMarketingEvent {
  readonly source: string;
  readonly entityType: string;
  readonly externalId: string;
  readonly occurredAt: string;
  readonly correlationId: string;
  readonly versionOrHash: string;
  readonly payloadReference?: string | undefined;
  readonly data: Readonly<Record<string, unknown>>;
}

export type MarketingIngestionOutcome =
  "accepted" | "updated" | "idempotentReplay" | "reviewRequired" | "rejected";

export interface MarketingIngestionResponse {
  readonly outcome: MarketingIngestionOutcome;
  readonly runId?: number | undefined;
  readonly targetModel?: string | undefined;
  readonly targetId?: number | undefined;
  readonly reviewId?: number | undefined;
  readonly deadLetterId?: number | undefined;
  readonly error?: string | undefined;
}

const requiredString = (input: unknown, name: string): string => {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return input.trim();
};

const optionalString = (input: unknown, name: string): string | undefined => {
  if (input === undefined) return undefined;
  return requiredString(input, name);
};

const optionalPositiveInteger = (input: unknown, name: string): number | undefined => {
  if (input === undefined) return undefined;
  if (typeof input !== "number" || !Number.isInteger(input) || input <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return input;
};

const record = (input: unknown, name: string): Readonly<Record<string, unknown>> => {
  if (input === null || Array.isArray(input) || typeof input !== "object") {
    throw new TypeError(`${name} must be an object`);
  }
  return input as Readonly<Record<string, unknown>>;
};

export const parseExternalIdentityReference = (input: unknown): ExternalIdentityReference => {
  const value = record(input, "External identity reference");
  return {
    source: requiredString(value.source, "source"),
    entityType: requiredString(value.entityType, "entityType"),
    externalId: requiredString(value.externalId, "externalId")
  };
};

export const parseNormalizedMarketingEvent = (input: unknown): NormalizedMarketingEvent => {
  const value = record(input, "Marketing event");
  const occurredAt = requiredString(value.occurredAt, "occurredAt");
  if (Number.isNaN(Date.parse(occurredAt)))
    throw new TypeError("occurredAt must be an ISO datetime");
  const payloadReference = optionalString(value.payloadReference, "payloadReference");
  return {
    source: requiredString(value.source, "source"),
    entityType: requiredString(value.entityType, "entityType"),
    externalId: requiredString(value.externalId, "externalId"),
    occurredAt,
    correlationId: requiredString(value.correlationId, "correlationId"),
    versionOrHash: requiredString(value.versionOrHash, "versionOrHash"),
    ...(payloadReference === undefined ? {} : { payloadReference }),
    data: record(value.data, "data")
  };
};

export const parseMarketingIngestionResponse = (input: unknown): MarketingIngestionResponse => {
  const value = record(input, "Marketing ingestion response");
  const outcome = requiredString(value.outcome, "outcome") as MarketingIngestionOutcome;
  if (
    !(["accepted", "updated", "idempotentReplay", "reviewRequired", "rejected"] as const).includes(
      outcome
    )
  ) {
    throw new TypeError("outcome is not supported");
  }
  const runId = optionalPositiveInteger(value.runId, "runId");
  const targetId = optionalPositiveInteger(value.targetId, "targetId");
  const reviewId = optionalPositiveInteger(value.reviewId, "reviewId");
  const deadLetterId = optionalPositiveInteger(value.deadLetterId, "deadLetterId");
  const targetModel = optionalString(value.targetModel, "targetModel");
  const error = optionalString(value.error, "error");
  return {
    outcome,
    ...(runId === undefined ? {} : { runId }),
    ...(targetModel === undefined ? {} : { targetModel }),
    ...(targetId === undefined ? {} : { targetId }),
    ...(reviewId === undefined ? {} : { reviewId }),
    ...(deadLetterId === undefined ? {} : { deadLetterId }),
    ...(error === undefined ? {} : { error })
  };
};

export interface MarketingIngestionPort {
  ingest(event: NormalizedMarketingEvent): Promise<MarketingIngestionResponse>;
}

export type MarketingSyncSource = "get" | "ticketpay";
export type MarketingSyncStatus = "idle" | "running" | "partial" | "complete" | "failed";

export interface MarketingSyncScope {
  readonly source: MarketingSyncSource;
  readonly resource: string;
  readonly scopeKey: string;
}

export interface MarketingSyncCounts {
  readonly processed: number;
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
  readonly failed: number;
}

export interface MarketingSyncCheckpoint extends MarketingSyncScope {
  readonly status: MarketingSyncStatus;
  readonly cursor?: string | undefined;
  readonly watermark?: string | undefined;
  readonly lastAttemptAt?: string | undefined;
  readonly lastSuccessAt?: string | undefined;
  readonly failureClass?: string | undefined;
  readonly counts: MarketingSyncCounts;
}

export interface MarketingSyncCheckpointPort {
  load(scope: MarketingSyncScope): Promise<MarketingSyncCheckpoint>;
  begin(scope: MarketingSyncScope): Promise<MarketingSyncCheckpoint>;
  commitPage(
    scope: MarketingSyncScope,
    page: {
      readonly cursor?: string | undefined;
      readonly watermark?: string | undefined;
      readonly counts: MarketingSyncCounts;
      readonly complete: boolean;
      readonly leaseToken: string;
    }
  ): Promise<MarketingSyncCheckpoint>;
  fail(scope: MarketingSyncScope, failureClass: string): Promise<MarketingSyncCheckpoint>;
}

/** Odoo-owned distributed exclusion for one sync scope. Tokens fence stale workers. */
export interface MarketingSyncLeasePort {
  acquire(scope: MarketingSyncScope, leaseSeconds: number): Promise<string | undefined>;
  renew(scope: MarketingSyncScope, leaseToken: string, leaseSeconds: number): Promise<boolean>;
  release(scope: MarketingSyncScope, leaseToken: string): Promise<boolean>;
}

const syncScope = (input: unknown): MarketingSyncScope => {
  const value = record(input, "Marketing sync scope");
  const source = requiredString(value.source, "source");
  if (source !== "get" && source !== "ticketpay")
    throw new TypeError("source must be get or ticketpay");
  const resource = requiredString(value.resource, "resource");
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(resource))
    throw new TypeError("resource must be a lowercase resource key of at most 64 characters");
  const scopeKey = requiredString(value.scopeKey, "scopeKey");
  if (scopeKey.length > 512) throw new TypeError("scopeKey exceeds 512 characters");
  return { source, resource, scopeKey };
};

const nonNegativeCount = (value: unknown, name: string): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new TypeError(name + " must be a non-negative safe integer");
  return value;
};

const syncCounts = (input: unknown): MarketingSyncCounts => {
  const value = record(input, "Marketing sync counts");
  return {
    processed: nonNegativeCount(value.processed, "processed"),
    created: nonNegativeCount(value.created, "created"),
    updated: nonNegativeCount(value.updated, "updated"),
    skipped: nonNegativeCount(value.skipped, "skipped"),
    failed: nonNegativeCount(value.failed, "failed")
  };
};

const optionalCheckpointText = (
  value: unknown,
  name: string,
  maxLength = 256
): string | undefined => {
  if (value === undefined || value === null || value === false) return undefined;
  if (typeof value !== "string" || value.length === 0)
    throw new TypeError(name + " must be a non-empty string when provided");
  if (value.length > maxLength) throw new TypeError(name + " exceeds " + maxLength + " characters");
  return value;
};

const parseMarketingSyncCheckpoint = (
  input: unknown,
  requestedScope: MarketingSyncScope
): MarketingSyncCheckpoint => {
  const value = record(input, "Marketing sync checkpoint");
  const scope = syncScope(value);
  if (
    scope.source !== requestedScope.source ||
    scope.resource !== requestedScope.resource ||
    scope.scopeKey !== requestedScope.scopeKey
  )
    throw new TypeError("Odoo returned a checkpoint for a different sync scope");
  const status = requiredString(value.status, "status");
  if (!["idle", "running", "partial", "complete", "failed"].includes(status))
    throw new TypeError("status is not a supported sync checkpoint state");
  const watermark = optionalCheckpointText(value.watermark, "watermark");
  if (watermark !== undefined && Number.isNaN(Date.parse(watermark)))
    throw new TypeError("watermark must be a datetime");
  const cursor = optionalCheckpointText(value.cursor, "cursor", 4096);
  const lastAttemptAt = optionalCheckpointText(value.lastAttemptAt, "lastAttemptAt");
  const lastSuccessAt = optionalCheckpointText(value.lastSuccessAt, "lastSuccessAt");
  const failureClass = optionalCheckpointText(value.failureClass, "failureClass", 80);
  return {
    ...scope,
    status: status as MarketingSyncStatus,
    ...(cursor === undefined ? {} : { cursor }),
    ...(watermark === undefined ? {} : { watermark }),
    ...(lastAttemptAt === undefined ? {} : { lastAttemptAt }),
    ...(lastSuccessAt === undefined ? {} : { lastSuccessAt }),
    ...(failureClass === undefined ? {} : { failureClass }),
    counts: syncCounts(value.counts)
  };
};

/** Odoo-owned durable progress state for one source/resource/scope tuple. */
export class OdooMarketingSyncCheckpointPort implements MarketingSyncCheckpointPort {
  public constructor(private readonly gateway: OdooMarketingIngestionGateway) {
    if (typeof gateway?.executeKw !== "function")
      throw new TypeError("Odoo marketing sync checkpoints require an executeKw gateway");
  }

  public async load(input: MarketingSyncScope): Promise<MarketingSyncCheckpoint> {
    const scope = syncScope(input);
    return parseMarketingSyncCheckpoint(
      await this.gateway.executeKw("openbeatz.marketing.sync.checkpoint", "get_for_scope", [
        scope.source,
        scope.resource,
        scope.scopeKey
      ]),
      scope
    );
  }

  public async begin(input: MarketingSyncScope): Promise<MarketingSyncCheckpoint> {
    const scope = syncScope(input);
    return parseMarketingSyncCheckpoint(
      await this.gateway.executeKw("openbeatz.marketing.sync.checkpoint", "begin_scope", [
        scope.source,
        scope.resource,
        scope.scopeKey
      ]),
      scope
    );
  }

  public async commitPage(
    input: MarketingSyncScope,
    page: {
      readonly cursor?: string | undefined;
      readonly watermark?: string | undefined;
      readonly counts: MarketingSyncCounts;
      readonly complete: boolean;
      readonly leaseToken: string;
    }
  ): Promise<MarketingSyncCheckpoint> {
    const scope = syncScope(input);
    if (page.complete !== true && page.complete !== false)
      throw new TypeError("complete must be a boolean");
    const cursor = optionalCheckpointText(page.cursor, "cursor", 4096);
    const watermark = optionalCheckpointText(page.watermark, "watermark");
    const leaseToken = requiredString(page.leaseToken, "leaseToken");
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(leaseToken))
      throw new TypeError("leaseToken must be a valid sync lease token");
    if (watermark !== undefined && Number.isNaN(Date.parse(watermark)))
      throw new TypeError("watermark must be a datetime");
    const args: unknown[] = [
      scope.source,
      scope.resource,
      scope.scopeKey,
      cursor ?? false,
      watermark ?? false,
      syncCounts(page.counts),
      page.complete
    ];
    args.push(leaseToken);
    return parseMarketingSyncCheckpoint(
      await this.gateway.executeKw("openbeatz.marketing.sync.checkpoint", "commit_page", args),
      scope
    );
  }

  public async fail(
    input: MarketingSyncScope,
    failureClass: string
  ): Promise<MarketingSyncCheckpoint> {
    const scope = syncScope(input);
    const normalizedFailureClass = requiredString(failureClass, "failureClass");
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(normalizedFailureClass))
      throw new TypeError("failureClass must be a short, non-sensitive class name");
    return parseMarketingSyncCheckpoint(
      await this.gateway.executeKw("openbeatz.marketing.sync.checkpoint", "record_failure", [
        scope.source,
        scope.resource,
        scope.scopeKey,
        normalizedFailureClass
      ]),
      scope
    );
  }
}

/** The minimal Odoo model-service surface required by the ingestion adapter. */
export interface OdooMarketingIngestionGateway {
  executeKw(
    model: string,
    method: string,
    args?: readonly unknown[],
    kwargs?: Readonly<Record<string, unknown>>
  ): Promise<unknown>;
}

const leaseDuration = (value: unknown): number => {
  if (!Number.isInteger(value) || (value as number) < 30 || (value as number) > 900)
    throw new TypeError("leaseSeconds must be an integer between 30 and 900");
  return value as number;
};

const leaseToken = (value: unknown): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(value))
    throw new TypeError("leaseToken must be a URL-safe 16 to 128 character token");
  return value;
};

/** Production adapter for Odoo's scope-wide lease and fencing operations. */
export class OdooMarketingSyncLeasePort implements MarketingSyncLeasePort {
  public constructor(private readonly gateway: OdooMarketingIngestionGateway) {
    if (typeof gateway?.executeKw !== "function")
      throw new TypeError("Odoo marketing sync leases require an executeKw gateway");
  }

  public async acquire(
    scopeInput: MarketingSyncScope,
    leaseSeconds: number
  ): Promise<string | undefined> {
    const scope = syncScope(scopeInput);
    const duration = leaseDuration(leaseSeconds);
    const result = await this.gateway.executeKw(
      "openbeatz.marketing.sync.checkpoint",
      "acquire_scope_lease",
      [scope.source, scope.resource, scope.scopeKey, duration]
    );
    if (result === false || result === null || result === undefined) return undefined;
    return leaseToken(result);
  }

  public async renew(
    scopeInput: MarketingSyncScope,
    tokenInput: string,
    leaseSeconds: number
  ): Promise<boolean> {
    const scope = syncScope(scopeInput);
    const token = leaseToken(tokenInput);
    const duration = leaseDuration(leaseSeconds);
    const result = await this.gateway.executeKw(
      "openbeatz.marketing.sync.checkpoint",
      "renew_scope_lease",
      [scope.source, scope.resource, scope.scopeKey, token, duration]
    );
    if (typeof result !== "boolean")
      throw new TypeError("Odoo lease renewal must return a boolean");
    return result;
  }

  public async release(scopeInput: MarketingSyncScope, tokenInput: string): Promise<boolean> {
    const scope = syncScope(scopeInput);
    const token = leaseToken(tokenInput);
    const result = await this.gateway.executeKw(
      "openbeatz.marketing.sync.checkpoint",
      "release_scope_lease",
      [scope.source, scope.resource, scope.scopeKey, token]
    );
    if (typeof result !== "boolean")
      throw new TypeError("Odoo lease release must return a boolean");
    return result;
  }
}

/**
 * Production adapter for OdooClient or an equivalent authenticated JSON-RPC
 * gateway. It deliberately calls the named Odoo ingestion service instead of
 * writing marketing models directly, preserving the canonical audit path.
 */
export class OdooMarketingIngestionPort implements MarketingIngestionPort {
  public constructor(private readonly gateway: OdooMarketingIngestionGateway) {
    if (typeof gateway?.executeKw !== "function")
      throw new TypeError("Odoo marketing ingestion requires an executeKw gateway");
  }

  public async ingest(event: NormalizedMarketingEvent): Promise<MarketingIngestionResponse> {
    const normalized = parseNormalizedMarketingEvent(event);
    const response = await this.gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [
      normalized
    ]);
    return parseMarketingIngestionResponse(response);
  }
}

export interface MarketingReplayRequest {
  readonly replayId: number;
  readonly source: string;
  readonly entityType: string;
  readonly externalId: string;
  readonly correlationId: string;
  readonly occurredAt: string;
  readonly versionOrHash: string;
  readonly payloadReference?: string | undefined;
}

export interface ClaimedMarketingReplay extends MarketingReplayRequest {
  readonly claimId: string;
}

export interface MarketingReplayPort {
  listRequested(limit?: number): Promise<readonly MarketingReplayRequest[]>;
  claim(replayId: number, workerId: string, leaseSeconds?: number): Promise<ClaimedMarketingReplay>;
  reportFailure(claimId: string, error: string): Promise<void>;
}

function parseReplayRequest(input: unknown): MarketingReplayRequest;
function parseReplayRequest(input: unknown, claimed: true): ClaimedMarketingReplay;
function parseReplayRequest(
  input: unknown,
  claimed = false
): MarketingReplayRequest | ClaimedMarketingReplay {
  const value = record(input, "Marketing replay request");
  const replayId = optionalPositiveInteger(value.replayId, "replayId");
  if (replayId === undefined) throw new TypeError("replayId must be a positive integer");
  const occurredAt = requiredString(value.occurredAt, "occurredAt");
  if (Number.isNaN(Date.parse(occurredAt)))
    throw new TypeError("occurredAt must be an ISO datetime");
  const request = {
    replayId,
    source: requiredString(value.source, "source"),
    entityType: requiredString(value.entityType, "entityType"),
    externalId: requiredString(value.externalId, "externalId"),
    correlationId: requiredString(value.correlationId, "correlationId"),
    occurredAt,
    versionOrHash: requiredString(value.versionOrHash, "versionOrHash"),
    ...(value.payloadReference === false || value.payloadReference === undefined
      ? {}
      : { payloadReference: requiredString(value.payloadReference, "payloadReference") })
  };
  if (!claimed) return request;
  return { ...request, claimId: requiredString(value.claimId, "claimId") };
}

/** Odoo transport for the leased replay protocol; it never stores source payloads. */
export class OdooMarketingReplayPort implements MarketingReplayPort {
  public constructor(private readonly gateway: OdooMarketingIngestionGateway) {
    if (typeof gateway?.executeKw !== "function")
      throw new TypeError("Odoo marketing replay requires an executeKw gateway");
  }

  public async listRequested(limit = 50): Promise<readonly MarketingReplayRequest[]> {
    const response = await this.gateway.executeKw(
      "openbeatz.marketing.replay.request",
      "list_requested",
      [limit]
    );
    if (!Array.isArray(response)) throw new TypeError("Replay list must be an array");
    return response.map((item) => parseReplayRequest(item));
  }

  public async claim(
    replayId: number,
    workerId: string,
    leaseSeconds = 300
  ): Promise<ClaimedMarketingReplay> {
    const response = await this.gateway.executeKw(
      "openbeatz.marketing.replay.request",
      "claim_replay",
      [replayId, requiredString(workerId, "workerId"), leaseSeconds]
    );
    return parseReplayRequest(response, true);
  }

  public async reportFailure(claimId: string, error: string): Promise<void> {
    await this.gateway.executeKw("openbeatz.marketing.replay.request", "report_replay_failure", [
      requiredString(claimId, "claimId"),
      requiredString(error, "error")
    ]);
  }
}

export interface MarketingReplayPayloadSource {
  loadReplay(request: ClaimedMarketingReplay): Promise<NormalizedMarketingEvent>;
}

const timestampInUtc = (value: string): number => {
  // Odoo serializes stored UTC datetimes as "YYYY-MM-DD HH:mm:ss", whereas
  // source connectors use ISO strings. Interpret timezone-less values as UTC
  // so an exact stored event does not fail replay merely due to formatting.
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const normalized = hasTimezone ? value : `${value.replace(" ", "T")}Z`;
  const timestamp = Date.parse(normalized);
  if (Number.isNaN(timestamp)) throw new TypeError("Replay occurredAt must be an ISO datetime");
  return timestamp;
};

/**
 * One safe replay attempt. Payload retention remains entirely in the source
 * connector; Odoo only receives the normalized event it originally accepted.
 */
export class MarketingReplayWorker {
  public constructor(
    private readonly replayPort: MarketingReplayPort,
    private readonly ingestion: MarketingIngestionPort,
    private readonly payloadSource: MarketingReplayPayloadSource,
    private readonly workerId: string
  ) {
    requiredString(workerId, "workerId");
  }

  public async processNext(): Promise<MarketingIngestionResponse | undefined> {
    const request = (await this.replayPort.listRequested(1))[0];
    if (!request) return undefined;
    const claimed = await this.replayPort.claim(request.replayId, this.workerId);
    try {
      const event = parseNormalizedMarketingEvent(await this.payloadSource.loadReplay(claimed));
      if (
        event.source !== claimed.source ||
        event.entityType !== claimed.entityType ||
        event.externalId !== claimed.externalId ||
        event.correlationId !== claimed.correlationId ||
        event.versionOrHash !== claimed.versionOrHash ||
        timestampInUtc(event.occurredAt) !== timestampInUtc(claimed.occurredAt)
      ) {
        throw new TypeError("Replay payload does not match the claimed source event");
      }
      const result = await this.ingestion.ingest(event);
      if (
        result.outcome === "accepted" ||
        result.outcome === "updated" ||
        result.outcome === "idempotentReplay"
      )
        return result;
      await this.replayPort.reportFailure(claimed.claimId, `Replay outcome: ${result.outcome}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown replay worker error";
      await this.replayPort.reportFailure(claimed.claimId, message);
      throw error;
    }
  }
}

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
  "accepted" | "idempotentReplay" | "reviewRequired" | "rejected";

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
    !(["accepted", "idempotentReplay", "reviewRequired", "rejected"] as const).includes(outcome)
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

/** The minimal Odoo model-service surface required by the ingestion adapter. */
export interface OdooMarketingIngestionGateway {
  executeKw(
    model: string,
    method: string,
    args?: readonly unknown[],
    kwargs?: Readonly<Record<string, unknown>>
  ): Promise<unknown>;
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
      if (result.outcome === "accepted" || result.outcome === "idempotentReplay") return result;
      await this.replayPort.reportFailure(claimed.claimId, `Replay outcome: ${result.outcome}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown replay worker error";
      await this.replayPort.reportFailure(claimed.claimId, message);
      throw error;
    }
  }
}

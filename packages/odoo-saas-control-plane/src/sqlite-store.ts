import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
  type CipherGCM,
  type DecipherGCM
} from "node:crypto";
import { createRequire } from "node:module";
import type * as Sqlite from "node:sqlite";
import {
  ValidationError,
  parseAuditEvent,
  type AuditEvent,
  type AuditSink
} from "@openbeatz/integration-core";
import {
  type DurableWebhookSignalQueue,
  type OdooIdentityDirectory,
  type OdooUserIdentity,
  type OAuthTransaction,
  type OAuthTransactionStore,
  type ProviderConnection,
  type ProviderConnectionStore,
  type ProviderTokenSecretStore,
  type ProviderTokens,
  type SignalIdempotencyStore,
  type WebhookSignal,
  type WebhookSignalWorkItem,
  odooUserIdentitySchema,
  oauthTransactionSchema,
  providerConnectionSchema,
  providerTokensSchema,
  webhookSignalSchema
} from "./contracts.js";

// Keep the current Node builtin specifier intact in tsup's ESM and CJS bundles. This absolute
// anchor only initializes `createRequire`; no application data path is derived from it.
const nodeRequire = createRequire(`${process.cwd()}/openbeatz-control-plane.cjs`);
const { DatabaseSync } = nodeRequire("node:sqlite") as typeof Sqlite;

export interface ControlPlaneDataKey {
  readonly id: string;
  /** Exactly 32 secret bytes supplied by the deployment's secret manager. */
  readonly value: Uint8Array;
}

/**
 * A production deployment resolves these keys from its secret manager. The SQLite database never
 * receives a data key; it only stores AES-GCM ciphertext, IV, tag, and non-secret key identifier.
 */
export interface ControlPlaneDataKeyProvider {
  current(): Promise<ControlPlaneDataKey>;
  resolve(id: string): Promise<Uint8Array | undefined>;
}

const dataKey = (input: ControlPlaneDataKey): ControlPlaneDataKey => {
  if (!input.id.trim()) throw new ValidationError("Control-plane data-key ID is required");
  if (input.value.byteLength !== 32)
    throw new ValidationError("Control-plane data key must contain exactly 32 bytes");
  return { id: input.id.trim(), value: new Uint8Array(input.value) };
};

/** Useful for an external-secret-manager adapter and deterministic integration tests. */
export class StaticControlPlaneDataKeyProvider implements ControlPlaneDataKeyProvider {
  private readonly keys = new Map<string, Uint8Array>();
  private readonly active: ControlPlaneDataKey;

  public constructor(current: ControlPlaneDataKey, retired: readonly ControlPlaneDataKey[] = []) {
    this.active = dataKey(current);
    for (const item of [this.active, ...retired.map(dataKey)]) this.keys.set(item.id, item.value);
  }

  public current(): Promise<ControlPlaneDataKey> {
    return Promise.resolve({ id: this.active.id, value: new Uint8Array(this.active.value) });
  }

  public resolve(id: string): Promise<Uint8Array | undefined> {
    const key = this.keys.get(id);
    return Promise.resolve(key === undefined ? undefined : new Uint8Array(key));
  }
}

const asRow = (value: unknown, label: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ValidationError(`${label} is invalid`);
  return value as Record<string, unknown>;
};
const stringColumn = (row: Record<string, unknown>, field: string): string => {
  const value = row[field];
  if (typeof value !== "string") throw new ValidationError(`SQLite ${field} is invalid`);
  return value;
};
const numberColumn = (row: Record<string, unknown>, field: string): number => {
  const value = row[field];
  if (typeof value !== "number" || !Number.isInteger(value))
    throw new ValidationError(`SQLite ${field} is invalid`);
  return value;
};
const parseJson = (value: string, label: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    throw new ValidationError(`${label} contains invalid JSON`);
  }
};
const nowIso = (): string => new Date().toISOString();
const tokenAad = (subject: string, provider: string): Buffer =>
  Buffer.from(`openbeatz-ai-token-v1\u0000${subject}\u0000${provider}`, "utf8");

interface EncryptedValue {
  readonly keyId: string;
  readonly iv: string;
  readonly ciphertext: string;
  readonly tag: string;
}

const encryptedValue = (input: unknown): EncryptedValue => {
  const row = asRow(input, "Encrypted token");
  const fields = ["keyId", "iv", "ciphertext", "tag"] as const;
  for (const field of fields) stringColumn(row, field);
  return {
    keyId: stringColumn(row, "keyId"),
    iv: stringColumn(row, "iv"),
    ciphertext: stringColumn(row, "ciphertext"),
    tag: stringColumn(row, "tag")
  };
};

const safeAuditMetadata = (metadata: Readonly<Record<string, unknown>> | undefined): string => {
  if (metadata === undefined) return "{}";
  const forbidden =
    /token|secret|password|authorization|prompt|response|answer|content|attachment/i;
  for (const [key, value] of Object.entries(metadata)) {
    if (forbidden.test(key)) throw new ValidationError("Audit metadata contains a sensitive key");
    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean"
    )
      throw new ValidationError("Audit metadata must contain only scalar values");
  }
  const serialized = JSON.stringify(metadata);
  if (Buffer.byteLength(serialized, "utf8") > 8_192)
    throw new ValidationError("Audit metadata exceeds its size limit");
  return serialized;
};

/**
 * Single-node durable control-plane store. Deploy it on persistent encrypted storage and pass a
 * data-key provider backed by the deployment's secret manager. This class intentionally exposes
 * no operation that reads arbitrary Odoo data or serializes plaintext provider tokens.
 */
export class SqliteControlPlaneStore {
  private readonly database: Sqlite.DatabaseSync;
  public readonly identities: OdooIdentityDirectory = {
    findByOidcSubject: (subject) => this.findByOidcSubject(subject),
    findByOdooUserId: (userId) => this.findByOdooUserId(userId),
    upsert: (identity) => this.upsert(identity)
  };
  public readonly connections: ProviderConnectionStore = {
    get: (subject, provider) => this.getConnection(subject, provider),
    put: (connection) => this.putConnection(connection),
    remove: (subject, provider) => this.removeConnection(subject, provider)
  };
  public readonly tokenSecrets: ProviderTokenSecretStore = {
    get: (subject, provider) => this.getTokens(subject, provider),
    put: (subject, provider, tokens) => this.putTokens(subject, provider, tokens),
    remove: (subject, provider) => this.removeTokens(subject, provider)
  };
  public readonly transactions: OAuthTransactionStore = {
    put: (transaction) => this.putTransaction(transaction),
    consume: (state, expectedProvider) => this.consume(state, expectedProvider)
  };
  public readonly signalStore: SignalIdempotencyStore = {
    claim: (eventId) => this.claim(eventId),
    complete: (eventId) => this.complete(eventId),
    release: (eventId) => this.release(eventId)
  };
  public readonly queue: DurableWebhookSignalQueue = {
    enqueue: (signal) => this.enqueue(signal),
    lease: (limit, leaseMs) => this.lease(limit, leaseMs),
    acknowledge: (id) => this.acknowledge(id),
    retry: (id, retryAfterMs) => this.retry(id, retryAfterMs)
  };
  public readonly audit: AuditSink = { record: (event) => this.record(event) };

  public constructor(
    location: string,
    private readonly keys: ControlPlaneDataKeyProvider,
    private readonly now: () => number = Date.now
  ) {
    if (!location.trim()) throw new ValidationError("SQLite storage location is required");
    this.database = new DatabaseSync(location);
    this.database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS odoo_identity (
        oidc_subject TEXT PRIMARY KEY NOT NULL,
        odoo_user_id INTEGER UNIQUE NOT NULL,
        odoo_login TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS provider_connection (
        oidc_subject TEXT NOT NULL,
        provider_code TEXT NOT NULL,
        provider_subject TEXT NOT NULL,
        scopes_json TEXT NOT NULL,
        connected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (oidc_subject, provider_code)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS provider_token_secret (
        oidc_subject TEXT NOT NULL,
        provider_code TEXT NOT NULL,
        encrypted_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (oidc_subject, provider_code)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS oauth_transaction (
        state TEXT PRIMARY KEY NOT NULL,
        transaction_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS signal_idempotency (
        event_id TEXT PRIMARY KEY NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('in_progress', 'complete')),
        lease_until INTEGER,
        updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS webhook_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT UNIQUE NOT NULL,
        signal_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('queued', 'leased')),
        attempts INTEGER NOT NULL DEFAULT 0,
        lease_until INTEGER,
        available_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS audit_event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        occurred_at TEXT NOT NULL,
        correlation_id TEXT NOT NULL,
        action TEXT NOT NULL,
        outcome TEXT NOT NULL,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        metadata_json TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS audit_event_correlation_idx ON audit_event(correlation_id, id);
    `);
    const queueColumns = this.database.prepare("PRAGMA table_info(webhook_queue)").all();
    const hasAvailableAt = queueColumns.some(
      (value) => stringColumn(asRow(value, "Webhook queue column"), "name") === "available_at"
    );
    // Existing single-node stores predate retry scheduling. Add the non-null column with a
    // zero default so their queued work remains immediately eligible after an upgrade.
    if (!hasAvailableAt)
      this.database.exec(
        "ALTER TABLE webhook_queue ADD COLUMN available_at INTEGER NOT NULL DEFAULT 0"
      );
    this.database.exec(
      "CREATE INDEX IF NOT EXISTS webhook_queue_available_idx ON webhook_queue(status, available_at, id);"
    );
  }

  public close(): void {
    this.database.close();
  }

  public async findByOidcSubject(subject: string): Promise<OdooUserIdentity | undefined> {
    await Promise.resolve();
    const row = this.database
      .prepare(
        "SELECT oidc_subject, odoo_user_id, odoo_login FROM odoo_identity WHERE oidc_subject = ?"
      )
      .get(subject.trim());
    return row === undefined ? undefined : this.identity(asRow(row, "Odoo identity"));
  }

  public async findByOdooUserId(userId: number): Promise<OdooUserIdentity | undefined> {
    await Promise.resolve();
    const row = this.database
      .prepare(
        "SELECT oidc_subject, odoo_user_id, odoo_login FROM odoo_identity WHERE odoo_user_id = ?"
      )
      .get(userId);
    return row === undefined ? undefined : this.identity(asRow(row, "Odoo identity"));
  }

  public async upsert(input: OdooUserIdentity): Promise<void> {
    await Promise.resolve();
    const identity = odooUserIdentitySchema.parse(input);
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const conflictingSubject = this.database
        .prepare("SELECT odoo_user_id FROM odoo_identity WHERE oidc_subject = ?")
        .get(identity.oidcSubject);
      const conflictingUser = this.database
        .prepare("SELECT oidc_subject FROM odoo_identity WHERE odoo_user_id = ?")
        .get(identity.odooUserId);
      if (
        (conflictingSubject !== undefined &&
          numberColumn(asRow(conflictingSubject, "Odoo identity"), "odoo_user_id") !==
            identity.odooUserId) ||
        (conflictingUser !== undefined &&
          stringColumn(asRow(conflictingUser, "Odoo identity"), "oidc_subject") !==
            identity.oidcSubject)
      )
        throw new ValidationError("OIDC and Odoo user identities must remain one-to-one");
      this.database
        .prepare(
          `INSERT INTO odoo_identity (oidc_subject, odoo_user_id, odoo_login) VALUES (?, ?, ?)
           ON CONFLICT(oidc_subject) DO UPDATE SET odoo_login = excluded.odoo_login`
        )
        .run(identity.oidcSubject, identity.odooUserId, identity.odooLogin);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public async getConnection(
    oidcSubject: string,
    providerCode: string
  ): Promise<ProviderConnection | undefined> {
    await Promise.resolve();
    const row = this.database
      .prepare(
        `SELECT oidc_subject, provider_code, provider_subject, scopes_json, connected_at, updated_at
         FROM provider_connection WHERE oidc_subject = ? AND provider_code = ?`
      )
      .get(oidcSubject, providerCode);
    if (row === undefined) return undefined;
    const result = asRow(row, "Provider connection");
    return providerConnectionSchema.parse({
      oidcSubject: stringColumn(result, "oidc_subject"),
      providerCode: stringColumn(result, "provider_code"),
      providerSubject: stringColumn(result, "provider_subject"),
      scopes: parseJson(stringColumn(result, "scopes_json"), "Provider connection scopes"),
      connectedAt: stringColumn(result, "connected_at"),
      updatedAt: stringColumn(result, "updated_at")
    });
  }

  public async putConnection(input: ProviderConnection): Promise<void> {
    await Promise.resolve();
    const connection = providerConnectionSchema.parse(input);
    this.database
      .prepare(
        `INSERT INTO provider_connection
          (oidc_subject, provider_code, provider_subject, scopes_json, connected_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(oidc_subject, provider_code) DO UPDATE SET
           provider_subject = excluded.provider_subject,
           scopes_json = excluded.scopes_json,
           updated_at = excluded.updated_at`
      )
      .run(
        connection.oidcSubject,
        connection.providerCode,
        connection.providerSubject,
        JSON.stringify(connection.scopes),
        connection.connectedAt,
        connection.updatedAt
      );
  }

  public async removeConnection(oidcSubject: string, providerCode: string): Promise<void> {
    await Promise.resolve();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare("DELETE FROM provider_connection WHERE oidc_subject = ? AND provider_code = ?")
        .run(oidcSubject, providerCode);
      this.database
        .prepare("DELETE FROM provider_token_secret WHERE oidc_subject = ? AND provider_code = ?")
        .run(oidcSubject, providerCode);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public async putTokens(
    oidcSubject: string,
    providerCode: string,
    input: ProviderTokens
  ): Promise<void> {
    const tokens = providerTokensSchema.parse(input);
    const encrypted = await this.encrypt(oidcSubject, providerCode, tokens);
    this.database
      .prepare(
        `INSERT INTO provider_token_secret (oidc_subject, provider_code, encrypted_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(oidc_subject, provider_code) DO UPDATE SET
           encrypted_json = excluded.encrypted_json, updated_at = excluded.updated_at`
      )
      .run(oidcSubject, providerCode, encrypted, nowIso());
  }

  public async getTokens(
    oidcSubject: string,
    providerCode: string
  ): Promise<ProviderTokens | undefined> {
    const row = this.database
      .prepare(
        "SELECT encrypted_json FROM provider_token_secret WHERE oidc_subject = ? AND provider_code = ?"
      )
      .get(oidcSubject, providerCode);
    if (row === undefined) return undefined;
    return this.decrypt(
      oidcSubject,
      providerCode,
      stringColumn(asRow(row, "Provider token secret"), "encrypted_json")
    );
  }

  public async removeTokens(oidcSubject: string, providerCode: string): Promise<void> {
    await Promise.resolve();
    this.database
      .prepare("DELETE FROM provider_token_secret WHERE oidc_subject = ? AND provider_code = ?")
      .run(oidcSubject, providerCode);
  }

  public async putTransaction(input: OAuthTransaction): Promise<void> {
    await Promise.resolve();
    const transaction = oauthTransactionSchema.parse(input);
    this.database
      .prepare(
        `INSERT INTO oauth_transaction (state, transaction_json, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(state) DO UPDATE SET transaction_json = excluded.transaction_json,
           expires_at = excluded.expires_at`
      )
      .run(transaction.state, JSON.stringify(transaction), transaction.expiresAt);
  }

  public async consume(
    state: string,
    expectedProviderCode?: string
  ): Promise<OAuthTransaction | undefined> {
    await Promise.resolve();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.database
        .prepare("SELECT transaction_json, expires_at FROM oauth_transaction WHERE state = ?")
        .get(state);
      if (row === undefined) {
        this.database.exec("COMMIT");
        return undefined;
      }
      const value = asRow(row, "OAuth transaction");
      if (numberColumn(value, "expires_at") <= this.now()) {
        this.database.prepare("DELETE FROM oauth_transaction WHERE state = ?").run(state);
        this.database.exec("COMMIT");
        return undefined;
      }
      const transaction = oauthTransactionSchema.parse(
        parseJson(stringColumn(value, "transaction_json"), "OAuth transaction")
      );
      if (expectedProviderCode !== undefined && transaction.providerCode !== expectedProviderCode) {
        this.database.exec("COMMIT");
        return undefined;
      }
      this.database.prepare("DELETE FROM oauth_transaction WHERE state = ?").run(state);
      this.database.exec("COMMIT");
      return transaction;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public async claim(eventId: string): Promise<"claimed" | "duplicate" | "in_progress"> {
    await Promise.resolve();
    const now = this.now();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.database
        .prepare("SELECT status, lease_until FROM signal_idempotency WHERE event_id = ?")
        .get(eventId);
      if (row !== undefined) {
        const current = asRow(row, "Signal idempotency record");
        if (stringColumn(current, "status") === "complete") {
          this.database.exec("COMMIT");
          return "duplicate";
        }
        const leaseUntil = current.lease_until;
        if (typeof leaseUntil === "number" && leaseUntil > now) {
          this.database.exec("COMMIT");
          return "in_progress";
        }
      }
      this.database
        .prepare(
          `INSERT INTO signal_idempotency (event_id, status, lease_until, updated_at)
           VALUES (?, 'in_progress', ?, ?)
           ON CONFLICT(event_id) DO UPDATE SET status = 'in_progress', lease_until = excluded.lease_until,
             updated_at = excluded.updated_at`
        )
        .run(eventId, now + 15 * 60_000, now);
      this.database.exec("COMMIT");
      return "claimed";
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public async complete(eventId: string): Promise<void> {
    await Promise.resolve();
    this.database
      .prepare(
        "UPDATE signal_idempotency SET status = 'complete', lease_until = NULL, updated_at = ? WHERE event_id = ?"
      )
      .run(this.now(), eventId);
  }

  public async release(eventId: string): Promise<void> {
    await Promise.resolve();
    this.database.prepare("DELETE FROM signal_idempotency WHERE event_id = ?").run(eventId);
  }

  public async enqueue(input: WebhookSignal): Promise<void> {
    await Promise.resolve();
    const signal = webhookSignalSchema.parse(input);
    this.database
      .prepare(
        `INSERT INTO webhook_queue (event_id, signal_json, status, attempts, available_at, created_at)
         VALUES (?, ?, 'queued', 0, ?, ?)
         ON CONFLICT(event_id) DO NOTHING`
      )
      .run(signal.eventId, JSON.stringify(signal), this.now(), this.now());
  }

  public async lease(limit: number, leaseMs: number): Promise<readonly WebhookSignalWorkItem[]> {
    await Promise.resolve();
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new ValidationError("Queue lease limit must be between 1 and 100");
    if (!Number.isInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 3_600_000)
      throw new ValidationError("Queue lease duration is invalid");
    const now = this.now();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          "UPDATE webhook_queue SET status = 'queued', lease_until = NULL WHERE status = 'leased' AND lease_until <= ?"
        )
        .run(now);
      const rows = this.database
        .prepare(
          `SELECT id, signal_json, attempts FROM webhook_queue
           WHERE status = 'queued' AND available_at <= ? ORDER BY id LIMIT ?`
        )
        .all(now, limit);
      const items = rows.map((value) => {
        const row = asRow(value, "Webhook queue item");
        return {
          id: numberColumn(row, "id"),
          signal: webhookSignalSchema.parse(
            parseJson(stringColumn(row, "signal_json"), "Webhook queue signal")
          ),
          attempts: numberColumn(row, "attempts") + 1
        };
      });
      const leaseUntil = now + leaseMs;
      for (const item of items)
        this.database
          .prepare(
            "UPDATE webhook_queue SET status = 'leased', attempts = ?, lease_until = ? WHERE id = ?"
          )
          .run(item.attempts, leaseUntil, item.id);
      this.database.exec("COMMIT");
      return items;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public async acknowledge(id: number): Promise<void> {
    await Promise.resolve();
    this.database.prepare("DELETE FROM webhook_queue WHERE id = ?").run(id);
  }

  public async retry(id: number, retryAfterMs = 1_000): Promise<void> {
    await Promise.resolve();
    if (!Number.isInteger(retryAfterMs) || retryAfterMs < 250 || retryAfterMs > 5 * 60_000)
      throw new ValidationError("Webhook queue retry delay must be between 250 and 300000 ms");
    this.database
      .prepare(
        "UPDATE webhook_queue SET status = 'queued', lease_until = NULL, available_at = ? WHERE id = ?"
      )
      .run(this.now() + retryAfterMs, id);
  }

  public async record(input: AuditEvent): Promise<void> {
    await Promise.resolve();
    const event = parseAuditEvent(input);
    this.database
      .prepare(
        `INSERT INTO audit_event
          (occurred_at, correlation_id, action, outcome, subject_type, subject_id, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        event.occurredAt,
        event.correlationId,
        event.action,
        event.outcome,
        event.subjectType,
        event.subjectId,
        safeAuditMetadata(event.metadata)
      );
  }

  private identity(row: Record<string, unknown>): OdooUserIdentity {
    return odooUserIdentitySchema.parse({
      oidcSubject: stringColumn(row, "oidc_subject"),
      odooUserId: numberColumn(row, "odoo_user_id"),
      odooLogin: stringColumn(row, "odoo_login")
    });
  }

  private async encrypt(
    oidcSubject: string,
    providerCode: string,
    tokens: ProviderTokens
  ): Promise<string> {
    const key = dataKey(await this.keys.current());
    const iv = randomBytes(12);
    const cipher: CipherGCM = createCipheriv("aes-256-gcm", key.value, iv);
    cipher.setAAD(tokenAad(oidcSubject, providerCode));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(tokens), "utf8"),
      cipher.final()
    ]);
    const value: EncryptedValue = {
      keyId: key.id,
      iv: iv.toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url")
    };
    return JSON.stringify(value);
  }

  private async decrypt(
    oidcSubject: string,
    providerCode: string,
    serialized: string
  ): Promise<ProviderTokens> {
    const value = encryptedValue(parseJson(serialized, "Encrypted token"));
    const key = await this.keys.resolve(value.keyId);
    if (key === undefined || key.byteLength !== 32)
      throw new ValidationError("Provider token encryption key is unavailable");
    try {
      const decipher: DecipherGCM = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(value.iv, "base64url")
      );
      decipher.setAAD(tokenAad(oidcSubject, providerCode));
      decipher.setAuthTag(Buffer.from(value.tag, "base64url"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(value.ciphertext, "base64url")),
        decipher.final()
      ]);
      return providerTokensSchema.parse(parseJson(plaintext.toString("utf8"), "Provider tokens"));
    } catch {
      throw new ValidationError("Provider token cannot be decrypted");
    }
  }
}

/** Safely compare an externally supplied data key with a candidate without revealing byte mismatch. */
export const equalControlPlaneDataKeys = (left: Uint8Array, right: Uint8Array): boolean =>
  left.byteLength === right.byteLength && timingSafeEqual(left, right);

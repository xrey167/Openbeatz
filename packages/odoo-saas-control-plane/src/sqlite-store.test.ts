import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type * as Sqlite from "node:sqlite";
import { describe, expect, it } from "vitest";
import { SqliteControlPlaneStore, StaticControlPlaneDataKeyProvider } from "./sqlite-store.js";

const nodeRequire = createRequire(`${process.cwd()}/openbeatz-control-plane-test.cjs`);
const { DatabaseSync } = nodeRequire("node:sqlite") as typeof Sqlite;

const provider = new StaticControlPlaneDataKeyProvider({
  id: "test-key-v1",
  value: new Uint8Array(32).fill(7)
});

describe("SqliteControlPlaneStore", () => {
  it("persists one-to-one identities, encrypted tokens, and consumable OAuth state", async () => {
    const store = new SqliteControlPlaneStore(":memory:", provider, () => 1_000);
    await store.identities.upsert({
      oidcSubject: "corp-user-1",
      odooUserId: 9,
      odooLogin: "admin@example.test"
    });
    await expect(store.identities.findByOdooUserId(9)).resolves.toMatchObject({
      oidcSubject: "corp-user-1"
    });
    await store.tokenSecrets.put("corp-user-1", "example", {
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: 60_000
    });
    await expect(store.tokenSecrets.get("corp-user-1", "example")).resolves.toMatchObject({
      accessToken: "access-token"
    });
    await expect(store.tokenSecrets.get("corp-user-2", "example")).resolves.toBeUndefined();
    await store.transactions.put({
      state: "state-1",
      nonce: "nonce-1",
      pkceVerifier: "verifier-1",
      oidcSubject: "corp-user-1",
      providerCode: "example",
      expiresAt: 2_000
    });
    await expect(store.transactions.consume("state-1", "wrong")).resolves.toBeUndefined();
    await expect(store.transactions.consume("state-1", "example")).resolves.toMatchObject({
      oidcSubject: "corp-user-1"
    });
    store.close();
  });

  it("leases webhook work once and redacts sensitive audit metadata", async () => {
    let now = 10_000;
    const store = new SqliteControlPlaneStore(":memory:", provider, () => now);
    await store.queue.enqueue({
      eventId: "event-1",
      model: "x_openbeatz_ai_request",
      recordId: 1,
      version: "1"
    });
    const first = await store.queue.lease(1, 30_000);
    expect(first).toHaveLength(1);
    await expect(store.queue.lease(1, 30_000)).resolves.toEqual([]);
    await store.queue.retry(first[0]!.id, 5_000);
    await expect(store.queue.lease(1, 30_000)).resolves.toEqual([]);
    now += 5_000;
    await expect(store.queue.lease(1, 30_000)).resolves.toHaveLength(1);
    await expect(
      store.audit.record({
        occurredAt: "2026-01-01T00:00:00.000Z",
        correlationId: "corr-1",
        action: "campaign.assistance",
        outcome: "succeeded",
        subjectType: "odoo_ai_request",
        subjectId: "1",
        metadata: { token: "must-not-persist" }
      })
    ).rejects.toThrow("sensitive");
    store.close();
  });

  it("adds durable retry scheduling when opening a store created by the earlier queue schema", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbeatz-control-plane-"));
    const location = join(directory, "control-plane.sqlite");
    try {
      const legacy = new DatabaseSync(location);
      legacy.exec(`
        CREATE TABLE webhook_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id TEXT UNIQUE NOT NULL,
          signal_json TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('queued', 'leased')),
          attempts INTEGER NOT NULL DEFAULT 0,
          lease_until INTEGER,
          created_at INTEGER NOT NULL
        ) STRICT;
      `);
      legacy.close();

      let now = 50_000;
      const store = new SqliteControlPlaneStore(location, provider, () => now);
      await store.queue.enqueue({
        eventId: "legacy-event-1",
        model: "x_openbeatz_ai_request",
        recordId: 1,
        version: "1"
      });
      const leased = await store.queue.lease(1, 30_000);
      expect(leased).toHaveLength(1);
      await store.queue.retry(leased[0]!.id, 5_000);
      await expect(store.queue.lease(1, 30_000)).resolves.toEqual([]);
      now += 5_000;
      await expect(store.queue.lease(1, 30_000)).resolves.toHaveLength(1);
      store.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

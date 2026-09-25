import { describe, expect, it } from "vitest";
import { SqliteControlPlaneStore, StaticControlPlaneDataKeyProvider } from "./sqlite-store.js";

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
    const store = new SqliteControlPlaneStore(":memory:", provider, () => 10_000);
    await store.queue.enqueue({
      eventId: "event-1",
      model: "x_openbeatz_ai_request",
      recordId: 1,
      version: "1"
    });
    const first = await store.queue.lease(1, 30_000);
    expect(first).toHaveLength(1);
    await expect(store.queue.lease(1, 30_000)).resolves.toEqual([]);
    await store.queue.retry(first[0]!.id);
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
});

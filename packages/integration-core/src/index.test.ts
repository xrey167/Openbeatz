import { describe, expect, it } from "vitest";

import {
  IdentityConflictError,
  InMemoryExternalIdentityRegistry,
  ValidationError,
  createCursor,
  pageRequestSchema,
  parseExternal
} from "./index.js";

describe("integration-core", () => {
  it("validates paging limits", () => {
    expect(pageRequestSchema.parse({ cursor: createCursor("next"), limit: 50 }).limit).toBe(50);
    expect(() => pageRequestSchema.parse({ limit: 0 })).toThrow();
  });

  it("turns malformed external payloads into integration errors", () => {
    expect(() => parseExternal(pageRequestSchema, { limit: "many" })).toThrow(ValidationError);
  });

  it("keeps one external identity bound to one Odoo target", async () => {
    const registry = new InMemoryExternalIdentityRegistry();
    const mapping = {
      source: "get",
      entityType: "project",
      externalId: "event-2027",
      targetModel: "project.project",
      targetId: 42,
      createdAt: "2026-09-23T12:00:00.000Z",
      updatedAt: "2026-09-23T12:00:00.000Z"
    };
    await registry.bind(mapping);
    await expect(registry.resolve(mapping)).resolves.toMatchObject({ targetId: 42 });
    await expect(registry.bind({ ...mapping, targetId: 43 })).rejects.toBeInstanceOf(
      IdentityConflictError
    );
  });
});

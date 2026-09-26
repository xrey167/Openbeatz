import { describe, expect, it } from "vitest";

import {
  isGetStorePostingDraft,
  isGetStoreResource,
  parseGetStorePostingDraft,
  parseGetStoreSyncScope
} from "./index.js";

describe("GET store runtime contracts", () => {
  it("accepts only known GET resources", () => {
    expect(isGetStoreResource("transactions")).toBe(true);
    expect(isGetStoreResource("orders")).toBe(false);
  });

  it("requires an explicitly verified restricted project scope", () => {
    const scope = {
      tenantKey: "openbeatz",
      discoveryMode: "configured_project_allowlist",
      scopeHash: "a".repeat(64),
      allowedProjectSourceIds: ["b6cd67e3-1d26-45b8-a8ec-9d99843a22ae"],
      restrictedFetchVerified: true,
      activeResources: ["projects", "transactions"],
      discoveredAt: "2026-09-25T00:00:00.000Z",
      mappingVersion: 1
    } as const;

    expect(parseGetStoreSyncScope(scope).allowedProjectSourceIds).toHaveLength(1);
    expect(() => parseGetStoreSyncScope({ ...scope, restrictedFetchVerified: false })).toThrow(
      /restricted/i
    );
  });

  it("requires an explicit opening balance for a first-import movement", () => {
    const draft = {
      tenantKey: "openbeatz",
      sourceRecordRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      sourceRevisionRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      postingKind: "opening_balance",
      isOpeningBalance: true,
      effectiveAt: "2026-09-25T00:00:00.000Z",
      observedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(parseGetStorePostingDraft(draft).postingLeg).toBe(1);
    expect(isGetStorePostingDraft({ ...draft, isOpeningBalance: false })).toBe(false);
  });
});

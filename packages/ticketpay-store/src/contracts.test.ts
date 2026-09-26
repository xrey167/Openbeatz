import { describe, expect, it } from "vitest";

import {
  isTicketpayStorePostingDraft,
  isTicketpayStoreResource,
  isTicketpayStoreFinanceReconciliation,
  parseTicketpayStorePostingDraft,
  parseTicketpayStoreSyncScope
} from "./index.js";

describe("TicketPAY store runtime contracts", () => {
  it("accepts only known TicketPAY mirror resources", () => {
    expect(isTicketpayStoreResource("tickets")).toBe(true);
    expect(isTicketpayStoreResource("orders")).toBe(false);
  });

  it("rejects duplicate resources in the independent account scope", () => {
    expect(() =>
      parseTicketpayStoreSyncScope({
        tenantKey: "openbeatz",
        discoveryMode: "all_account_events",
        scopeHash: "a".repeat(64),
        activeResources: ["events", "events"],
        discoveredAt: "2026-09-25T00:00:00.000Z",
        mappingVersion: 1
      })
    ).toThrow(/duplicates/i);
  });

  it("requires an explicit opening balance for first-import posting lines", () => {
    const draft = {
      tenantKey: "openbeatz",
      sourceRecordRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      sourceRevisionRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      postingKind: "opening_balance",
      isOpeningBalance: true,
      effectiveAt: "2026-09-25T00:00:00.000Z",
      observedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(parseTicketpayStorePostingDraft(draft).postingLeg).toBe(1);
    expect(isTicketpayStorePostingDraft({ ...draft, isOpeningBalance: false })).toBe(false);
  });

  it("never labels unequal amounts as reconciled", () => {
    expect(
      isTicketpayStoreFinanceReconciliation({
        tenantKey: "openbeatz",
        eventRowId: "ef44ceeb-40dc-4314-8cc4-771f092a01fb",
        currencyCode: "EUR",
        periodStart: "2026-09-01",
        periodEnd: "2026-09-25",
        sourceAmountCents: 1000n,
        reconciledAmountCents: 999n,
        financialStatus: "reconciled",
        approvalStatus: "draft",
        revision: 1,
        recordedAt: "2026-09-25T00:00:00.000Z"
      })
    ).toBe(false);
  });
});

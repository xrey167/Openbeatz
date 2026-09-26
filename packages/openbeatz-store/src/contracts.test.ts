import { describe, expect, it } from "vitest";

import {
  isOpenbeatzSourceObservation,
  parseOpenbeatzPostingDraft,
  parseOpenbeatzSourceRelation,
  parseOpenbeatzSourceLink
} from "./index.js";

describe("OpenBeatz Store runtime contracts", () => {
  const observation = {
    tenantKey: "openbeatz",
    sourceSystem: "get",
    sourceResource: "get:companies",
    sourceRecordHmac: "a".repeat(64),
    sourceRevisionHash: "b".repeat(64),
    observedAt: "2026-09-25T00:00:00.000Z",
    mappingVersion: 1
  } as const;

  it("requires source system and source resource to match", () => {
    expect(isOpenbeatzSourceObservation(observation)).toBe(true);
    expect(
      isOpenbeatzSourceObservation({ ...observation, sourceResource: "ticketpay:events" })
    ).toBe(false);
  });

  it("does not permit a manual source-to-master join without evidence", () => {
    const link = {
      tenantKey: "openbeatz",
      masterKind: "customer",
      masterRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      sourceRecordRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      linkMethod: "manual_verified",
      linkStatus: "active",
      linkedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(() => parseOpenbeatzSourceLink(link)).toThrow(/evidence/i);
    expect(
      parseOpenbeatzSourceLink({ ...link, evidenceReference: "review/2026-09/customer-41" })
        .linkMethod
    ).toBe("manual_verified");
  });

  it("does not permit a manual source relationship without evidence", () => {
    expect(() =>
      parseOpenbeatzSourceRelation({
        tenantKey: "openbeatz",
        fromSourceRecordRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
        toSourceRecordRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
        relationKind: "item",
        relationMethod: "manual_verified",
        relationStatus: "active",
        relatedAt: "2026-09-25T00:00:00.000Z"
      })
    ).toThrow(/evidence/i);
  });

  it("does not call an unresolved source fact a canonical customer or item movement", () => {
    const draft = {
      tenantKey: "openbeatz",
      sourceObservationRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      sourceSystem: "ticketpay",
      sourceResource: "ticketpay:tickets",
      postingKind: "ticket_issued",
      relationResolution: "unresolved",
      effectiveAt: "2026-09-25T00:00:00.000Z",
      observedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(parseOpenbeatzPostingDraft(draft).postingLeg).toBe(1);
    expect(() =>
      parseOpenbeatzPostingDraft({
        ...draft,
        customerRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0"
      })
    ).toThrow(/resolution/i);
  });
});

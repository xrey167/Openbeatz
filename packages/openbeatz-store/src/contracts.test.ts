import { describe, expect, it } from "vitest";

import {
  isOpenbeatzSourceObservation,
  isOpenbeatzSourceBridge,
  parseOpenbeatzPostingDraft,
  parseOpenbeatzSourceBridge,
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

  it("accepts a rule-verified customer link only with its identity member as evidence", () => {
    const member = "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f";
    const link = {
      tenantKey: "openbeatz",
      masterKind: "customer",
      masterRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      sourceRecordRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      linkMethod: "rule_verified",
      linkStatus: "active",
      linkedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(() => parseOpenbeatzSourceLink(link)).toThrow(/identity cluster member/);
    expect(() =>
      parseOpenbeatzSourceLink({
        ...link,
        masterKind: "item",
        identityMemberRowId: member,
        evidenceReference: `identity-member:${member}`
      })
    ).toThrow(/identity cluster member/);
    expect(
      parseOpenbeatzSourceLink({
        ...link,
        identityMemberRowId: member,
        identityRole: "buyer",
        evidenceReference: `identity-member:${member}`
      }).linkMethod
    ).toBe("rule_verified");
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

  it("bridges TicketPAY and GET only with an HMAC key and manual evidence", () => {
    const bridge = {
      tenantKey: "openbeatz",
      fromSourceRecordRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      toSourceRecordRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      bridgeKeyType: "barcode_hmac",
      bridgeKeyHmac: "d".repeat(64),
      verifiedAt: "2026-09-28T00:00:00.000Z"
    } as const;

    expect(parseOpenbeatzSourceBridge(bridge)).toMatchObject({
      relationMethod: "source_verified",
      relationStatus: "active"
    });
    expect(isOpenbeatzSourceBridge({ ...bridge, bridgeKeyHmac: "TP-0001" })).toBe(false);
    expect(isOpenbeatzSourceBridge({ ...bridge, bridgeKeyType: "email_hmac" })).toBe(false);
    expect(() =>
      parseOpenbeatzSourceBridge({ ...bridge, relationMethod: "manual_verified" })
    ).toThrow(/evidence/i);
    expect(() => parseOpenbeatzSourceBridge({ ...bridge, relationStatus: "superseded" })).toThrow(
      /supersededAt/
    );
  });
});

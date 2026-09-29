import { describe, expect, it } from "vitest";

import {
  derivePricePhaseClass,
  isOpenbeatzItemReference,
  isOpenbeatzSourceObservation,
  isOpenbeatzSourceBridge,
  parseOpenbeatzCalcRun,
  parseOpenbeatzCalcRunPartition,
  parseOpenbeatzEvent,
  parseOpenbeatzKpiCalcVersion,
  parseOpenbeatzQualityCheckResult,
  parseOpenbeatzEventDay,
  parseOpenbeatzEventReference,
  parseOpenbeatzItem,
  parseOpenbeatzItemMappingReview,
  parseOpenbeatzItemMappingRule,
  parseOpenbeatzItemReference,
  parseOpenbeatzPostingDraft,
  parseOpenbeatzSourceCategoryMap,
  parseOpenbeatzVatPostingSetup,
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
    ).toThrow(/rule: evidence/);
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

  it("keeps item and event resolution apart in a posting draft", () => {
    const draft = {
      tenantKey: "openbeatz",
      sourceObservationRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      sourceSystem: "ticketpay",
      sourceResource: "ticketpay:fees",
      postingKind: "fee_observed",
      relationResolution: "source_verified",
      eventRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      effectiveAt: "2026-09-25T00:00:00.000Z",
      observedAt: "2026-09-25T00:00:00.000Z"
    } as const;

    expect(parseOpenbeatzPostingDraft(draft).itemResolution).toBe("unresolved");
    expect(() =>
      parseOpenbeatzPostingDraft({ ...draft, itemRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f" })
    ).toThrow(/verified item resolution/);
    expect(
      parseOpenbeatzPostingDraft({
        ...draft,
        itemRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f",
        itemReferenceRowId: "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        itemReferenceKeyNo: "booking_fee",
        itemReferenceKeyQualifier: "provider",
        itemResolution: "rule_verified"
      }).itemResolution
    ).toBe("rule_verified");
    // The reference path always states the source key it proves.
    expect(() =>
      parseOpenbeatzPostingDraft({
        ...draft,
        itemRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f",
        itemReferenceRowId: "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        itemResolution: "rule_verified"
      })
    ).toThrow(/source key it proves/);
    expect(() =>
      parseOpenbeatzPostingDraft({ ...draft, itemReferenceKeyNo: "booking_fee" })
    ).toThrow(/source key it proves/);
  });

  it("models festival editions with edition codes and plain event days", () => {
    const edition = {
      tenantKey: "openbeatz",
      displayName: "Synthetic Festival 2030",
      eventKind: "festival_edition",
      festivalCode: "SYNFEST",
      editionYear: 2030,
      editionCode: "SY30",
      mappingVersion: 1
    } as const;
    expect(parseOpenbeatzEvent(edition).timezone).toBe("Europe/Berlin");
    expect(() => parseOpenbeatzEvent({ ...edition, editionCode: undefined })).toThrow(
      /edition code/
    );
    expect(() =>
      parseOpenbeatzEvent({ ...edition, eventKind: "test", editionCode: "SYTEST" })
    ).toThrow(/Only festival editions/);

    const day = {
      tenantKey: "openbeatz",
      eventRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      dayDate: "2030-07-26",
      dayCode: "FR",
      dayNo: 0
    } as const;
    expect(parseOpenbeatzEventDay(day)).toMatchObject({ weekday: 5, isFestivalDay: true });
    expect(() => parseOpenbeatzEventDay({ ...day, dayCode: "SA" })).toThrow(/weekday/);
    expect(() => parseOpenbeatzEventDay({ ...day, dayCode: "ANREISE" })).toThrow(/Arrival/);
  });

  it("accepts event references with source ids and rule evidence only", () => {
    const reference = {
      tenantKey: "openbeatz",
      eventRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      referenceSystem: "get_project",
      referenceNo: "0b2e0d0e-8f5c-4c62-9b7a-0000000000aa",
      role: "cashless_access",
      linkMethod: "rule_verified",
      evidenceReference: "rule:GET-SOURCE-NAME@1",
      linkedAt: "2026-09-28T00:00:00.000Z"
    } as const;
    expect(parseOpenbeatzEventReference(reference).linkStatus).toBe("active");
    expect(() =>
      parseOpenbeatzEventReference({ ...reference, evidenceReference: "checked" })
    ).toThrow(/rule: evidence/);
    expect(() => parseOpenbeatzEventReference({ ...reference, referenceNo: "AASI" })).toThrow(
      /reference number/
    );
    expect(() =>
      parseOpenbeatzEventReference({
        ...reference,
        referenceSystem: "odoo_budget",
        referenceNo: "B-1",
        linkMethod: "source_verified"
      })
    ).toThrow(/source verified/);
  });

  it("validates items without deprecated kinds and with edition only for packages", () => {
    const item = {
      tenantKey: "openbeatz",
      displayName: "Wochenendticket",
      itemKind: "admission",
      itemCategoryRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      productPostingGroupCode: "EINTRITT",
      vatProductPostingGroupCode: "UST07",
      baseUnitCode: "PERSON",
      mappingVersion: 1
    } as const;
    expect(parseOpenbeatzItem({ ...item, itemCode: "AR-EIN-WE" }).status).toBe("review");
    expect(() => parseOpenbeatzItem({ ...item, itemCode: "EIN-WE" })).toThrow(/item code/);
    expect(() => parseOpenbeatzItem({ ...item, itemKind: "product" })).toThrow(/deprecated/);
    expect(() =>
      parseOpenbeatzItem({ ...item, editionEventRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6" })
    ).toThrow(/packages/);
    expect(() => parseOpenbeatzItem({ ...item, odooSyncLevel: "collective" })).toThrow(
      /collective/
    );
  });

  it("keeps item references on source keys and rule verification on deterministic keys", () => {
    const reference = {
      tenantKey: "openbeatz",
      itemRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      sourceSystemCode: "ticketpay",
      referenceType: "tp_fee_type",
      referenceNo: "ticket_fee",
      referenceQualifier: "customer",
      linkMethod: "rule_verified",
      mappingRuleRowId: "ac7fbd8e-3985-4fda-b3f9-622aa07272e6",
      evidenceReference: "rule:TPF-01@1",
      status: "active",
      linkedAt: "2026-09-28T00:00:00.000Z"
    } as const;
    expect(isOpenbeatzItemReference(reference)).toBe(true);
    expect(
      parseOpenbeatzItemReference({ ...reference, sourceNameSnapshot: "Synthetic fee" })
        .sourceNameSnapshot
    ).toBe("Synthetic fee");
    for (const sourceNameSnapshot of ["Max Mustermann max@example.com", "Chip 04A3B2C1D0E9F8A7B2"])
      expect(() => parseOpenbeatzItemReference({ ...reference, sourceNameSnapshot })).toThrow(
        /Name snapshots/
      );
    expect(() =>
      parseOpenbeatzItemReference({ ...reference, referenceQualifier: "a@b.de" })
    ).toThrow(/e-mail/);
    expect(() => parseOpenbeatzItemReference({ ...reference, evidenceReference: "ok" })).toThrow(
      /rule:<code>@<version>/
    );
    expect(() =>
      parseOpenbeatzItemReference({
        ...reference,
        sourceSystemCode: "get",
        referenceType: "get_product",
        referenceNo: "4012345678901",
        eventRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f"
      })
    ).toThrow(/source key/);
    expect(() =>
      parseOpenbeatzItemReference({
        ...reference,
        referenceType: "tp_product",
        referenceNo: "1624188",
        eventRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f"
      })
    ).toThrow(/only propose/);
    expect(() =>
      parseOpenbeatzItemReference({
        ...reference,
        linkMethod: "rule_proposed",
        status: "active"
      })
    ).toThrow(/never active/);
    const ticketType = {
      ...reference,
      sourceSystemCode: "get",
      referenceType: "get_ticket_type",
      linkMethod: "manual_verified",
      evidenceReference: "review/synthetic",
      referenceQualifier: undefined,
      mappingRuleRowId: undefined,
      eventRowId: "0f3b8f0e-3d8e-4f1c-9a55-2b0b8c1d2e3f"
    } as const;
    expect(isOpenbeatzItemReference({ ...ticketType, referenceNo: "[konto] Manager" })).toBe(true);
    expect(() =>
      parseOpenbeatzItemReference({ ...ticketType, referenceNo: "Manager 04A1B2C3D4E5F6" })
    ).toThrow(/masked names/);
  });

  it("lets only deterministic rules auto-link and enforces four eyes", () => {
    const rule = {
      tenantKey: "openbeatz",
      ruleCode: "TP26-EIN-WE",
      priority: 30,
      sourceSystemCode: "ticketpay",
      referenceType: "tp_product",
      eventScopeRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      matchField: "name_de",
      matchOperator: "regex",
      matchPattern: "^(?<vip>VIP )?Weekend Ticket",
      resultMode: "propose",
      createdBy: "role:ticketing"
    } as const;
    expect(parseOpenbeatzItemMappingRule(rule).status).toBe("draft");
    expect(() => parseOpenbeatzItemMappingRule({ ...rule, resultMode: "auto_link" })).toThrow(
      /auto-link/
    );
    expect(() => parseOpenbeatzItemMappingRule({ ...rule, eventScopeRowId: undefined })).toThrow(
      /per edition/
    );
    expect(() =>
      parseOpenbeatzItemMappingRule({
        ...rule,
        status: "approved",
        approvedBy: "role:ticketing",
        approvedAt: "2026-09-28T00:00:00.000Z"
      })
    ).toThrow(/Four-eyes/);
  });

  it("masks review entries and maps article groups by id", () => {
    const entry = {
      tenantKey: "openbeatz",
      sourceSystemCode: "get",
      referenceType: "get_ticket_type",
      referenceNo: "synthetic-type",
      reasonCode: "no_rule"
    } as const;
    expect(parseOpenbeatzItemMappingReview(entry).status).toBe("open");
    expect(() =>
      parseOpenbeatzItemMappingReview({ ...entry, sourceLabel: "Transfer 04A1B2C3D4E5F6" })
    ).toThrow(/chip id/);
    expect(() => parseOpenbeatzItemMappingReview({ ...entry, status: "accepted" })).toThrow(
      /decider/
    );
    expect(() =>
      parseOpenbeatzItemMappingReview({ ...entry, referenceQualifier: "04A3B2C1D0E9F8A7" })
    ).toThrow(/chip id/);
    expect(() =>
      parseOpenbeatzItemMappingReview({ ...entry, referenceQualifier: "a@b.de" })
    ).toThrow(/e-mail/);
    expect(
      parseOpenbeatzItemMappingReview({
        ...entry,
        observedMetrics: { line_count: 3, amount_cents: 1990 }
      }).observedMetrics
    ).toEqual({ line_count: 3, amount_cents: 1990 });
    for (const observedMetrics of [
      { holder: "Max Mustermann" },
      { line_count: "04A3B2C1D0E9F8A7" },
      { email: "a@b.de", chip: "04A3B2C1D0E9F8A7" }
    ])
      expect(() => parseOpenbeatzItemMappingReview({ ...entry, observedMetrics })).toThrow();

    const group = {
      tenantKey: "openbeatz",
      sourceSystemCode: "ticketpay",
      sourceKind: "tp_article_group",
      sourceKey: "313930",
      itemCategoryRowId: "4e8c0bb6-f1ee-4cc5-bb65-412adb9e4ea0",
      linkMethod: "manual_verified",
      evidenceReference: "plan/4.3"
    } as const;
    expect(parseOpenbeatzSourceCategoryMap(group).status).toBe("proposed");
    expect(() =>
      parseOpenbeatzSourceCategoryMap({ ...group, sourceKey: "WEEKEND TICKETS" })
    ).toThrow(/by their id/);
  });

  it("derives price phase classes and checks the VAT matrix", () => {
    expect(derivePricePhaseClass(1, 10)).toEqual({
      relativePosition: 0,
      phaseClass: "FRUEHBUCHER"
    });
    expect(derivePricePhaseClass(4, 10).phaseClass).toBe("FRUEH");
    expect(derivePricePhaseClass(7, 10).phaseClass).toBe("MITTE");
    expect(derivePricePhaseClass(8, 10).phaseClass).toBe("SPAET");
    expect(derivePricePhaseClass(10, 10).phaseClass).toBe("LETZTE");
    expect(derivePricePhaseClass(11, 10, true)).toEqual({
      relativePosition: 1.01,
      phaseClass: "TAGESKASSE"
    });

    const setup = {
      tenantKey: "openbeatz",
      vatBusinessPostingGroupCode: "UNENTGELTLICH",
      vatProductPostingGroupCode: "UST07",
      vatPercent: 0,
      vatCalculationType: "normal"
    } as const;
    expect(parseOpenbeatzVatPostingSetup(setup).releaseStatus).toBe("pruefung");
    expect(() =>
      parseOpenbeatzVatPostingSetup({ ...setup, vatCalculationType: "follow_main_line" })
    ).toThrow(/follow_main_line/);
    expect(() => parseOpenbeatzVatPostingSetup({ ...setup, releaseStatus: "freigegeben" })).toThrow(
      /approver/
    );
  });

  describe("analytics foundation contracts", () => {
    const version = {
      tenantKey: "openbeatz",
      calcVersionCode: "KPI-2026.1",
      recencyThresholds: [90, 365, 730, 1095],
      frequencyThresholds: [4, 3, 2, 1],
      monetaryThresholdsCents: [50000, 30000, 15000, 5000]
    };

    it("accepts a draft calc version and applies documented defaults", () => {
      const parsed = parseOpenbeatzKpiCalcVersion(version);
      expect(parsed.status).toBe("draft");
      expect(parsed.isDefault).toBe(false);
      expect(parsed.minCellSize).toBe(5);
      expect(parsed.creditCentFactor).toBe(100);
    });

    it("rejects unordered thresholds, approval without evidence and a default draft", () => {
      expect(() =>
        parseOpenbeatzKpiCalcVersion({ ...version, recencyThresholds: [90, 90, 730, 1095] })
      ).toThrow(/strictly ascending/);
      expect(() =>
        parseOpenbeatzKpiCalcVersion({ ...version, frequencyThresholds: [1, 2, 3, 4] })
      ).toThrow(/strictly descending/);
      expect(() =>
        parseOpenbeatzKpiCalcVersion({ ...version, monetaryThresholdsCents: [1, 2, 3, 4] })
      ).toThrow(/strictly descending/);
      expect(() => parseOpenbeatzKpiCalcVersion({ ...version, status: "approved" })).toThrow(
        /approver, approval time and evidence/
      );
      expect(() => parseOpenbeatzKpiCalcVersion({ ...version, isDefault: true })).toThrow(
        /approved calc version can be the default/
      );
      expect(() => parseOpenbeatzKpiCalcVersion({ ...version, calcVersionCode: "kpi 1" })).toThrow(
        /calc version code/
      );
      expect(() =>
        parseOpenbeatzKpiCalcVersion({ ...version, minCellSize: 20, minPatternSize: 10 })
      ).toThrow(/pattern size/);
    });

    it("requires finish and outcome information on finished runs", () => {
      const run = {
        tenantKey: "openbeatz",
        jobCode: "fact_ticketpay",
        fenceScope: "fact_ticketpay:edition-2026",
        asOf: "2026-09-25T00:00:00.000Z",
        jobVersion: "1.0.0",
        startedAt: "2026-09-25T00:00:00.000Z"
      };
      expect(parseOpenbeatzCalcRun(run).status).toBe("running");
      expect(() => parseOpenbeatzCalcRun({ ...run, status: "failed" })).toThrow(/error code/);
      expect(() =>
        parseOpenbeatzCalcRun({ ...run, status: "published", finishedAt: run.asOf })
      ).toThrow(/publication time/);
      expect(() => parseOpenbeatzCalcRun({ ...run, jobCode: "unknown_job" })).toThrow();
      expect(
        parseOpenbeatzCalcRun({
          ...run,
          status: "published",
          finishedAt: run.asOf,
          publishedAt: run.asOf
        }).status
      ).toBe("published");
    });

    it("requires a content hash for built partitions that passed the gate", () => {
      const partition = {
        tenantKey: "openbeatz",
        calcRunRowId: "11111111-1111-4111-8111-111111111111",
        objectNo: 50076,
        editionEventRowId: "22222222-2222-4222-8222-222222222222"
      };
      expect(parseOpenbeatzCalcRunPartition(partition).gateStatus).toBe("pending");
      expect(() => parseOpenbeatzCalcRunPartition({ ...partition, gateStatus: "passed" })).toThrow(
        /content hash/
      );
      expect(
        parseOpenbeatzCalcRunPartition({
          ...partition,
          gateStatus: "passed",
          contentHash: "a".repeat(64)
        }).gateStatus
      ).toBe("passed");
    });

    it("validates quality check results", () => {
      const result = {
        tenantKey: "openbeatz",
        calcRunRowId: "11111111-1111-4111-8111-111111111111",
        checkCode: "R-TP-01",
        result: "pass"
      };
      expect(parseOpenbeatzQualityCheckResult(result).dimensionKey).toBe("");
      expect(() => parseOpenbeatzQualityCheckResult({ ...result, checkCode: "X-1" })).toThrow();
      expect(() => parseOpenbeatzQualityCheckResult({ ...result, result: "ok" })).toThrow();
    });
  });
});

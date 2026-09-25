import { describe, expect, it } from "vitest";
import {
  isOdooSaasControlPlaneDemoReport,
  parseOdooSaasControlPlaneDemoReport,
  runOdooSaasControlPlaneDemo
} from "./demo.js";

describe("runOdooSaasControlPlaneDemo", () => {
  it("demonstrates a redacted, idempotent request without network or provider credentials", async () => {
    const report = await runOdooSaasControlPlaneDemo();

    expect(report).toMatchObject({
      mode: "local-demo",
      networkCalls: 0,
      webhook: { firstDelivery: "processed", replayDelivery: "duplicate" },
      provider: { accessTokenExposed: false },
      context: { containsRecipients: false, containsContent: false },
      odoo: { status: "proposed", approvalStatus: "pending" },
      audit: { containsSecrets: false }
    });
    expect(report.context.fields).toEqual([
      "bounced",
      "clicked",
      "delivered",
      "mailing_type",
      "opened",
      "sent",
      "state",
      "total"
    ]);
    expect(report.odoo.writeFields).toEqual([
      "x_studio_approval_status",
      "x_studio_correlation_id",
      "x_studio_evidence",
      "x_studio_proposal",
      "x_studio_provider",
      "x_studio_status",
      "x_studio_suggested_actions"
    ]);
    expect(isOdooSaasControlPlaneDemoReport(report)).toBe(true);
  });

  it("exposes a strict report parser for presenters and automated checks", () => {
    expect(() => parseOdooSaasControlPlaneDemoReport({ mode: "local-demo" })).toThrow();
  });
});

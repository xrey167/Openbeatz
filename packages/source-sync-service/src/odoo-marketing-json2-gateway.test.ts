import type { OdooJson2Transport } from "@openbeatz/odoo-client";
import { describe, expect, it } from "vitest";
import { OdooMarketingJson2Gateway } from "./odoo-marketing-json2-gateway.js";

describe("OdooMarketingJson2Gateway", () => {
  it("translates the established checkpoint positional port into JSON-2 named arguments", async () => {
    const calls: unknown[] = [];
    const transport = {
      execute: (input: unknown) => {
        calls.push(input);
        return Promise.resolve(true);
      }
    } as OdooJson2Transport;
    const gateway = new OdooMarketingJson2Gateway(transport);

    await gateway.executeKw("openbeatz.marketing.sync.checkpoint", "commit_page", [
      "ticketpay",
      "orders",
      "event-123",
      "2",
      false,
      { processed: 4, created: 3, updated: 1, skipped: 0, failed: 0 },
      false,
      "lease-token-1234567890"
    ]);

    expect(calls).toEqual([
      {
        model: "openbeatz.marketing.sync.checkpoint",
        method: "commit_page",
        kwargs: {
          source: "ticketpay",
          resource: "orders",
          scope_key: "event-123",
          cursor: "2",
          watermark: false,
          counts: { processed: 4, created: 3, updated: 1, skipped: 0, failed: 0 },
          complete: false,
          lease_token: "lease-token-1234567890"
        }
      }
    ]);
  });

  it("maps ingestion events to the named event argument and rejects arbitrary Odoo calls", async () => {
    const calls: unknown[] = [];
    const gateway = new OdooMarketingJson2Gateway({
      execute: (input: unknown) => {
        calls.push(input);
        return Promise.resolve({ outcome: "accepted" });
      }
    } as unknown as OdooJson2Transport);
    const event = { source: "get", entityType: "event", externalId: "p-1" };

    await gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [event]);
    await expect(gateway.executeKw("res.partner", "search_read")).rejects.toThrow(
      "operation is not allowed"
    );

    expect(calls).toEqual([
      {
        model: "openbeatz.marketing.ingestion",
        method: "ingest",
        kwargs: { event }
      }
    ]);
  });

  it("rejects unknown named arguments and non-JSON values", async () => {
    const gateway = new OdooMarketingJson2Gateway({
      execute: () => Promise.resolve(true)
    } as unknown as OdooJson2Transport);

    await expect(
      gateway.executeKw("openbeatz.marketing.sync.checkpoint", "get_for_scope", [], {
        source: "get",
        resource: "projects",
        scope_key: "allowlist",
        api_key: "secret"
      })
    ).rejects.toThrow("argument name is not allowed");
    await expect(
      gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [() => undefined])
    ).rejects.toThrow("JSON-compatible");
    await expect(
      gateway.executeKw("openbeatz.marketing.sync.checkpoint", "get_for_scope", ["get"])
    ).rejects.toThrow("incomplete argument list");
  });
});

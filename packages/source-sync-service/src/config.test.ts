import { describe, expect, it } from "vitest";
import { isSourceSyncConfig, parseSourceSyncConfig } from "./config.js";

const projectId = "123e4567-e89b-12d3-a456-426614174000";

describe("source sync configuration", () => {
  it("requires an explicit source allowlist and source credential", () => {
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret"
      })
    ).toThrow("at least one allowlisted source");
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        OPENBEATZ_GET_BEARER_TOKEN: "get-secret"
      })
    ).toThrow("explicit non-empty project allowlist");
  });

  it("accepts an allowlisted TicketPAY event scope without requiring GET setup", () => {
    const config = parseSourceSyncConfig({
      OPENBEATZ_ODOO_URL: "https://odoo.example.test",
      OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
      TICKETPAY_API_KEY: "ticketpay-secret",
      TICKETPAY_EVENT_IDS_JSON: '["festival-2026"]'
    });

    expect(config.ticketpayEventIds).toEqual(["festival-2026"]);
    expect(config.pageSize).toBe(100);
    expect(isSourceSyncConfig(config)).toBe(true);
  });

  it("rejects duplicate identifiers and insecure Odoo URLs", () => {
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        OPENBEATZ_GET_BEARER_TOKEN: "get-secret",
        OPENBEATZ_GET_PROJECT_IDS_JSON: JSON.stringify([projectId, projectId])
      })
    ).toThrow("must be unique");
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "http://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        TICKETPAY_API_KEY: "ticketpay-secret",
        TICKETPAY_EVENT_IDS_JSON: '["festival-2026"]'
      })
    ).toThrow();
    expect(isSourceSyncConfig({ odooApiKey: "secret" })).toBe(false);
  });
});

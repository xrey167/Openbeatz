import { describe, expect, it } from "vitest";
import { isSourceSyncConfig, parseSourceSyncConfig } from "./config.js";

describe("source sync configuration", () => {
  it("requires source credentials and explicit opt-in for the complete GET catalog", () => {
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret"
      })
    ).toThrow("at least one source");
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        OPENBEATZ_GET_BEARER_TOKEN: "get-secret"
      })
    ).toThrow("OPENBEATZ_GET_PROJECT_CATALOG_MODE=all");

    expect(
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        OPENBEATZ_GET_BEARER_TOKEN: "get-secret",
        OPENBEATZ_GET_PROJECT_CATALOG_MODE: "all"
      }).getProjectCatalogMode
    ).toBe("all");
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

  it("reads the optional Odoo login used by legacy RPC versions", () => {
    const config = parseSourceSyncConfig({
      OPENBEATZ_ODOO_URL: "https://odoo.example.test",
      OPENBEATZ_ODOO_DATABASE: "openbeatz-prod",
      OPENBEATZ_ODOO_LOGIN: "sync-bot@example.test",
      OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
      TICKETPAY_API_KEY: "ticketpay-secret",
      TICKETPAY_EVENT_IDS_JSON: '["festival-2026"]'
    });

    expect(config).toMatchObject({
      odooDatabase: "openbeatz-prod",
      odooLogin: "sync-bot@example.test"
    });
  });

  it("rejects duplicate TicketPAY identifiers and insecure Odoo URLs", () => {
    expect(() =>
      parseSourceSyncConfig({
        OPENBEATZ_ODOO_URL: "https://odoo.example.test",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-secret",
        TICKETPAY_API_KEY: "ticketpay-secret",
        TICKETPAY_EVENT_IDS_JSON: '["festival-2026", "festival-2026"]'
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

import { describe, expect, it, vi } from "vitest";
import { parseOdooDemoSmokeConfig, runOdooDemoSmoke } from "./odoo-demo-smoke.mjs";

describe("Odoo JSON-2 demo smoke check", () => {
  it("accepts a single-database Odoo Online host without forcing database routing", () => {
    const config = parseOdooDemoSmokeConfig({
      ODOO_URL: "https://openbeatz.odoo.com",
      ODOO_API_KEY_RPC: "secret-key"
    });

    expect(config.url.href).toBe("https://openbeatz.odoo.com/json/2/res.partner/search_read");
    expect(config.database).toBeUndefined();
  });

  it("adds database routing only when explicitly configured", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json([]));
    const config = parseOdooDemoSmokeConfig({
      ODOO_URL: "https://openbeatz.odoo.com",
      ODOO_DATABASE: "openbeatz",
      ODOO_API_KEY_RPC: "secret-key"
    });

    await runOdooDemoSmoke(config, fetchImpl);

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url.href).toBe("https://openbeatz.odoo.com/json/2/res.partner/search_read");
    expect(options.headers["x-odoo-database"]).toBe("openbeatz");
    expect(JSON.parse(options.body)).toEqual({ domain: [], fields: ["id"], limit: 1 });
  });

  it("does not include secrets or remote response bodies in errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("private-response-body", { status: 403 }));
    const config = parseOdooDemoSmokeConfig({
      ODOO_URL: "https://openbeatz.odoo.com",
      ODOO_API_KEY_RPC: "secret-key"
    });

    await expect(runOdooDemoSmoke(config, fetchImpl)).rejects.toThrow(
      "Odoo JSON-2 request failed with HTTP 403"
    );
  });
});

import { describe, expect, it } from "vitest";
import { createOdooJson2Transport } from "./json2-transport.js";
import type { OdooJson2TransportError } from "./json2-transport.js";

describe("OdooJson2Transport", () => {
  it("uses the JSON-2 URL, bearer API key, optional database header, and named body", async () => {
    const requests: { url: string; init: { headers: Record<string, string>; body: string } }[] = [];
    const transport = createOdooJson2Transport({
      url: "https://odoo.example.test/",
      apiKey: "api-key",
      database: "staging",
      fetch: (url, init) => {
        requests.push({ url, init: { headers: { ...init.headers }, body: init.body } });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([{ id: 7, name: "Ada" }]) });
      }
    });
    await expect(transport.execute({
      model: "res.partner",
      method: "search_read",
      kwargs: { domain: [], fields: ["name"], limit: 1 }
    })).resolves.toEqual([{ id: 7, name: "Ada" }]);
    expect(requests).toEqual([{
      url: "https://odoo.example.test/json/2/res.partner/search_read",
      init: {
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: "Bearer api-key",
          "x-odoo-database": "staging"
        },
        body: JSON.stringify({ domain: [], fields: ["name"], limit: 1 })
      }
    }]);
  });

  it("rejects positional arguments before sending a request and classifies authorization errors", async () => {
    const transport = createOdooJson2Transport({
      url: "https://odoo.example.test",
      apiKey: "api-key",
      fetch: () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({}) })
    });
    await expect(transport.execute({ model: "res.partner", method: "read", args: [[1]] })).rejects.toMatchObject({
      kind: "protocol",
      status: 0
    } satisfies Partial<OdooJson2TransportError>);
    await expect(transport.execute({ model: "res.partner", method: "search_read", kwargs: {} })).rejects.toMatchObject({
      kind: "authorization",
      status: 403
    } satisfies Partial<OdooJson2TransportError>);
  });
});

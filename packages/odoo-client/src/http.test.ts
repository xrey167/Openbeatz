import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  OdooHttpError,
  createOdooControllerClient,
  createOdooHttpClient,
  isOdooHttpRequest,
  isOdooHttpRouteDescriptor,
  parseOdooHttpRequest,
  parseOdooHttpRouteDescriptor,
  type OdooHttpFetch
} from "./http.js";

const response = (status: number, body: string, contentType = "application/json") => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null) },
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    }
  })
});

describe("Odoo HTTP contracts", () => {
  it("validates only origin-relative known routes and managed headers", () => {
    const route = { path: "/openbeatz/marketing/ingest", kind: "jsonrpc", method: "POST" } as const;
    expect(isOdooHttpRouteDescriptor(route)).toBe(true);
    expect(parseOdooHttpRouteDescriptor(route)).toEqual(route);
    expect(isOdooHttpRouteDescriptor({ ...route, path: "https://attacker.test" })).toBe(false);
    expect(isOdooHttpRouteDescriptor({ ...route, path: "//attacker.test" })).toBe(false);
    expect(isOdooHttpRequest({ route: "/x", method: "POST", headers: { cookie: "stolen" } })).toBe(false);
    expect(() => parseOdooHttpRequest({ route: "/x?unsafe", method: "POST" })).toThrow("validation");
  });
});

describe("OdooHttpClient", () => {
  it("uses a fixed origin, encodes query values, disables redirects, and parses validated JSON", async () => {
    const fetch = vi.fn<OdooHttpFetch>().mockResolvedValue(response(200, JSON.stringify({ ok: true })));
    const client = createOdooHttpClient({ baseUrl: "https://odoo.example.test/base", fetch });
    await expect(
      client.request({ route: "/openbeatz/marketing/ingest", method: "POST", kind: "jsonrpc", query: { page: 2, tag: ["a", "b"] }, body: { event: "x" } })
    ).resolves.toMatchObject({ status: 200, body: { ok: true } });
    expect(fetch).toHaveBeenCalledWith(
      "https://odoo.example.test/openbeatz/marketing/ingest?page=2&tag=a&tag=b",
      expect.objectContaining({ redirect: "error", method: "POST", body: JSON.stringify({ event: "x" }) })
    );
  });

  it("rejects oversized and malformed responses without returning them", async () => {
    const oversized = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      maxResponseBytes: 5,
      fetch: () => Promise.resolve(response(200, "123456"))
    });
    await expect(oversized.request({ route: "/x", method: "GET" })).rejects.toMatchObject({ kind: "protocol" });
    const malformed = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, "not-json"))
    });
    await expect(malformed.request({ route: "/x", method: "GET" })).rejects.toBeInstanceOf(OdooHttpError);
  });
});

describe("OdooControllerClient", () => {
  it("wraps controller parameters in JSON-RPC and validates the result", async () => {
    const client = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { claimed: true } })))
    });
    await expect(
      client.callJsonRpc({ route: "/openbeatz/marketing/replays/claim", params: { replayId: 4 } }, z.object({ claimed: z.boolean() }))
    ).resolves.toEqual({ claimed: true });
  });

  it("maps remote controller errors and schema failures to typed transport errors", async () => {
    const remote = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "denied" } })))
    });
    await expect(remote.callJsonRpc({ route: "/x", params: {} }, z.unknown())).rejects.toMatchObject({ kind: "remote" });
    const invalid = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { claimed: "yes"} })))
    });
    await expect(invalid.callJsonRpc({ route: "/x", params: {} }, z.object({ claimed: z.boolean() }))).rejects.toMatchObject({ kind: "protocol" });
  });
});

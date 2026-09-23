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
import {
  OdooSessionCookieJar,
  isOdooSessionCookieJar,
  parseOdooSessionCookie
} from "./http-session.js";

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
    expect(isOdooHttpRequest({ route: "/x", method: "POST", headers: { cookie: "stolen" } })).toBe(
      false
    );
    expect(() => parseOdooHttpRequest({ route: "/x?unsafe", method: "POST" })).toThrow(
      "validation"
    );
  });
});

describe("OdooHttpClient", () => {
  it("uses a fixed origin, encodes query values, disables redirects, and parses validated JSON", async () => {
    const fetch = vi
      .fn<OdooHttpFetch>()
      .mockResolvedValue(response(200, JSON.stringify({ ok: true })));
    const client = createOdooHttpClient({ baseUrl: "https://odoo.example.test/base", fetch });
    await expect(
      client.request({
        route: "/openbeatz/marketing/ingest",
        method: "POST",
        kind: "jsonrpc",
        query: { page: 2, tag: ["a", "b"] },
        body: { event: "x" }
      })
    ).resolves.toMatchObject({ status: 200, body: { ok: true } });
    expect(fetch).toHaveBeenCalledWith(
      "https://odoo.example.test/openbeatz/marketing/ingest?page=2&tag=a&tag=b",
      expect.objectContaining({
        redirect: "error",
        method: "POST",
        body: JSON.stringify({ event: "x" })
      })
    );
  });

  it("rejects oversized and malformed responses without returning them", async () => {
    const oversized = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      maxResponseBytes: 5,
      fetch: () => Promise.resolve(response(200, "123456"))
    });
    await expect(oversized.request({ route: "/x", method: "GET" })).rejects.toMatchObject({
      kind: "protocol"
    });
    const malformed = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, "not-json"))
    });
    await expect(malformed.request({ route: "/x", method: "GET" })).rejects.toBeInstanceOf(
      OdooHttpError
    );
  });

  it("keeps opt-in session cookies in-memory, origin-scoped, and outside caller headers", async () => {
    const session = new OdooSessionCookieJar({ origin: "https://odoo.example.test" });
    const fetch = vi.fn<OdooHttpFetch>().mockImplementation(() =>
      Promise.resolve({
        ...response(200, JSON.stringify({ ok: true })),
        headers: {
          get: (name: string) =>
            name.toLowerCase() === "content-type" ? "application/json" : null,
          getSetCookie: () => ["session_id=opaque; Path=/; Secure; HttpOnly; SameSite=Lax"]
        }
      })
    );
    const client = createOdooHttpClient({ baseUrl: "https://odoo.example.test", fetch, session });
    await client.request({ route: "/web/session/authenticate", method: "POST", body: {} });
    await client.request({ route: "/web/session/get_session_info", method: "GET" });
    expect(fetch.mock.calls[1]?.[1].headers.cookie).toBe("session_id=opaque");
    expect(isOdooSessionCookieJar(session)).toBe(true);
    expect(session.headerFor("https://elsewhere.example.test/")).toBeUndefined();
    await expect(
      client.request({ route: "/x", method: "GET", headers: { cookie: "forbidden" } })
    ).rejects.toThrow("validation");
  });

  it("adds CSRF tokens only from the configured provider and never accepts caller-supplied values", async () => {
    const fetch = vi
      .fn<OdooHttpFetch>()
      .mockImplementation(() => Promise.resolve(response(200, JSON.stringify({ ok: true }))));
    const client = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch,
      csrfTokenProvider: { getToken: () => "session-derived-token" }
    });
    await client.request({
      route: "/web/form/submit",
      method: "POST",
      csrf: true,
      body: { name: "Ada" }
    });
    expect(fetch.mock.calls[0]?.[1].body).toBe(
      JSON.stringify({ name: "Ada", csrf_token: "session-derived-token" })
    );
    await expect(
      client.request({
        route: "/web/form/submit",
        method: "POST",
        csrf: true,
        body: { csrf_token: "caller-token" }
      })
    ).rejects.toMatchObject({ kind: "protocol" });
    await expect(
      createOdooHttpClient({ baseUrl: "https://odoo.example.test", fetch }).request({
        route: "/web/form/submit",
        method: "POST",
        csrf: true,
        body: {}
      })
    ).rejects.toMatchObject({ kind: "protocol" });
  });
});

describe("OdooSessionCookieJar", () => {
  it("validates cookie contracts and refuses domain cookies", () => {
    const cookie = parseOdooSessionCookie({ name: "session_id", value: "opaque" });
    expect(cookie.path).toBe("/");
    expect(() => parseOdooSessionCookie({ name: "bad;name", value: "opaque" })).toThrow(
      "validation"
    );
    const jar = new OdooSessionCookieJar({ origin: "https://odoo.example.test" });
    expect(() => jar.setFromHeader("session_id=opaque; Domain=example.test")).toThrow("Domain");
    jar.setFromHeader("session_id=active; Path=/; Secure");
    jar.setFromHeader("session_id=active; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; Secure");
    expect(jar.headerFor("https://odoo.example.test/")).toBeUndefined();
    jar.setFromHeader(
      "session_id=renewed; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=60; Path=/; Secure"
    );
    expect(jar.headerFor("https://odoo.example.test/")).toBe("session_id=renewed");
    jar.setFromHeader("session_id=expired; Max-Age=0; Path=/");
    expect(jar.headerFor("https://odoo.example.test/")).toBeUndefined();
  });
});

describe("OdooControllerClient", () => {
  it("wraps controller parameters in JSON-RPC and validates the result", async () => {
    const client = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () =>
        Promise.resolve(
          response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { claimed: true } }))
        )
    });
    await expect(
      client.callJsonRpc(
        { route: "/openbeatz/marketing/replays/claim", params: { replayId: 4 } },
        z.object({ claimed: z.boolean() })
      )
    ).resolves.toEqual({ claimed: true });
  });

  it("maps remote controller errors and schema failures to typed transport errors", async () => {
    const remote = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () =>
        Promise.resolve(
          response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "denied" } }))
        )
    });
    await expect(
      remote.callJsonRpc({ route: "/x", params: {} }, z.unknown())
    ).rejects.toMatchObject({ kind: "remote" });
    const invalid = createOdooControllerClient({
      baseUrl: "https://odoo.example.test",
      fetch: () =>
        Promise.resolve(
          response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { claimed: "yes" } }))
        )
    });
    await expect(
      invalid.callJsonRpc({ route: "/x", params: {} }, z.object({ claimed: z.boolean() }))
    ).rejects.toMatchObject({ kind: "protocol" });
  });
});

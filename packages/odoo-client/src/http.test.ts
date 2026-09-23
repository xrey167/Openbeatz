import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  OdooHttpError,
  OdooWebSessionClient,
  createOdooControllerClient,
  createOdooHttpClient,
  isOdooCsrfToken,
  isOdooHttpRequestBody,
  isOdooHttpStreamRequest,
  isOdooHttpRequest,
  isOdooWebSessionAuthenticateInput,
  isOdooWebSessionInfo,
  parseOdooCsrfToken,
  parseOdooHttpRequestBody,
  parseOdooHttpStreamRequest,
  isOdooHttpRouteDescriptor,
  parseOdooHttpRequest,
  parseOdooHttpRouteDescriptor,
  parseOdooWebSessionAuthenticateInput,
  type OdooHttpFetch
} from "./http.js";
import {
  OdooSessionCookieJar,
  isOdooSessionCookieJar,
  isOdooSessionCookieJarOptions,
  parseOdooSessionCookieJarOptions,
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
    expect(isOdooCsrfToken("session-derived-token")).toBe(true);
    expect(isOdooCsrfToken("\nunsafe")).toBe(false);
    expect(() => parseOdooCsrfToken(" ")).toThrow("validation");
  });

  it("rejects malformed CSRF provider results as protocol failures", async () => {
    const client = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, JSON.stringify({ ok: true }))),
      csrfTokenProvider: { getToken: () => null as unknown as string }
    });
    await expect(
      client.request({ route: "/web/form/submit", method: "POST", csrf: true, body: {} })
    ).rejects.toMatchObject({ kind: "protocol", status: 0 });
  });

  it("encodes CSRF-protected URL-encoded and multipart Odoo HTTP requests", async () => {
    const fetch = vi
      .fn<OdooHttpFetch>()
      .mockImplementation(() => Promise.resolve(response(200, JSON.stringify({ ok: true }))));
    const client = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch,
      csrfTokenProvider: { getToken: () => "session-derived-token" }
    });
    await client.request({
      route: "/openbeatz/forms/42/submit",
      method: "POST",
      kind: "http",
      csrf: true,
      body: { kind: "urlencoded", fields: { name: "Ada", consent: true } }
    });
    expect(fetch.mock.calls[0]?.[1].body).toBe("name=Ada&consent=true&csrf_token=session-derived-token");
    expect(fetch.mock.calls[0]?.[1].headers["content-type"]).toBe(
      "application/x-www-form-urlencoded"
    );

    await client.request({
      route: "/openbeatz/forms/42/submit",
      method: "POST",
      kind: "http",
      csrf: true,
      body: {
        kind: "multipart",
        fields: { name: "Ada" },
        files: [
          {
            field: "attachment",
            filename: "proof.txt",
            contentType: "text/plain",
            data: new TextEncoder().encode("evidence")
          }
        ]
      }
    });
    const multipart = fetch.mock.calls[1]?.[1];
    expect(multipart?.headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
    expect(multipart?.body).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(multipart?.body as Uint8Array)).toContain(
      'name="csrf_token"'
    );
    expect(new TextDecoder().decode(multipart?.body as Uint8Array)).toContain("evidence");

    await client.request({
      route: "/web/binary/upload",
      method: "POST",
      kind: "http",
      body: {
        kind: "binary",
        contentType: "application/octet-stream",
        data: new Uint8Array([7, 8])
      }
    });
    expect(fetch.mock.calls[2]?.[1].headers["content-type"]).toBe("application/octet-stream");
    expect(fetch.mock.calls[2]?.[1].body).toEqual(new Uint8Array([7, 8]));

    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([9, 10]));
        controller.close();
      }
    });
    await client.request({
      route: "/web/binary/upload",
      method: "POST",
      kind: "http",
      body: { kind: "stream", contentType: "application/octet-stream", stream: source }
    });
    expect(fetch.mock.calls[3]?.[1].body).toEqual(new Uint8Array([9, 10]));
  });

  it("validates explicit HTTP request bodies and rejects oversized binary or stream uploads", async () => {
    const multipart = {
      kind: "multipart",
      fields: { title: "Receipt" },
      files: [
        {
          field: "attachment",
          filename: "receipt.pdf",
          contentType: "application/pdf",
          data: new Uint8Array([1, 2])
        }
      ]
    } as const;
    expect(isOdooHttpRequestBody(multipart)).toBe(true);
    expect(parseOdooHttpRequestBody(multipart)).toMatchObject({ kind: "multipart" });
    expect(isOdooHttpRequestBody({ kind: "binary", contentType: "not a type", data: new Uint8Array() })).toBe(
      false
    );
    expect(isOdooHttpRequestBody({ kind: "urlencoded", fields: { title: [] } })).toBe(false);

    const fetch = vi.fn<OdooHttpFetch>();
    const client = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      maxRequestBytes: 3,
      fetch
    });
    await expect(
      client.request({
        route: "/web/binary/upload",
        method: "POST",
        kind: "http",
        body: { kind: "binary", contentType: "application/octet-stream", data: new Uint8Array(4) }
      })
    ).rejects.toMatchObject({ kind: "protocol" });
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4));
        controller.close();
      }
    });
    await expect(
      client.request({
        route: "/web/binary/upload",
        method: "POST",
        kind: "http",
        body: { kind: "stream", contentType: "application/octet-stream", stream: source }
      })
    ).rejects.toMatchObject({ kind: "protocol" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns allow-listed binary responses as bounded streams with completion metadata", async () => {
    const fetch = vi.fn<OdooHttpFetch>().mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) => {
          const values: Record<string, string> = {
            "content-type": "application/pdf; charset=binary",
            "content-length": "3",
            "content-disposition": 'attachment; filename="invoice.pdf"'
          };
          return values[name.toLowerCase()] ?? null;
        }
      },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
          controller.close();
        }
      })
    });
    const client = createOdooHttpClient({ baseUrl: "https://odoo.example.test", fetch });
    const streamRequest = {
      route: "/web/content/42",
      method: "GET" as const,
      acceptedContentTypes: ["application/pdf"]
    };
    expect(isOdooHttpStreamRequest(streamRequest)).toBe(true);
    expect(parseOdooHttpStreamRequest(streamRequest)).toMatchObject(streamRequest);
    const download = await client.stream(streamRequest);
    expect(download.metadata).toEqual({
      status: 200,
      contentType: "application/pdf",
      contentLength: 3,
      filename: "invoice.pdf",
      maxBytes: 1_048_576
    });
    expect(new Uint8Array(await new Response(download.body).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3])
    );
    await expect(download.completion).resolves.toEqual({
      bytesRead: 3,
      complete: true,
      truncated: false
    });
    expect(fetch.mock.calls[0]?.[1].headers.accept).toBe("application/pdf");
  });

  it("rejects disallowed or oversized binary response streams without exposing payload bytes", async () => {
    const wrongType = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch: () => Promise.resolve(response(200, "html", "text/html"))
    });
    await expect(
      wrongType.stream({
        route: "/web/content/42",
        method: "GET",
        acceptedContentTypes: ["application/pdf"]
      })
    ).rejects.toMatchObject({ kind: "protocol" });

    const client = createOdooHttpClient({
      baseUrl: "https://odoo.example.test",
      fetch: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: (name: string) => (name === "content-type" ? "application/pdf" : null) },
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array([1, 2, 3, 4]));
              controller.close();
            }
          })
        })
    });
    const download = await client.stream({
      route: "/web/content/42",
      method: "GET",
      acceptedContentTypes: ["application/pdf"],
      maxBytes: 3
    });
    await expect(download.body.getReader().read()).rejects.toMatchObject({ kind: "protocol" });
    await expect(download.completion).resolves.toEqual({
      bytesRead: 0,
      complete: false,
      truncated: true,
      reason: "max_bytes"
    });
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

  it("derives captured cookie paths from their response URL and emits specific paths first", () => {
    const jar = new OdooSessionCookieJar({ origin: "https://odoo.example.test" });
    jar.setFromHeader(
      "session_id=scoped; Secure",
      "https://odoo.example.test/web/session/authenticate"
    );
    expect(jar.headerFor("https://odoo.example.test/web/session/info")).toBe("session_id=scoped");
    expect(jar.headerFor("https://odoo.example.test/web/content/42")).toBeUndefined();
    expect(() =>
      jar.setFromHeader("session_id=attacker; Secure", "https://elsewhere.example.test/web/session")
    ).toThrow("origin");

    jar.set({ name: "session_id", value: "root", path: "/", secure: true, httpOnly: true });
    jar.set({ name: "session_id", value: "web", path: "/web", secure: true, httpOnly: true });
    expect(jar.headerFor("https://odoo.example.test/web/session/info")).toBe(
      "session_id=scoped; session_id=web; session_id=root"
    );
  });

  it("bounds both captured cookie count and possible cookie-header size", () => {
    const countBounded = new OdooSessionCookieJar({
      origin: "https://odoo.example.test",
      maxCookies: 1
    });
    countBounded.setFromHeader("first=one; Path=/; Secure");
    expect(() => countBounded.setFromHeader("second=two; Path=/; Secure")).toThrow("cookie limit");
    countBounded.setFromHeader("first=replaced; Path=/; Secure");
    expect(countBounded.headerFor("https://odoo.example.test/")).toBe("first=replaced");

    const byteBounded = new OdooSessionCookieJar({
      origin: "https://odoo.example.test",
      maxCookieHeaderBytes: 12
    });
    byteBounded.setFromHeader("first=one; Path=/; Secure");
    expect(() => byteBounded.setFromHeader("second=two; Path=/; Secure")).toThrow("header exceeds");

    const conflictingOptions = {
      origin: "https://odoo.example.test",
      maxCookies: 1,
      cookies: [
        { name: "first", value: "one" },
        { name: "second", value: "two" }
      ]
    };
    expect(isOdooSessionCookieJarOptions(conflictingOptions)).toBe(false);
    expect(() => parseOdooSessionCookieJarOptions(conflictingOptions)).toThrow("validation");
  });
});

describe("OdooWebSessionClient", () => {
  it("authenticates, reads session information, and destroys a web session through JSON-RPC", async () => {
    const fetch = vi
      .fn<OdooHttpFetch>()
      .mockResolvedValueOnce(
        response(200, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { uid: 7 } }))
      )
      .mockResolvedValueOnce(
        response(200, JSON.stringify({ jsonrpc: "2.0", id: 2, result: { uid: 7, db: "staging" } }))
      )
      .mockResolvedValueOnce(
        response(200, JSON.stringify({ jsonrpc: "2.0", id: 3, result: null }))
      );
    const session = new OdooWebSessionClient(
      createOdooHttpClient({ baseUrl: "https://odoo.example.test", fetch })
    );
    await expect(
      session.authenticate({ database: "staging", login: "ada", password: "secret" })
    ).resolves.toEqual({ uid: 7 });
    await expect(session.getSessionInfo()).resolves.toEqual({ uid: 7, db: "staging" });
    await expect(session.destroy()).resolves.toBeUndefined();
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual([
      JSON.stringify({
        jsonrpc: "2.0",
        method: "call",
        params: { db: "staging", login: "ada", password: "secret" },
        id: 1
      }),
      JSON.stringify({ jsonrpc: "2.0", method: "call", params: {}, id: 2 }),
      JSON.stringify({ jsonrpc: "2.0", method: "call", params: {}, id: 3 })
    ]);
    expect(isOdooWebSessionInfo({ uid: null })).toBe(true);
    expect(isOdooWebSessionInfo({ uid: "seven" })).toBe(false);
    expect(
      isOdooWebSessionAuthenticateInput({ database: "staging", login: "ada", password: "secret" })
    ).toBe(true);
    expect(() =>
      parseOdooWebSessionAuthenticateInput({ database: "staging", login: "ada", password: "" })
    ).toThrow("validation");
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

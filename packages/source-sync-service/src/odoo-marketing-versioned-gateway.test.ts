import type { OdooFetch, OdooFetchResponse, OdooTransport } from "@openbeatz/odoo-client";
import { OdooApiError, OdooJson2TransportError } from "@openbeatz/odoo-client";
import { describe, expect, it, vi } from "vitest";
import {
  OdooMarketingAddonCompatibilityError,
  OdooMarketingVersionedGateway
} from "./odoo-marketing-versioned-gateway.js";

const transport = (
  kind: OdooTransport["kind"],
  execute = vi.fn<() => Promise<unknown>>().mockResolvedValue(true)
) => ({
  kind,
  discoverCapabilities: vi.fn(() =>
    Promise.resolve({
      transport: kind,
      supportsNamedArguments: kind === "json2",
      supportsSessionAuthentication: kind === "jsonrpc",
      supportsApiKeyAuthentication: kind === "json2"
    })
  ),
  execute,
  executeMock: execute
});
const asTransport = (value: ReturnType<typeof transport>): OdooTransport =>
  value as unknown as OdooTransport;

describe("OdooMarketingVersionedGateway", () => {
  it("reads the versioned marketing addon capability contract", async () => {
    const rpc = transport("jsonrpc");
    const json2 = transport(
      "json2",
      vi.fn(() => Promise.resolve({ contractVersion: 1 }))
    );
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(19),
      createJsonRpc: () => asTransport(rpc),
      createJson2: () => asTransport(json2)
    });

    await expect(gateway.getMarketingAddonCapabilities()).resolves.toEqual({ contractVersion: 1 });
    expect(json2.executeMock).toHaveBeenCalledWith({
      model: "openbeatz.marketing.sync.checkpoint",
      method: "get_source_sync_capabilities",
      kwargs: {}
    });
    expect(rpc.executeMock).not.toHaveBeenCalled();
  });

  it("rejects source-sync capability checks outside the currently declared Odoo 19 addon series", async () => {
    const rpc = transport("jsonrpc");
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(18),
      createJsonRpc: () => asTransport(rpc)
    });

    const result = gateway.getMarketingAddonCapabilities();
    await expect(result).rejects.toBeInstanceOf(OdooMarketingAddonCompatibilityError);
    await expect(result).rejects.toThrow(
      "source sync currently requires the Odoo 19 OpenBeatz marketing addon series"
    );
    expect(rpc.executeMock).not.toHaveBeenCalled();
  });

  it("rejects an addon capability contract newer than this service supports", async () => {
    const json2 = transport(
      "json2",
      vi.fn(() => Promise.resolve({ contractVersion: 2 }))
    );
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(19),
      createJson2: () => asTransport(json2)
    });

    await expect(gateway.getMarketingAddonCapabilities()).rejects.toThrow(
      "OpenBeatz marketing addon contract version 2 is not supported; expected version 1"
    );
  });

  it("classifies a missing addon capability method with a safe operator diagnosis", async () => {
    const json2 = transport(
      "json2",
      vi.fn(() =>
        Promise.reject(
          new OdooApiError(
            "OpenBeatzMarketingSyncCheckpoint has no attribute get_source_sync_capabilities",
            "remote",
            200,
            false,
            { name: "builtins.AttributeError" }
          )
        )
      )
    );
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(19),
      createJson2: () => asTransport(json2)
    });

    const result = gateway.getMarketingAddonCapabilities();
    await expect(result).rejects.toBeInstanceOf(OdooMarketingAddonCompatibilityError);
    await expect(result).rejects.toThrow("Install/update openbeatz_marketing_core");
  });

  it("keeps JSON-2 404 diagnosis ambiguous between addon and endpoint configuration", async () => {
    const json2 = transport(
      "json2",
      vi.fn(() =>
        Promise.reject(
          new OdooJson2TransportError("Odoo JSON-2 request failed with HTTP 404", 404, "transport")
        )
      )
    );
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(19),
      createJson2: () => asTransport(json2)
    });

    await expect(gateway.getMarketingAddonCapabilities()).rejects.toThrow(
      "Verify the Odoo base URL and JSON-2 route"
    );
  });

  it("routes Odoo 15 through 18 to JSON-RPC while preserving the marketing operation", async () => {
    const rpc = transport("jsonrpc");
    const json2 = transport("json2");
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(18),
      createJsonRpc: () => asTransport(rpc),
      createJson2: () => asTransport(json2)
    });

    await gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }]);

    expect(rpc.executeMock).toHaveBeenCalledWith({
      model: "openbeatz.marketing.ingestion",
      method: "ingest",
      args: [{ source: "get" }],
      kwargs: {}
    });
    expect(json2.executeMock).not.toHaveBeenCalled();
  });

  it("routes Odoo 19 to JSON-2 named arguments", async () => {
    const rpc = transport("jsonrpc");
    const json2 = transport("json2");
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(19),
      createJsonRpc: () => asTransport(rpc),
      createJson2: () => asTransport(json2)
    });

    await gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }]);

    expect(json2.executeMock).toHaveBeenCalledWith({
      model: "openbeatz.marketing.ingestion",
      method: "ingest",
      kwargs: { event: { source: "get" } }
    });
    expect(rpc.executeMock).not.toHaveBeenCalled();
  });

  it("probes the actual Odoo version, then sends the first Odoo 19 operation over JSON-2", async () => {
    const requests: { readonly url: string; readonly headers: Readonly<Record<string, string>> }[] =
      [];
    const fetch: OdooFetch = (url, init): Promise<OdooFetchResponse> => {
      requests.push({ url, headers: init.headers });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve(
            url.endsWith("/jsonrpc")
              ? { jsonrpc: "2.0", id: 1, result: { server_version: "19.0+e" } }
              : { outcome: "accepted" }
          )
      });
    };
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      database: "openbeatz-prod",
      apiKey: "odoo-key",
      fetch
    });

    await expect(
      gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }])
    ).resolves.toEqual({ outcome: "accepted" });

    expect(requests.map(({ url }) => url)).toEqual([
      "https://odoo.example.test/jsonrpc",
      "https://odoo.example.test/json/2/openbeatz.marketing.ingestion/ingest"
    ]);
    expect(requests[1]?.headers.authorization).toBe("Bearer odoo-key");
  });

  it("rejects unsupported versions before either transport can execute", async () => {
    const rpc = transport("jsonrpc");
    const json2 = transport("json2");
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(20),
      createJsonRpc: () => asTransport(rpc),
      createJson2: () => asTransport(json2)
    });

    await expect(
      gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }])
    ).rejects.toThrow("Odoo 20 is outside the supported source-sync range 15-19");
    expect(rpc.executeMock).not.toHaveBeenCalled();
    expect(json2.executeMock).not.toHaveBeenCalled();
  });

  it("requires database and login before routing a legacy Odoo release", async () => {
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion: () => Promise.resolve(16)
    });

    await expect(
      gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }])
    ).rejects.toThrow("Odoo 15-18 require OPENBEATZ_ODOO_DATABASE and OPENBEATZ_ODOO_LOGIN");
  });

  it("retries version discovery after a transient failure so a long-running daemon can recover", async () => {
    const json2 = transport("json2");
    const resolveMajorVersion = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error("temporary Odoo network failure"))
      .mockResolvedValueOnce(19);
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion,
      createJsonRpc: () => asTransport(transport("jsonrpc")),
      createJson2: () => asTransport(json2)
    });

    await expect(
      gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }])
    ).rejects.toThrow("temporary Odoo network failure");
    await gateway.executeKw("openbeatz.marketing.ingestion", "ingest", [{ source: "get" }]);

    expect(resolveMajorVersion).toHaveBeenCalledTimes(2);
    expect(json2.executeMock).toHaveBeenCalledTimes(1);
  });

  it("rejects non-allowlisted Odoo model operations before version discovery", async () => {
    const resolveMajorVersion = vi.fn(() => Promise.resolve(19));
    const gateway = new OdooMarketingVersionedGateway({
      url: "https://odoo.example.test",
      apiKey: "odoo-key",
      resolveMajorVersion,
      createJsonRpc: () => asTransport(transport("jsonrpc")),
      createJson2: () => asTransport(transport("json2"))
    });

    await expect(gateway.executeKw("res.partner", "search_read")).rejects.toThrow(
      "Odoo marketing operation is not allowed"
    );
    expect(resolveMajorVersion).not.toHaveBeenCalled();
  });
});

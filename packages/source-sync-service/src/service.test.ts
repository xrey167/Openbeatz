import { describe, expect, it, vi } from "vitest";
import { SourceSyncService } from "./service.js";

const config = {
  odooUrl: "https://odoo.example.test",
  odooApiKey: "odoo-key",
  getBearerToken: "get-key",
  getProjectCatalogMode: "all",
  ticketpayApiKey: "ticketpay-key",
  ticketpayEventIds: ["festival-2026"],
  pageSize: 100,
  maxPagesPerRun: 10,
  leaseSeconds: 120,
  pollIntervalMs: 300_000
} as const;

describe("SourceSyncService preflight", () => {
  it("stops before reading TicketPAY data when the Odoo addon contract is incompatible", async () => {
    const service = new SourceSyncService({
      odooUrl: "https://odoo.example.test",
      odooApiKey: "odoo-key",
      ticketpayApiKey: "ticketpay-key",
      ticketpayEventIds: ["festival-2026"],
      pageSize: 100,
      maxPagesPerRun: 10,
      leaseSeconds: 120,
      pollIntervalMs: 300_000
    });
    const providerRead = vi.fn(() => Promise.resolve({ data: [] }));
    const internals = service as unknown as {
      readonly gateway: {
        getMarketingAddonCapabilities(): Promise<{ readonly contractVersion: 1 }>;
      };
    };
    const compatibilityError = new Error("Odoo marketing addon contract mismatch");
    vi.spyOn(internals.gateway, "getMarketingAddonCapabilities").mockRejectedValue(
      compatibilityError
    );
    Object.defineProperty(service, "ticketpayClient", {
      configurable: true,
      value: { events: { list: providerRead } }
    });

    await expect(service.runOnce()).rejects.toBe(compatibilityError);
    expect(providerRead).not.toHaveBeenCalled();
  });

  it("reads all GET catalog pages and forwards only non-expired projects", async () => {
    const service = new SourceSyncService(config);
    const requests: Array<{ readonly limit?: number; readonly cursor?: string }> = [];
    const asOf = new Date();
    const iso = (offsetDays: number): string =>
      new Date(asOf.getTime() + offsetDays * 24 * 60 * 60 * 1_000).toISOString();
    const activeProject = {
      id: "123e4567-e89b-12d3-a456-426614174000",
      name: "Open Beatz Current",
      updateDate: iso(-2),
      beginDate: iso(-2),
      endDate: iso(2)
    };
    const expiredProject = {
      ...activeProject,
      id: "123e4567-e89b-12d3-a456-426614174001",
      name: "Open Beatz Past",
      endDate: iso(-1)
    };
    const futureProject = {
      ...activeProject,
      id: "123e4567-e89b-12d3-a456-426614174002",
      name: "Open Beatz Upcoming",
      beginDate: iso(5),
      endDate: iso(7)
    };
    const getProjectRead = vi.fn(
      (request: { readonly limit?: number; readonly cursor?: string }) => {
        requests.push(request);
        return Promise.resolve(
          request.cursor === undefined
            ? { items: [activeProject, expiredProject], nextCursor: "next-page" }
            : { items: [futureProject] }
        );
      }
    );
    const ingested: Array<{ readonly externalId: string; readonly data: unknown }> = [];
    const internals = service as unknown as {
      readonly gateway: {
        getMarketingAddonCapabilities(): Promise<{ readonly contractVersion: 1 }>;
      };
      readonly checkpoint: {
        load(): Promise<unknown>;
        begin(): Promise<unknown>;
        commitPage(): Promise<unknown>;
      };
      readonly lease: {
        acquire(): Promise<string | undefined>;
        renew(): Promise<boolean>;
        release(): Promise<boolean>;
      };
    };
    vi.spyOn(internals.gateway, "getMarketingAddonCapabilities").mockResolvedValue({
      contractVersion: 1
    });
    vi.spyOn(internals.checkpoint, "load").mockResolvedValue({
      cursor: undefined,
      counts: { processed: 0, created: 0, updated: 0, skipped: 0, failed: 0 }
    });
    vi.spyOn(internals.checkpoint, "begin").mockResolvedValue({});
    vi.spyOn(internals.checkpoint, "commitPage").mockResolvedValue({});
    vi.spyOn(internals.lease, "acquire").mockResolvedValue("lease-token-1234567890");
    vi.spyOn(internals.lease, "renew").mockResolvedValue(true);
    vi.spyOn(internals.lease, "release").mockResolvedValue(true);
    Object.defineProperty(service, "getClient", {
      configurable: true,
      value: { projects: { list: getProjectRead } }
    });
    Object.defineProperty(service, "ticketpayClient", { configurable: true, value: undefined });
    Object.defineProperty(service, "ingestion", {
      configurable: true,
      value: {
        ingest: (event: { readonly externalId: string; readonly data: unknown }) => {
          ingested.push(event);
          return Promise.resolve({ outcome: "accepted" });
        }
      }
    });

    const result = await service.runOnce();

    expect(requests).toEqual([{ limit: 100 }, { limit: 100, cursor: "next-page" }]);
    expect(ingested.map((event) => event.externalId)).toEqual([activeProject.id, futureProject.id]);
    expect(result.get).toMatchObject({ status: "complete", processed: 3, created: 2, skipped: 1 });
  });
});

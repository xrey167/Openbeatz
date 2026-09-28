import { describe, expect, it } from "vitest";

import { parseIdentityConfig } from "./config.js";
import {
  EVENTS,
  IDENTITY_SECRET,
  order,
  person,
  STORE_SECRET,
  ticket
} from "./fixtures.test-helpers.js";
import { collectIdentityInput, resolveIdentities, type IdentityClients } from "./run.js";

const environment = {
  OPENBEATZ_STORE_DATABASE_URL: "postgresql://unused/db",
  OPENBEATZ_STORE_TENANT_KEY: "openbeatz-test",
  OPENBEATZ_STORE_HMAC_SECRET: STORE_SECRET,
  OPENBEATZ_IDENTITY_HMAC_SECRET: IDENTITY_SECRET,
  TICKETPAY_API_KEY: "not-a-real-key",
  TICKETPAY_EVENT_IDS_JSON: "[2023, 2025]",
  TICKETPAY_EXPORT_FROM: "2022-01-01T00:00:00Z",
  OPENBEATZ_GET_BEARER_TOKEN: "not-a-real-token",
  OPENBEATZ_GET_PROJECT_IDS_JSON: '["0b2e0d0e-8f5c-4c62-9b7a-0000000000aa"]'
};

async function* stream<T>(values: readonly T[]): AsyncGenerator<T> {
  for (const value of values) yield await Promise.resolve(value);
}

describe("configuration and collection (no provider calls)", () => {
  it("requires two different secrets and complete GET settings", () => {
    const config = parseIdentityConfig(environment);
    expect(config.ticketpay.eventIds).toEqual([2023, 2025]);
    expect(config.get?.projectIds).toHaveLength(1);
    expect([...config.personalizedStatuses]).toEqual(["personalized", "repersonalized"]);
    expect(() =>
      parseIdentityConfig({ ...environment, OPENBEATZ_IDENTITY_HMAC_SECRET: STORE_SECRET })
    ).toThrow(/must differ/);
    expect(() =>
      parseIdentityConfig({ ...environment, OPENBEATZ_GET_PROJECT_IDS_JSON: undefined })
    ).toThrow(/OPENBEATZ_GET_BEARER_TOKEN und OPENBEATZ_GET_PROJECT_IDS_JSON/);
    expect(() => parseIdentityConfig({})).toThrow(/OPENBEATZ_IDENTITY_HMAC_SECRET/);
  });

  it("reads orders and tickets per event in windows and GET per project, then resolves", async () => {
    const config = parseIdentityConfig(environment);
    const windows: unknown[] = [];
    const anna = person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" });
    const clients = {
      ticketpay: {
        events: { iterate: () => stream(EVENTS) },
        orders: {
          iterateAll: (filter: { eventId: number }, options: unknown) => {
            windows.push(options);
            return stream([order(filter.eventId, filter.eventId, anna)]);
          }
        },
        tickets: {
          iterateAll: (filter: { eventId: number }) =>
            stream([ticket(filter.eventId * 10, filter.eventId, filter.eventId, anna)])
        }
      },
      get: {
        projects: {
          iterate: () =>
            stream([
              { id: "0b2e0d0e-8f5c-4c62-9b7a-0000000000aa", updateDate: "2025-01-01T00:00:00Z" }
            ]),
          tickets: { iterate: () => stream([]) },
          tagAssignments: { iterate: () => stream([]) }
        }
      }
    } as unknown as IdentityClients;
    const input = await collectIdentityInput(clients, config);
    expect(input.orders).toHaveLength(2);
    expect(input.tickets).toHaveLength(2);
    expect(input.ticketpayEvents).toHaveLength(2);
    expect(input.getProjects).toHaveLength(1);
    expect(windows).toEqual([
      expect.objectContaining({ from: "2022-01-01T00:00:00Z" }),
      expect.objectContaining({ from: "2022-01-01T00:00:00Z" })
    ]);
    const outcome = await resolveIdentities(input, config, null, { dryRun: true });
    expect(outcome.persisted).toBeNull();
    expect(outcome.metrics.clusters.total).toBe(1);
    expect(outcome.metrics.conflicts.total).toBe(0);
  });
});

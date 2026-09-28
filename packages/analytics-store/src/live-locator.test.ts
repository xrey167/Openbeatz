import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  createAnalyticsSourceLocatorCipher,
  isAnalyticsSourceLocatorKey,
  parseAnalyticsSourceLocatorKey
} from "./index.js";

const locatorKey = Buffer.alloc(32, 17).toString("base64");
const subjectHmac = "a".repeat(64);
const liveLocatorMigrationPath = fileURLToPath(
  new URL("../migrations/0005_live_ticketpay_locator_guard.sql", import.meta.url)
);
const bootstrapRolesPath = fileURLToPath(
  new URL("../../../infra/analytics/bootstrap-roles.sql", import.meta.url)
);
const composeInitPath = fileURLToPath(
  new URL("../../../infra/analytics/init-analytics-store.sh", import.meta.url)
);
const stagedLocatorMigrationPath = fileURLToPath(
  new URL("../migrations/0009_publish_staged_source_locators.sql", import.meta.url)
);

describe("TicketPAY live source locators", () => {
  it("encrypts a provider locator with AES-256-GCM and binds it to its tenant and target", () => {
    const cipher = createAnalyticsSourceLocatorCipher({
      activeKey: { key: locatorKey, keyVersion: 1 }
    });
    const locator = cipher.encrypt({
      tenantKey: "openbeatz",
      resource: "tickets",
      subjectHmac,
      plaintext: { providerId: "ticket-provider-42", eventSourceId: "event-provider-7" }
    });

    expect(JSON.stringify(locator)).not.toContain("ticket-provider-42");
    expect(JSON.stringify(locator)).not.toContain("event-provider-7");
    expect(cipher.decrypt({ tenantKey: "openbeatz", locator })).toEqual({
      providerId: "ticket-provider-42",
      eventSourceId: "event-provider-7"
    });
    expect(() => cipher.decrypt({ tenantKey: "another-tenant", locator })).toThrow();
    expect(() =>
      cipher.decrypt({
        tenantKey: "openbeatz",
        locator: { ...locator, subjectHmac: "b".repeat(64) }
      })
    ).toThrow();
  });

  it("rejects values that do not encode a 32-byte AES-256 key", () => {
    expect(isAnalyticsSourceLocatorKey({ key: "a".repeat(44), keyVersion: 1 })).toBe(false);
    expect(() => parseAnalyticsSourceLocatorKey({ key: "a".repeat(44), keyVersion: 1 })).toThrow();
  });

  it("keeps locator-table access behind the guard-owned fixed resolver functions", () => {
    const migration = readFileSync(liveLocatorMigrationPath, "utf8");

    expect(migration).toContain("OWNER TO analytics_locator_guard");
    expect(migration).toContain("REVOKE ALL ON security.secure_source_locator");
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION security.resolve_ticketpay_source_locator(TEXT, TEXT, UUID)"
    );
    expect(migration).toContain("TO analytics_live_proxy");
    expect(migration).toContain("TO analytics_writer");
    expect(migration).not.toContain(
      "GRANT SELECT ON security.secure_source_locator TO analytics_live_proxy"
    );
  });

  it("gives only the explicit migration owner the temporary authority required for guard ownership", () => {
    const migration = readFileSync(liveLocatorMigrationPath, "utf8");
    const bootstrap = readFileSync(bootstrapRolesPath, "utf8");
    const composeInit = readFileSync(composeInitPath, "utf8");
    const createGrant = migration.indexOf(
      "GRANT CREATE ON SCHEMA security TO analytics_locator_guard;"
    );
    const ownerTransfer = migration.indexOf("OWNER TO analytics_locator_guard;");
    const createRevoke = migration.indexOf(
      "REVOKE CREATE ON SCHEMA security FROM analytics_locator_guard;"
    );

    expect(bootstrap).toContain("\\if :{?analytics_migration_owner}");
    expect(bootstrap).toContain('GRANT analytics_locator_guard TO :"analytics_migration_owner"');
    expect(bootstrap).toContain("WITH ADMIN FALSE");
    expect(bootstrap).toContain("WITH INHERIT FALSE");
    expect(bootstrap).toContain("WITH SET TRUE");
    expect(bootstrap).toContain("locator_guard_members_are_safe");
    expect(composeInit).toContain('--set="analytics_migration_owner=$POSTGRES_USER"');
    expect(createGrant).toBeGreaterThanOrEqual(0);
    expect(ownerTransfer).toBeGreaterThan(createGrant);
    expect(createRevoke).toBeGreaterThan(ownerTransfer);
    expect(migration).not.toContain("GRANT CREATE ON SCHEMA security TO analytics_writer");
    expect(migration).not.toContain("GRANT CREATE ON SCHEMA security TO analytics_live_proxy");
  });

  it("journals encrypted locator envelopes with a page and promotes them only from publication code", () => {
    const migration = readFileSync(stagedLocatorMigrationPath, "utf8");

    expect(migration).toContain("ADD COLUMN source_locators JSONB NOT NULL DEFAULT '[]'::JSONB");
    expect(migration).toContain("tp_ingest_projection_source_locators_no_plaintext");
    expect(migration).toContain("providerId|eventSourceId|sourceId|event_id|provider_id");
    expect(migration).not.toContain("security.upsert_ticketpay_source_locator");
  });
});

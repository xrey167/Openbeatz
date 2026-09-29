import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createPseudonymizer } from "@openbeatz/source-store-loader";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runIdentityResolution, type RunResult } from "./engine.js";
import {
  dependencies,
  EVENTS,
  IDENTITY_SECRET,
  OPTIONS,
  order,
  person,
  STORE_SECRET,
  TENANT,
  ticket
} from "./fixtures.test-helpers.js";
import { createIdentityHasher, createRevisionHasher } from "./keys.js";
import type { IdentityInput } from "./observations.js";
import { loadStoredState, persistRun, type PersistSummary } from "./persist.js";
import { decideReview } from "./review.js";

/**
 * SQL cases against PostgreSQL 16 (§8, T21–T23 and the persistence round
 * trip). Set OPENBEATZ_IDENTITY_TEST_DATABASE_URL to an empty scratch
 * database; the test applies all OpenBeatz Store migrations and bootstrap-roles.sql.
 */
const databaseUrl = process.env.OPENBEATZ_IDENTITY_TEST_DATABASE_URL;
/** A fresh tenant per run, so the suite can run again on the same database. */
const RUN_TENANT = `${TENANT}-${randomUUID().slice(0, 8)}`;
const migrations = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../openbeatz-store/migrations"
);
/** All OpenBeatz Store migrations in journal order (0000 onwards). */
const migrationFiles = async (): Promise<string[]> => {
  const journal = JSON.parse(await readFile(resolve(migrations, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => `${entry.tag}.sql`);
};

describe.skipIf(databaseUrl === undefined)("OpenBeatz Store identity tables (PostgreSQL)", () => {
  let pool: pg.Pool;

  /** Runs `work` as the writer role inside one tenant transaction. */
  const asRole = async <T>(
    role: "openbeatz_store_writer" | "openbeatz_store_reader" | "openbeatz_privacy_officer",
    tenant: string | null,
    work: (client: pg.PoolClient) => Promise<T>
  ): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${role}`);
      if (tenant !== null)
        await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenant]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
  const writer = <T>(work: (client: pg.PoolClient) => Promise<T>) =>
    asRole("openbeatz_store_writer", RUN_TENANT, work);

  const persist = async (
    input: Partial<IdentityInput>
  ): Promise<{ result: RunResult; summary: PersistSummary }> =>
    writer(async (client) => {
      const stored = await loadStoredState(client, RUN_TENANT);
      const result = runIdentityResolution(
        { ticketpayEvents: EVENTS, orders: [], tickets: [], ...input },
        dependencies(),
        OPTIONS,
        stored.prior
      );
      const summary = await persistRun(
        client,
        {
          tenantKey: RUN_TENANT,
          pseudonyms: dependencies().pseudonyms,
          revisionHash: createRevisionHasher(RUN_TENANT, IDENTITY_SECRET)
        },
        result,
        stored
      );
      return { result, summary };
    });

  const expectRejected = async (
    work: (client: pg.PoolClient) => Promise<unknown>,
    pattern: RegExp
  ) => {
    await expect(writer(work)).rejects.toThrow(pattern);
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl, max: 3 });
    const installed = await pool.query<{ present: boolean }>(
      "SELECT to_regnamespace('openbeatz_identity') IS NOT NULL AS present"
    );
    if (installed.rows[0]?.present !== true)
      for (const file of await migrationFiles())
        await pool.query(await readFile(resolve(migrations, file), "utf8"));
    await pool.query(await readFile(resolve(migrations, "../bootstrap-roles.sql"), "utf8"));
  });

  afterAll(async () => {
    await pool?.end();
  });

  const population: Partial<IdentityInput> = {
    orders: [
      order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
      order(2, 2025, person("Anna", "Weber", "anna@x.de", { birthday: "1995-03-03" })),
      order(3, 2024, person("Tom", "Maier", "tom@x.de"), { sso_user_id: "sub-tom" }),
      order(4, 2025, person("Tom", "Maier", "tom.m@x.de"), { sso_user_id: "sub-tom" }),
      order(5, 2025, person("Family", "Hahn", "hahn@x.de")),
      order(6, 2023, person("Mia", "Hahn", "hahn@x.de")),
      order(7, 2024, person("Mia", "Hahn", "hahn@x.de"))
    ],
    tickets: [
      ticket(11, 1, 2023, person("Anna", "Schmidt", "anna@x.de"), { checked_in: true }),
      ticket(51, 5, 2025, person("Lisa", "Hahn", "hahn@x.de"))
    ],
    tagAssignments: [
      {
        projectId: "0b2e0d0e-8f5c-4c62-9b7a-0000000000aa",
        assignment: {
          id: "00000000-0000-4000-8000-0000000000c1",
          externalTicketId: "11",
          type: "TicketScan",
          status: "Ok",
          givenName: "Anna",
          familyName: "Schmidt"
        }
      }
    ]
  };

  it("persists a run with rule-, source- and SSO-verified links and is idempotent (T20)", async () => {
    const first = await persist(population);
    expect(first.summary.observationsInserted).toBe(first.result.extraction.observations.length);
    expect(first.summary.customersCreated).toBe(first.result.clusters.clusters.length);
    const counts = await writer(async (client) => {
      const one = async (sql: string) =>
        Number((await client.query<{ n: string }>(sql)).rows[0]?.n);
      return {
        rule: await one(
          "SELECT COUNT(*) AS n FROM openbeatz_link.ob_customer_source_link WHERE link_method = 'rule_verified' AND link_status = 'active'"
        ),
        source: await one(
          "SELECT COUNT(*) AS n FROM openbeatz_link.ob_customer_source_link WHERE link_method = 'source_verified' AND link_status = 'active'"
        ),
        identities: await one(
          "SELECT COUNT(*) AS n FROM openbeatz.ob_customer_identity WHERE status = 'active'"
        ),
        relations: await one("SELECT COUNT(*) AS n FROM openbeatz_link.ob_source_relation"),
        pending: await one(
          "SELECT COUNT(*) AS n FROM openbeatz_analytics.v_openbeatz_identity_review_queue"
        )
      };
    });
    // Tom's two orders and his SSO account are source-verified; SSO identity active.
    expect(counts.source).toBe(3);
    expect(counts.identities).toBe(1);
    expect(counts.rule).toBeGreaterThan(0);
    expect(counts.relations).toBeGreaterThan(0);
    expect(counts.pending).toBeGreaterThan(0);

    const second = await persist(population);
    expect(second.summary).toMatchObject({
      observationsInserted: 0,
      keysInserted: 0,
      edgesInserted: 0,
      edgesSuperseded: 0,
      customersCreated: 0,
      customersMerged: 0,
      clustersCreated: 0,
      clustersRetired: 0,
      linksWritten: 0,
      identitiesWritten: 0,
      mergeLogEntries: 0
    });
  });

  it("exposes the identity views without PII and with zero conflicts", async () => {
    const quality = await asRole(
      "openbeatz_store_reader",
      RUN_TENANT,
      async (client) =>
        (
          await client.query<Record<string, unknown>>(
            "SELECT * FROM openbeatz_analytics.v_openbeatz_identity_quality"
          )
        ).rows[0]
    );
    expect(quality).toMatchObject({ clusters_breaking_g1: "0", clusters_breaking_g5: "0" });
    const identity = await asRole("openbeatz_store_reader", RUN_TENANT, async (client) =>
      (
        await client.query<{ identity_confidence: string }>(
          "SELECT identity_confidence FROM openbeatz_analytics.v_openbeatz_customer_identity"
        )
      ).rows.map((row) => row.identity_confidence)
    );
    expect(identity).toContain("sso_verified");
    expect(identity).toContain("rule_verified");
    const journey = await asRole(
      "openbeatz_store_reader",
      RUN_TENANT,
      async (client) =>
        (
          await client.query<Record<string, unknown>>(
            "SELECT * FROM openbeatz_analytics.v_openbeatz_customer_journey"
          )
        ).rows
    );
    expect(journey.length).toBeGreaterThan(0);
    const queue = await asRole(
      "openbeatz_store_reader",
      RUN_TENANT,
      async (client) =>
        (
          await client.query(
            "SELECT * FROM openbeatz_analytics.v_openbeatz_identity_review_queue LIMIT 1"
          )
        ).rows[0] as Record<string, unknown>
    );
    expect(Object.keys(queue)).not.toContain("key_hmac");
    expect(JSON.stringify(queue)).not.toMatch(/[a-f0-9]{64}/);
  });

  it("T19 in SQL: a rejected review writes a cannot-link and the rebuild respects it", async () => {
    const edge = await writer(
      async (client) =>
        (
          await client.query<{ edge_row_id: string }>(
            "SELECT edge_row_id FROM openbeatz_analytics.v_openbeatz_identity_review_queue ORDER BY priority, edge_row_id LIMIT 1"
          )
        ).rows[0]
    );
    expect(edge).toBeDefined();
    await writer((client) =>
      decideReview(client, RUN_TENANT, {
        edgeRowId: edge?.edge_row_id as string,
        decision: "rejected",
        reviewer: "reviewer-1",
        evidenceReference: "review:2026-09-28/1"
      })
    );
    await expectRejected(
      (client) =>
        decideReview(client, RUN_TENANT, {
          edgeRowId: edge?.edge_row_id as string,
          decision: "accepted",
          reviewer: "reviewer-2",
          evidenceReference: "review:again"
        }),
      /not a pending review item/
    );
    const rerun = await persist(population);
    expect(rerun.summary.customersMerged).toBe(0);
    const cannotLinks = await writer(async (client) =>
      Number(
        (
          await client.query<{ n: string }>(
            "SELECT COUNT(*) AS n FROM openbeatz_identity.ob_identity_cannot_link WHERE reason = 'review_rejected'"
          )
        ).rows[0]?.n
      )
    );
    expect(cannotLinks).toBe(1);
  });

  it("T21 in SQL: a merge keeps the lower number, logs it and leaves postings untouched", async () => {
    const before: Partial<IdentityInput> = {
      orders: [
        order(81, 2023, person("Kevin", "Wolf", "k.wolf@web.de", { birthday: "1995-06-15" })),
        order(82, 2025, person("Kevin", "Wolf", "kw95@gmail.com", { birthday: "1995-06-15" }))
      ]
    };
    const first = await persist({
      ...population,
      orders: [...(population.orders ?? []), ...(before.orders ?? [])]
    });
    const numbers = await writer(
      async (client) =>
        (
          await client.query<{
            customer_no: string;
            row_id: string;
            source_record_row_id: string;
            hmac: string;
          }>(
            `SELECT c.customer_no::text, c.row_id, l.source_record_row_id, r.source_record_hmac AS hmac
           FROM openbeatz_link.ob_customer_source_link l
           JOIN openbeatz.ob_customer c ON c.row_id = l.customer_row_id
           JOIN openbeatz_link.ob_source_record r ON r.row_id = l.source_record_row_id
          WHERE l.link_status = 'active' AND r.source_record_hmac = ANY($1::text[])
          ORDER BY c.customer_no`,
            [
              [81, 82].map((id) =>
                dependencies().pseudonyms.hmac("source:ticketpay:shop_orders", id)
              )
            ]
          )
        ).rows
    );
    expect(numbers).toHaveLength(2);
    expect(first.summary.customersCreated).toBeGreaterThan(0);
    const [low, high] = numbers as [(typeof numbers)[number], (typeof numbers)[number]];
    // A rule-verified posting on the higher customer (exercises the new has_master_link branch).
    const posting = await writer(async (client) => {
      const observation = await client.query<{ row_id: string }>(
        "SELECT row_id FROM openbeatz_link.ob_source_observation WHERE source_record_row_id = $1 LIMIT 1",
        [high.source_record_row_id]
      );
      const group = await client.query<{ row_id: string }>(
        `INSERT INTO openbeatz_ledger.ob_posting_group
           (tenant_key, source_observation_row_id, source_system, source_resource, operation_kind, effective_at)
         VALUES ($1, $2, 'ticketpay', 'ticketpay:shop_orders', 'order_created', clock_timestamp()) RETURNING row_id`,
        [RUN_TENANT, observation.rows[0]?.row_id]
      );
      const line = await client.query<{ row_id: string }>(
        `INSERT INTO openbeatz_ledger.ob_posting_line
           (tenant_key, posting_group_row_id, source_observation_row_id, source_system, source_resource,
            customer_row_id, relation_resolution, posting_kind, customer_delta, effective_at)
         VALUES ($1, $2, $3, 'ticketpay', 'ticketpay:shop_orders', $4, 'rule_verified', 'order_created', 1, clock_timestamp())
         RETURNING row_id`,
        [RUN_TENANT, group.rows[0]?.row_id, observation.rows[0]?.row_id, high.row_id]
      );
      return {
        lineRowId: line.rows[0]?.row_id as string,
        observationRowId: observation.rows[0]?.row_id as string,
        groupRowId: group.rows[0]?.row_id as string
      };
    });
    // T23: the same fact may not be posted source_verified through a rule_verified link.
    await expectRejected(
      (client) =>
        client.query(
          `INSERT INTO openbeatz_ledger.ob_posting_line
             (tenant_key, posting_group_row_id, source_observation_row_id, source_system, source_resource,
              customer_row_id, relation_resolution, posting_kind, posting_leg, effective_at)
           VALUES ($1, $2, $3, 'ticketpay', 'ticketpay:shop_orders', $4, 'source_verified', 'order_created', 2, clock_timestamp())`,
          [RUN_TENANT, posting.groupRowId, posting.observationRowId, high.row_id]
        ),
      /lacks an active verified source link/
    );

    // The same person now shows the same mobile on both orders: R5 merges the two customers.
    const phone = { phone: "0171 7654321" };
    const withPhone: Partial<IdentityInput> = {
      ...population,
      orders: [
        ...(population.orders ?? []),
        order(
          81,
          2023,
          person("Kevin", "Wolf", "k.wolf@web.de", { birthday: "1995-06-15", ...phone })
        ),
        order(
          82,
          2025,
          person("Kevin", "Wolf", "kw95@gmail.com", { birthday: "1995-06-15", ...phone })
        )
      ]
    };
    const merged = await persist(withPhone);
    expect(merged.summary.customersMerged).toBe(1);
    const again = await persist(withPhone);
    expect(again.summary).toMatchObject({
      observationsInserted: 0,
      edgesInserted: 0,
      customersCreated: 0,
      customersMerged: 0,
      clustersCreated: 0,
      linksWritten: 0,
      mergeLogEntries: 0
    });
    const state = await writer(async (client) => ({
      customers: (
        await client.query<{ row_id: string; status: string; merged_into_row_id: string | null }>(
          "SELECT row_id, status, merged_into_row_id FROM openbeatz.ob_customer WHERE row_id = ANY($1::uuid[])",
          [[low.row_id, high.row_id]]
        )
      ).rows,
      log: (
        await client.query<{
          kind: string;
          surviving_customer_row_id: string;
          other_customer_row_id: string;
          cause_edge_row_id: string | null;
        }>(
          "SELECT kind, surviving_customer_row_id, other_customer_row_id, cause_edge_row_id FROM openbeatz_identity.ob_customer_merge_log WHERE kind = 'merge'"
        )
      ).rows,
      posting: (
        await client.query<{ customer_row_id: string }>(
          "SELECT customer_row_id FROM openbeatz_ledger.ob_posting_line WHERE row_id = $1",
          [posting.lineRowId]
        )
      ).rows[0],
      resolved: (
        await client.query<{ resolved_customer_row_id: string }>(
          "SELECT resolved_customer_row_id FROM openbeatz_analytics.v_openbeatz_customer_resolved WHERE customer_row_id = $1",
          [high.row_id]
        )
      ).rows[0]
    }));
    expect(state.customers.find((row) => row.row_id === low.row_id)?.status).toBe("active");
    expect(state.customers.find((row) => row.row_id === high.row_id)).toMatchObject({
      status: "merged",
      merged_into_row_id: low.row_id
    });
    expect(state.log).toContainEqual(
      expect.objectContaining({
        kind: "merge",
        surviving_customer_row_id: low.row_id,
        other_customer_row_id: high.row_id
      })
    );
    expect(state.log[0]?.cause_edge_row_id).not.toBeNull();
    expect(state.posting?.customer_row_id).toBe(high.row_id);
    expect(state.resolved?.resolved_customer_row_id).toBe(low.row_id);
  });

  it("merges a restricted customer without aborting the run and keeps the restriction on the survivor", async () => {
    const orderIds = [91, 92];
    const withoutPhone: Partial<IdentityInput> = {
      ...population,
      orders: [
        ...(population.orders ?? []),
        order(91, 2023, person("Mona", "Berg", "m.berg@web.de", { birthday: "1990-03-02" })),
        order(92, 2025, person("Mona", "Berg", "mb90@gmail.com", { birthday: "1990-03-02" }))
      ]
    };
    await persist(withoutPhone);
    const customers = await writer(
      async (client) =>
        (
          await client.query<{ customer_no: string; row_id: string }>(
            `SELECT c.customer_no::text, c.row_id
               FROM openbeatz_link.ob_customer_source_link l
               JOIN openbeatz.ob_customer c ON c.row_id = l.customer_row_id
               JOIN openbeatz_link.ob_source_record r ON r.row_id = l.source_record_row_id
              WHERE l.link_status = 'active' AND r.source_record_hmac = ANY($1::text[])
              ORDER BY c.customer_no`,
            [
              orderIds.map((id) =>
                dependencies().pseudonyms.hmac("source:ticketpay:shop_orders", id)
              )
            ]
          )
        ).rows
    );
    expect(customers).toHaveLength(2);
    const [survivor, restricted] = customers as [
      (typeof customers)[number],
      (typeof customers)[number]
    ];
    // Restrict the customer that will be merged away (the higher number).
    const requestRowId = await asRole("openbeatz_privacy_officer", RUN_TENANT, async (client) => {
      const inserted = await client.query<{ row_id: string }>(
        `INSERT INTO openbeatz.ob_privacy_request
           (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference, restriction_reason)
         VALUES ($1, $2, 'restriction', now(), current_date + 30, 'CASE-SYNTHETIC-IR', 'dispute')
         RETURNING row_id`,
        [RUN_TENANT, restricted.row_id]
      );
      const rowId = inserted.rows[0]?.row_id as string;
      await client.query("SELECT openbeatz.execute_privacy_request($1)", [rowId]);
      return rowId;
    });
    expect(requestRowId).toBeTruthy();
    const phone = { phone: "0171 5550199" };
    const withPhone: Partial<IdentityInput> = {
      ...population,
      orders: [
        ...(population.orders ?? []),
        order(
          91,
          2023,
          person("Mona", "Berg", "m.berg@web.de", { birthday: "1990-03-02", ...phone })
        ),
        order(
          92,
          2025,
          person("Mona", "Berg", "mb90@gmail.com", { birthday: "1990-03-02", ...phone })
        )
      ]
    };
    const merged = await persist(withPhone);
    expect(merged.summary.customersMerged).toBe(1);
    const state = await writer(
      async (client) =>
        (
          await client.query<{
            row_id: string;
            status: string;
            merged_into_row_id: string | null;
            restricted_at: Date | null;
          }>(
            "SELECT row_id, status, merged_into_row_id, restricted_at FROM openbeatz.ob_customer WHERE row_id = ANY($1::uuid[])",
            [[survivor.row_id, restricted.row_id]]
          )
        ).rows
    );
    expect(state.find((row) => row.row_id === survivor.row_id)?.status).toBe("restricted");
    expect(state.find((row) => row.row_id === restricted.row_id)).toMatchObject({
      status: "merged",
      merged_into_row_id: survivor.row_id
    });
    expect(state.find((row) => row.row_id === restricted.row_id)?.restricted_at).not.toBeNull();
  });

  it("T23: rejects invalid identity rows and hides everything without a tenant", async () => {
    const member = await writer(
      async (client) =>
        (
          await client.query<{
            row_id: string;
            observation_row_id: string;
            customer_row_id: string;
            source_record_row_id: string;
          }>(
            `SELECT m.row_id, m.observation_row_id, c.customer_row_id, o.source_record_row_id
           FROM openbeatz_identity.ob_identity_cluster_member m
           JOIN openbeatz_identity.ob_identity_cluster c ON c.row_id = m.cluster_row_id
           JOIN openbeatz_identity.ob_identity_observation o ON o.row_id = m.observation_row_id
          WHERE m.status = 'active' AND o.role = 'holder' LIMIT 1`
          )
        ).rows[0]
    );
    expect(member).toBeDefined();
    const m = member as NonNullable<typeof member>;
    // rule_verified link without identity member.
    await expectRejected(
      (client) =>
        client.query(
          `INSERT INTO openbeatz_link.ob_customer_source_link
             (tenant_key, customer_row_id, source_record_row_id, link_method, link_status, evidence_reference, linked_at)
           VALUES ($1, $2, $3, 'rule_verified', 'rejected', 'identity-member:x', clock_timestamp())`,
          [RUN_TENANT, m.customer_row_id, m.source_record_row_id]
        ),
      /ob_customer_source_link_rule_evidence_valid/
    );
    // rule_verified link to a customer that is not the cluster's.
    await expectRejected(async (client) => {
      const other = await client.query<{ row_id: string }>(
        "SELECT row_id FROM openbeatz.ob_customer WHERE row_id <> $1 AND status = 'active' LIMIT 1",
        [m.customer_row_id]
      );
      await client.query(
        "UPDATE openbeatz_link.ob_customer_source_link SET link_status = 'superseded', superseded_at = clock_timestamp() WHERE source_record_row_id = $1 AND link_status = 'active'",
        [m.source_record_row_id]
      );
      return client.query(
        `INSERT INTO openbeatz_link.ob_customer_source_link
             (tenant_key, customer_row_id, source_record_row_id, link_method, evidence_reference, linked_at, identity_member_row_id)
           VALUES ($1, $2, $3, 'rule_verified', $4, clock_timestamp(), $5)`,
        [
          RUN_TENANT,
          other.rows[0]?.row_id,
          m.source_record_row_id,
          `identity-member:${m.row_id}`,
          m.row_id
        ]
      );
    }, /belongs to another customer/);
    // Raw mail as key HMAC.
    await expectRejected(
      (client) =>
        client.query(
          `INSERT INTO openbeatz_identity.ob_identity_key (tenant_key, observation_row_id, key_domain, key_hmac, key_use, normalizer_version)
           VALUES ($1, $2, 'person-email:v1', 'anna@x.de', 'stat', 1)`,
          [RUN_TENANT, m.observation_row_id]
        ),
      /ob_identity_key_hmac_valid/
    );
    // A domain with the wrong use.
    await expectRejected(
      (client) =>
        client.query(
          `INSERT INTO openbeatz_identity.ob_identity_key (tenant_key, observation_row_id, key_domain, key_hmac, key_use, normalizer_version)
           VALUES ($1, $2, 'person-zip:v1', $3, 'auto', 1)`,
          [RUN_TENANT, m.observation_row_id, "a".repeat(64)]
        ),
      /ob_identity_key_domain_use_valid/
    );
    // A second customer for the same SSO HMAC.
    await expectRejected(async (client) => {
      const identity = await client.query<{ identity_hmac: string; customer_row_id: string }>(
        "SELECT identity_hmac, customer_row_id FROM openbeatz.ob_customer_identity WHERE status = 'active' LIMIT 1"
      );
      return client.query(
        `INSERT INTO openbeatz.ob_customer_identity
             (tenant_key, customer_row_id, identity_type, identity_hmac, verified_by, first_seen_at, last_seen_at)
           VALUES ($1, $2, 'sso_user', $3, 'sso_login', clock_timestamp(), clock_timestamp())`,
        [RUN_TENANT, m.customer_row_id, identity.rows[0]?.identity_hmac]
      );
    }, /ob_active_customer_identity/);
    // Role must match the source resource.
    await expectRejected(async (client) => {
      const observation = await client.query<{ source_observation_row_id: string }>(
        "SELECT source_observation_row_id FROM openbeatz_identity.ob_identity_observation WHERE row_id = $1",
        [m.observation_row_id]
      );
      return client.query(
        `INSERT INTO openbeatz_identity.ob_identity_observation
             (tenant_key, source_record_row_id, source_observation_row_id, role, observed_at, normalizer_version)
           VALUES ($1, $2, $3, 'buyer', clock_timestamp(), 1)`,
        [RUN_TENANT, m.source_record_row_id, observation.rows[0]?.source_observation_row_id]
      );
    }, /does not match source resource/);
    // The decision log is append-only.
    await expectRejected(
      (client) =>
        client.query(
          "UPDATE openbeatz_identity.ob_identity_edge SET decision = 'auto_link' WHERE decision = 'review'"
        ),
      /immutable/
    );
    await expectRejected(
      (client) => client.query("DELETE FROM openbeatz_identity.ob_identity_edge"),
      /permission denied|append-only/
    );
    await expectRejected(
      (client) =>
        client.query("UPDATE openbeatz_identity.ob_customer_merge_log SET kind = 'split'"),
      /append-only/
    );
    // A merged customer must name its survivor.
    await expectRejected(
      (client) =>
        client.query("UPDATE openbeatz.ob_customer SET status = 'merged' WHERE row_id = $1", [
          m.customer_row_id
        ]),
      /ob_customer_merged_into_valid/
    );
    // Readers have no access to the restricted schema.
    await expect(
      asRole("openbeatz_store_reader", RUN_TENANT, (client) =>
        client.query("SELECT * FROM openbeatz_identity.ob_identity_key LIMIT 1")
      )
    ).rejects.toThrow(/permission denied/);
    // Without app.tenant_key the writer sees nothing (RLS).
    const invisible = await asRole("openbeatz_store_writer", null, async (client) => ({
      keys: (await client.query("SELECT 1 FROM openbeatz_identity.ob_identity_key")).rowCount,
      customers: (await client.query("SELECT 1 FROM openbeatz.ob_customer")).rowCount,
      edges: (await client.query("SELECT 1 FROM openbeatz_identity.ob_identity_edge")).rowCount
    }));
    expect(invisible).toEqual({ keys: 0, customers: 0, edges: 0 });
    const otherTenant = await asRole(
      "openbeatz_store_writer",
      "another-tenant",
      async (client) =>
        (await client.query("SELECT 1 FROM openbeatz_identity.ob_identity_observation")).rowCount
    );
    expect(otherTenant).toBe(0);
  });
  // ── review fixes (each case in its own tenant) ─────────────────────────────

  const inTenant = <T>(tenant: string, work: (client: pg.PoolClient) => Promise<T>) =>
    asRole("openbeatz_store_writer", tenant, work);

  const persistIn = async (
    tenant: string,
    input: Partial<IdentityInput>,
    options: { readonly retireMissing?: boolean } = {}
  ): Promise<PersistSummary> =>
    inTenant(tenant, async (client) => {
      const stored = await loadStoredState(client, tenant);
      const pseudonyms = createPseudonymizer(tenant, STORE_SECRET);
      const result = runIdentityResolution(
        { ticketpayEvents: EVENTS, orders: [], tickets: [], ...input },
        { pseudonyms, hash: createIdentityHasher(tenant, IDENTITY_SECRET) },
        OPTIONS,
        stored.prior
      );
      return persistRun(
        client,
        {
          tenantKey: tenant,
          pseudonyms,
          revisionHash: createRevisionHasher(tenant, IDENTITY_SECRET),
          ...options
        },
        result,
        stored
      );
    });

  const orderRecord = async (tenant: string, orderId: number): Promise<string> =>
    inTenant(tenant, async (client) => {
      const hmac = createPseudonymizer(tenant, STORE_SECRET).hmac(
        "source:ticketpay:shop_orders",
        String(orderId)
      );
      const row = await client.query<{ row_id: string }>(
        "SELECT row_id FROM openbeatz_link.ob_source_record WHERE source_resource = 'ticketpay:shop_orders' AND source_record_hmac = $1",
        [hmac]
      );
      return row.rows[0]?.row_id as string;
    });

  const linksOf = async (tenant: string, record: string) =>
    inTenant(
      tenant,
      async (client) =>
        (
          await client.query<{
            row_id: string;
            customer_row_id: string;
            link_method: string;
            link_status: string;
          }>(
            `SELECT row_id, customer_row_id, link_method, link_status FROM openbeatz_link.ob_customer_source_link
              WHERE source_record_row_id = $1 ORDER BY linked_at, row_id`,
            [record]
          )
        ).rows
    );

  const freshTenant = () => `${TENANT}-${randomUUID().slice(0, 8)}`;

  it("an order that loses its SSO id is re-linked by rule; superseding the source-verified link succeeds", async () => {
    const tenant = freshTenant();
    const anna = person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" });
    await persistIn(tenant, { orders: [order(1, 2025, anna, { sso_user_id: "sub-anna" })] });
    const record = await orderRecord(tenant, 1);
    expect((await linksOf(tenant, record)).map((link) => link.link_method)).toEqual([
      "source_verified"
    ]);
    const summary = await persistIn(tenant, { orders: [order(1, 2025, anna)] });
    expect(summary.observationsSuperseded).toBe(1);
    expect(summary.observationsRetired).toBe(1); // the SSO account is no longer observed
    // The source-verified link was superseded (formerly rejected by the trigger) and
    // the same customer/record row now carries the rule-verified claim.
    expect(await linksOf(tenant, record)).toEqual([
      expect.objectContaining({ link_method: "rule_verified", link_status: "active" })
    ]);
    // An active source-verified claim without SSO evidence is still refused.
    await expect(
      inTenant(tenant, (client) =>
        client.query(
          "UPDATE openbeatz_link.ob_customer_source_link SET link_method = 'source_verified', identity_member_row_id = NULL WHERE source_record_row_id = $1",
          [record]
        )
      )
    ).rejects.toThrow(/SSO-carrying orders/);
  });

  it("manual links and rejected links survive a rule-based rebuild", async () => {
    const tenant = freshTenant();
    const input: Partial<IdentityInput> = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(2, 2025, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(3, 2025, person("Tom", "Maier", "tom@x.de")),
        order(4, 2024, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" }))
      ]
    };
    await persistIn(tenant, input);
    const [annaOld, annaNew, tom] = [
      await orderRecord(tenant, 1),
      await orderRecord(tenant, 2),
      await orderRecord(tenant, 3)
    ];
    const tomCustomer = (await linksOf(tenant, tom))[0]?.customer_row_id as string;
    const annaCustomer = (await linksOf(tenant, annaOld))[0]?.customer_row_id as string;
    // An operator re-assigns order 2 manually to Tom's customer …
    await inTenant(tenant, async (client) => {
      await client.query(
        "UPDATE openbeatz_link.ob_customer_source_link SET link_status = 'superseded', superseded_at = clock_timestamp() WHERE source_record_row_id = $1 AND link_status = 'active'",
        [annaNew]
      );
      await client.query(
        `INSERT INTO openbeatz_link.ob_customer_source_link
           (tenant_key, customer_row_id, source_record_row_id, link_method, evidence_reference, linked_by, linked_at)
         VALUES ($1, $2, $3, 'manual_verified', 'support:4711', 'operator', clock_timestamp())`,
        [tenant, tomCustomer, annaNew]
      );
      // … and rejects the matcher's link of order 1 to Anna's customer.
      await client.query(
        "UPDATE openbeatz_link.ob_customer_source_link SET link_status = 'rejected' WHERE source_record_row_id = $1 AND link_status = 'active'",
        [annaOld]
      );
    });
    const summary = await persistIn(tenant, input);
    expect(summary.linksKeptForeign).toBe(1);
    expect(summary.linksKeptRejected).toBe(1);
    expect((await linksOf(tenant, annaNew)).filter((l) => l.link_status === "active")).toEqual([
      expect.objectContaining({ link_method: "manual_verified", customer_row_id: tomCustomer })
    ]);
    const old = await linksOf(tenant, annaOld);
    expect(old.filter((link) => link.link_status === "active")).toEqual([]);
    expect(old).toContainEqual(
      expect.objectContaining({ customer_row_id: annaCustomer, link_status: "rejected" })
    );
  });

  it("a full rebuild supersedes observations the input no longer yields; --partial keeps them", async () => {
    const tenant = freshTenant();
    const orders = [
      order(1, 2025, person("Anna", "Schmidt", "anna@x.de")),
      order(2, 2025, person("Tom", "Maier", "tom@x.de"))
    ];
    await persistIn(tenant, { orders });
    const partial = await persistIn(tenant, { orders: [orders[0]!] }, { retireMissing: false });
    expect(partial).toMatchObject({ observationsRetired: 0, observationsMissing: 1 });
    const full = await persistIn(tenant, { orders: [orders[0]!] });
    expect(full).toMatchObject({ observationsRetired: 1, observationsMissing: 0 });
    const state = await inTenant(tenant, async (client) => ({
      active: Number(
        (
          await client.query<{ n: string }>(
            "SELECT COUNT(*) AS n FROM openbeatz_identity.ob_identity_observation WHERE status = 'active'"
          )
        ).rows[0]?.n
      )
    }));
    expect(state.active).toBe(1);
    const tomLinks = await linksOf(tenant, await orderRecord(tenant, 2));
    expect(tomLinks.every((link) => link.link_status === "superseded")).toBe(true);
  });

  it("a child observation follows a new revision of its parent", async () => {
    const tenant = freshTenant();
    const ticketOf = ticket(11, 1, 2025, person("Lisa", "Kraus", "lisa@x.de"));
    await persistIn(tenant, {
      orders: [order(1, 2025, person("Nina", "Kraus", "nina@x.de"))],
      tickets: [ticketOf]
    });
    const summary = await persistIn(tenant, {
      orders: [order(1, 2025, person("Nina", "Kraus", "nina.kraus@x.de"))],
      tickets: [ticketOf]
    });
    expect(summary.observationsSuperseded).toBe(2);
    const stale = await inTenant(tenant, async (client) =>
      Number(
        (
          await client.query<{ n: string }>(
            `SELECT COUNT(*) AS n FROM openbeatz_identity.ob_identity_observation child
               JOIN openbeatz_identity.ob_identity_observation parent ON parent.row_id = child.parent_observation_row_id
              WHERE child.status = 'active' AND parent.status <> 'active'`
          )
        ).rows[0]?.n
      )
    );
    expect(stale).toBe(0);
  });

  it("GDPR erasure removes the keys and is not undone by the next run", async () => {
    const tenant = freshTenant();
    const input: Partial<IdentityInput> = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(2, 2025, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(3, 2025, person("Tom", "Maier", "tom@x.de"))
      ]
    };
    await persistIn(tenant, input);
    const record = await orderRecord(tenant, 1);
    const customer = (await linksOf(tenant, record))[0]?.customer_row_id as string;
    // Erasure runs through a privacy request that only the privacy officer may execute.
    const erased = await asRole("openbeatz_privacy_officer", tenant, async (client) => {
      const request = await client.query<{ row_id: string }>(
        `INSERT INTO openbeatz.ob_privacy_request
           (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference)
         VALUES (current_setting('app.tenant_key'), $1, 'erasure', now(), current_date + 30, 'synthetic-case-1')
         RETURNING row_id`,
        [customer]
      );
      const outcome = await client.query<{ report: { observations_erased?: number } }>(
        "SELECT openbeatz.execute_privacy_request($1) AS report",
        [request.rows[0]?.row_id]
      );
      return Number(outcome.rows[0]?.report.observations_erased);
    });
    expect(erased).toBe(2);
    const count = async (sql: string) =>
      inTenant(tenant, async (client) =>
        Number((await client.query<{ n: string }>(sql)).rows[0]?.n)
      );
    const erasedKeys = `SELECT COUNT(*) AS n FROM openbeatz_identity.ob_identity_key k
      JOIN openbeatz_identity.ob_identity_observation o ON o.row_id = k.observation_row_id
     WHERE o.status = 'erased'`;
    expect(await count(erasedKeys)).toBe(0);
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM openbeatz_identity.ob_customer_merge_log WHERE kind = 'erase'"
      )
    ).toBe(1);
    const summary = await persistIn(tenant, input);
    expect(summary.observationsInserted).toBe(0);
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM openbeatz_identity.ob_identity_observation WHERE status = 'active'"
      )
    ).toBe(1);
    expect((await linksOf(tenant, record)).filter((link) => link.link_status === "active")).toEqual(
      []
    );
    expect(await count(erasedKeys)).toBe(0);
    // The writer can neither delete keys directly nor call the erase functions at all,
    // and a request cannot name a customer of another tenant.
    await expect(
      inTenant(tenant, (client) => client.query("DELETE FROM openbeatz_identity.ob_identity_key"))
    ).rejects.toThrow(/permission denied/);
    await expect(
      inTenant(tenant, (client) =>
        client.query("SELECT openbeatz_identity.erase_customer($1)", [customer])
      )
    ).rejects.toThrow(/permission denied/);
    await expect(
      asRole("openbeatz_privacy_officer", "another-tenant", (client) =>
        client.query(
          `INSERT INTO openbeatz.ob_privacy_request
             (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference)
           VALUES (current_setting('app.tenant_key'), $1, 'erasure', now(), current_date + 30, 'synthetic-case-2')`,
          [customer]
        )
      )
    ).rejects.toThrow(/foreign key|violates/);
  });
});

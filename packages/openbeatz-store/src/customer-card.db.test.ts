import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * SQL cases for migration 0011 (customer card: attribute ledger filled from an
 * identity resolution run, guarded privacy fields, privacy requests, views)
 * against PostgreSQL 16. Set OPENBEATZ_STORE_TEST_DATABASE_URL to a connection
 * that may create databases; the suite creates its own scratch database (all
 * journal migrations and bootstrap-roles.sql) and drops it again. Only
 * synthetic data. Every statement runs under SET LOCAL ROLE.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suffix = randomUUID().slice(0, 8);
const TENANT = `card-${suffix}`;
const OTHER_TENANT = `card-other-${suffix}`;
const scratchName = `ob_card_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

type Client = pg.PoolClient;
type Role =
  | "openbeatz_store_writer"
  | "openbeatz_profile_writer"
  | "openbeatz_analytics_job"
  | "openbeatz_marketing_reader"
  | "openbeatz_consent_projector"
  | "openbeatz_privacy_officer";

const hex64 = () => randomBytes(32).toString("hex");

describe.skipIf(databaseUrl === undefined)("OpenBeatz Store customer card (PostgreSQL)", () => {
  let admin: pg.Client;
  let pool: pg.Pool;

  const as = async <T>(
    role: Role,
    tenant: string,
    work: (client: Client) => Promise<T>
  ): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE ${role}`);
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

  const writer = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
    as("openbeatz_store_writer", tenant, work);
  const profile = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
    as("openbeatz_profile_writer", tenant, work);
  const marketing = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
    as("openbeatz_marketing_reader", tenant, work);
  const officer = <T>(work: (client: Client) => Promise<T>, tenant = TENANT) =>
    as("openbeatz_privacy_officer", tenant, work);

  /** Runs a statement in a savepoint so a rejected statement does not abort the transaction. */
  const rejection = async (client: Client, text: string, values: unknown[] = []) => {
    await client.query("SAVEPOINT attempt");
    try {
      await client.query(text, values);
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT attempt");
      return error as Error & { code?: string };
    }
    await client.query("RELEASE SAVEPOINT attempt");
    return undefined;
  };

  const one = async <T extends Record<string, unknown>>(
    client: Client,
    text: string,
    values: readonly unknown[] = []
  ): Promise<T> => {
    const row = (await client.query<T>(text, values as unknown[])).rows[0];
    if (row === undefined) throw new Error(`No row: ${text}`);
    return row;
  };

  const createCustomer = (client: Client, displayName: string) =>
    one<{ row_id: string; customer_no: string }>(
      client,
      `INSERT INTO openbeatz.ob_customer (tenant_key, customer_no, display_name, customer_kind)
         VALUES (current_setting('app.tenant_key'), nextval('openbeatz.ob_customer_no_seq'), $1, 'person')
         RETURNING row_id, customer_no`,
      [displayName]
    );

  const createRun = (jobCode: string, tenant: string) =>
    as("openbeatz_analytics_job", tenant, (client) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_sync.ob_calc_run
             (tenant_key, job_code, fence_scope, as_of, job_version, started_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, now(), 'test-1', now())
           RETURNING row_id`,
        [jobCode, `scope-${randomUUID()}`]
      ).then((row) => row.row_id)
    );

  interface Scenario {
    customerRowId: string;
    customerNo: string;
    eventRowId: string;
    calcRunRowId: string;
  }

  /**
   * One customer with one identity cluster and two observation attributes: a
   * buyer email status and an age band for one edition.
   */
  const buildScenario = async (tenant: string, customerName: string): Promise<Scenario> =>
    writer(async (client) => {
      const customer = await createCustomer(client, customerName);
      const event = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz.ob_event (tenant_key, display_name, event_kind, starts_at)
           VALUES (current_setting('app.tenant_key'), 'Synthetic edition', 'other', now() - interval '30 days')
           RETURNING row_id`
      );
      const record = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_link.ob_source_record
             (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
           VALUES (current_setting('app.tenant_key'), 'ticketpay', 'ticketpay:shop_orders', $1, now(), now())
           RETURNING row_id`,
        [hex64()]
      );
      const importRun = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_sync.ob_import_run
             (tenant_key, source_system, source_scope_hash, fence, status, started_at)
           VALUES (current_setting('app.tenant_key'), 'ticketpay', $1, 1, 'running', now())
           RETURNING row_id`,
        [hex64()]
      );
      const sourceObservation = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_link.ob_source_observation
             (tenant_key, source_record_row_id, import_run_row_id, source_system, source_resource,
              source_revision_hash, projection_hash, observed_at)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'ticketpay', 'ticketpay:shop_orders', $3, $4, now())
           RETURNING row_id`,
        [record.row_id, importRun.row_id, hex64(), hex64()]
      );
      const observation = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_identity.ob_identity_observation
             (tenant_key, source_record_row_id, source_observation_row_id, role, observed_at, normalizer_version)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'buyer', now(), 1)
           RETURNING row_id`,
        [record.row_id, sourceObservation.row_id]
      );
      const cluster = await one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_identity.ob_identity_cluster
             (tenant_key, generation, customer_row_id, verification, anchor_observation_row_id,
              member_count, created_in_run_row_id)
           VALUES (current_setting('app.tenant_key'), 1, $1, 'rule_verified', $2, 1, $3)
           RETURNING row_id`,
        [customer.row_id, observation.row_id, importRun.row_id]
      );
      await client.query(
        `INSERT INTO openbeatz_identity.ob_identity_cluster_member
             (tenant_key, cluster_row_id, observation_row_id, generation)
           VALUES (current_setting('app.tenant_key'), $1, $2, 1)`,
        [cluster.row_id, observation.row_id]
      );
      await client.query(
        `INSERT INTO openbeatz_identity.ob_observation_attribute
             (tenant_key, observation_row_id, attribute_code, value_code, normalizer_version, ir_run_row_id)
           VALUES (current_setting('app.tenant_key'), $1, 'EMAIL_STATUS', 'VALID', 1, $2)`,
        [observation.row_id, importRun.row_id]
      );
      await client.query(
        `INSERT INTO openbeatz_identity.ob_observation_attribute
             (tenant_key, observation_row_id, attribute_code, event_row_id, value_code, normalizer_version, ir_run_row_id)
           VALUES (current_setting('app.tenant_key'), $1, 'AGE_BAND_AT_EVENT', $2, '25-29', 1, $3)`,
        [observation.row_id, event.row_id, importRun.row_id]
      );
      return {
        customerRowId: customer.row_id,
        customerNo: customer.customer_no,
        eventRowId: event.row_id,
        calcRunRowId: ""
      };
    }, tenant).then(async (scenario) => ({
      ...scenario,
      calcRunRowId: await createRun("customer_attributes", tenant)
    }));

  const seedCatalog = (tenant: string) =>
    writer(async (client) => {
      await client.query(
        `INSERT INTO openbeatz.ob_processing_purpose
             (tenant_key, purpose_code, description, legal_basis_code, is_marketing, min_age_years, requires_doi)
           VALUES (current_setting('app.tenant_key'), 'MKT_NEWSLETTER', 'Newsletter', 'a', true, 16, true),
                  (current_setting('app.tenant_key'), 'CARD_CORE', 'Customer card', 'b', false, 0, false)`
      );
      await client.query(
        `INSERT INTO openbeatz.ob_customer_attribute_def
             (tenant_key, attribute_code, description, value_type, allowed_values, sensitivity,
              retention_months, default_purpose_code, source_rank, requires_event, ordering_mode)
           VALUES
             (current_setting('app.tenant_key'), 'EMAIL_STATUS', 'Email status', 'code',
              ARRAY['VALID','INVALID','NONE'], 'K3', 24, 'CARD_CORE', '{"buyer":1,"holder":2}', false, 'precedence_first'),
             (current_setting('app.tenant_key'), 'AGE_BAND_AT_EVENT', 'Age band at edition', 'code',
              ARRAY['U16','16-17','18-20','21-24','25-29','30-34','35-44','45+','UNKNOWN'], 'K3', 24,
              'CARD_CORE', '{"buyer":1,"holder":2}', true, 'edition_first')`
      );
    }, tenant);

  interface Candidate {
    customer_row_id: string;
    attribute_code: string;
    event_row_id: string | null;
    value_code: string | null;
    observation_attribute_row_id: string;
    source_role: string;
    observed_at: Date;
    candidate_count: number;
    conflict_flag: boolean;
  }

  /** The job `customer_attributes`: derive candidates and write them into the ledger. */
  const fillLedger = (scenario: Scenario, tenant = TENANT) =>
    profile(async (client) => {
      const candidates = await client.query<Candidate>(
        "SELECT * FROM openbeatz_identity.derive_customer_attribute_candidates($1)",
        [scenario.calcRunRowId]
      );
      for (const candidate of candidates.rows)
        await client.query(
          `INSERT INTO openbeatz.ob_customer_attribute_entry
               (tenant_key, customer_row_id, attribute_code, event_row_id, entry_type, value_code, source_role,
                observation_attribute_row_id, candidate_count, conflict_flag, purpose_code, retention_until,
                calc_run_row_id, observed_at)
             VALUES (current_setting('app.tenant_key'), $1, $2, $3, 'observed', $4, $5, $6, $7, $8,
                     'CARD_CORE', current_date + 365, $9, $10)`,
          [
            candidate.customer_row_id,
            candidate.attribute_code,
            candidate.event_row_id,
            candidate.value_code,
            candidate.source_role,
            candidate.observation_attribute_row_id,
            candidate.candidate_count,
            candidate.conflict_flag,
            scenario.calcRunRowId,
            candidate.observed_at
          ]
        );
      return candidates.rows;
    }, tenant);

  let main: Scenario;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${scratchName}`);
    const url = new URL(databaseUrl as string);
    url.pathname = `/${scratchName}`;
    pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
    const journal = JSON.parse(
      await readFile(resolve(packageRoot, "migrations/meta/_journal.json"), "utf8")
    ) as { entries: { tag: string }[] };
    for (const entry of journal.entries)
      await pool.query(
        await readFile(resolve(packageRoot, "migrations", `${entry.tag}.sql`), "utf8")
      );
    await pool.query(await readFile(resolve(packageRoot, "bootstrap-roles.sql"), "utf8"));
    await seedCatalog(TENANT);
    await seedCatalog(OTHER_TENANT);
    main = await buildScenario(TENANT, "Kunde 1");
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
    await admin?.end();
  });

  it("derives candidates only for a running customer_attributes run", async () => {
    const otherRunRowId = await createRun("fact_ticketpay", TENANT);
    await profile(async (client) => {
      const error = await rejection(
        client,
        "SELECT * FROM openbeatz_identity.derive_customer_attribute_candidates($1)",
        [otherRunRowId]
      );
      expect(error?.message).toMatch(/not a running customer_attributes run/);
    });
    const candidates = await profile((client) =>
      client
        .query<Candidate>(
          "SELECT * FROM openbeatz_identity.derive_customer_attribute_candidates($1) ORDER BY attribute_code",
          [main.calcRunRowId]
        )
        .then((result) => result.rows)
    );
    expect(candidates.map((candidate) => [candidate.attribute_code, candidate.value_code])).toEqual(
      [
        ["AGE_BAND_AT_EVENT", "25-29"],
        ["EMAIL_STATUS", "VALID"]
      ]
    );
    expect(candidates.every((candidate) => candidate.customer_row_id === main.customerRowId)).toBe(
      true
    );
    expect(candidates.every((candidate) => candidate.conflict_flag === false)).toBe(true);
  });

  it("fills the ledger from the derived candidates and shows them in the views", async () => {
    const written = await fillLedger(main);
    expect(written).toHaveLength(2);
    await marketing(async (client) => {
      const contact = await one<{ email_status: string }>(
        client,
        "SELECT email_status FROM openbeatz_analytics.v_customer_contact_point WHERE customer_row_id = $1",
        [main.customerRowId]
      );
      expect(contact.email_status).toBe("VALID");
    });
    await profile(async (client) => {
      const current = await client.query<{ attribute_code: string; value_code: string }>(
        `SELECT attribute_code, value_code FROM openbeatz_analytics.v_customer_attribute_current
            WHERE customer_row_id = $1 ORDER BY attribute_code`,
        [main.customerRowId]
      );
      expect(current.rows).toEqual([
        { attribute_code: "AGE_BAND_AT_EVENT", value_code: "25-29" },
        { attribute_code: "EMAIL_STATUS", value_code: "VALID" }
      ]);
    });
  });

  it("keeps the ledger append only and validates values against the definition", async () => {
    await profile(async (client) => {
      expect(
        (
          await rejection(
            client,
            "UPDATE openbeatz.ob_customer_attribute_entry SET candidate_count = 9"
          )
        )?.code
      ).toBe("42501");
    });
    await officer(async (client) => {
      expect(
        (await rejection(client, "DELETE FROM openbeatz.ob_customer_attribute_entry"))?.code
      ).toBe("42501");
    });
    await profile(async (client) => {
      const invalidValue = await rejection(
        client,
        `INSERT INTO openbeatz.ob_customer_attribute_entry
             (tenant_key, customer_row_id, attribute_code, entry_type, value_code, source_role, purpose_code,
              retention_until, calc_run_row_id, observed_at)
           VALUES (current_setting('app.tenant_key'), $1, 'EMAIL_STATUS', 'observed', 'MAYBE', 'buyer',
                   'CARD_CORE', current_date + 30, $2, now())`,
        [main.customerRowId, main.calcRunRowId]
      );
      expect(invalidValue?.code).toBe("23514");
      const missingEvent = await rejection(
        client,
        `INSERT INTO openbeatz.ob_customer_attribute_entry
             (tenant_key, customer_row_id, attribute_code, entry_type, value_code, source_role, purpose_code,
              retention_until, calc_run_row_id, observed_at)
           VALUES (current_setting('app.tenant_key'), $1, 'AGE_BAND_AT_EVENT', 'observed', '25-29', 'buyer',
                   'CARD_CORE', current_date + 30, $2, now())`,
        [main.customerRowId, main.calcRunRowId]
      );
      expect(missingEvent?.code).toBe("23514");
    });
  });

  it("denies the store writer the card ledger, the guarded fields and the erase functions", async () => {
    await writer(async (client) => {
      expect(
        (
          await rejection(
            client,
            `INSERT INTO openbeatz.ob_customer_attribute_entry
                 (tenant_key, customer_row_id, attribute_code, entry_type, value_code, source_role, purpose_code,
                  retention_until, calc_run_row_id, observed_at)
               VALUES (current_setting('app.tenant_key'), $1, 'EMAIL_STATUS', 'observed', 'VALID', 'buyer',
                       'CARD_CORE', current_date + 30, $2, now())`,
            [main.customerRowId, main.calcRunRowId]
          )
        )?.code
      ).toBe("42501");
      for (const statement of [
        "UPDATE openbeatz.ob_customer SET status = 'erased' WHERE row_id = $1",
        "UPDATE openbeatz.ob_customer SET blocked_scope = 'all' WHERE row_id = $1",
        "UPDATE openbeatz.ob_customer SET marketing_objection_at = now() WHERE row_id = $1",
        "SELECT openbeatz_identity.erase_customer($1)"
      ]) {
        const error = await rejection(client, statement, [main.customerRowId]);
        expect(error, statement).toBeDefined();
      }
      const stillActive = await one<{ status: string }>(
        client,
        "SELECT status FROM openbeatz.ob_customer WHERE row_id = $1",
        [main.customerRowId]
      );
      expect(stillActive.status).toBe("active");
    });
  });

  it("isolates tenants and hides the restricted view from the marketing reader", async () => {
    await marketing(async (client) => {
      const visible = await one<{ total: string }>(
        client,
        "SELECT count(*) AS total FROM openbeatz_analytics.v_customer_contact_point"
      );
      expect(Number(visible.total)).toBeGreaterThan(0);
      const denied = await rejection(
        client,
        "SELECT * FROM openbeatz_analytics.v_customer_card_restricted"
      );
      expect(denied?.code).toBe("42501");
    });
    await marketing(async (client) => {
      const visible = await one<{ total: string }>(
        client,
        "SELECT count(*) AS total FROM openbeatz_analytics.v_customer_contact_point"
      );
      expect(Number(visible.total)).toBe(0);
    }, OTHER_TENANT);
    await profile(async (client) => {
      const entries = await one<{ total: string }>(
        client,
        "SELECT count(*) AS total FROM openbeatz.ob_customer_attribute_entry"
      );
      expect(Number(entries.total)).toBe(0);
    }, OTHER_TENANT);
  });

  it("executes an erasure request as the privacy officer and removes the card data", async () => {
    const scenario = await buildScenario(TENANT, "Kunde 2");
    await fillLedger(scenario);
    const requestRowId = await officer((client) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz.ob_privacy_request
             (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference)
           VALUES (current_setting('app.tenant_key'), $1, 'erasure', now(), current_date + 30, 'CASE-SYNTHETIC-1')
           RETURNING row_id`,
        [scenario.customerRowId]
      ).then((row) => row.row_id)
    );
    const report = await officer((client) =>
      one<{ report: Record<string, number> }>(
        client,
        "SELECT openbeatz.execute_privacy_request($1) AS report",
        [requestRowId]
      ).then((row) => row.report)
    );
    expect(report.customers_erased).toBe(1);
    expect(report.attribute_entries_deleted).toBe(2);
    expect(report.observations_erased).toBe(1);
    await officer(async (client) => {
      const customer = await one<{ status: string }>(
        client,
        "SELECT status FROM openbeatz.ob_customer WHERE row_id = $1",
        [scenario.customerRowId]
      );
      expect(customer.status).toBe("erased");
      const request = await one<{ status: string }>(
        client,
        "SELECT status FROM openbeatz.ob_privacy_request WHERE row_id = $1",
        [requestRowId]
      );
      expect(request.status).toBe("completed");
      const again = await rejection(client, "SELECT openbeatz.execute_privacy_request($1)", [
        requestRowId
      ]);
      expect(again?.message).toMatch(/already completed/);
    });
  });

  it("restricts and lifts a customer through requests and blocks ledger entries meanwhile", async () => {
    const scenario = await buildScenario(TENANT, "Kunde 3");
    const requestKind = async (kind: string) => {
      const requestRowId = await officer((client) =>
        one<{ row_id: string }>(
          client,
          `INSERT INTO openbeatz.ob_privacy_request
               (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference, restriction_reason)
             VALUES (current_setting('app.tenant_key'), $1, $2, now(), current_date + 30, 'CASE-SYNTHETIC-2',
                     CASE WHEN $2 = 'restriction' THEN 'dispute' END)
             RETURNING row_id`,
          [scenario.customerRowId, kind]
        ).then((row) => row.row_id)
      );
      await officer((client) =>
        client.query("SELECT openbeatz.execute_privacy_request($1)", [requestRowId])
      );
    };
    await requestKind("restriction");
    await profile(async (client) => {
      const error = await rejection(
        client,
        `INSERT INTO openbeatz.ob_customer_attribute_entry
             (tenant_key, customer_row_id, attribute_code, entry_type, value_code, source_role, purpose_code,
              retention_until, calc_run_row_id, observed_at)
           VALUES (current_setting('app.tenant_key'), $1, 'EMAIL_STATUS', 'observed', 'VALID', 'buyer',
                   'CARD_CORE', current_date + 30, $2, now())`,
        [scenario.customerRowId, scenario.calcRunRowId]
      );
      expect(error?.message).toMatch(/No attribute entries for a restricted customer/);
    });
    await requestKind("lift_restriction");
    await officer(async (client) => {
      const customer = await one<{ status: string }>(
        client,
        "SELECT status FROM openbeatz.ob_customer WHERE row_id = $1",
        [scenario.customerRowId]
      );
      expect(customer.status).toBe("active");
    });
  });
  /** Files one privacy request for the customer and executes it as the privacy officer. */
  const runRequest = async (customerRowId: string, kind: string, tenant = TENANT) => {
    const requestRowId = await officer(
      (client) =>
        one<{ row_id: string }>(
          client,
          `INSERT INTO openbeatz.ob_privacy_request
               (tenant_key, customer_row_id, request_kind, received_at, due_at, case_reference, restriction_reason)
             VALUES (current_setting('app.tenant_key'), $1, $2, now(), current_date + 30, 'CASE-SYNTHETIC-9',
                     CASE WHEN $2 = 'restriction' THEN 'dispute' END)
             RETURNING row_id`,
          [customerRowId, kind]
        ).then((row) => row.row_id),
      tenant
    );
    return officer(
      (client) =>
        one<{ counts: Record<string, number> }>(
          client,
          "SELECT openbeatz.execute_privacy_request($1) AS counts",
          [requestRowId]
        ).then((row) => row.counts),
      tenant
    );
  };

  const customerState = (customerRowId: string) =>
    officer((client) =>
      one<{
        status: string;
        restricted_at: Date | null;
        restriction_reason: string | null;
        marketing_objection_at: Date | null;
        merged_into_row_id: string | null;
      }>(
        client,
        `SELECT status, restricted_at, restriction_reason, marketing_objection_at, merged_into_row_id
           FROM openbeatz.ob_customer WHERE row_id = $1`,
        [customerRowId]
      )
    );

  it("keeps the restriction history when lifting and counts what a request really changed", async () => {
    const scenario = await buildScenario(TENANT, "Kunde 4");
    expect(await runRequest(scenario.customerRowId, "restriction")).toEqual({
      customers_restricted: 1
    });
    const restricted = await customerState(scenario.customerRowId);
    expect(await runRequest(scenario.customerRowId, "lift_restriction")).toEqual({
      restrictions_lifted: 1
    });
    const lifted = await customerState(scenario.customerRowId);
    expect(lifted.status).toBe("active");
    expect(lifted.restricted_at).toEqual(restricted.restricted_at);
    expect(lifted.restriction_reason).toBe("dispute");
    expect(await runRequest(scenario.customerRowId, "objection_marketing")).toEqual({
      marketing_objections_recorded: 1
    });
    expect(await runRequest(scenario.customerRowId, "objection_marketing")).toEqual({
      marketing_objections_recorded: 0
    });
    expect(await runRequest(scenario.customerRowId, "objection_profiling")).toEqual({
      profiling_objections_recorded: 1
    });
  });

  it("carries restriction and objection onto the survivor when a restricted customer is merged", async () => {
    const survivor = await buildScenario(TENANT, "Kunde 5");
    const other = await buildScenario(TENANT, "Kunde 6");
    await runRequest(other.customerRowId, "objection_marketing");
    await runRequest(other.customerRowId, "restriction");

    // A plain update of a restricted customer stays rejected, also with a forged merge flag.
    await writer(async (client) => {
      const plain = await rejection(
        client,
        "UPDATE openbeatz.ob_customer SET status = 'merged', merged_into_row_id = $2 WHERE row_id = $1",
        [other.customerRowId, survivor.customerRowId]
      );
      expect(plain?.code).toBe("42501");
      await client.query("SELECT set_config('openbeatz.customer_merge', 'on', true)");
      const forged = await rejection(
        client,
        "UPDATE openbeatz.ob_customer SET status = 'active' WHERE row_id = $1",
        [other.customerRowId]
      );
      expect(forged?.code).toBe("42501");
    });

    const merged = await writer((client) =>
      one<{ merged: number }>(
        client,
        "SELECT openbeatz_identity.merge_customers($1::jsonb) AS merged",
        [JSON.stringify([{ other: other.customerRowId, survivor: survivor.customerRowId }])]
      ).then((row) => row.merged)
    );
    expect(merged).toBe(1);
    const survivorState = await customerState(survivor.customerRowId);
    expect(survivorState.status).toBe("restricted");
    expect(survivorState.restriction_reason).toBe("dispute");
    expect(survivorState.restricted_at).not.toBeNull();
    expect(survivorState.marketing_objection_at).not.toBeNull();
    const otherState = await customerState(other.customerRowId);
    expect(otherState.status).toBe("merged");
    expect(otherState.merged_into_row_id).toBe(survivor.customerRowId);
    expect(otherState.restricted_at).not.toBeNull();

    // The merged customer is not resolved on its own any more, so lifting acts on the survivor.
    expect(await runRequest(other.customerRowId, "lift_restriction")).toEqual({
      restrictions_lifted: 1
    });
    expect((await customerState(survivor.customerRowId)).status).toBe("active");
  });

  it("neutralizes Odoo links, hides tombstones and refuses new rows after an erasure", async () => {
    const scenario = await buildScenario(TENANT, "Kunde 7");
    const importRunRowId = await writer((client) =>
      one<{ row_id: string }>(
        client,
        `INSERT INTO openbeatz_sync.ob_import_run
             (tenant_key, source_system, source_scope_hash, fence, status, started_at)
           VALUES (current_setting('app.tenant_key'), 'ticketpay', $1, 1, 'running', now()) RETURNING row_id`,
        [hex64()]
      ).then((row) => row.row_id)
    );
    // The link and consent rows arrive through the consent projector; the links come from the store owner.
    const linkRowIds: string[] = [];
    const owner = await pool.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
      for (const [partnerId, status] of [
        [880001, "superseded"],
        [880002, "active"]
      ] as const) {
        const link = await one<{ row_id: string }>(
          owner,
          `INSERT INTO openbeatz_link.ob_customer_odoo_link
               (tenant_key, customer_row_id, odoo_database, odoo_partner_id, external_id, link_method, status,
                linked_at, superseded_at, evidence_reference)
             VALUES ($1, $2, 'synthetic_db', $3, $4, 'external_id', $5, now(),
                     CASE WHEN $5 = 'active' THEN NULL ELSE now() END, 'evidence-synthetic')
             RETURNING row_id`,
          [TENANT, scenario.customerRowId, partnerId, `ext-synthetic-${partnerId}`, status]
        );
        linkRowIds.push(link.row_id);
      }
      await owner.query("COMMIT");
    } finally {
      owner.release();
    }
    const insertConsent = (client: Client, reference: string) =>
      client.query(
        `INSERT INTO openbeatz.ob_customer_consent_projection
             (tenant_key, customer_row_id, odoo_link_row_id, record_kind, channel, odoo_purpose, status,
              evidence_status, legal_basis, odoo_occurred_at, odoo_reference, import_run_row_id)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'consent', 'email', 'MKT_NEWSLETTER', 'granted',
                   'verified', 'a', now(), $3, $4)`,
        [scenario.customerRowId, linkRowIds[1], reference, importRunRowId]
      );
    await as("openbeatz_consent_projector", TENANT, (client) =>
      insertConsent(client, "consent-synthetic-1")
    );
    const before = await marketing((client) =>
      client.query(
        "SELECT * FROM openbeatz_analytics.v_customer_consent_current WHERE customer_row_id = $1",
        [scenario.customerRowId]
      )
    );
    expect(before.rows).toHaveLength(1);

    const counts = await runRequest(scenario.customerRowId, "erasure");
    expect(counts.odoo_links_revoked).toBe(2);
    expect(counts.consent_records_neutralized).toBe(1);

    const links = await as("openbeatz_consent_projector", TENANT, (client) =>
      client.query<{
        odoo_partner_id: number;
        external_id: string;
        evidence_reference: string;
        status: string;
      }>(
        `SELECT odoo_partner_id, external_id, evidence_reference, status
           FROM openbeatz_link.ob_customer_odoo_link WHERE customer_row_id = $1 ORDER BY status`,
        [scenario.customerRowId]
      )
    );
    expect(links.rows.map((row) => row.status)).toEqual(["revoked", "superseded"]);
    for (const row of links.rows) {
      expect(row.odoo_partner_id).toBe(0);
      expect(row.external_id).toMatch(/^erased:/);
      expect(row.evidence_reference).toMatch(/^erased:/);
    }

    const after = await marketing((client) =>
      client.query(
        "SELECT * FROM openbeatz_analytics.v_customer_consent_current WHERE customer_row_id = $1",
        [scenario.customerRowId]
      )
    );
    expect(after.rows).toHaveLength(0);

    await as("openbeatz_consent_projector", TENANT, async (client) => {
      const late = await rejection(
        client,
        `INSERT INTO openbeatz.ob_customer_consent_projection
             (tenant_key, customer_row_id, odoo_link_row_id, record_kind, channel, odoo_purpose, status,
              evidence_status, legal_basis, odoo_occurred_at, odoo_reference, import_run_row_id)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'consent', 'email', 'MKT_NEWSLETTER', 'granted',
                   'verified', 'a', now(), 'consent-synthetic-2', $3)`,
        [scenario.customerRowId, linkRowIds[1], importRunRowId]
      );
      expect(late?.code).toBe("23514");
      const engagement = await rejection(
        client,
        `INSERT INTO openbeatz.ob_customer_engagement_entry
             (tenant_key, customer_row_id, odoo_link_row_id, channel, event_type, odoo_reference, occurred_at,
              import_run_row_id)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'email', 'open', 'engagement-synthetic-1', now(), $3)`,
        [scenario.customerRowId, linkRowIds[1], importRunRowId]
      );
      expect(engagement?.code).toBe("23514");
    });
  });
});

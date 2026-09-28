import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * SQL cases for migration 0009 (multi-hop master links, chip sessions, event
 * consistency of bridged tickets) against PostgreSQL 16. Set
 * OPENBEATZ_STORE_TEST_DATABASE_URL to a connection that may create databases;
 * the suite creates its own scratch database (all journal migrations and
 * bootstrap-roles.sql) and drops it again. Only synthetic data.
 */
const databaseUrl = process.env.OPENBEATZ_STORE_TEST_DATABASE_URL;
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TENANT = `multihop-${randomUUID().slice(0, 8)}`;
const scratchName = `ob_multihop_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

type Client = pg.PoolClient;
type Method = "source_verified" | "manual_verified";

const hex64 = () => randomBytes(32).toString("hex");

describe.skipIf(databaseUrl === undefined)("OpenBeatz Store multi-hop links (PostgreSQL)", () => {
  let admin: pg.Client;
  let pool: pg.Pool;

  const writer = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE openbeatz_store_writer");
      await client.query("SELECT set_config('app.tenant_key', $1, true)", [TENANT]);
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

  const one = async <T extends Record<string, unknown>>(
    client: Client,
    text: string,
    values: readonly unknown[] = []
  ): Promise<T> => {
    const row = (await client.query<T>(text, values as unknown[])).rows[0];
    if (row === undefined) throw new Error(`No row: ${text}`);
    return row;
  };

  const record = (client: Client, resource: string) =>
    one<{ row_id: string }>(
      client,
      `INSERT INTO openbeatz_link.ob_source_record
         (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
       VALUES (current_setting('app.tenant_key'), split_part($1, ':', 1), $1, $2, now(), now())
       RETURNING row_id`,
      [resource, hex64()]
    ).then((row) => row.row_id);

  const relate = (
    client: Client,
    from: string,
    to: string,
    kind: string,
    method: Method = "source_verified",
    status: "active" | "rejected" = "active"
  ) =>
    client.query(
      `INSERT INTO openbeatz_link.ob_source_relation
         (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind, relation_method,
          relation_status, evidence_reference, related_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, $5, $6, now())`,
      [from, to, kind, method, status, method === "manual_verified" ? "test:synthetic" : null]
    );

  const bridge = (client: Client, tpTicket: string, getTicket: string) =>
    client.query(
      `INSERT INTO openbeatz_link.ob_source_bridge
         (tenant_key, from_source_record_row_id, to_source_record_row_id, bridge_key_type, bridge_key_hmac, verified_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, 'barcode_hmac', $3, now())`,
      [tpTicket, getTicket, hex64()]
    );

  const customer = (client: Client) =>
    one<{ row_id: string }>(
      client,
      `INSERT INTO openbeatz.ob_customer (tenant_key, display_name)
       VALUES (current_setting('app.tenant_key'), 'Synthetic customer') RETURNING row_id`
    ).then((row) => row.row_id);

  const linkCustomer = (client: Client, customerRowId: string, recordRowId: string) =>
    client.query(
      `INSERT INTO openbeatz_link.ob_customer_source_link
         (tenant_key, customer_row_id, source_record_row_id, link_method, evidence_reference, linked_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, 'manual_verified', 'test:synthetic', now())`,
      [customerRowId, recordRowId]
    );

  const event = (client: Client) =>
    one<{ row_id: string }>(
      client,
      `INSERT INTO openbeatz.ob_event (tenant_key, display_name, event_kind)
       VALUES (current_setting('app.tenant_key'), 'Synthetic event', 'other') RETURNING row_id`
    ).then((row) => row.row_id);

  const linkEvent = (client: Client, eventRowId: string, recordRowId: string, method: Method) =>
    client.query(
      `INSERT INTO openbeatz_link.ob_event_source_link
         (tenant_key, event_row_id, source_record_row_id, link_method, evidence_reference, linked_at)
       VALUES (current_setting('app.tenant_key'), $1, $2, $3, $4, now())`,
      [eventRowId, recordRowId, method, method === "manual_verified" ? "test:synthetic" : null]
    );

  const hasLink = (
    client: Client,
    recordRowId: string,
    resolution: string,
    kind: "customer" | "event" | "item",
    master: string
  ) =>
    one<{ found: boolean }>(
      client,
      "SELECT openbeatz_link.has_master_link(current_setting('app.tenant_key'), $1, $2, $3, $4) AS found",
      [recordRowId, resolution, kind, master]
    ).then((row) => row.found);

  /** TicketPAY order ← ticket =bridge= GET ticket ← assignment ← transaction ← position. */
  const chain = async (client: Client) => {
    const order = await record(client, "ticketpay:shop_orders");
    const tpTicket = await record(client, "ticketpay:tickets");
    const getTicket = await record(client, "get:tickets");
    const assignment = await record(client, "get:tag_assignments");
    const transaction = await record(client, "get:transactions");
    const position = await record(client, "get:transaction_items");
    const project = await record(client, "get:projects");
    await relate(client, tpTicket, order, "order");
    await bridge(client, tpTicket, getTicket);
    await relate(client, assignment, getTicket, "ticket");
    await relate(client, transaction, assignment, "tag_session");
    await relate(client, position, transaction, "transaction");
    await relate(client, transaction, project, "event");
    return { order, tpTicket, getTicket, assignment, transaction, position, project };
  };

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
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${scratchName}`);
    await admin?.end();
  });

  it("proves the buyer of a GET transaction over chip session, ticket, bridge and order", async () => {
    await writer(async (client) => {
      const path = await chain(client);
      const buyer = await customer(client);
      await linkCustomer(client, buyer, path.order);
      // 4 hops: transaction → assignment → GET ticket → TicketPAY ticket → order.
      expect(await hasLink(client, path.transaction, "manual_verified", "customer", buyer)).toBe(
        true
      );
      expect(await hasLink(client, path.getTicket, "manual_verified", "customer", buyer)).toBe(
        true
      );
      // A position would need 5 hops to the order: not allowed.
      expect(await hasLink(client, path.position, "manual_verified", "customer", buyer)).toBe(
        false
      );
      // The manual link is no source-verified proof, and the rule tier accepts it.
      expect(await hasLink(client, path.transaction, "source_verified", "customer", buyer)).toBe(
        false
      );
      expect(await hasLink(client, path.transaction, "rule_verified", "customer", buyer)).toBe(
        true
      );
    });
  });

  it("lets a position reach a holder link on the bridged TicketPAY ticket in four hops", async () => {
    await writer(async (client) => {
      const path = await chain(client);
      const holder = await customer(client);
      await linkCustomer(client, holder, path.tpTicket);
      expect(await hasLink(client, path.position, "manual_verified", "customer", holder)).toBe(
        true
      );
    });
  });

  it("follows the event of a position over its transaction with the tier of every hop", async () => {
    await writer(async (client) => {
      const path = await chain(client);
      const edition = await event(client);
      await linkEvent(client, edition, path.project, "source_verified");
      expect(await hasLink(client, path.position, "source_verified", "event", edition)).toBe(true);
      expect(await hasLink(client, path.position, "manual_verified", "event", edition)).toBe(false);

      const manualPath = await chain(client);
      const other = await event(client);
      await linkEvent(client, other, manualPath.project, "source_verified");
      await client.query(
        `UPDATE openbeatz_link.ob_source_relation
            SET relation_method = 'manual_verified', evidence_reference = 'test:synthetic'
          WHERE from_source_record_row_id = $1 AND relation_kind = 'transaction'`,
        [manualPath.position]
      );
      expect(await hasLink(client, manualPath.position, "source_verified", "event", other)).toBe(
        false
      );
      expect(await hasLink(client, manualPath.position, "manual_verified", "event", other)).toBe(
        true
      );
    });
  });

  it("stops at inactive hops and at paths outside the whitelist", async () => {
    await writer(async (client) => {
      const path = await chain(client);
      const buyer = await customer(client);
      await linkCustomer(client, buyer, path.order);
      await client.query(
        `UPDATE openbeatz_link.ob_source_relation SET relation_status = 'rejected'
          WHERE from_source_record_row_id = $1 AND relation_kind = 'tag_session'`,
        [path.transaction]
      );
      expect(await hasLink(client, path.transaction, "manual_verified", "customer", buyer)).toBe(
        false
      );

      // A customer on the project is not reachable over the event path.
      const second = await chain(client);
      const projectCustomer = await customer(client);
      await linkCustomer(client, projectCustomer, second.project);
      expect(
        await hasLink(client, second.position, "manual_verified", "customer", projectCustomer)
      ).toBe(false);
    });
  });

  it("keeps the one-hop rule of the master kind", async () => {
    await writer(async (client) => {
      const ticket = await record(client, "ticketpay:tickets");
      const tpEvent = await record(client, "ticketpay:events");
      await relate(client, ticket, tpEvent, "event");
      const edition = await event(client);
      await linkEvent(client, edition, tpEvent, "source_verified");
      expect(await hasLink(client, ticket, "source_verified", "event", edition)).toBe(true);
      expect(await hasLink(client, tpEvent, "source_verified", "event", edition)).toBe(true);
    });
  });

  it("accepts tag_session only from a GET transaction to a GET tag assignment", async () => {
    await expect(
      writer(async (client) => {
        const transaction = await record(client, "get:transactions");
        const ticket = await record(client, "get:tickets");
        await relate(client, transaction, ticket, "tag_session");
      })
    ).rejects.toThrow(/tag_session relation/);
  });

  it("rejects bridges and event links that put bridged tickets into two events", async () => {
    const setup = async (client: Client) => {
      const tpTicket = await record(client, "ticketpay:tickets");
      const tpEvent = await record(client, "ticketpay:events");
      const getTicket = await record(client, "get:tickets");
      const project = await record(client, "get:projects");
      await relate(client, tpTicket, tpEvent, "event");
      await relate(client, getTicket, project, "event");
      const first = await event(client);
      const second = await event(client);
      return { tpTicket, tpEvent, getTicket, project, first, second };
    };
    await expect(
      writer(async (client) => {
        const s = await setup(client);
        await linkEvent(client, s.first, s.tpEvent, "source_verified");
        await linkEvent(client, s.second, s.project, "source_verified");
        await bridge(client, s.tpTicket, s.getTicket);
      })
    ).rejects.toThrow(/same canonical event/);
    await expect(
      writer(async (client) => {
        const s = await setup(client);
        await linkEvent(client, s.first, s.tpEvent, "source_verified");
        await bridge(client, s.tpTicket, s.getTicket);
        await linkEvent(client, s.second, s.project, "source_verified");
      })
    ).rejects.toThrow(/same canonical event/);
    await writer(async (client) => {
      const s = await setup(client);
      await linkEvent(client, s.first, s.tpEvent, "source_verified");
      await bridge(client, s.tpTicket, s.getTicket);
      await linkEvent(client, s.first, s.project, "manual_verified");
    });
  });

  it("stores chip sessions with consistent kinds and records", async () => {
    await writer(async (client) => {
      const path = await chain(client);
      await client.query(
        `INSERT INTO openbeatz.ob_chip_session
           (tenant_key, tag_session_hmac, project_source_record_row_id, session_kind,
            primary_assignment_record_row_id, primary_ticket_record_row_id, bridged_ticket_record_row_id,
            assignment_count, ticket_count, transaction_count)
         VALUES (current_setting('app.tenant_key'), $1, $2, 'ticket', $3, $4, $5, 1, 1, 1)`,
        [hex64(), path.project, path.assignment, path.getTicket, path.tpTicket]
      );
    });
    await expect(
      writer(async (client) => {
        const path = await chain(client);
        await client.query(
          `INSERT INTO openbeatz.ob_chip_session
             (tenant_key, tag_session_hmac, project_source_record_row_id, session_kind,
              primary_assignment_record_row_id)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'ticket', $3)`,
          [hex64(), path.project, path.assignment]
        );
      })
    ).rejects.toThrow(/ob_chip_session_kind_refs_valid/);
    await expect(
      writer(async (client) => {
        const path = await chain(client);
        await client.query(
          `INSERT INTO openbeatz.ob_chip_session
             (tenant_key, tag_session_hmac, project_source_record_row_id, session_kind)
           VALUES (current_setting('app.tenant_key'), $1, $2, 'unassigned')`,
          [hex64(), path.transaction]
        );
      })
    ).rejects.toThrow(/get:projects/);
  });
});

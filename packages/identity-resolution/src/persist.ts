import { createHash, randomUUID } from "node:crypto";

import type { Pseudonymizer } from "@openbeatz/source-store-loader";
import type { Pool, PoolClient } from "pg";

import type { PriorEdge, PriorState, RunResult } from "./engine.js";
import { keyUse } from "./keys.js";
import type { PriorCustomer } from "./mapping.js";
import {
  type CannotLink,
  type CannotLinkReason,
  type Edge,
  type EdgeDecision,
  type GuardReason,
  type IdentityRole,
  type IdentitySourceSystem,
  type Observation,
  type ReviewStatus,
  type RuleId
} from "./model.js";
import { NORMALIZER_VERSION } from "./normalize.js";

/**
 * Persistence of a run into the OpenBeatz Store (migration 0006). Only HMAC
 * keys, quality flags, structure and decisions are written; normalized
 * values never leave the process.
 */
export interface PersistDependencies {
  readonly tenantKey: string;
  /** Source-record pseudonymizer (store secret): same `source_record_hmac` as the loader. */
  readonly pseudonyms: Pseudonymizer;
  /** Identity-secret HMAC for revision hashes. */
  readonly revisionHash: (label: string, value: string) => string;
  readonly batchSize?: number;
  /**
   * Full rebuild (default): active observations that the input no longer
   * yields (record gone, personalization removed, person data deleted) are
   * superseded together with their run-owned customer links. Set `false`
   * only for a deliberately partial input (narrower export window); the stale
   * observations are then kept and counted as `observationsMissing`.
   */
  readonly retireMissing?: boolean;
}

export interface StoredObservation {
  readonly rowId: string;
  readonly sourceObservationRowId: string;
  readonly role: IdentityRole;
  readonly sourceRecordRowId: string;
}

export interface StoredLink {
  readonly rowId: string;
  readonly customerRowId: string;
  readonly linkMethod: string;
  readonly memberRowId: string | null;
  /** `null` for links the matcher did not write (manual or other source-verified links). */
  readonly identityRole: IdentityRole | null;
}

export interface StoredCluster {
  readonly rowId: string;
  readonly generation: number;
  readonly customerRowId: string;
  readonly verification: string;
  /** Observation key → member row id. */
  readonly members: ReadonlyMap<string, string>;
  /** Observation row ids of the members, to detect superseded observations. */
  readonly memberObservationRows: ReadonlySet<string>;
}

export interface StoredState {
  readonly prior: PriorState;
  readonly activeObservations: ReadonlyMap<string, StoredObservation>;
  /** Row id → observation key for every observation, active or not. */
  readonly observationKeys: ReadonlyMap<string, string>;
  readonly edgeRows: ReadonlyMap<string, { rowId: string; aRow: string; bRow: string }>;
  readonly cannotLinkPairs: ReadonlySet<string>;
  readonly clusters: readonly StoredCluster[];
  readonly generation: number;
  /** Active customer links by source record row id. */
  readonly links: ReadonlyMap<string, StoredLink>;
  /** `${customer row id}|${source record row id}` of links a human rejected. */
  readonly rejectedLinks: ReadonlySet<string>;
  readonly identities: ReadonlyMap<string, { rowId: string; customerRowId: string }>;
}

export interface PersistSummary {
  readonly runRowId: string;
  readonly sourceRecordsUpserted: number;
  readonly observationsInserted: number;
  readonly observationsReused: number;
  readonly observationsSuperseded: number;
  /** Active observations the input no longer yields and that were superseded (full rebuild). */
  readonly observationsRetired: number;
  /** Same, kept because the run was partial (`retireMissing: false`). */
  readonly observationsMissing: number;
  readonly keysInserted: number;
  readonly keyStats: number;
  readonly edgesInserted: number;
  readonly edgesSuperseded: number;
  readonly cannotLinksInserted: number;
  readonly customersCreated: number;
  readonly customersMerged: number;
  readonly clustersCreated: number;
  readonly clustersRetired: number;
  readonly linksWritten: number;
  /** Records whose manual or other non-matcher link was left untouched. */
  readonly linksKeptForeign: number;
  /** Records whose target customer a human had rejected; the previous link stays. */
  readonly linksKeptRejected: number;
  readonly identitiesWritten: number;
  readonly mergeLogEntries: number;
  readonly relationsWritten: number;
  readonly bridgesWritten: number;
  readonly generation: number;
}

export const withTenant = async <T>(
  pool: Pool,
  tenantKey: string,
  work: (client: PoolClient) => Promise<T>
): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_key', $1, true)", [tenantKey]);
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

const edgeKey = (a: string, b: string, rule: string): string => `${a}|${b}|${rule}`;
const orderedKeys = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

/** Reads what the store holds for the tenant (inside a tenant transaction). */
export const loadStoredState = async (
  client: PoolClient,
  tenantKey: string
): Promise<StoredState> => {
  const observationRows = await client.query<{
    row_id: string;
    key: string;
    status: string;
    role: IdentityRole;
    source_record_row_id: string;
    source_observation_row_id: string;
  }>(
    `SELECT o.row_id, o.role || ':' || r.source_record_hmac AS key, o.status, o.role, o.source_record_row_id,
            o.source_observation_row_id
       FROM openbeatz_identity.ob_identity_observation o
       JOIN openbeatz_link.ob_source_record r ON r.tenant_key = o.tenant_key AND r.row_id = o.source_record_row_id
      WHERE o.tenant_key = $1`,
    [tenantKey]
  );
  const observationKeys = new Map<string, string>();
  const activeObservations = new Map<string, StoredObservation>();
  const erased = new Set<string>();
  for (const row of observationRows.rows) {
    observationKeys.set(row.row_id, row.key);
    if (row.status === "erased") erased.add(row.key);
    if (row.status === "active")
      activeObservations.set(row.key, {
        rowId: row.row_id,
        sourceObservationRowId: row.source_observation_row_id,
        role: row.role,
        sourceRecordRowId: row.source_record_row_id
      });
  }
  const customers = await client.query<{
    row_id: string;
    customer_no: string;
    status: PriorCustomer["status"];
    merged_into_row_id: string | null;
    has_sso: boolean;
  }>(
    `SELECT c.row_id, c.customer_no::text, c.status, c.merged_into_row_id,
            EXISTS (SELECT 1 FROM openbeatz.ob_customer_identity i
                     WHERE i.tenant_key = c.tenant_key AND i.customer_row_id = c.row_id AND i.status = 'active') AS has_sso
       FROM openbeatz.ob_customer c WHERE c.tenant_key = $1`,
    [tenantKey]
  );
  const links = await client.query<{
    row_id: string;
    customer_row_id: string;
    source_record_row_id: string;
    link_method: string;
    link_status: string;
    identity_member_row_id: string | null;
    identity_role: IdentityRole | null;
    key: string | null;
  }>(
    `SELECT l.row_id, l.customer_row_id, l.source_record_row_id, l.link_method, l.link_status,
            l.identity_member_row_id, l.identity_role,
            CASE WHEN l.identity_role IS NULL THEN NULL ELSE l.identity_role || ':' || r.source_record_hmac END AS key
       FROM openbeatz_link.ob_customer_source_link l
       JOIN openbeatz_link.ob_source_record r ON r.tenant_key = l.tenant_key AND r.row_id = l.source_record_row_id
      WHERE l.tenant_key = $1 AND l.link_status IN ('active', 'rejected')`,
    [tenantKey]
  );
  const assignment = new Map<string, string>();
  const linkMap = new Map<string, StoredLink>();
  const rejectedLinks = new Set<string>();
  for (const row of links.rows) {
    if (row.link_status === "rejected") {
      rejectedLinks.add(`${row.customer_row_id}|${row.source_record_row_id}`);
      continue;
    }
    if (row.key !== null) assignment.set(row.key, row.customer_row_id);
    linkMap.set(row.source_record_row_id, {
      rowId: row.row_id,
      customerRowId: row.customer_row_id,
      linkMethod: row.link_method,
      memberRowId: row.identity_member_row_id,
      identityRole: row.identity_role
    });
  }
  const edges = await client.query<{
    row_id: string;
    a_observation_row_id: string;
    b_observation_row_id: string;
    rule_id: RuleId;
    decision: EdgeDecision;
    guard_reason: GuardReason | null;
    review_status: ReviewStatus | null;
    review_priority: number | null;
    matched_key_domains: string[];
    reviewed_by: string | null;
    reviewed_at: Date | null;
    evidence_reference: string | null;
  }>(
    `SELECT row_id, a_observation_row_id, b_observation_row_id, rule_id, decision, guard_reason, review_status,
            review_priority, matched_key_domains, reviewed_by, reviewed_at, evidence_reference
       FROM openbeatz_identity.ob_identity_edge WHERE tenant_key = $1 AND status = 'active'`,
    [tenantKey]
  );
  const priorEdges: PriorEdge[] = [];
  const edgeRows = new Map<string, { rowId: string; aRow: string; bRow: string }>();
  for (const row of edges.rows) {
    const aKey = observationKeys.get(row.a_observation_row_id);
    const bKey = observationKeys.get(row.b_observation_row_id);
    if (aKey === undefined || bKey === undefined) continue;
    const [a, b] = orderedKeys(aKey, bKey);
    priorEdges.push({
      a,
      b,
      rule: row.rule_id,
      decision: row.decision,
      guardReason: row.guard_reason,
      reviewStatus: row.review_status,
      reviewPriority: row.review_priority,
      matchedKeyDomains: row.matched_key_domains,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      evidenceReference: row.evidence_reference
    });
    edgeRows.set(edgeKey(a, b, row.rule_id), {
      rowId: row.row_id,
      aRow: row.a_observation_row_id,
      bRow: row.b_observation_row_id
    });
  }
  const cannotLinkRows = await client.query<{
    a_observation_row_id: string;
    b_observation_row_id: string;
    reason: CannotLinkReason;
    evidence_reference: string;
  }>(
    `SELECT a_observation_row_id, b_observation_row_id, reason, evidence_reference
       FROM openbeatz_identity.ob_identity_cannot_link WHERE tenant_key = $1`,
    [tenantKey]
  );
  const cannotLinks: CannotLink[] = [];
  const cannotLinkPairs = new Set<string>();
  for (const row of cannotLinkRows.rows) {
    const aKey = observationKeys.get(row.a_observation_row_id);
    const bKey = observationKeys.get(row.b_observation_row_id);
    if (aKey === undefined || bKey === undefined) continue;
    const [a, b] = orderedKeys(aKey, bKey);
    cannotLinks.push({ a, b, reason: row.reason, evidenceReference: row.evidence_reference });
    cannotLinkPairs.add(`${a}|${b}`);
  }
  const clusterRows = await client.query<{
    row_id: string;
    generation: number;
    customer_row_id: string;
    verification: string;
    member_row_id: string | null;
    observation_row_id: string | null;
  }>(
    `SELECT c.row_id, c.generation, c.customer_row_id, c.verification, m.row_id AS member_row_id, m.observation_row_id
       FROM openbeatz_identity.ob_identity_cluster c
       LEFT JOIN openbeatz_identity.ob_identity_cluster_member m
         ON m.tenant_key = c.tenant_key AND m.cluster_row_id = c.row_id AND m.status = 'active'
      WHERE c.tenant_key = $1 AND c.retired_in_run_row_id IS NULL`,
    [tenantKey]
  );
  const clusterMap = new Map<
    string,
    {
      rowId: string;
      generation: number;
      customerRowId: string;
      verification: string;
      members: Map<string, string>;
      memberObservationRows: Set<string>;
    }
  >();
  for (const row of clusterRows.rows) {
    const cluster = clusterMap.get(row.row_id) ?? {
      rowId: row.row_id,
      generation: row.generation,
      customerRowId: row.customer_row_id,
      verification: row.verification,
      members: new Map<string, string>(),
      memberObservationRows: new Set<string>()
    };
    if (row.member_row_id !== null && row.observation_row_id !== null) {
      const key = observationKeys.get(row.observation_row_id);
      if (key !== undefined) cluster.members.set(key, row.member_row_id);
      cluster.memberObservationRows.add(row.observation_row_id);
    }
    clusterMap.set(row.row_id, cluster);
  }
  const generation = await client.query<{ generation: number | null }>(
    `SELECT MAX(generation) AS generation FROM openbeatz_identity.ob_identity_cluster WHERE tenant_key = $1`,
    [tenantKey]
  );
  const identityRows = await client.query<{
    row_id: string;
    customer_row_id: string;
    identity_hmac: string;
  }>(
    `SELECT row_id, customer_row_id, identity_hmac FROM openbeatz.ob_customer_identity
      WHERE tenant_key = $1 AND status = 'active'`,
    [tenantKey]
  );
  return {
    prior: {
      customers: customers.rows.map((row) => ({
        id: row.row_id,
        customerNo: Number(row.customer_no),
        status: row.status,
        mergedInto: row.merged_into_row_id,
        hasSso: row.has_sso
      })),
      assignment,
      edges: priorEdges,
      cannotLinks,
      erased
    },
    activeObservations,
    observationKeys,
    edgeRows,
    cannotLinkPairs,
    clusters: [...clusterMap.values()],
    generation: generation.rows[0]?.generation ?? 0,
    links: linkMap,
    rejectedLinks,
    identities: new Map(
      identityRows.rows.map((row) => [
        row.identity_hmac,
        { rowId: row.row_id, customerRowId: row.customer_row_id }
      ])
    )
  };
};

/**
 * Store context for the engine: the canonical `ob_event` of each source event
 * (manual event links, for G5 across TicketPAY and GET) and the item kind of
 * each TicketPAY product (item links, for "admission tickets only" in G5).
 */
export const loadResolutionContext = async (
  client: PoolClient,
  tenantKey: string,
  pseudonyms: Pseudonymizer,
  events: { readonly ticketpay: readonly string[]; readonly get: readonly string[] }
): Promise<{
  canonicalEvents: Map<string, string>;
  itemKindByProductHmac: Map<string, string>;
}> => {
  const byHmac = new Map<string, string>();
  for (const id of new Set(events.ticketpay))
    byHmac.set(
      `ticketpay:events|${pseudonyms.hmac("source:ticketpay:events", id)}`,
      `ticketpay:${id}`
    );
  for (const id of new Set(events.get))
    byHmac.set(`get:projects|${pseudonyms.hmac("source:get:projects", id)}`, `get:${id}`);
  const canonicalEvents = new Map<string, string>();
  if (byHmac.size > 0) {
    const linked = await client.query<{
      source_resource: string;
      source_record_hmac: string;
      event_row_id: string;
    }>(
      `SELECT r.source_resource, r.source_record_hmac, l.event_row_id
         FROM openbeatz_link.ob_source_record r
         JOIN openbeatz_link.ob_event_source_link l
           ON l.tenant_key = r.tenant_key AND l.source_record_row_id = r.row_id AND l.link_status = 'active'
        WHERE r.tenant_key = $1 AND r.source_resource IN ('ticketpay:events', 'get:projects')
          AND r.source_resource || '|' || r.source_record_hmac = ANY($2::text[])`,
      [tenantKey, [...byHmac.keys()]]
    );
    for (const row of linked.rows) {
      const eventKey = byHmac.get(`${row.source_resource}|${row.source_record_hmac}`);
      if (eventKey !== undefined) canonicalEvents.set(eventKey, `event:${row.event_row_id}`);
    }
  }
  const items = await client.query<{ source_record_hmac: string; item_kind: string }>(
    `SELECT r.source_record_hmac, i.item_kind
       FROM openbeatz_link.ob_source_record r
       JOIN openbeatz_link.ob_item_source_link l
         ON l.tenant_key = r.tenant_key AND l.source_record_row_id = r.row_id AND l.link_status = 'active'
       JOIN openbeatz.ob_item i ON i.tenant_key = l.tenant_key AND i.row_id = l.item_row_id
      WHERE r.tenant_key = $1 AND r.source_resource = 'ticketpay:products'`,
    [tenantKey]
  );
  return {
    canonicalEvents,
    itemKindByProductHmac: new Map(items.rows.map((row) => [row.source_record_hmac, row.item_kind]))
  };
};

type Column = readonly [name: string, type: string];

/** Inserts rows through `jsonb_to_recordset` in chunks; values are bound, never interpolated. */
const insertRows = async (
  client: PoolClient,
  table: string,
  columns: readonly Column[],
  rows: readonly Readonly<Record<string, unknown>>[],
  options: { readonly suffix?: string; readonly batchSize?: number } = {}
): Promise<number> => {
  if (rows.length === 0) return 0;
  const names = columns.map(([name]) => name).join(", ");
  const definition = columns.map(([name, type]) => `${name} ${type}`).join(", ");
  const size = options.batchSize ?? 2_000;
  let written = 0;
  for (let index = 0; index < rows.length; index += size) {
    const chunk = rows.slice(index, index + size);
    const result = await client.query(
      `INSERT INTO ${table} (${names})
       SELECT ${names} FROM jsonb_to_recordset($1::jsonb) AS x(${definition}) ${options.suffix ?? ""}`,
      [JSON.stringify(chunk)]
    );
    written += result.rowCount ?? 0;
  }
  return written;
};

interface SourceRecordRef {
  readonly system: IdentitySourceSystem;
  readonly resource: string;
  readonly hmac: string;
  readonly observedAt: string;
}

const recordKey = (resource: string, hmac: string): string => `${resource}|${hmac}`;

/** Upserts pseudonymous source records (same HMAC construction as the loader). */
const upsertSourceRecords = async (
  client: PoolClient,
  tenantKey: string,
  records: readonly SourceRecordRef[]
): Promise<Map<string, string>> => {
  const unique = new Map<string, SourceRecordRef>();
  for (const record of records) {
    const key = recordKey(record.resource, record.hmac);
    const existing = unique.get(key);
    if (existing === undefined || existing.observedAt < record.observedAt) unique.set(key, record);
  }
  const ids = new Map<string, string>();
  const list = [...unique.values()];
  for (let index = 0; index < list.length; index += 2_000) {
    const chunk = list.slice(index, index + 2_000).map((record) => ({
      tenant_key: tenantKey,
      source_system: record.system,
      source_resource: record.resource,
      source_record_hmac: record.hmac,
      observed_at: record.observedAt
    }));
    await client.query(
      `INSERT INTO openbeatz_link.ob_source_record
         (tenant_key, source_system, source_resource, source_record_hmac, first_observed_at, last_observed_at)
       SELECT tenant_key, source_system, source_resource, source_record_hmac, observed_at, observed_at
         FROM jsonb_to_recordset($1::jsonb)
           AS x(tenant_key text, source_system text, source_resource text, source_record_hmac text, observed_at timestamptz)
       ON CONFLICT (tenant_key, source_system, source_resource, source_record_hmac)
       DO UPDATE SET last_observed_at = EXCLUDED.last_observed_at
       WHERE openbeatz_link.ob_source_record.last_observed_at < EXCLUDED.last_observed_at`,
      [JSON.stringify(chunk)]
    );
    // Unchanged rows are not rewritten (no bloat); their ids are looked up instead.
    const found = await client.query<{
      row_id: string;
      source_resource: string;
      source_record_hmac: string;
    }>(
      `SELECT r.row_id, r.source_resource, r.source_record_hmac
         FROM openbeatz_link.ob_source_record r
         JOIN jsonb_to_recordset($2::jsonb) AS x(source_system text, source_resource text, source_record_hmac text)
           ON r.source_system = x.source_system AND r.source_resource = x.source_resource
          AND r.source_record_hmac = x.source_record_hmac
        WHERE r.tenant_key = $1`,
      [tenantKey, JSON.stringify(chunk)]
    );
    for (const row of found.rows)
      ids.set(recordKey(row.source_resource, row.source_record_hmac), row.row_id);
  }
  return ids;
};

const startImportRun = async (
  client: PoolClient,
  tenantKey: string,
  system: IdentitySourceSystem | "combined"
): Promise<string> => {
  const scope = createHash("sha256")
    .update(JSON.stringify({ job: "identity-resolution", system, normalizer: NORMALIZER_VERSION }))
    .digest("hex");
  const result = await client.query<{ row_id: string }>(
    `INSERT INTO openbeatz_sync.ob_import_run (tenant_key, source_system, source_scope_hash, fence, status, started_at)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(fence), 0) + 1 FROM openbeatz_sync.ob_import_run
                           WHERE tenant_key = $1 AND source_system = $2 AND source_scope_hash = $3),
             'running', clock_timestamp())
     RETURNING row_id`,
    [tenantKey, system, scope]
  );
  return result.rows[0]?.row_id as string;
};

const finishImportRuns = async (
  client: PoolClient,
  tenantKey: string,
  runIds: readonly string[]
): Promise<void> => {
  await client.query(
    `UPDATE openbeatz_sync.ob_import_run
        SET status = 'published', finished_at = clock_timestamp(), published_at = clock_timestamp()
      WHERE tenant_key = $1 AND row_id = ANY($2::uuid[])`,
    [tenantKey, runIds]
  );
};

/**
 * Revision of an observation: everything that was derived from the source, as
 * an identity HMAC. The parent's revision is part of it, so a child is
 * rewritten whenever its parent gets a new row (its `parent_observation_row_id`
 * never points at a superseded parent).
 */
export const observationRevision = (
  observation: Observation,
  revisionHash: PersistDependencies["revisionHash"],
  parentRevision: string | null = null
): string =>
  revisionHash(
    "identity-observation",
    JSON.stringify({
      v: NORMALIZER_VERSION,
      role: observation.role,
      keys: [...observation.keys.entries()].sort(([left], [right]) => (left < right ? -1 : 1)),
      flags: [...observation.flags].sort(),
      admitted: observation.admitted,
      barcode: observation.admissionBarcodeHmac,
      parent: observation.parentKey,
      parentRevision,
      event: observation.eventKey,
      phone: observation.phone?.type ?? null
    })
  );

const eventRecordOf = (
  eventKey: string | null,
  pseudonyms: Pseudonymizer
): { system: IdentitySourceSystem; resource: string; hmac: string } | null => {
  if (eventKey === null) return null;
  const [system, id] = [
    eventKey.slice(0, eventKey.indexOf(":")),
    eventKey.slice(eventKey.indexOf(":") + 1)
  ];
  if (system === "ticketpay")
    return {
      system: "ticketpay",
      resource: "ticketpay:events",
      hmac: pseudonyms.hmac("source:ticketpay:events", id)
    };
  if (system === "get")
    return {
      system: "get",
      resource: "get:projects",
      hmac: pseudonyms.hmac("source:get:projects", id)
    };
  return null;
};

const ROLE_ORDER: readonly IdentityRole[] = [
  "buyer",
  "sso_account",
  "holder",
  "get_holder",
  "chip_user"
];

/**
 * Writes one run in a single tenant transaction: source records and
 * revisions, observations and keys, key stats, the decision log, cannot-links,
 * customers (create/merge), clusters and members, customer links, SSO
 * identities, the merge log and the structural relations and bridges.
 */
export const persistRun = async (
  client: PoolClient,
  dependencies: PersistDependencies,
  result: RunResult,
  stored: StoredState
): Promise<PersistSummary> => {
  const tenantKey = dependencies.tenantKey;
  const pseudonyms = dependencies.pseudonyms;
  const now = new Date().toISOString();
  const observations = [...result.extraction.observations].sort(
    (left, right) =>
      ROLE_ORDER.indexOf(left.role) - ROLE_ORDER.indexOf(right.role) ||
      (left.key < right.key ? -1 : 1)
  );

  // ── runs ──────────────────────────────────────────────────────────────────
  const runRowId = await startImportRun(client, tenantKey, "combined");
  const systemRuns = new Map<IdentitySourceSystem, string>();
  for (const system of new Set(observations.map((observation) => observation.sourceSystem)))
    systemRuns.set(system, await startImportRun(client, tenantKey, system));

  // ── source records (observations, events, structural chain) ──────────────
  const records: SourceRecordRef[] = [];
  for (const observation of observations) {
    records.push({
      system: observation.sourceSystem,
      resource: observation.sourceResource,
      hmac: observation.sourceHmac,
      observedAt: observation.observedAt
    });
    const eventRecord = eventRecordOf(observation.eventKey, pseudonyms);
    if (eventRecord !== null) records.push({ ...eventRecord, observedAt: observation.observedAt });
    for (const reference of chainRecords(observation, pseudonyms))
      records.push({ ...reference, observedAt: observation.observedAt });
  }
  const recordIds = await upsertSourceRecords(client, tenantKey, records);
  const recordOf = (resource: string, hmac: string): string => {
    const id = recordIds.get(recordKey(resource, hmac));
    if (id === undefined) throw new Error(`Source record ${resource} was not written`);
    return id;
  };

  // ── source revisions ─────────────────────────────────────────────────────
  const revisions = new Map<string, string>();
  // Parents (buyer, holder) come first in ROLE_ORDER, so their revision is known.
  const revisionRows = observations.map((observation) => {
    const revision = observationRevision(
      observation,
      dependencies.revisionHash,
      observation.parentKey === null ? null : (revisions.get(observation.parentKey) ?? null)
    );
    revisions.set(observation.key, revision);
    return {
      tenant_key: tenantKey,
      source_record_row_id: recordOf(observation.sourceResource, observation.sourceHmac),
      import_run_row_id: systemRuns.get(observation.sourceSystem),
      source_system: observation.sourceSystem,
      source_resource: observation.sourceResource,
      source_revision_hash: revision,
      projection_hash: revision,
      observed_at: observation.observedAt
    };
  });
  await insertRows(
    client,
    "openbeatz_link.ob_source_observation",
    [
      ["tenant_key", "text"],
      ["source_record_row_id", "uuid"],
      ["import_run_row_id", "uuid"],
      ["source_system", "text"],
      ["source_resource", "text"],
      ["source_revision_hash", "text"],
      ["projection_hash", "text"],
      ["observed_at", "timestamptz"]
    ],
    revisionRows,
    { suffix: "ON CONFLICT (tenant_key, source_record_row_id, source_revision_hash) DO NOTHING" }
  );
  const revisionIds = new Map<string, string>();
  for (let index = 0; index < revisionRows.length; index += 2_000) {
    const chunk = revisionRows
      .slice(index, index + 2_000)
      .map((row) => ({ r: row.source_record_row_id, h: row.source_revision_hash }));
    const found = await client.query<{
      row_id: string;
      source_record_row_id: string;
      source_revision_hash: string;
    }>(
      `SELECT o.row_id, o.source_record_row_id, o.source_revision_hash
         FROM openbeatz_link.ob_source_observation o
         JOIN jsonb_to_recordset($2::jsonb) AS x(r uuid, h text)
           ON o.source_record_row_id = x.r AND o.source_revision_hash = x.h
        WHERE o.tenant_key = $1`,
      [tenantKey, JSON.stringify(chunk)]
    );
    for (const row of found.rows)
      revisionIds.set(`${row.source_record_row_id}|${row.source_revision_hash}`, row.row_id);
  }

  // ── observations ─────────────────────────────────────────────────────────
  const observationRow = new Map<string, string>();
  const inserted: Observation[] = [];
  const supersede: string[] = [];
  for (const observation of observations) {
    const record = recordOf(observation.sourceResource, observation.sourceHmac);
    const revisionRowId = revisionIds.get(`${record}|${revisions.get(observation.key) ?? ""}`);
    if (revisionRowId === undefined) throw new Error("Source revision was not written");
    const existing = stored.activeObservations.get(observation.key);
    if (existing !== undefined && existing.sourceObservationRowId === revisionRowId) {
      observationRow.set(observation.key, existing.rowId);
      continue;
    }
    if (existing !== undefined) supersede.push(existing.rowId);
    observationRow.set(observation.key, randomUUID());
    inserted.push(observation);
  }
  // Full rebuild: what the input no longer yields is superseded, with its run-owned links.
  const byKeyNow = result.extraction.byKey;
  const missing = [...stored.activeObservations.entries()].filter(([key]) => !byKeyNow.has(key));
  const retireMissing = dependencies.retireMissing ?? true;
  const revisedCount = supersede.length;
  const retiredLinks: string[] = [];
  if (retireMissing)
    for (const [, observation] of missing) {
      supersede.push(observation.rowId);
      const link = stored.links.get(observation.sourceRecordRowId);
      if (link !== undefined && link.identityRole === observation.role)
        retiredLinks.push(link.rowId);
    }
  if (supersede.length > 0)
    await client.query(
      `UPDATE openbeatz_identity.ob_identity_observation
          SET status = 'superseded', superseded_at = clock_timestamp()
        WHERE tenant_key = $1 AND row_id = ANY($2::uuid[])`,
      [tenantKey, supersede]
    );
  if (retiredLinks.length > 0)
    await client.query(
      `UPDATE openbeatz_link.ob_customer_source_link
          SET link_status = 'superseded', superseded_at = clock_timestamp()
        WHERE tenant_key = $1 AND row_id = ANY($2::uuid[]) AND link_status = 'active'`,
      [tenantKey, retiredLinks]
    );
  const eventRows = await eventRowIds(client, tenantKey, observations, recordIds, pseudonyms);
  await insertRows(
    client,
    "openbeatz_identity.ob_identity_observation",
    [
      ["row_id", "uuid"],
      ["tenant_key", "text"],
      ["source_record_row_id", "uuid"],
      ["source_observation_row_id", "uuid"],
      ["role", "text"],
      ["event_row_id", "uuid"],
      ["event_source_record_row_id", "uuid"],
      ["admission_barcode_hmac", "text"],
      ["admitted", "boolean"],
      ["parent_observation_row_id", "uuid"],
      ["observed_at", "timestamptz"],
      ["normalizer_version", "integer"],
      ["quality_flags", "text[]"],
      ["phone_type", "text"]
    ],
    inserted.map((observation) => {
      const record = recordOf(observation.sourceResource, observation.sourceHmac);
      const eventRecord = eventRecordOf(observation.eventKey, pseudonyms);
      const eventRecordId =
        eventRecord === null
          ? null
          : (recordIds.get(recordKey(eventRecord.resource, eventRecord.hmac)) ?? null);
      return {
        row_id: observationRow.get(observation.key),
        tenant_key: tenantKey,
        source_record_row_id: record,
        source_observation_row_id: revisionIds.get(
          `${record}|${revisions.get(observation.key) ?? ""}`
        ),
        role: observation.role,
        event_row_id: eventRecordId === null ? null : (eventRows.get(eventRecordId) ?? null),
        event_source_record_row_id: eventRecordId,
        admission_barcode_hmac: observation.admissionBarcodeHmac,
        admitted: observation.admitted,
        parent_observation_row_id:
          observation.parentKey === null
            ? null
            : (observationRow.get(observation.parentKey) ?? null),
        observed_at: observation.observedAt,
        normalizer_version: NORMALIZER_VERSION,
        quality_flags: [...observation.flags].sort(),
        phone_type: observation.phone?.type ?? null
      };
    })
  );
  const keysInserted = await insertRows(
    client,
    "openbeatz_identity.ob_identity_key",
    [
      ["tenant_key", "text"],
      ["observation_row_id", "uuid"],
      ["key_domain", "text"],
      ["key_hmac", "text"],
      ["key_use", "text"],
      ["normalizer_version", "integer"]
    ],
    inserted.flatMap((observation) =>
      [...observation.keys.entries()].map(([domain, hmac]) => ({
        tenant_key: tenantKey,
        observation_row_id: observationRow.get(observation.key),
        key_domain: domain,
        key_hmac: hmac,
        key_use: keyUse(domain),
        normalizer_version: NORMALIZER_VERSION
      }))
    ),
    { batchSize: 5_000 }
  );

  // ── key stats (rewritten per run) ────────────────────────────────────────
  await client.query(`DELETE FROM openbeatz_identity.ob_identity_key_stat WHERE tenant_key = $1`, [
    tenantKey
  ]);
  const keyStats = await insertRows(
    client,
    "openbeatz_identity.ob_identity_key_stat",
    [
      ["tenant_key", "text"],
      ["key_domain", "text"],
      ["key_hmac", "text"],
      ["observation_count", "integer"],
      ["distinct_given", "integer"],
      ["distinct_family", "integer"],
      ["distinct_dob", "integer"],
      ["distinct_event", "integer"],
      ["shared", "boolean"],
      ["group_flag", "boolean"],
      ["hot", "boolean"],
      ["computed_in_run_row_id", "uuid"]
    ],
    [...result.keyStats.values()].map((stat) => ({
      tenant_key: tenantKey,
      key_domain: stat.domain,
      key_hmac: stat.keyHmac,
      observation_count: stat.observationCount,
      distinct_given: stat.distinctGiven,
      distinct_family: stat.distinctFamily,
      distinct_dob: stat.distinctDob,
      distinct_event: stat.distinctEvent,
      shared: stat.shared,
      group_flag: stat.group,
      hot: stat.hot,
      computed_in_run_row_id: runRowId
    })),
    { batchSize: 5_000 }
  );

  // ── edges (append-only decision log) ─────────────────────────────────────
  const edgeRow = new Map<string, string>();
  const edgeInserts: Edge[] = [];
  const unchangedEdges = new Set(result.diff.unchanged);
  const edgeSupersede = new Set<string>();
  for (const edge of result.edges) {
    const id = edgeKey(edge.a, edge.b, edge.rule);
    const previous = stored.edgeRows.get(id);
    const aRow = observationRow.get(edge.a);
    const bRow = observationRow.get(edge.b);
    if (aRow === undefined || bRow === undefined) continue;
    const unchanged =
      previous !== undefined &&
      unchangedEdges.has(edge) &&
      new Set([previous.aRow, previous.bRow]).has(aRow) &&
      new Set([previous.aRow, previous.bRow]).has(bRow);
    if (unchanged) {
      edgeRow.set(id, previous.rowId);
      continue;
    }
    if (previous !== undefined) edgeSupersede.add(previous.rowId);
    edgeRow.set(id, randomUUID());
    edgeInserts.push(edge);
  }
  for (const previous of result.diff.superseded) {
    const row = stored.edgeRows.get(edgeKey(previous.a, previous.b, previous.rule));
    if (row !== undefined) edgeSupersede.add(row.rowId);
  }
  if (edgeSupersede.size > 0)
    await client.query(
      `UPDATE openbeatz_identity.ob_identity_edge
          SET status = 'superseded', superseded_at = clock_timestamp()
        WHERE tenant_key = $1 AND row_id = ANY($2::uuid[]) AND status = 'active'`,
      [tenantKey, [...edgeSupersede]]
    );
  await insertRows(
    client,
    "openbeatz_identity.ob_identity_edge",
    [
      ["row_id", "uuid"],
      ["tenant_key", "text"],
      ["a_observation_row_id", "uuid"],
      ["b_observation_row_id", "uuid"],
      ["rule_id", "text"],
      ["rule_version", "integer"],
      ["matched_key_domains", "text[]"],
      ["decision", "text"],
      ["guard_reason", "text"],
      ["review_status", "text"],
      ["review_priority", "integer"],
      ["reviewed_by", "text"],
      ["reviewed_at", "timestamptz"],
      ["evidence_reference", "text"],
      ["created_in_run_row_id", "uuid"]
    ],
    edgeInserts.map((edge) => {
      const [aRow, bRow] = orderedKeys(
        observationRow.get(edge.a) as string,
        observationRow.get(edge.b) as string
      );
      return {
        row_id: edgeRow.get(edgeKey(edge.a, edge.b, edge.rule)),
        tenant_key: tenantKey,
        a_observation_row_id: aRow,
        b_observation_row_id: bRow,
        rule_id: edge.rule,
        rule_version: edge.ruleVersion,
        matched_key_domains: edge.matchedKeyDomains,
        decision: edge.decision,
        guard_reason: edge.guardReason,
        review_status: edge.reviewStatus,
        review_priority: edge.reviewPriority,
        reviewed_by: edge.reviewedBy ?? null,
        reviewed_at: edge.reviewedAt ?? null,
        evidence_reference: edge.evidenceReference ?? null,
        created_in_run_row_id: runRowId
      };
    })
  );

  // ── cannot-links written by guards (G3) ──────────────────────────────────
  const cannotLinkRow = new Map<string, string>();
  const cannotLinkInserts = result.newCannotLinks
    .filter((link) => !stored.cannotLinkPairs.has(`${link.a}|${link.b}`))
    .filter((link) => observationRow.has(link.a) && observationRow.has(link.b))
    .map((link) => {
      const [aRow, bRow] = orderedKeys(
        observationRow.get(link.a) as string,
        observationRow.get(link.b) as string
      );
      const rowId = randomUUID();
      cannotLinkRow.set(`${link.a}|${link.b}`, rowId);
      return {
        row_id: rowId,
        tenant_key: tenantKey,
        a_observation_row_id: aRow,
        b_observation_row_id: bRow,
        reason: link.reason,
        evidence_reference: `identity-run:${runRowId}`,
        created_by: "identity-resolution"
      };
    });
  const cannotLinksInserted = await insertRows(
    client,
    "openbeatz_identity.ob_identity_cannot_link",
    [
      ["row_id", "uuid"],
      ["tenant_key", "text"],
      ["a_observation_row_id", "uuid"],
      ["b_observation_row_id", "uuid"],
      ["reason", "text"],
      ["evidence_reference", "text"],
      ["created_by", "text"]
    ],
    cannotLinkInserts,
    { suffix: "ON CONFLICT (tenant_key, a_observation_row_id, b_observation_row_id) DO NOTHING" }
  );

  // ── customers ────────────────────────────────────────────────────────────
  const { assignments, merged, log } = result.mapping;
  const { clusters } = result.clusters;
  const byKey = result.extraction.byKey;
  const customerId = new Map<string, string>();
  const newCustomers: { idx: number; customer: string; kind: string; sot: string }[] = [];
  for (const [index, assignment] of assignments.entries()) {
    if (!assignment.isNew) {
      customerId.set(assignment.customer, assignment.customer);
      continue;
    }
    const members = (clusters[index] ?? []).map((member) => byKey.get(member) as Observation);
    const systems = new Set(members.map((member) => member.sourceSystem));
    const sourceOfTruth =
      systems.size === 1 && (systems.has("ticketpay") || systems.has("get"))
        ? ([...systems][0] as string)
        : "mixed";
    newCustomers.push({
      idx: newCustomers.length,
      customer: assignment.customer,
      kind: assignment.kind,
      sot: sourceOfTruth
    });
  }
  // Batched creation; numbers are drawn in input order, so the lowest index gets the lowest number.
  for (let index = 0; index < newCustomers.length; index += 2_000) {
    const chunk = newCustomers.slice(index, index + 2_000);
    const created = await client.query<{ idx: number; row_id: string }>(
      `WITH input AS (
         SELECT x.idx, x.kind, x.sot, nextval('openbeatz.ob_customer_no_seq') AS no
           FROM (SELECT * FROM jsonb_to_recordset($2::jsonb) AS r(idx integer, kind text, sot text) ORDER BY idx) AS x
       ), created AS (
         INSERT INTO openbeatz.ob_customer (tenant_key, customer_no, display_name, customer_kind, status, source_of_truth)
         SELECT $1, input.no, 'Kunde ' || input.no, input.kind, 'active', input.sot FROM input ORDER BY input.idx
         RETURNING row_id, customer_no
       )
       SELECT input.idx, created.row_id FROM created JOIN input ON input.no = created.customer_no`,
      [tenantKey, JSON.stringify(chunk.map(({ idx, kind, sot }) => ({ idx, kind, sot })))]
    );
    for (const row of created.rows)
      customerId.set((newCustomers[row.idx] as { customer: string }).customer, row.row_id);
  }
  const customersCreated = newCustomers.length;
  const resolveCustomer = (id: string): string => customerId.get(id) ?? id;
  if (merged.size > 0)
    await client.query(
      `UPDATE openbeatz.ob_customer c SET status = 'merged', merged_into_row_id = x.survivor
         FROM jsonb_to_recordset($2::jsonb) AS x(other uuid, survivor uuid)
        WHERE c.tenant_key = $1 AND c.row_id = x.other`,
      [
        tenantKey,
        JSON.stringify(
          [...merged].map(([other, survivor]) => ({ other, survivor: resolveCustomer(survivor) }))
        )
      ]
    );

  // ── clusters and members ─────────────────────────────────────────────────
  const storedByMembers = new Map<string, StoredCluster>();
  for (const cluster of stored.clusters)
    storedByMembers.set([...cluster.members.keys()].sort().join("\n"), cluster);
  const keep = new Map<number, StoredCluster>();
  clusters.forEach((members, index) => {
    const candidate = storedByMembers.get([...members].join("\n"));
    if (
      candidate !== undefined &&
      members.every((member) =>
        candidate.memberObservationRows.has(observationRow.get(member) ?? "")
      )
    )
      keep.set(index, candidate);
  });
  const keptIds = new Set([...keep.values()].map((cluster) => cluster.rowId));
  const retired = stored.clusters.filter((cluster) => !keptIds.has(cluster.rowId));
  const changed = retired.length > 0 || keep.size !== clusters.length;
  const generation = changed ? stored.generation + 1 : Math.max(stored.generation, 1);
  if (retired.length > 0) {
    const retiredIds = retired.map((cluster) => cluster.rowId);
    await client.query(
      `UPDATE openbeatz_identity.ob_identity_cluster_member
          SET status = 'superseded', superseded_at = clock_timestamp()
        WHERE tenant_key = $1 AND cluster_row_id = ANY($2::uuid[]) AND status = 'active'`,
      [tenantKey, retiredIds]
    );
    await client.query(
      `UPDATE openbeatz_identity.ob_identity_cluster SET retired_in_run_row_id = $3
        WHERE tenant_key = $1 AND row_id = ANY($2::uuid[])`,
      [tenantKey, retiredIds, runRowId]
    );
  }
  // Members of kept clusters whose observation was superseded are replaced as well.
  const memberRow = new Map<string, string>();
  const clusterRows: Record<string, unknown>[] = [];
  const memberRows: Record<string, unknown>[] = [];
  const clusterUpdates: { id: string; customer: string; verification: string }[] = [];
  for (const [index, members] of clusters.entries()) {
    const assignment = assignments[index];
    if (assignment === undefined) continue;
    const customer = resolveCustomer(assignment.customer);
    const kept = keep.get(index);
    if (kept !== undefined) {
      for (const [key, rowId] of kept.members) memberRow.set(key, rowId);
      if (kept.customerRowId !== customer || kept.verification !== assignment.verification)
        clusterUpdates.push({
          id: kept.rowId,
          customer,
          verification: assignment.verification
        });
      continue;
    }
    const clusterRowId = randomUUID();
    const anchor = anchorMember(members, byKey);
    clusterRows.push({
      row_id: clusterRowId,
      tenant_key: tenantKey,
      generation,
      customer_row_id: customer,
      verification: assignment.verification,
      anchor_observation_row_id: observationRow.get(anchor),
      member_count: members.length,
      created_in_run_row_id: runRowId
    });
    for (const member of members) {
      const rowId = randomUUID();
      memberRow.set(member, rowId);
      const via = result.clusters.joinedVia.get(member);
      memberRows.push({
        row_id: rowId,
        tenant_key: tenantKey,
        cluster_row_id: clusterRowId,
        observation_row_id: observationRow.get(member),
        joined_via_edge_row_id:
          via === undefined ? null : (edgeRow.get(edgeKey(via.a, via.b, via.rule)) ?? null),
        generation
      });
    }
  }
  if (clusterUpdates.length > 0)
    await client.query(
      `UPDATE openbeatz_identity.ob_identity_cluster c
          SET customer_row_id = x.customer, verification = x.verification
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, customer uuid, verification text)
        WHERE c.tenant_key = $1 AND c.row_id = x.id`,
      [tenantKey, JSON.stringify(clusterUpdates)]
    );
  const clustersCreated = await insertRows(
    client,
    "openbeatz_identity.ob_identity_cluster",
    [
      ["row_id", "uuid"],
      ["tenant_key", "text"],
      ["generation", "integer"],
      ["customer_row_id", "uuid"],
      ["verification", "text"],
      ["anchor_observation_row_id", "uuid"],
      ["member_count", "integer"],
      ["created_in_run_row_id", "uuid"]
    ],
    clusterRows
  );
  await insertRows(
    client,
    "openbeatz_identity.ob_identity_cluster_member",
    [
      ["row_id", "uuid"],
      ["tenant_key", "text"],
      ["cluster_row_id", "uuid"],
      ["observation_row_id", "uuid"],
      ["joined_via_edge_row_id", "uuid"],
      ["generation", "integer"]
    ],
    memberRows
  );

  // ── customer source links ────────────────────────────────────────────────
  // Only accepts that were really joined; one blocked by a guard proves nothing.
  const manualMembers = new Map<string, string>();
  for (const edge of result.clusters.honoredManual)
    if (edge.evidenceReference !== undefined && edge.evidenceReference !== null) {
      manualMembers.set(edge.a, edge.evidenceReference);
      manualMembers.set(edge.b, edge.evidenceReference);
    }
  const linkSupersede: string[] = [];
  const linkRows: Record<string, unknown>[] = [];
  let linksKeptForeign = 0;
  let linksKeptRejected = 0;
  for (const [index, members] of clusters.entries()) {
    const assignment = assignments[index];
    if (assignment === undefined) continue;
    const customer = resolveCustomer(assignment.customer);
    for (const member of members) {
      const observation = byKey.get(member) as Observation;
      const record = recordOf(observation.sourceResource, observation.sourceHmac);
      const memberRowId = memberRow.get(member) as string;
      const method =
        observation.role === "sso_account" ||
        (observation.role === "buyer" && observation.keys.has("sso-user:v1"))
          ? "source_verified"
          : manualMembers.has(member)
            ? "manual_verified"
            : "rule_verified";
      const evidence =
        method === "manual_verified"
          ? (manualMembers.get(member) as string)
          : method === "source_verified"
            ? `sso-user:${observation.keys.get("sso-user:v1")?.slice(0, 16) ?? "account"}`
            : `identity-member:${memberRowId}`;
      const existing = stored.links.get(record);
      // A link the matcher did not write (manual or another source) always wins over a rule.
      if (existing !== undefined && existing.identityRole === null) {
        linksKeptForeign += 1;
        continue;
      }
      if (
        existing !== undefined &&
        existing.customerRowId === customer &&
        existing.linkMethod === method &&
        existing.memberRowId === memberRowId
      )
        continue;
      // A human rejected exactly this customer for this record: the old link stays as it is.
      if (stored.rejectedLinks.has(`${customer}|${record}`)) {
        linksKeptRejected += 1;
        continue;
      }
      if (existing !== undefined) linkSupersede.push(existing.rowId);
      linkRows.push({
        tenant_key: tenantKey,
        customer_row_id: customer,
        source_record_row_id: record,
        link_method: method,
        evidence_reference: evidence,
        linked_by: "identity-resolution",
        linked_at: now,
        identity_member_row_id: memberRowId,
        identity_role: observation.role
      });
    }
  }
  if (linkSupersede.length > 0)
    await client.query(
      `UPDATE openbeatz_link.ob_customer_source_link
          SET link_status = 'superseded', superseded_at = clock_timestamp()
        WHERE tenant_key = $1 AND row_id = ANY($2::uuid[]) AND link_status = 'active'`,
      [tenantKey, linkSupersede]
    );
  const linksWritten = await insertRows(
    client,
    "openbeatz_link.ob_customer_source_link",
    [
      ["tenant_key", "text"],
      ["customer_row_id", "uuid"],
      ["source_record_row_id", "uuid"],
      ["link_method", "text"],
      ["evidence_reference", "text"],
      ["linked_by", "text"],
      ["linked_at", "timestamptz"],
      ["identity_member_row_id", "uuid"],
      ["identity_role", "text"]
    ],
    linkRows,
    {
      suffix: `ON CONFLICT ON CONSTRAINT ob_customer_source_link_tenant_customer_source_unique
        DO UPDATE SET link_status = 'active', superseded_at = NULL, link_method = EXCLUDED.link_method,
          evidence_reference = EXCLUDED.evidence_reference, linked_by = EXCLUDED.linked_by,
          linked_at = EXCLUDED.linked_at, identity_member_row_id = EXCLUDED.identity_member_row_id,
          identity_role = EXCLUDED.identity_role
        WHERE openbeatz_link.ob_customer_source_link.link_status <> 'rejected'`
    }
  );

  // ── SSO identities (50011) ───────────────────────────────────────────────
  const seen: { id: string; at: string }[] = [];
  const identityInserts: {
    customer: string;
    hmac: string;
    verified_by: string;
    at: string;
  }[] = [];
  for (const [index, members] of clusters.entries()) {
    const assignment = assignments[index];
    if (assignment === undefined) continue;
    const customer = resolveCustomer(assignment.customer);
    const accounts = members
      .map((member) => byKey.get(member) as Observation)
      .filter((observation) => observation.role === "sso_account");
    for (const account of accounts) {
      const hmac = account.keys.get("sso-user:v1");
      if (hmac === undefined) continue;
      const existing = stored.identities.get(hmac);
      if (existing !== undefined && existing.customerRowId === customer) {
        seen.push({ id: existing.rowId, at: account.observedAt });
        continue;
      }
      identityInserts.push({
        customer,
        hmac,
        verified_by: account.emailVerified ? "sso_login" : "sso_order",
        at: account.observedAt
      });
    }
  }
  if (seen.length > 0)
    await client.query(
      `UPDATE openbeatz.ob_customer_identity i SET last_seen_at = GREATEST(i.last_seen_at, x.at)
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, at timestamptz)
        WHERE i.tenant_key = $1 AND i.row_id = x.id AND i.last_seen_at < x.at`,
      [tenantKey, JSON.stringify(seen)]
    );
  // As before row by row: the last account per customer and per account wins.
  const perCustomer = new Map(identityInserts.map((entry) => [entry.customer, entry]));
  const perAccount = new Map([...perCustomer.values()].map((entry) => [entry.hmac, entry]));
  identityInserts.splice(0, identityInserts.length, ...perAccount.values());
  if (identityInserts.length > 0) {
    const payload = JSON.stringify(identityInserts);
    // One active identity per account and per customer: both sides are superseded first.
    await client.query(
      `UPDATE openbeatz.ob_customer_identity i SET status = 'superseded', superseded_at = clock_timestamp()
        WHERE i.tenant_key = $1 AND i.status = 'active'
          AND EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(customer uuid, hmac text)
                       WHERE x.hmac = i.identity_hmac OR x.customer = i.customer_row_id)`,
      [tenantKey, payload]
    );
    await client.query(
      `INSERT INTO openbeatz.ob_customer_identity
         (tenant_key, customer_row_id, identity_type, identity_hmac, verified_by, first_seen_at, last_seen_at)
       SELECT $1, x.customer, 'sso_user', x.hmac, x.verified_by, x.at, x.at
         FROM jsonb_to_recordset($2::jsonb) AS x(customer uuid, hmac text, verified_by text, at timestamptz)`,
      [tenantKey, payload]
    );
  }
  const identitiesWritten = identityInserts.length;

  // ── merge log ────────────────────────────────────────────────────────────
  const mergeLogRows = log.map((entry) => {
    const cannotLink =
      entry.cannotLinkPair === null ? null : (cannotLinkRow.get(entry.cannotLinkPair) ?? null);
    return {
      tenant_key: tenantKey,
      run_row_id: runRowId,
      kind: entry.kind,
      surviving_customer_row_id: resolveCustomer(entry.survivingCustomer),
      other_customer_row_id:
        entry.otherCustomer === null ? null : resolveCustomer(entry.otherCustomer),
      cause_edge_row_id:
        entry.causeEdge === null
          ? null
          : (edgeRow.get(edgeKey(entry.causeEdge.a, entry.causeEdge.b, entry.causeEdge.rule)) ??
            null),
      cannot_link_row_id: cannotLink,
      from_generation: stored.generation,
      to_generation: generation
    };
  });
  const mergeLogEntries = await insertRows(
    client,
    "openbeatz_identity.ob_customer_merge_log",
    [
      ["tenant_key", "text"],
      ["run_row_id", "uuid"],
      ["kind", "text"],
      ["surviving_customer_row_id", "uuid"],
      ["other_customer_row_id", "uuid"],
      ["cause_edge_row_id", "uuid"],
      ["cannot_link_row_id", "uuid"],
      ["from_generation", "integer"],
      ["to_generation", "integer"]
    ],
    mergeLogRows
  );

  // ── structural relations and bridges ─────────────────────────────────────
  const { relations, bridges } = await writeChain(
    client,
    tenantKey,
    observations,
    recordIds,
    pseudonyms,
    now
  );

  await finishImportRuns(client, tenantKey, [runRowId, ...systemRuns.values()]);
  return {
    runRowId,
    sourceRecordsUpserted: recordIds.size,
    observationsInserted: inserted.length,
    observationsReused: observations.length - inserted.length,
    observationsSuperseded: revisedCount,
    observationsRetired: retireMissing ? missing.length : 0,
    observationsMissing: retireMissing ? 0 : missing.length,
    keysInserted,
    keyStats,
    edgesInserted: edgeInserts.length,
    edgesSuperseded: edgeSupersede.size,
    cannotLinksInserted,
    customersCreated,
    customersMerged: merged.size,
    clustersCreated,
    clustersRetired: retired.length,
    linksWritten,
    linksKeptForeign,
    linksKeptRejected,
    identitiesWritten,
    mergeLogEntries,
    relationsWritten: relations,
    bridgesWritten: bridges,
    generation
  };
};

const anchorMember = (
  members: readonly string[],
  byKey: ReadonlyMap<string, Observation>
): string =>
  [...members].sort((left, right) => {
    const leftSso = byKey.get(left)?.keys.has("sso-user:v1") === true ? 0 : 1;
    const rightSso = byKey.get(right)?.keys.has("sso-user:v1") === true ? 0 : 1;
    const leftAt = byKey.get(left)?.observedAt ?? "";
    const rightAt = byKey.get(right)?.observedAt ?? "";
    return (
      leftSso - rightSso || (leftAt < rightAt ? -1 : leftAt > rightAt ? 1 : left < right ? -1 : 1)
    );
  })[0] as string;

/** Pseudonymous records of the structural chain around an observation. */
const chainRecords = (
  observation: Observation,
  pseudonyms: Pseudonymizer
): { system: IdentitySourceSystem; resource: string; hmac: string }[] => {
  const references: { system: IdentitySourceSystem; resource: string; hmac: string }[] = [];
  const { tpTicketId, getTicketId } = observation.chain;
  if (tpTicketId !== null)
    references.push({
      system: "ticketpay",
      resource: "ticketpay:tickets",
      hmac: pseudonyms.hmac("source:ticketpay:tickets", tpTicketId)
    });
  if (getTicketId !== null)
    references.push({
      system: "get",
      resource: "get:tickets",
      hmac: pseudonyms.hmac("source:get:tickets", getTicketId)
    });
  if (observation.orderId !== null && tpTicketId !== null)
    references.push({
      system: "ticketpay",
      resource: "ticketpay:shop_orders",
      hmac: pseudonyms.hmac("source:ticketpay:shop_orders", observation.orderId)
    });
  return references;
};

/** Canonical events already linked to the event records; nothing is created here. */
const eventRowIds = async (
  client: PoolClient,
  tenantKey: string,
  observations: readonly Observation[],
  recordIds: ReadonlyMap<string, string>,
  pseudonyms: Pseudonymizer
): Promise<Map<string, string>> => {
  const eventRecords = new Set<string>();
  for (const observation of observations) {
    const record = eventRecordOf(observation.eventKey, pseudonyms);
    if (record === null) continue;
    const id = recordIds.get(recordKey(record.resource, record.hmac));
    if (id !== undefined) eventRecords.add(id);
  }
  if (eventRecords.size === 0) return new Map();
  const result = await client.query<{ source_record_row_id: string; event_row_id: string }>(
    `SELECT source_record_row_id, event_row_id FROM openbeatz_link.ob_event_source_link
      WHERE tenant_key = $1 AND link_status = 'active' AND source_record_row_id = ANY($2::uuid[])`,
    [tenantKey, [...eventRecords]]
  );
  return new Map(result.rows.map((row) => [row.source_record_row_id, row.event_row_id]));
};

/**
 * Source-verified structural relations (ticket → order, tag assignment → GET
 * ticket) and TicketPAY → GET ticket bridges proven by the same barcode HMAC.
 */
const writeChain = async (
  client: PoolClient,
  tenantKey: string,
  observations: readonly Observation[],
  recordIds: ReadonlyMap<string, string>,
  pseudonyms: Pseudonymizer,
  now: string
): Promise<{ relations: number; bridges: number }> => {
  const relationRows = new Map<string, Record<string, unknown>>();
  const bridgeRows = new Map<string, Record<string, unknown>>();
  const id = (resource: string, domain: `source:${string}`, value: string) =>
    recordIds.get(recordKey(resource, pseudonyms.hmac(domain, value)));
  for (const observation of observations) {
    const { tpTicketId, getTicketId, bridgeBarcodeHmac } = observation.chain;
    const ticket =
      tpTicketId === null
        ? undefined
        : id("ticketpay:tickets", "source:ticketpay:tickets", tpTicketId);
    const order =
      observation.orderId === null || tpTicketId === null
        ? undefined
        : id("ticketpay:shop_orders", "source:ticketpay:shop_orders", observation.orderId);
    if (ticket !== undefined && order !== undefined)
      relationRows.set(`${ticket}|${order}|order`, {
        tenant_key: tenantKey,
        from_source_record_row_id: ticket,
        to_source_record_row_id: order,
        relation_kind: "order",
        related_at: now
      });
    const getTicket =
      getTicketId === null ? undefined : id("get:tickets", "source:get:tickets", getTicketId);
    if (observation.role === "chip_user" && getTicket !== undefined) {
      const assignment = recordIds.get(
        recordKey(observation.sourceResource, observation.sourceHmac)
      );
      if (assignment !== undefined)
        relationRows.set(`${assignment}|${getTicket}|ticket`, {
          tenant_key: tenantKey,
          from_source_record_row_id: assignment,
          to_source_record_row_id: getTicket,
          relation_kind: "ticket",
          related_at: now
        });
    }
    if (ticket !== undefined && getTicket !== undefined && bridgeBarcodeHmac !== null)
      bridgeRows.set(`${ticket}|${getTicket}`, {
        tenant_key: tenantKey,
        from_source_record_row_id: ticket,
        to_source_record_row_id: getTicket,
        bridge_key_type: "barcode_hmac",
        bridge_key_hmac: bridgeBarcodeHmac,
        verified_at: now
      });
  }
  // One bridge per ticket on each side; a second candidate is left for review.
  const bridgedFrom = new Set<unknown>();
  const bridgedTo = new Set<unknown>();
  const bridgeList = [...bridgeRows.values()].filter((row) => {
    if (
      bridgedFrom.has(row.from_source_record_row_id) ||
      bridgedTo.has(row.to_source_record_row_id)
    )
      return false;
    bridgedFrom.add(row.from_source_record_row_id);
    bridgedTo.add(row.to_source_record_row_id);
    return true;
  });
  const relations = await insertRows(
    client,
    "openbeatz_link.ob_source_relation",
    [
      ["tenant_key", "text"],
      ["from_source_record_row_id", "uuid"],
      ["to_source_record_row_id", "uuid"],
      ["relation_kind", "text"],
      ["related_at", "timestamptz"]
    ],
    [...relationRows.values()],
    {
      suffix:
        "ON CONFLICT (tenant_key, from_source_record_row_id, to_source_record_row_id, relation_kind) DO NOTHING"
    }
  );
  // A bridge is written only where neither ticket is already bridged elsewhere.
  const bridges = await insertRows(
    client,
    "openbeatz_link.ob_source_bridge",
    [
      ["tenant_key", "text"],
      ["from_source_record_row_id", "uuid"],
      ["to_source_record_row_id", "uuid"],
      ["bridge_key_type", "text"],
      ["bridge_key_hmac", "text"],
      ["verified_at", "timestamptz"]
    ],
    bridgeList,
    {
      suffix: `WHERE NOT EXISTS (
          SELECT 1 FROM openbeatz_link.ob_source_bridge b
           WHERE b.tenant_key = x.tenant_key AND b.bridge_key_type = x.bridge_key_type AND b.relation_status = 'active'
             AND (b.from_source_record_row_id = x.from_source_record_row_id OR b.to_source_record_row_id = x.to_source_record_row_id))
        ON CONFLICT (tenant_key, from_source_record_row_id, to_source_record_row_id, bridge_key_type) DO NOTHING`
    }
  );
  return { relations, bridges };
};

/** Loads the stored state, runs nothing, and writes the given run in one transaction. */
export const persistRunWithPool = async (
  pool: Pool,
  dependencies: PersistDependencies,
  result: RunResult,
  stored: StoredState
): Promise<PersistSummary> =>
  withTenant(pool, dependencies.tenantKey, (client) =>
    persistRun(client, dependencies, result, stored)
  );

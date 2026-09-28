import type { Pool, PoolClient } from "pg";

/** Minimal query surface of a `pg` pool client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

/**
 * Runs `work` in one transaction with `app.tenant_key` set (forced RLS in all
 * three stores). With `role` the transaction switches to that role, e.g.
 * `openbeatz_store_writer`, so the projector writes with the grants a server
 * process has.
 */
export const withTenant = async <T>(
  pool: Pool,
  tenantKey: string,
  work: (client: PoolClient) => Promise<T>,
  role?: string
): Promise<T> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (role !== undefined) {
      if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new TypeError("Unsafe role name");
      await client.query(`SET LOCAL ROLE ${role}`);
    }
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

/** Validates a schema-qualified SQL identifier written by this package. */
export const identifier = (value: string): string => {
  if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/.test(value))
    throw new TypeError(`Unsafe SQL identifier ${value}`);
  return value;
};

/** Columns of a table (lower-case names), to adapt to optional store columns. */
export const tableColumns = async (
  client: Queryable,
  qualifiedTable: string
): Promise<ReadonlySet<string>> => {
  const [schema, table] = identifier(qualifiedTable).split(".");
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`,
    [schema, table]
  );
  return new Set(result.rows.map((row) => row.column_name));
};

/** Splits a list into chunks of at most `size` elements. */
export const chunks = <T>(items: readonly T[], size: number): T[][] => {
  if (size < 1) throw new RangeError("Chunk size must be positive");
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    result.push(items.slice(index, index + size));
  return result;
};

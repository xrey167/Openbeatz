-- A cycle/resource/page is one logical provider page. The foundation migration
-- originally included page_digest in its unique key, which allowed conflicting
-- versions of a page to coexist and did not match the writer's ON CONFLICT
-- target. Keep the repair journaled so already-initialized databases receive it.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

DO $$
DECLARE
  legacy_key SMALLINT[];
  logical_page_key SMALLINT[];
  legacy_constraint_name TEXT;
BEGIN
  SELECT ARRAY[
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'tenant_key'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'sync_cycle_row_id'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'resource'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'page_number'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'page_digest')
  ]::SMALLINT[] INTO legacy_key;

  SELECT ARRAY[
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'tenant_key'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'sync_cycle_row_id'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'resource'),
    (SELECT attnum FROM pg_attribute WHERE attrelid = 'analytics.tp_ingest_projection'::regclass AND attname = 'page_number')
  ]::SMALLINT[] INTO logical_page_key;

  FOR legacy_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'analytics.tp_ingest_projection'::regclass
      AND contype = 'u'
      AND conkey = legacy_key
  LOOP
    EXECUTE format(
      'ALTER TABLE analytics.tp_ingest_projection DROP CONSTRAINT %I',
      legacy_constraint_name
    );
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'analytics.tp_ingest_projection'::regclass
      AND contype = 'u'
      AND conkey = logical_page_key
  ) THEN
    ALTER TABLE analytics.tp_ingest_projection
      ADD CONSTRAINT tp_ingest_projection_tenant_cycle_page_unique
      UNIQUE (tenant_key, sync_cycle_row_id, resource, page_number);
  END IF;
END;
$$;

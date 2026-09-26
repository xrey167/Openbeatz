-- Run only as a PostgreSQL cluster administrator. These are group roles;
-- production login roles should be provisioned separately and granted exactly
-- one of these memberships.
\if :{?analytics_migration_owner}
\else
  \echo 'Set analytics_migration_owner to the dedicated schema-migration login.'
  \quit
\endif

SELECT
  :'analytics_migration_owner' ~ '^[a-z][a-z0-9_]{0,62}$' AS migration_owner_name_valid,
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'analytics_migration_owner') AS migration_owner_exists;
\gset

\if :migration_owner_name_valid
\else
  \echo 'analytics_migration_owner must be a lowercase PostgreSQL role name.'
  \quit
\endif
\if :migration_owner_exists
\else
  \echo 'analytics_migration_owner must name an existing PostgreSQL role.'
  \quit
\endif

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_writer') THEN
    CREATE ROLE analytics_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_reader') THEN
    CREATE ROLE analytics_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_admin_api') THEN
    CREATE ROLE analytics_admin_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_live_proxy') THEN
    CREATE ROLE analytics_live_proxy NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  -- Owns narrow SECURITY DEFINER functions only. It has no LOGIN and must
  -- never be granted to an application process or human account.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_locator_guard') THEN
    CREATE ROLE analytics_locator_guard NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

-- ALTER FUNCTION ... OWNER TO analytics_locator_guard requires the migration
-- owner to be a member of that NOLOGIN role. This membership belongs only to
-- the schema-migration identity, never a runtime process.
GRANT analytics_locator_guard TO :"analytics_migration_owner";

\set ON_ERROR_STOP on

-- Run only as a PostgreSQL cluster administrator. These are group roles;
-- production login roles should be provisioned separately and granted exactly
-- one of these memberships.
\if :{?analytics_migration_owner}
\else
  \echo 'Set analytics_migration_owner to the dedicated schema-migration login.'
  DO $bootstrap_failure$
  BEGIN
    RAISE EXCEPTION 'analytics_migration_owner is required for role bootstrap';
  END
  $bootstrap_failure$;
\endif

SELECT
  :'analytics_migration_owner' ~ '^[a-z][a-z0-9_]{0,62}$' AS migration_owner_name_valid,
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'analytics_migration_owner') AS migration_owner_exists,
  :'analytics_migration_owner' NOT IN (
    'analytics_writer',
    'analytics_reader',
    'analytics_admin_api',
    'analytics_live_proxy',
    'analytics_locator_guard'
  ) AS migration_owner_is_dedicated;
\gset

\if :migration_owner_name_valid
\else
  \echo 'analytics_migration_owner must be a lowercase PostgreSQL role name.'
  DO $bootstrap_failure$
  BEGIN
    RAISE EXCEPTION 'analytics_migration_owner must be a lowercase PostgreSQL role name';
  END
  $bootstrap_failure$;
\endif
\if :migration_owner_exists
\else
  \echo 'analytics_migration_owner must name an existing PostgreSQL role.'
  DO $bootstrap_failure$
  BEGIN
    RAISE EXCEPTION 'analytics_migration_owner must name an existing PostgreSQL role';
  END
  $bootstrap_failure$;
\endif
\if :migration_owner_is_dedicated
\else
  \echo 'analytics_migration_owner must be a dedicated migration role, not an analytics group role.'
  DO $bootstrap_failure$
  BEGIN
    RAISE EXCEPTION 'analytics_migration_owner must be dedicated, not an analytics group role';
  END
  $bootstrap_failure$;
\endif

DO $$
DECLARE
  analytics_group_role TEXT;
  group_attributes pg_roles%ROWTYPE;
  inherited_role_names TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_writer') THEN
    CREATE ROLE analytics_writer
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_reader') THEN
    CREATE ROLE analytics_reader
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_admin_api') THEN
    CREATE ROLE analytics_admin_api
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_live_proxy') THEN
    CREATE ROLE analytics_live_proxy
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  -- Owns narrow SECURITY DEFINER functions only. It has no LOGIN and must
  -- never be granted to a runtime application process or human operator.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_locator_guard') THEN
    CREATE ROLE analytics_locator_guard
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;

  -- Do not silently repair an existing role. An unexpected attribute or an
  -- inherited role can turn a runtime SET ROLE into a privilege escalation;
  -- fail the bootstrap so an operator must remediate it deliberately.
  FOREACH analytics_group_role IN ARRAY ARRAY[
    'analytics_writer',
    'analytics_reader',
    'analytics_admin_api',
    'analytics_live_proxy',
    'analytics_locator_guard'
  ]
  LOOP
    SELECT *
      INTO group_attributes
      FROM pg_roles
      WHERE rolname = analytics_group_role;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Analytics group role % is missing after bootstrap.', analytics_group_role;
    END IF;

    IF group_attributes.rolcanlogin
      OR group_attributes.rolsuper
      OR group_attributes.rolcreatedb
      OR group_attributes.rolcreaterole
      OR group_attributes.rolreplication
      OR group_attributes.rolbypassrls
      OR group_attributes.rolinherit
      OR group_attributes.rolconnlimit <> -1
      OR group_attributes.rolvaliduntil IS NOT NULL
      OR group_attributes.rolconfig IS NOT NULL
    THEN
      RAISE EXCEPTION
        'Unsafe analytics group role %: expected NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS with no role configuration.',
        analytics_group_role
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT string_agg(parent_role.rolname, ', ' ORDER BY parent_role.rolname)
      INTO inherited_role_names
      FROM pg_auth_members AS membership
      INNER JOIN pg_roles AS parent_role ON parent_role.oid = membership.roleid
      WHERE membership.member = group_attributes.oid;

    IF inherited_role_names IS NOT NULL THEN
      RAISE EXCEPTION
        'Unsafe analytics group role %: it must not be a member of %.',
        analytics_group_role,
        inherited_role_names
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END LOOP;

END $$;

-- Keep psql substitution outside the dollar-quoted DO body. The guard role may
-- be granted only to the dedicated migration identity, never with ADMIN OPTION.
SELECT NOT EXISTS (
  SELECT 1
  FROM pg_auth_members AS membership
  INNER JOIN pg_roles AS guard_role ON guard_role.oid = membership.roleid
  INNER JOIN pg_roles AS member_role ON member_role.oid = membership.member
  WHERE guard_role.rolname = 'analytics_locator_guard'
    AND (
      member_role.rolname <> :'analytics_migration_owner'
      OR membership.admin_option
      OR membership.inherit_option
      OR NOT membership.set_option
    )
) AS locator_guard_members_are_safe;
\gset

\if :locator_guard_members_are_safe
\else
  \echo 'analytics_locator_guard may be granted only to analytics_migration_owner without ADMIN OPTION.'
  DO $bootstrap_failure$
  BEGIN
    RAISE EXCEPTION 'analytics_locator_guard has an unsafe direct membership';
  END
  $bootstrap_failure$;
\endif

-- ALTER FUNCTION ... OWNER TO analytics_locator_guard requires the migration
-- owner to be able to SET ROLE to that NOLOGIN role. This membership belongs
-- only to the schema-migration identity, never a runtime process; it grants no
-- automatic inheritance and cannot be delegated.
GRANT analytics_locator_guard TO :"analytics_migration_owner"
  WITH ADMIN FALSE;
GRANT analytics_locator_guard TO :"analytics_migration_owner"
  WITH INHERIT FALSE;
GRANT analytics_locator_guard TO :"analytics_migration_owner"
  WITH SET TRUE;

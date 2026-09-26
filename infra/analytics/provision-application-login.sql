\set ON_ERROR_STOP on

\if :{?analytics_database}
\else
  \echo 'Set analytics_database to the dedicated TicketPAY analytics database name.'
  \quit
\endif
\if :{?analytics_application_login}
\else
  \echo 'Set analytics_application_login to a new role name.'
  \quit
\endif
\if :{?analytics_application_role}
\else
  \echo 'Set analytics_application_role to analytics_writer, analytics_reader, analytics_admin_api, or analytics_live_proxy.'
  \quit
\endif
\if :{?analytics_live_approval_reference}
\else
  \set analytics_live_approval_reference ''
\endif

SELECT
  current_database() = :'analytics_database' AS database_matches,
  :'analytics_application_login' ~ '^[a-z][a-z0-9_]{0,62}$' AS login_name_valid,
  :'analytics_application_role' IN (
    'analytics_writer',
    'analytics_reader',
    'analytics_admin_api',
    'analytics_live_proxy'
  ) AS application_role_valid,
  (
    :'analytics_application_role' <> 'analytics_live_proxy'
    OR (
      length(trim(:'analytics_live_approval_reference')) >= 8
      AND :'analytics_live_approval_reference' !~ '[\r\n]'
    )
  ) AS live_approval_reference_valid,
  NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = :'analytics_application_login'
  ) AS login_is_new;
\gset

\if :database_matches
\else
  \echo 'Refusing to create a login in a database other than analytics_database.'
  \quit
\endif
\if :login_name_valid
\else
  \echo 'Application login names must be lowercase PostgreSQL identifiers.'
  \quit
\endif
\if :application_role_valid
\else
  \echo 'The requested application role is not an approved runtime group.'
  \quit
\endif
\if :live_approval_reference_valid
\else
  \echo 'analytics_live_proxy requires a documented analytics_live_approval_reference.'
  \quit
\endif
\if :login_is_new
\else
  \echo 'Refusing to alter an existing login; use the reviewed credential-rotation process.'
  \quit
\endif

-- Run as the database owner. A new login gets exactly one NOLOGIN group role,
-- no ownership, no DDL power, no replication, and no bypass of tenant RLS.
\unset analytics_live_approval_reference
BEGIN;
CREATE ROLE :"analytics_application_login"
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
REVOKE ALL ON DATABASE :"analytics_database" FROM :"analytics_application_login";
GRANT CONNECT ON DATABASE :"analytics_database" TO :"analytics_application_login";
GRANT :"analytics_application_role" TO :"analytics_application_login";

-- psql prompts without echoing the password and sends only its encrypted
-- PostgreSQL representation. Do not replace this with a -v password argument.
\password :"analytics_application_login"
COMMIT;

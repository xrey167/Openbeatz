\set ON_ERROR_STOP on

\if :{?analytics_database}
\else
  \echo 'Set analytics_database to the dedicated TicketPAY analytics database name.'
  \quit
\endif

SELECT current_database() = :'analytics_database' AS database_matches;
\gset
\if :database_matches
\else
  \echo 'Refusing to harden a database other than analytics_database.'
  \quit
\endif

-- Run once as the database owner after the group roles exist. This is safe
-- only for a database dedicated to this store: it removes implicit PUBLIC
-- CONNECT and TEMP rights, then restores only the runtime group access.
BEGIN;
REVOKE ALL ON DATABASE :"analytics_database" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"analytics_database"
  TO analytics_writer, analytics_reader, analytics_admin_api, analytics_live_proxy;
COMMIT;

-- `analytics_live_proxy` remains a NOLOGIN group. A separate login can join
-- it only through provision-application-login.sql with an approval reference.

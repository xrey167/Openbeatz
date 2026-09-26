\set ON_ERROR_STOP on

\if :{?analytics_tenant_key}
\else
  \echo 'Set analytics_tenant_key to the exact tenant to retain.'
  \quit
\endif
\if :{?analytics_retention_before}
\else
  \echo 'Set analytics_retention_before to an ISO-8601 timestamp in the past.'
  \quit
\endif
\if :{?analytics_ticket_reference}
\else
  \echo 'Set analytics_ticket_reference to the approved operations ticket.'
  \quit
\endif
\if :{?analytics_maintenance_script_sha256}
\else
  \echo 'Set analytics_maintenance_script_sha256 to this script file SHA-256.'
  \quit
\endif

SELECT
  :'analytics_tenant_key' ~ '^.{1,128}$' AS tenant_valid,
  :'analytics_ticket_reference' ~ '^.{1,500}$' AS ticket_valid,
  :'analytics_maintenance_script_sha256' ~ '^[a-f0-9]{64}$' AS digest_valid,
  :'analytics_retention_before'::timestamptz < clock_timestamp() AS cutoff_is_past,
  EXISTS (
    SELECT 1
    FROM pg_proc routine
    JOIN pg_namespace namespace ON namespace.oid = routine.pronamespace
    WHERE namespace.nspname = 'analytics'
      AND routine.proname = 'purge_terminal_ingest_projections'
      AND routine.proowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
  ) AS caller_owns_routine;
\gset

\if :tenant_valid
\else
  \echo 'Tenant key is invalid.'
  \quit
\endif
\if :ticket_valid
\else
  \echo 'Ticket reference is invalid.'
  \quit
\endif
\if :digest_valid
\else
  \echo 'Maintenance script digest is invalid.'
  \quit
\endif
\if :cutoff_is_past
\else
  \echo 'Retention cutoff must be in the past.'
  \quit
\endif
\if :caller_owns_routine
\else
  \echo 'Only the migration owner can invoke terminal staging retention.'
  \quit
\endif

BEGIN;
SELECT *
FROM analytics.purge_terminal_ingest_projections(
  :'analytics_tenant_key',
  :'analytics_retention_before'::timestamptz,
  :'analytics_ticket_reference',
  :'analytics_maintenance_script_sha256'
);
COMMIT;

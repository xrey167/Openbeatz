-- Forward-only repair for stores where 0007 ran before it lifted FORCE ROW
-- LEVEL SECURITY around its backfill (audit M2).
--
-- 0007 copied the project each tax rate was last loaded for into
-- get_tax_rate_project and then dropped get_tax_rate.project_row_id. With an
-- owner without BYPASSRLS the copy saw 0 rows under forced RLS (a migration
-- sets no app.tenant_key), so the link table stayed empty and the column was
-- dropped anyway. Editing 0007 does not help a database that already applied
-- it; this migration does, and it changes nothing on a healthy store.
--
-- Repair, per tenant:
--   * A tenant with exactly one project: before 0007 every rate was loaded for
--     that project, so the link is restored exactly.
--   * A tenant with several projects: the lost column cannot be recovered. The
--     next load links each rate to every project whose tax-rate endpoint
--     returns it (the loader reads all projects on every load), so the store
--     heals itself; a WARNING names the number of unlinked rates.
--
-- FORCE is lifted only inside this migration's transaction and restored at the
-- end (same pattern as 0007, 0008 and analytics-store 0002). Run it in one
-- transaction (the migrator, or `psql --single-transaction`).
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
ALTER TABLE get.get_tax_rate NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_tax_rate_project NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_project NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint

INSERT INTO get.get_tax_rate_project
  (tenant_key, tax_rate_row_id, project_row_id, tax_rate_source_id, project_source_id)
SELECT rate.tenant_key, rate.row_id, project.row_id, rate.source_id, project.source_id
  FROM get.get_tax_rate AS rate
  JOIN get.get_project AS project ON project.tenant_key = rate.tenant_key
 WHERE (SELECT count(*) FROM get.get_project AS other WHERE other.tenant_key = rate.tenant_key) = 1
   AND NOT EXISTS (
     SELECT 1 FROM get.get_tax_rate_project AS link
      WHERE link.tenant_key = rate.tenant_key AND link.tax_rate_row_id = rate.row_id
   )
ON CONFLICT DO NOTHING;--> statement-breakpoint

DO $$
DECLARE
  unlinked_rate_count bigint;
BEGIN
  SELECT count(*) INTO unlinked_rate_count
    FROM get.get_tax_rate AS rate
   WHERE NOT EXISTS (
     SELECT 1 FROM get.get_tax_rate_project AS link
      WHERE link.tenant_key = rate.tenant_key AND link.tax_rate_row_id = rate.row_id
   );
  IF unlinked_rate_count > 0 THEN
    RAISE WARNING 'GET store: % tax rate(s) have no project link; the next load restores it', unlinked_rate_count;
  END IF;
END;
$$;--> statement-breakpoint

ALTER TABLE get.get_project FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_tax_rate_project FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE get.get_tax_rate FORCE ROW LEVEL SECURITY;

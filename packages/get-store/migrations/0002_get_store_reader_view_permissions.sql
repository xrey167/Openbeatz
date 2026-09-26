-- Reader roles receive only controlled views. Forced RLS on the base tables
-- keeps the required `app.tenant_key` boundary even when a view owner has the
-- underlying table privileges.
ALTER VIEW get_analytics.v_get_project_overview
  SET (security_invoker = false);
ALTER VIEW get_analytics.v_get_finance_daily
  SET (security_invoker = false);
ALTER VIEW get_analytics.v_get_ticket_lifecycle_day
  SET (security_invoker = false);
ALTER VIEW get_analytics.v_get_workforce_day
  SET (security_invoker = false);
ALTER VIEW get_analytics.v_get_sync_health
  SET (security_invoker = false);

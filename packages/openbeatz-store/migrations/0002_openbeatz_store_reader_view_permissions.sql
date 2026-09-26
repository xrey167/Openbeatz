-- Readers receive only controlled views. Forced RLS on every base table still
-- applies after the view owner resolves the protected base relation.
ALTER VIEW openbeatz_analytics.v_openbeatz_customer_overview
  SET (security_invoker = false);
ALTER VIEW openbeatz_analytics.v_openbeatz_item_activity
  SET (security_invoker = false);
ALTER VIEW openbeatz_analytics.v_openbeatz_event_overview
  SET (security_invoker = false);
ALTER VIEW openbeatz_analytics.v_openbeatz_finance_report
  SET (security_invoker = false);
ALTER VIEW openbeatz_analytics.v_openbeatz_movement_day
  SET (security_invoker = false);
ALTER VIEW openbeatz_analytics.v_openbeatz_sync_health
  SET (security_invoker = false);

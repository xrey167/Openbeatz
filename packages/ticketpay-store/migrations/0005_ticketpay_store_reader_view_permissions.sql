-- Reader roles receive SELECT only on the controlled views, never on their
-- base tables. The views retain explicit tenant filters and table RLS is
-- forced, while owner permissions let a reader query the view without direct
-- table grants.
ALTER VIEW ticketpay_analytics.v_ticketpay_event_overview
  SET (security_invoker = false);
ALTER VIEW ticketpay_analytics.v_ticketpay_finance_daily
  SET (security_invoker = false);
ALTER VIEW ticketpay_analytics.v_ticketpay_finance_report
  SET (security_invoker = false);
ALTER VIEW ticketpay_analytics.v_ticketpay_ticket_lifecycle_day
  SET (security_invoker = false);

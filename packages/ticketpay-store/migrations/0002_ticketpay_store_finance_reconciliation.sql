CREATE TABLE "ticketpay_analytics"."tp_finance_reconciliation" (
	"row_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_key" text NOT NULL,
	"event_row_id" uuid,
	"currency_code" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"source_amount_cents" bigint,
	"reconciled_amount_cents" bigint,
	"variance_amount_cents" bigint,
	"financial_status" text DEFAULT 'awaiting_reconciliation' NOT NULL,
	"approval_status" text DEFAULT 'draft' NOT NULL,
	"evidence_reference" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"approved_at" timestamp with time zone,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "tp_finance_reconciliation_tenant_row_unique" UNIQUE("tenant_key","row_id"),
	CONSTRAINT "tp_finance_reconciliation_tenant_period_revision_unique" UNIQUE("tenant_key","event_row_id","currency_code","period_start","period_end","revision")
);
--> statement-breakpoint
ALTER TABLE "ticketpay_analytics"."tp_finance_reconciliation" ADD CONSTRAINT "tp_finance_reconciliation_event_tenant_fk" FOREIGN KEY ("tenant_key","event_row_id") REFERENCES "ticketpay"."tp_event"("tenant_key","row_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tp_finance_reconciliation_tenant_recorded_idx" ON "ticketpay_analytics"."tp_finance_reconciliation" USING btree ("tenant_key","recorded_at" DESC NULLS LAST);
--> statement-breakpoint

ALTER TABLE ticketpay_analytics.tp_finance_reconciliation
  ADD CONSTRAINT tp_finance_reconciliation_currency_valid
  CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT tp_finance_reconciliation_period_valid
  CHECK (period_start <= period_end),
  ADD CONSTRAINT tp_finance_reconciliation_revision_positive
  CHECK (revision > 0),
  ADD CONSTRAINT tp_finance_reconciliation_status_valid
  CHECK (financial_status IN ('source_observed', 'awaiting_reconciliation', 'reconciled', 'variance')),
  ADD CONSTRAINT tp_finance_reconciliation_approval_valid
  CHECK (approval_status IN ('draft', 'submitted', 'approved', 'rejected')),
  ADD CONSTRAINT tp_finance_reconciliation_reconciled_amounts_valid
  CHECK (
    financial_status <> 'reconciled'
    OR (
      source_amount_cents IS NOT NULL
      AND reconciled_amount_cents IS NOT NULL
      AND source_amount_cents = reconciled_amount_cents
    )
  ),
  ADD CONSTRAINT tp_finance_reconciliation_approval_timestamp_valid
  CHECK ((approval_status = 'approved' AND approved_at IS NOT NULL) OR (approval_status <> 'approved' AND approved_at IS NULL)),
  ADD CONSTRAINT tp_finance_reconciliation_evidence_valid
  CHECK (
    approval_status NOT IN ('submitted', 'approved')
    OR (evidence_reference IS NOT NULL AND length(trim(evidence_reference)) BETWEEN 1 AND 500)
  );

ALTER TABLE ticketpay_analytics.tp_finance_reconciliation ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticketpay_analytics.tp_finance_reconciliation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticketpay_analytics.tp_finance_reconciliation
  USING (tenant_key = current_setting('app.tenant_key', true))
  WITH CHECK (tenant_key = current_setting('app.tenant_key', true));
--> statement-breakpoint

-- Reconciliations are revised by inserting a higher revision, never by
-- overwriting historical evidence or deleting a prior approval decision.
CREATE OR REPLACE FUNCTION ticketpay_analytics.reject_reconciliation_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'TicketPAY finance reconciliations are revisioned and append-only';
END;
$$;

CREATE TRIGGER tp_finance_reconciliation_immutable
  BEFORE UPDATE OR DELETE ON ticketpay_analytics.tp_finance_reconciliation
  FOR EACH ROW EXECUTE FUNCTION ticketpay_analytics.reject_reconciliation_mutation();
--> statement-breakpoint

CREATE VIEW ticketpay_analytics.v_ticketpay_finance_report
WITH (security_barrier = true, security_invoker = true)
AS
WITH latest_reconciliation AS (
  SELECT
    reconciliation.*,
    row_number() OVER (
      PARTITION BY
        reconciliation.tenant_key,
        reconciliation.event_row_id,
        reconciliation.currency_code,
        reconciliation.period_start,
        reconciliation.period_end
      ORDER BY reconciliation.revision DESC, reconciliation.recorded_at DESC
    ) AS revision_rank
  FROM ticketpay_analytics.tp_finance_reconciliation AS reconciliation
  WHERE reconciliation.tenant_key = current_setting('app.tenant_key', true)
)
SELECT
  reconciliation.tenant_key,
  reconciliation.row_id AS reconciliation_row_id,
  reconciliation.event_row_id,
  COALESCE(NULLIF(event.name_de, ''), NULLIF(event.name_en, ''), event.source_id) AS event_name,
  reconciliation.currency_code,
  reconciliation.period_start,
  reconciliation.period_end,
  reconciliation.source_amount_cents,
  reconciliation.reconciled_amount_cents,
  reconciliation.variance_amount_cents,
  reconciliation.financial_status,
  reconciliation.approval_status,
  reconciliation.evidence_reference,
  reconciliation.revision,
  reconciliation.approved_at,
  reconciliation.recorded_at
FROM latest_reconciliation AS reconciliation
LEFT JOIN ticketpay.tp_event AS event
  ON event.tenant_key = reconciliation.tenant_key
 AND event.row_id = reconciliation.event_row_id
WHERE reconciliation.revision_rank = 1;

-- Encrypted TicketPAY locators must become durable only with their matching
-- published facts. Staging envelopes prevents a failed/re-homed cycle from
-- replacing a locator that is still authorised by the previous published view.
-- Transaction ownership belongs to Drizzle / the Compose migration runner.

ALTER TABLE analytics.tp_ingest_projection
  ADD COLUMN source_locators JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD CONSTRAINT tp_ingest_projection_source_locators_array
    CHECK (jsonb_typeof(source_locators) = 'array'),
  ADD CONSTRAINT tp_ingest_projection_source_locators_no_plaintext
    CHECK (
      source_locators::TEXT !~* '"(providerId|eventSourceId|sourceId|event_id|provider_id)"[[:space:]]*:'
    );
